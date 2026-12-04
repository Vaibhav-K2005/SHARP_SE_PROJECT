// server/routes/allocation.js
import express from 'express';
import { db } from '../data/db.js';
import { AllocationEngine } from '../services/allocationEngine.js';
import { notifyStudents } from '../utils/notifications.js';
import { authenticate, requireRole } from '../middleware/auth.js';

const router = express.Router();

const sameAllocationGroup = (first, second) =>
  String(first?.gender || '').trim().toLowerCase() === String(second?.gender || '').trim().toLowerCase() &&
  Number(first?.academicYear) === Number(second?.academicYear);

function buildPendingMembers(members, leaderId) {
  return members.map(member => ({
    studentId: member.id,
    rollNumber: member.rollNumber,
    fullName: member.fullName,
    status: member.id === leaderId ? 'APPROVED' : 'PENDING',
    respondedAt: member.id === leaderId ? new Date().toISOString() : null
  }));
}

function finalizeClusterIfApproved(cluster) {
  const allApproved = cluster.pendingMembers?.every(m => m.status === 'APPROVED');
  if (!allApproved) return false;

  cluster.status = 'FORMED';
  cluster.memberIds = cluster.pendingMembers.map(m => m.studentId);
  cluster.memberRolls = cluster.pendingMembers.map(m => m.rollNumber);

  const users = db.getCollection('users');
  cluster.memberIds.forEach(memberId => {
    const user = users.find(u => u.id === memberId);
    if (user) {
      user.clusterId = cluster.id;
      user.allocationStatus = 'CLUSTER_FORMED';
    }
  });

  const members = cluster.memberIds.map(id => users.find(u => u.id === id)).filter(Boolean);
  cluster.averageCgpa = AllocationEngine.calculateClusterCgpa(members);
  cluster.eligibleHostels = AllocationEngine.determineEligibleHostels(cluster.academicYear, cluster.gender, cluster.averageCgpa);
  return true;
}

// 1. Get Allocation Status & Overview
router.get('/status', authenticate, (req, res) => {
  const activeSemester = db.getActiveSemester();
  const config = db.getConfig();
  const clusters = db.getCollection('clusters');
  const roomPairs = db.getCollection('roomPairs');
  const hostels = db.getCollection('hostels');
  const studentPreferences = db.getCollection('studentPreferences');

  res.json({
    semester: activeSemester,
    config,
    stats: {
      totalClusters: clusters.length,
      formedClusters: clusters.filter(c => c.status === 'FORMED').length,
      prefsSubmitted: clusters.filter(c => c.status === 'PREFERENCES_SUBMITTED').length,
      allocatedClusters: clusters.filter(c => c.status === 'ALLOCATED').length,
      unallocatedClusters: clusters.filter(c => c.status === 'UNALLOCATED').length,
      confirmedClusters: clusters.filter(c => c.status === 'CONFIRMED').length,
      totalRoomPairs: roomPairs.length,
      availableRoomPairs: roomPairs.filter(rp => rp.status === 'AVAILABLE').length,
      totalPreferencesSubmitted: studentPreferences.length
    },
    clusters: req.auth.role === 'student' ? clusters.filter(cluster => cluster.memberIds?.includes(req.auth.id) || cluster.pendingMembers?.some(member => member.studentId === req.auth.id)) : clusters,
    hostels,
    studentPreferences: req.auth.role === 'student' ? studentPreferences.filter(preference => preference.studentId === req.auth.id) : studentPreferences
  });
});

// 2. Student Submits Pre-Allocation Preference (Option A, B, or C)
router.post('/preference', authenticate, requireRole('student'), (req, res) => {
  const { preferenceOption, partnerRollNumber, clusterRollNumbers, preferredHostels } = req.body;
  const studentId = req.auth.id;
  const rollNumber = req.auth.rollNumber;

  if (!studentId || !rollNumber || !preferenceOption) {
    return res.status(400).json({ error: 'Missing studentId, rollNumber, or preferenceOption' });
  }

  const activeSemester = db.getActiveSemester();
  if (!activeSemester || activeSemester.allotmentStatus !== 'ACTIVE' || activeSemester.preferenceWindowClosed) {
    return res.status(403).json({
      error: activeSemester?.preferenceWindowClosed
        ? 'The preference submission deadline has passed. New preferences are no longer accepted.'
        : 'Room allotment phase is currently not active. The Admin has not started the global allotment window yet.'
    });
  }
  if (Number(activeSemester.activePhase || 1) > 1) {
    return res.status(409).json({ error: 'Phase 1 preference submission has ended. Continue with the cluster and room-selection steps.' });
  }

  const student = db.findById('users', studentId);
  if (!student) {
    return res.status(404).json({ error: 'Student not found' });
  }

  // Check if student is already in a formed cluster
  if (student.clusterId) {
    return res.status(400).json({ 
      error: 'You are already a member of a formed cluster. Dissolve your current cluster first to form a new one.' 
    });
  }

  // Check Rule 13: First-year students cannot participate
  if (student.academicYear === 1) {
    return res.status(403).json({ 
      error: 'First-year students are assigned hostels by the college and do not participate in student-driven allocation.' 
    });
  }

  // Validate option specifics
  if (preferenceOption === 'OPTION_B') {
    if (!partnerRollNumber) {
      return res.status(400).json({ error: 'Partner roll number is required for Option B' });
    }
    if (partnerRollNumber.trim().toUpperCase() === rollNumber.trim().toUpperCase()) {
      return res.status(400).json({ error: 'You cannot select yourself as a roommate' });
    }
    const cleanPartnerRoll = partnerRollNumber.trim().toUpperCase();
    const existingPartner = db.findOne('users', u => u.role === 'student' && u.rollNumber?.toUpperCase() === cleanPartnerRoll);
    if (existingPartner && existingPartner.clusterId) {
      return res.status(400).json({ error: `Partner student (${cleanPartnerRoll}) is already in a formed cluster.` });
    }
    if (existingPartner && !sameAllocationGroup(student, existingPartner)) {
      return res.status(400).json({ error: 'Roommates must have the same gender and academic year.' });
    }
    const pendingRequest = db.findOne('roommateInvitations', invitation =>
      invitation.fromStudentId === studentId &&
      invitation.toRollNumber === cleanPartnerRoll &&
      invitation.status === 'PENDING'
    );
    if (pendingRequest) {
      return res.status(400).json({ error: `A roommate request to ${cleanPartnerRoll} is already pending.` });
    }
  }

  let createdCluster = null;

  if (preferenceOption === 'OPTION_C') {
    if (!Array.isArray(clusterRollNumbers) || clusterRollNumbers.length !== 4) {
      return res.status(400).json({ error: 'Option C requires exactly 4 student roll numbers' });
    }
    
    // Normalize rolls to uppercase trimmed strings
    const normalizedRolls = clusterRollNumbers.map(r => String(r).trim().toUpperCase());
    const uniqueRolls = new Set(normalizedRolls);
    if (uniqueRolls.size !== 4) {
      return res.status(400).json({ error: 'Option C requires 4 distinct, non-duplicate roll numbers' });
    }

    if (!normalizedRolls.includes(rollNumber.trim().toUpperCase())) {
      return res.status(400).json({ error: 'Your roll number must be included in the 4 cluster members' });
    }

    const usersColl = db.getCollection('users');
    const members = [];
    for (const r of normalizedRolls) {
      const member = usersColl.find(u => u.role === 'student' && u.rollNumber && u.rollNumber.toUpperCase() === r);
      if (!member) {
        return res.status(404).json({ error: `Student with roll number ${r} is not registered yet. Ask them to register before inviting them to a cluster.` });
      }
      if (member.clusterId) {
        return res.status(400).json({ error: `Student with roll number ${r} is already assigned to another cluster.` });
      }
      const pendingElsewhere = db.findOne('clusters', c =>
        c.status === 'PENDING_APPROVAL' &&
        c.pendingMembers?.some(pm => pm.rollNumber === r && pm.status === 'PENDING')
      );
      if (pendingElsewhere) {
        return res.status(400).json({ error: `Student with roll number ${r} already has a pending cluster invitation.` });
      }
      members.push(member);
    }

    if (!members.every(member => sameAllocationGroup(student, member))) {
      return res.status(400).json({ error: 'All cluster members must have the same gender and academic year.' });
    }

    const clustersColl = db.getCollection('clusters');
    const nextClusterNumber = Math.max(0, ...clustersColl.map(c => c.clusterNumber || 0)) + 1;
    const clusterId = `cluster-${nextClusterNumber}`;
    const pendingMembers = buildPendingMembers(members, student.id);

    createdCluster = {
      id: clusterId,
      clusterNumber: nextClusterNumber,
      leaderId: student.id,
      memberIds: [student.id],
      memberRolls: [student.rollNumber],
      pendingMembers,
      gender: student.gender,
      academicYear: student.academicYear,
      averageCgpa: 0,
      eligibleHostels: [],
      preferences: [],
      status: 'PENDING_APPROVAL',
      assignedRoomPairId: null,
      paymentStatus: 'PENDING'
    };

    clustersColl.push(createdCluster);
    members.forEach(member => {
      member.clusterId = clusterId;
      member.allocationStatus = member.id === student.id ? 'AWAITING_CLUSTER_APPROVALS' : 'CLUSTER_INVITED';
    });
  }

  const preferencesColl = db.getCollection('studentPreferences');
  const cleanRoll = rollNumber.trim().toUpperCase();
  const existingIndex = preferencesColl.findIndex(p => p.rollNumber?.toUpperCase() === cleanRoll);

  const prefEntry = {
    id: `pref-${cleanRoll}`,
    studentId,
    rollNumber: cleanRoll,
    preferenceOption,
    partnerRollNumber: partnerRollNumber ? partnerRollNumber.trim().toUpperCase() : null,
    clusterRollNumbers: clusterRollNumbers ? clusterRollNumbers.map(r => String(r).trim().toUpperCase()) : null,
    preferredHostels: preferredHostels || [],
    status: createdCluster ? 'PENDING_APPROVALS' : 'PENDING_FORMATION',
    clusterId: createdCluster ? createdCluster.id : null,
    submittedAt: new Date().toISOString()
  };

  if (existingIndex >= 0) {
    preferencesColl[existingIndex] = prefEntry;
  } else {
    preferencesColl.push(prefEntry);
  }

  // Re-submitting a preference replaces any unresolved request sent by this student.
  db.getCollection('roommateInvitations').forEach(invitation => {
    if (invitation.fromStudentId === student.id && invitation.status === 'PENDING') {
      invitation.status = 'CANCELLED';
      invitation.respondedAt = new Date().toISOString();
    }
  });

  let roommateInvitation = null;
  if (preferenceOption === 'OPTION_B') {
    const targetRoll = partnerRollNumber.trim().toUpperCase();
    roommateInvitation = {
      id: `roommate-invite-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
      fromStudentId: student.id,
      fromRollNumber: student.rollNumber,
      fromStudentName: student.fullName,
      toRollNumber: targetRoll,
      status: 'PENDING',
      createdAt: new Date().toISOString(),
      respondedAt: null
    };
    db.getCollection('roommateInvitations').push(roommateInvitation);

    const registeredPartner = db.findOne('users', user =>
      user.role === 'student' && user.rollNumber?.toUpperCase() === targetRoll
    );
    if (registeredPartner) {
      notifyStudents(
        `${student.fullName} (${student.rollNumber}) wants to be your roommate. Open Room Allocation to approve or decline.`,
        'Roommate request',
        [registeredPartner.id]
      );
    }
  }

  db.save();
  res.json({ 
    success: true, 
    preference: prefEntry, 
    cluster: createdCluster,
    roommateInvitation,
    message: createdCluster
      ? 'Cluster invitation sent. Room selection unlocks after all invited students approve Cluster #' + createdCluster.clusterNumber
      : roommateInvitation
        ? `Roommate request saved for ${roommateInvitation.toRollNumber}. It will appear when that student registers and signs in.`
        : 'Preference saved successfully! Waiting for global cluster formation.'
  });
});

// 3. Student: pending roommate requests and cluster invitations
router.get('/roommate-invitations', authenticate, requireRole('student'), (req, res) => {
  const rollNumber = req.auth.rollNumber?.trim().toUpperCase();
  const invitations = db.find('roommateInvitations', invitation =>
    invitation.toRollNumber === rollNumber && invitation.status === 'PENDING'
  );
  res.json({ invitations });
});

router.post('/roommate-invitations/respond', authenticate, requireRole('student'), (req, res) => {
  const { invitationId, decision } = req.body;
  if (!invitationId || !['APPROVED', 'DENIED'].includes(decision)) {
    return res.status(400).json({ error: 'invitationId and a decision of APPROVED or DENIED are required' });
  }

  const invitation = db.findById('roommateInvitations', invitationId);
  const student = db.findById('users', req.auth.id);
  if (!invitation || invitation.toRollNumber !== req.auth.rollNumber?.trim().toUpperCase() || invitation.status !== 'PENDING') {
    return res.status(404).json({ error: 'Pending roommate request not found' });
  }
  if (!student || student.clusterId) {
    return res.status(400).json({ error: 'You cannot respond because you are already in a formed cluster.' });
  }

  invitation.status = decision;
  invitation.respondedAt = new Date().toISOString();
  if (decision === 'APPROVED') {
    const sender = db.findById('users', invitation.fromStudentId);
    const senderPreference = db.findOne('studentPreferences', preference =>
      preference.studentId === invitation.fromStudentId &&
      preference.preferenceOption === 'OPTION_B' &&
      preference.partnerRollNumber === student.rollNumber
    );
    if (!sender || sender.clusterId || !senderPreference) {
      invitation.status = 'CANCELLED';
      db.save();
      return res.status(400).json({ error: 'This request is no longer available because the sender changed their allocation preference.' });
    }
    if (!sameAllocationGroup(sender, student)) {
      invitation.status = 'CANCELLED';
      db.save();
      return res.status(400).json({ error: 'Roommates must have the same gender and academic year.' });
    }

    const preferences = db.getCollection('studentPreferences');
    const targetIndex = preferences.findIndex(preference => preference.studentId === student.id);
    const reciprocalPreference = {
      id: `pref-${student.rollNumber}`,
      studentId: student.id,
      rollNumber: student.rollNumber,
      preferenceOption: 'OPTION_B',
      partnerRollNumber: sender.rollNumber,
      clusterRollNumbers: null,
      preferredHostels: [],
      status: 'PENDING_FORMATION',
      clusterId: null,
      submittedAt: new Date().toISOString()
    };
    if (targetIndex >= 0) preferences[targetIndex] = reciprocalPreference;
    else preferences.push(reciprocalPreference);
    notifyStudents(`${student.fullName} (${student.rollNumber}) approved your roommate request.`, 'Roommate request approved', [sender.id]);
  }

  db.save();
  res.json({
    success: true,
    invitation,
    message: decision === 'APPROVED'
      ? 'Roommate request approved. You will be kept together when eligible clusters are formed.'
      : 'Roommate request declined.'
  });
});

router.get('/cluster-invitations/:studentId', authenticate, requireRole('student'), (req, res) => {
  const studentId = req.params.studentId;
  if (studentId !== req.auth.id) return res.status(403).json({ error: 'You cannot view another student\'s invitations' });
  const clusters = db.getCollection('clusters');
  const invitations = clusters.filter(c =>
    c.status === 'PENDING_APPROVAL' &&
    c.pendingMembers?.some(pm => pm.studentId === studentId && pm.status === 'PENDING')
  );
  res.json({ invitations });
});

router.post('/cluster-invitations/respond', authenticate, requireRole('student'), (req, res) => {
  const { clusterId, decision } = req.body;
  const studentId = req.auth.id;
  if (!clusterId || !studentId || !['APPROVED', 'DENIED'].includes(decision)) {
    return res.status(400).json({ error: 'clusterId, studentId, and decision APPROVED/DENIED are required' });
  }

  const cluster = db.findById('clusters', clusterId);
  if (!cluster || cluster.status !== 'PENDING_APPROVAL') {
    return res.status(404).json({ error: 'Pending cluster invitation not found' });
  }

  const member = cluster.pendingMembers?.find(pm => pm.studentId === studentId);
  if (!member) return res.status(404).json({ error: 'You are not invited to this cluster' });
  if (member.status !== 'PENDING') return res.status(400).json({ error: 'You have already responded to this invitation' });

  member.status = decision;
  member.respondedAt = new Date().toISOString();

  if (decision === 'DENIED') {
    const deniedUser = db.findById('users', studentId);
    if (deniedUser) {
      deniedUser.clusterId = null;
      deniedUser.allocationStatus = 'PRE_ALLOCATION';
    }
    cluster.status = 'NEEDS_REPLACEMENT';
  } else {
    finalizeClusterIfApproved(cluster);
  }

  db.save();
  res.json({ success: true, cluster, message: decision === 'APPROVED' ? 'Cluster invitation approved.' : 'Cluster invitation denied. The leader can invite a replacement.' });
});

router.post('/cluster-invitations/replace-member', authenticate, requireRole('student'), (req, res) => {
  const { clusterId, oldRollNumber, newRollNumber } = req.body;
  const leaderId = req.auth.id;
  if (!clusterId || !leaderId || !oldRollNumber || !newRollNumber) {
    return res.status(400).json({ error: 'clusterId, leaderId, oldRollNumber, and newRollNumber are required' });
  }

  const cluster = db.findById('clusters', clusterId);
  if (!cluster || !['PENDING_APPROVAL', 'NEEDS_REPLACEMENT'].includes(cluster.status)) {
    return res.status(404).json({ error: 'Editable pending cluster not found' });
  }
  if (cluster.leaderId !== leaderId) {
    return res.status(403).json({ error: 'Only the cluster leader can replace invited students.' });
  }

  const oldRoll = String(oldRollNumber).trim().toUpperCase();
  const newRoll = String(newRollNumber).trim().toUpperCase();
  if (cluster.pendingMembers.some(pm => pm.rollNumber === newRoll)) {
    return res.status(400).json({ error: 'New roll number is already in this cluster invitation.' });
  }

  const users = db.getCollection('users');
  const newStudent = users.find(u => u.role === 'student' && u.rollNumber?.toUpperCase() === newRoll);
  if (!newStudent) return res.status(404).json({ error: `Student ${newRoll} is not registered yet.` });
  if (newStudent.clusterId) return res.status(400).json({ error: `Student ${newRoll} is already assigned to another cluster.` });
  const leader = users.find(user => user.id === cluster.leaderId);
  if (!leader || !sameAllocationGroup(leader, newStudent)) {
    return res.status(400).json({ error: 'Replacement students must have the same gender and academic year as the cluster.' });
  }

  const replaceIndex = cluster.pendingMembers.findIndex(pm => pm.rollNumber === oldRoll && pm.studentId !== leaderId);
  if (replaceIndex === -1) return res.status(404).json({ error: 'Replaceable invited member not found.' });

  const oldStudent = users.find(u => u.rollNumber?.toUpperCase() === oldRoll);
  if (oldStudent) {
    oldStudent.clusterId = null;
    oldStudent.allocationStatus = 'PRE_ALLOCATION';
  }

  cluster.pendingMembers[replaceIndex] = {
    studentId: newStudent.id,
    rollNumber: newStudent.rollNumber,
    fullName: newStudent.fullName,
    status: 'PENDING',
    respondedAt: null
  };
  newStudent.clusterId = cluster.id;
  newStudent.allocationStatus = 'CLUSTER_INVITED';
  cluster.status = 'PENDING_APPROVAL';
  db.save();

  res.json({ success: true, cluster, message: `Replacement invitation sent to ${newStudent.fullName}.` });
});

// 4. Caretaker / Admin Trigger: Form Clusters (Phase 2)
router.post('/form-clusters', authenticate, requireRole('admin'), (req, res) => {
  try {
    const result = AllocationEngine.formClusters();
    const formedClustersCount = result.formedClustersCount || 0;
    if (formedClustersCount > 0) {
      notifyStudents(`${formedClustersCount} cluster(s) have been formed. Check your student dashboard for your cluster status.`);
    }
    res.json({
      ...result,
      message: formedClustersCount > 0
        ? `${formedClustersCount} complete cluster(s) of four were formed. Eligibility was calculated and room selection has automatically opened in Phase 4.`
        : result.readyClusterCount > 0
          ? 'Existing approved clusters are ready. Eligibility is available and Phase 4 room selection is open.'
          : 'No complete cluster could be formed yet. A roommate pair needs another compatible pair, or two compatible unpaired students, because each allocation cluster contains exactly four students.'
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 4. Cluster Leader Submits 3 Room Preferences (Phase 4)
router.post('/submit-preferences', authenticate, requireRole('student'), (req, res) => {
  const { clusterId, preferences } = req.body;
  const leaderId = req.auth.id;
  const activeSemester = db.getActiveSemester();
  if (!activeSemester || activeSemester.allotmentStatus !== 'ACTIVE' || ![4, 5].includes(Number(activeSemester.activePhase))) {
    return res.status(409).json({ error: 'Room preference submission is not open in the current allocation phase.' });
  }
  try {
    const result = AllocationEngine.submitRoomPreferences(clusterId, leaderId, preferences);
    if (result.readyForAllocation) {
      notifyStudents('All eligible clusters have submitted room preferences. The allotment cycle has automatically advanced to Phase 5 for allocation processing.', 'Room preference phase complete');
    }
    res.json({
      ...result,
      message: result.readyForAllocation
        ? 'Room preferences saved. All clusters are ready, so the cycle advanced automatically to Phase 5.'
        : 'Room preferences saved. Phase 4 remains open until every formed cluster submits its preferences.'
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// 5. Change Cluster Leader (Section 26)
router.post('/change-leader', authenticate, requireRole('student'), (req, res) => {
  const { clusterId, newLeaderId } = req.body;
  const cluster = db.findById('clusters', clusterId);
  if (!cluster || cluster.leaderId !== req.auth.id) return res.status(403).json({ error: 'Only the current cluster leader can change leadership' });
  try {
    const result = AllocationEngine.changeClusterLeader(clusterId, newLeaderId);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// 6. Caretaker / Admin Trigger: Run Allocation (Phase 5 & 6)
router.post('/run-engine', authenticate, requireRole('admin'), (req, res) => {
  try {
    const activeSemester = db.getActiveSemester();
    const completeClusters = db.getCollection('clusters').filter(cluster => cluster.memberIds?.length === 4);
    const missingPreferences = completeClusters.filter(cluster =>
      cluster.status === 'FORMED' && !cluster.preferences?.length
    );

    if (missingPreferences.length > 0 && activeSemester?.allotmentStatus === 'ACTIVE' && !activeSemester.preferenceWindowClosed) {
      return res.status(409).json({ error: 'Close the preference submission window first. Students without preferences will be marked as having missed the deadline.' });
    }

    // Students who never submitted room preferences are excluded from this run.
    missingPreferences.forEach(cluster => {
      cluster.status = 'MISSED_DEADLINE';
      cluster.missedPreferenceDeadlineAt = new Date().toISOString();
      (cluster.memberIds || []).forEach(memberId => {
        const student = db.findById('users', memberId);
        if (student) student.allocationStatus = 'PREFERENCE_DEADLINE_MISSED';
      });
    });
    if (missingPreferences.length > 0) db.save();

    const workflowClusters = db.getCollection('clusters').filter(cluster =>
      cluster.memberIds?.length === 4 &&
      ['FORMED', 'PREFERENCES_SUBMITTED'].includes(cluster.status) &&
      cluster.preferences?.length > 0
    );
    if (workflowClusters.length === 0) {
      return res.status(409).json({ error: 'No submitted room preferences are ready for allocation.' });
    }
    const result = AllocationEngine.runAllocationEngine();
    const changedCount = (result.allocatedCount || 0) + (result.unallocatedCount || 0);
    if (changedCount > 0) {
      const nextPhase = result.activePhase || 6;
      const statusMessage = result.unallocatedCount > 0
        ? `Allotment advanced to Phase 6. ${result.allocatedCount || 0} cluster(s) were allocated and ${result.unallocatedCount || 0} require caretaker review.`
        : `All clusters were allocated successfully. The cycle advanced automatically to Phase ${nextPhase} for payment.`;
      notifyStudents(statusMessage, 'Allocation processed');
    }
    res.json({
      ...result,
      message: result.unallocatedCount > 0
        ? 'Allocation processing completed. Phase 6 is open until all unallocated clusters receive manual assignments.'
        : 'Allocation processing completed. All clusters were assigned and Phase 7 payment is now open.'
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Close only the student preference window; allocation and payment remain available.
router.post('/close-preferences', authenticate, requireRole('admin'), (req, res) => {
  const semester = db.getActiveSemester();
  if (!semester || semester.allotmentStatus !== 'ACTIVE') {
    return res.status(409).json({ error: 'The global allotment window is not active.' });
  }
  semester.preferenceWindowClosed = true;
  semester.preferenceWindowClosedAt = new Date().toISOString();
  db.save();
  notifyStudents('The room-preference deadline has passed. Students who did not submit preferences were excluded from allocation.', 'Preference deadline passed');
  res.json({ success: true, semester, message: 'Preference submission is now closed. Submitted preferences can still be allocated.' });
});

// Admin can reopen the student preference window after closing it, which is useful
// for correcting a deadline or repeating a demonstration without deleting users.
router.post('/reopen-preferences', authenticate, requireRole('admin'), (req, res) => {
  const semester = db.getActiveSemester();
  if (!semester || semester.allotmentStatus !== 'ACTIVE') {
    return res.status(409).json({ error: 'Start the global allotment window before reopening preferences.' });
  }
  semester.preferenceWindowClosed = false;
  semester.preferenceWindowClosedAt = null;
  db.save();
  notifyStudents('The room-preference window has been reopened by the Administrator.', 'Preference window reopened');
  res.json({ success: true, semester, message: 'Preference submission is open again.' });
});

// Reset allocation-only data for demonstrations while preserving users, hostels,
// room configuration, eligibility rules, and administrator settings.
router.post('/reset-demo-cycle', authenticate, requireRole('admin'), (req, res) => {
  if (req.body?.confirmation !== 'RESET_DEMO_ALLOCATION_CYCLE') {
    return res.status(400).json({ error: 'Confirmation phrase is required.' });
  }

  const semester = db.getActiveSemester();
  const students = db.getCollection('users').filter(user => user.role === 'student');
  students.forEach(student => {
    student.clusterId = null;
    student.allocationStatus = 'PRE_ALLOCATION';
    student.currentRoom = 'TBD';
    student.currentRoommates = [];
    delete student.pendingAllocation;
  });

  db.data.clusters = [];
  db.data.studentPreferences = [];
  db.data.roommateInvitations = [];
  db.data.notifications = [];
  db.getCollection('roomPairs').forEach(roomPair => {
    roomPair.status = 'AVAILABLE';
    roomPair.allocatedClusterId = null;
    roomPair.occupants = [];
  });

  if (semester) {
    semester.allotmentStatus = 'NOT_STARTED';
    semester.activePhase = 1;
    semester.preferenceWindowClosed = false;
    semester.preferenceWindowClosedAt = null;
    semester.allocationStartDate = null;
    semester.allocationEndDate = null;
  }
  db.save();
  res.json({ success: true, semester, message: 'Demo allocation cycle reset. Existing accounts and configuration were preserved.' });
});

// 7. Caretaker Manual Assignment for Unallocated Cluster (Section 30)
router.post('/manual-assign', authenticate, requireRole('admin', 'caretaker'), (req, res) => {
  const { clusterId, roomPairId } = req.body;
  const cluster = db.findById('clusters', clusterId);
  const roomPair = db.findById('roomPairs', roomPairId);
  if (!cluster || !roomPair) return res.status(404).json({ error: 'Cluster or room pair not found' });
  if (req.auth.role === 'caretaker' && roomPair.hostelName?.toLowerCase() !== req.auth.hostelName?.toLowerCase()) {
    return res.status(403).json({ error: 'Caretakers can assign rooms only in their own hostel' });
  }
  try {
    const result = AllocationEngine.manualAssignRoomPair(clusterId, roomPairId);
    notifyStudents(`Your cluster has been assigned room pair ${result.roomPair.pairNumber} in ${result.roomPair.hostelName}. Check your student dashboard for details.`, 'Room allocation updated', result.cluster.memberIds);
    res.json({
      ...result,
      message: result.activePhase === 7
        ? 'Room pair assigned. All allocation issues are resolved, so Phase 7 payment is now open.'
        : 'Room pair assigned. Phase 6 remains open while other clusters require manual assignment.'
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// 8. Student / Cluster Fee Payment (Phase 7) & Live Confirmation (Phase 8)
router.post('/pay-fees', authenticate, requireRole('student'), (req, res) => {
  const { clusterId, amount, method } = req.body;
  const activeSemester = db.getActiveSemester();
  if (!activeSemester || activeSemester.allotmentStatus !== 'ACTIVE' || Number(activeSemester.activePhase) !== 7) {
    return res.status(409).json({ error: 'Fee payment is only available during Phase 7 after room allocation is complete.' });
  }
  try {
    const result = AllocationEngine.processPayment(clusterId, req.auth.id, amount, method);
    const semester = db.getActiveSemester();
    res.json({
      ...result,
      semester,
      message: result.pendingPayment
        ? result.message
        : result.activePhase === 8
          ? 'Payment confirmed. All students in the cluster and all other allocated clusters have paid, so the allocation cycle advanced to Phase 8.'
          : 'Payment confirmed for your cluster. Phase 7 remains open while other allocated clusters complete payment.'
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// 9. Get Specific Cluster Details
router.get('/cluster/:id', authenticate, (req, res) => {
  const cluster = db.findById('clusters', req.params.id);
  const accessible = cluster && (req.auth.role !== 'student' || cluster.memberIds?.includes(req.auth.id) || cluster.pendingMembers?.some(member => member.studentId === req.auth.id));
  if (!accessible) return res.status(404).json({ error: 'Cluster not found' });

  const users = db.getCollection('users');
  const memberIds = cluster.status === 'PENDING_APPROVAL' || cluster.status === 'NEEDS_REPLACEMENT'
    ? (cluster.pendingMembers || []).map(m => m.studentId)
    : cluster.memberIds;
  const members = memberIds.map(mId => users.find(u => u.id === mId)).filter(Boolean);
  const leader = users.find(u => u.id === cluster.leaderId);

  res.json({
    cluster,
    members,
    leader
  });
});

// 10. Get Hostel Room Pairs for Visual Map
router.get('/hostel-map/:hostelName', authenticate, (req, res) => {
  const hostelName = req.params.hostelName;
  const roomPairs = db.find('roomPairs', rp => rp.hostelName.toLowerCase() === hostelName.toLowerCase());
  
  // Group by floor
  const floors = {};
  roomPairs.forEach(rp => {
    if (!floors[rp.floor]) floors[rp.floor] = [];
    floors[rp.floor].push(rp);
  });

  res.json({
    hostelName,
    floors,
    totalPairs: roomPairs.length,
    availablePairs: roomPairs.filter(rp => rp.status === 'AVAILABLE').length
  });
});

// 11. Advance/Set Allocation Phase Manually (for Admin/Caretaker Testing)
router.post('/set-phase', authenticate, requireRole('admin'), (req, res) => {
  const { phase } = req.body;
  const phaseNum = Number(phase);
  if (!Number.isInteger(phaseNum) || phaseNum < 1 || phaseNum > 8) {
    return res.status(400).json({ error: 'Phase must be an integer from 1 to 8' });
  }
  const previous = db.getActiveSemester();
  const changed = previous?.activePhase !== phaseNum;
  const updated = db.updateActiveSemesterPhase(phaseNum);
  if (changed) {
    notifyStudents(`Room allotment moved to Phase ${phaseNum}.`);
  }
  res.json({ success: true, activeSemester: updated, currentPhase: phaseNum });
});

// 12. Caretaker / Admin: Start Allotment Phase
router.post('/start-phase', authenticate, requireRole('admin'), (req, res) => {
  const { phase } = req.body;
  const targetPhase = phase ? Number(phase) : 1;
  if (!Number.isInteger(targetPhase) || targetPhase < 1 || targetPhase > 8) {
    return res.status(400).json({ error: 'Phase must be an integer from 1 to 8' });
  }
  const previous = db.getActiveSemester();
  const changed = previous?.allotmentStatus !== 'ACTIVE' || previous?.activePhase !== targetPhase;
  const updated = db.startAllotmentPhase(targetPhase);
  const message = `Room allotment has started for Phase ${targetPhase}. Students can now continue with the allotment process.`;
  if (changed) notifyStudents(message, 'Allotment started');
  res.json({
    success: true,
    message: `Room allotment phase started successfully (Phase ${targetPhase}).`,
    semester: updated
  });
});

// 13. Caretaker / Admin: End Allotment Phase
router.post('/end-phase', authenticate, requireRole('admin'), (req, res) => {
  const previous = db.getActiveSemester();
  const changed = previous?.allotmentStatus !== 'ENDED';
  const updated = db.endAllotmentPhase();
  const message = `Room allotment has ended${updated?.activePhase ? ` at Phase ${updated.activePhase}` : ''}.`;
  if (changed) notifyStudents(message, 'Allotment ended');
  res.json({
    success: true,
    message: 'Room allotment phase has been officially ended/closed.',
    semester: updated
  });
});

// 14. Caretaker / Admin: Reset Allotment Phase
router.post('/reset-phase', authenticate, requireRole('admin'), (req, res) => {
  const previous = db.getActiveSemester();
  const changed = previous?.allotmentStatus !== 'NOT_STARTED' || previous?.activePhase !== 1;
  const updated = db.resetAllotmentPhase();
  if (changed) notifyStudents('Room allotment has been reset and is not currently open.');
  res.json({
    success: true,
    message: 'Room allotment phase reset to Not Started.',
    semester: updated
  });
});

// 15. Student Leader: Dissolve Cluster (Phase 1 or Phase 2)
router.post('/dissolve-cluster', authenticate, requireRole('student'), (req, res) => {
  const { clusterId } = req.body;
  const studentId = req.auth.id;
  if (!clusterId) {
    return res.status(400).json({ error: 'Missing clusterId or studentId' });
  }

  const cluster = db.findById('clusters', clusterId);
  if (!cluster) return res.status(404).json({ error: 'Cluster not found' });

  if (cluster.leaderId !== studentId) {
    return res.status(403).json({ error: 'Only the designated cluster leader can dissolve this cluster.' });
  }

  if (['ALLOCATED', 'CONFIRMED'].includes(cluster.status)) {
    return res.status(400).json({ 
      error: 'Cannot dissolve cluster because rooms have already been allocated or confirmed.' 
    });
  }

  const users = db.getCollection('users');
  // Unbind all finalized or pending members
  const idsToRelease = new Set([
    ...(cluster.memberIds || []),
    ...(cluster.pendingMembers || []).map(m => m.studentId)
  ]);
  idsToRelease.forEach(mId => {
    const u = users.find(user => user.id === mId);
    if (u) {
      u.clusterId = null;
      u.allocationStatus = 'PRE_ALLOCATION';
    }
  });

  // Remove matching student preference
  const prefs = db.getCollection('studentPreferences');
  const prefIndex = prefs.findIndex(p => p.clusterId === clusterId || (cluster.memberRolls && p.clusterRollNumbers?.includes(cluster.memberRolls[0])));
  if (prefIndex >= 0) {
    prefs.splice(prefIndex, 1);
  }

  // Delete cluster from collection
  db.delete('clusters', clusterId);
  db.save();

  res.json({ 
    success: true, 
    message: 'Cluster dissolved successfully. Members can now re-form or submit new preferences.' 
  });
});

export default router;
