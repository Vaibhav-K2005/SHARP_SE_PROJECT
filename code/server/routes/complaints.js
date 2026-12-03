// server/routes/complaints.js
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import { db } from '../data/db.js';
import { notifyRecipient, notifyStudents } from '../utils/notifications.js';
import { authenticate, requireRole } from '../middleware/auth.js';

const router = express.Router();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const uploadDirectory = path.join(__dirname, '../uploads');
fs.mkdirSync(uploadDirectory, { recursive: true });
const photoUpload = multer({
  storage: multer.diskStorage({
    destination: uploadDirectory,
    filename: (req, file, callback) => callback(null, `${Date.now()}-${Math.random().toString(36).slice(2)}${path.extname(file.originalname).toLowerCase()}`)
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, callback) => callback(null, /^image\/(jpeg|png|webp)$/.test(file.mimetype))
});
const REMINDER_AFTER_MS = 3 * 24 * 60 * 60 * 1000;
const REMINDER_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const COMPLAINT_SLA_MS = 72 * 60 * 60 * 1000;

function normalizeHostel(name = '') {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

function hostelKey(name = '') {
  return normalizeHostel(name).replace(/\s*\([^)]*\)\s*/g, '').trim();
}

function sameHostel(first, second) {
  return Boolean(first && second) && (normalizeHostel(first) === normalizeHostel(second) || hostelKey(first) === hostelKey(second));
}

function findCaretakerForHostel(hostelName) {
  const caretakers = db.find('users', user => user.role === 'caretaker');
  return caretakers.find(user => sameHostel(user.hostelName, hostelName)) || null;
}

function getComplaintCaretaker(complaint) {
  if (complaint.caretakerId) return db.findById('users', complaint.caretakerId);
  return findCaretakerForHostel(complaint.hostelName);
}

function notifyCaretakerForComplaint(complaint, message, title) {
  const caretaker = getComplaintCaretaker(complaint);
  if (!caretaker) return null;
  complaint.caretakerId = caretaker.id;
  return notifyRecipient('caretaker', caretaker.id, message, title);
}

function escalateOverdueComplaints() {
  const now = Date.now();
  const admins = db.find('users', user => user.role === 'admin');
  let changed = false;
  db.getCollection('complaints').forEach(complaint => {
    if (complaint.status === 'CLOSED' || !complaint.slaDeadline || complaint.slaEscalatedAt) return;
    if (Date.parse(complaint.slaDeadline) > now) return;
    complaint.slaEscalatedAt = new Date(now).toISOString();
    changed = true;
    admins.forEach(admin => notifyRecipient('admin', admin.id, `Complaint ${complaint.id} for ${complaint.hostelName} is overdue.`, 'Complaint SLA breached'));
  });
  if (changed) db.save();
}

const slaEscalationTimer = setInterval(escalateOverdueComplaints, 60 * 1000);
slaEscalationTimer.unref();

// 1. Submit Maintenance Complaint (Student)
router.post('/maintenance', authenticate, requireRole('student'), (req, res) => {
  const { category, description } = req.body;
  const student = req.auth;
  if (!student || student.role !== 'student') return res.status(404).json({ error: 'Student not found' });
  if (!description?.trim()) return res.status(400).json({ error: 'Please describe the maintenance issue' });

  const caretaker = findCaretakerForHostel(student.currentHostel);
  const complaint = db.insert('complaints', {
    type: 'MAINTENANCE',
    category: category || 'General Room Issue',
    studentId: student.id,
    studentName: student.fullName,
    studentRollNumber: student.rollNumber,
    hostelName: student.currentHostel,
    roomNumber: student.currentRoom,
    caretakerId: caretaker?.id || null,
    description: description.trim(),
    status: 'SUBMITTED', // SUBMITTED -> UNDER_REVIEW -> IN_PROGRESS -> AWAITING_STUDENT_CONFIRMATION -> CLOSED
    createdAt: new Date().toISOString(),
    updatedAt: null,
    slaDeadline: new Date(Date.now() + COMPLAINT_SLA_MS).toISOString(),
    slaEscalatedAt: null,
    caretakerNotes: ''
  });
  if (caretaker) {
    notifyRecipient('caretaker', caretaker.id, `New maintenance complaint ${complaint.id} from ${student.fullName} requires review.`, 'New maintenance complaint');
  }

  res.json({ success: true, complaint });
});

// 2. Submit Laundry Complaint (Student)
router.post('/laundry', authenticate, requireRole('student'), photoUpload.single('photo'), (req, res) => {
  const { category, description } = req.body;
  const student = req.auth;
  if (!student || student.role !== 'student') return res.status(404).json({ error: 'Student account not found. Refresh the portal and sign in again.' });
  if (!description?.trim()) return res.status(400).json({ error: 'Please describe the laundry issue' });

  const matchingLaundryStaff = db.findOne('users', user => user.role === 'laundry_staff' && (!user.hostelName || sameHostel(user.hostelName, student.currentHostel)));
  const allLaundryStaff = db.find('users', user => user.role === 'laundry_staff');
  // Keep routing safe for multiple staff, but support the single-staff deployment when hostel labels differ.
  const laundryStaff = matchingLaundryStaff || (allLaundryStaff.length === 1 ? allLaundryStaff[0] : null);
  const complaint = db.insert('complaints', {
  type: 'LAUNDRY',
    category: category || 'Missing Clothing Item',
    studentId: student.id,
    studentName: student.fullName,
    studentRollNumber: student.rollNumber,
    hostelName: student.currentHostel,
    roomNumber: student.currentRoom,
    laundryStaffId: laundryStaff?.id || null,
    description: description.trim(),
    photoUrl: req.file ? `/uploads/${req.file.filename}` : null,
    status: 'SUBMITTED',
    createdAt: new Date().toISOString(),
    updatedAt: null,
    slaDeadline: new Date(Date.now() + COMPLAINT_SLA_MS).toISOString(),
    slaEscalatedAt: null,
    caretakerNotes: ''
  });
  if (laundryStaff) {
    notifyRecipient('laundry_staff', laundryStaff.id, `New laundry issue ${complaint.id} from ${student.fullName} requires review.`, 'New laundry issue');
  }

  res.json({ success: true, complaint });
});

// 3. Submit Parent Concern ("Report to Caretaker")
router.post('/parent-report', authenticate, requireRole('parent'), (req, res) => {
  const { category, description } = req.body;
  const parent = req.auth;
  const student = db.findOne('users', u => u.rollNumber === parent.studentRollNumber);
  if (!student) return res.status(404).json({ error: 'Linked student not found' });

  const caretaker = findCaretakerForHostel(student.currentHostel);
  const complaint = db.insert('complaints', {
    type: 'PARENT_CONCERN',
    category: category || 'Hostel conditions',
    parentId: parent ? parent.id : null,
    parentName: parent ? parent.fullName : 'Parent',
    studentRollNumber: student.rollNumber,
    studentName: student.fullName,
    hostelName: student.currentHostel,
    caretakerId: caretaker?.id || null,
    description,
    status: 'SUBMITTED',
    createdAt: new Date().toISOString(),
    caretakerNotes: ''
  });

  if (caretaker) {
    notifyRecipient('caretaker', caretaker.id, `New parent concern ${complaint.id} for ${student.fullName} requires review.`, 'New parent concern');
  }
  res.json({ success: true, complaint });
});

// 4. Caretaker Update Complaint Status & Notes
router.post('/update-status', authenticate, requireRole('caretaker'), (req, res) => {
  const { complaintId, status, caretakerNotes } = req.body;
  const complaint = db.findById('complaints', complaintId);
  if (!complaint || !['MAINTENANCE', 'PARENT_CONCERN'].includes(complaint.type) || complaint.caretakerId !== req.auth.id) return res.status(404).json({ error: 'Complaint not found' });

  const nextStatus = status === 'RESOLVED'
    ? (complaint.type === 'PARENT_CONCERN' ? 'CLOSED' : 'AWAITING_STUDENT_CONFIRMATION')
    : status;
  const validStatuses = complaint.type === 'PARENT_CONCERN'
    ? ['SUBMITTED', 'UNDER_REVIEW', 'IN_PROGRESS', 'CLOSED']
    : ['SUBMITTED', 'UNDER_REVIEW', 'IN_PROGRESS', 'REOPENED', 'AWAITING_STUDENT_CONFIRMATION'];
  if (!validStatuses.includes(nextStatus)) {
    return res.status(400).json({ error: complaint.type === 'PARENT_CONCERN' ? 'Invalid parent concern status.' : 'Caretakers may update progress, but only the reporting student can confirm resolution.' });
  }
  if (complaint.status === 'CLOSED') {
    return res.status(409).json({ error: 'This complaint has already been confirmed resolved by the student.' });
  }

  const statusChanged = complaint.status !== nextStatus;
  complaint.status = nextStatus;
  if (caretakerNotes !== undefined) {
    complaint.caretakerNotes = caretakerNotes;
  }
  complaint.updatedAt = new Date().toISOString();

  db.save();
  if (statusChanged && complaint.studentId) {
    const message = nextStatus === 'AWAITING_STUDENT_CONFIRMATION'
      ? `The caretaker reports that your ${complaint.category.toLowerCase()} complaint is fixed. Please confirm or reopen it in your portal.`
      : `Your ${complaint.category.toLowerCase()} complaint status is now ${nextStatus.replaceAll('_', ' ').toLowerCase()}.`;
    notifyStudents(message, 'Complaint status updated', [complaint.studentId]);
  }
  res.json({ success: true, complaint });
});

// Student confirms the repair or reopens the complaint if it is still unresolved.
router.post('/student-resolution', authenticate, requireRole('student'), (req, res) => {
  const { complaintId, resolved } = req.body;
  const student = req.auth;
  if (!student || student.role !== 'student') return res.status(404).json({ error: 'Student not found' });

  const complaint = db.findById('complaints', complaintId);
  if (!complaint) return res.status(404).json({ error: 'Complaint not found' });
  if (complaint.studentId !== student.id) return res.status(403).json({ error: 'Only the reporting student can respond to this complaint' });
  if (typeof resolved !== 'boolean') return res.status(400).json({ error: 'Choose whether the issue is resolved' });
  if (!['AWAITING_STUDENT_CONFIRMATION', 'RESOLVED'].includes(complaint.status)) {
    return res.status(409).json({ error: 'This complaint is not awaiting student confirmation' });
  }

  const timestamp = new Date().toISOString();
  complaint.status = resolved ? 'CLOSED' : 'REOPENED';
  complaint.updatedAt = timestamp;
  if (resolved) complaint.studentResolvedAt = timestamp;
  else complaint.reopenedAt = timestamp;
  db.save();

  const staffMessage = resolved
    ? `The student confirmed complaint ${complaint.id} is resolved.`
    : `The student reports complaint ${complaint.id} is still unresolved. Please follow up.`;
  if (complaint.type === 'LAUNDRY' && complaint.laundryStaffId) {
    notifyRecipient('laundry_staff', complaint.laundryStaffId, staffMessage, resolved ? 'Laundry issue confirmed resolved' : 'Laundry issue reopened');
  } else {
    notifyCaretakerForComplaint(complaint, staffMessage, resolved ? 'Complaint confirmed resolved' : 'Complaint reopened');
  }
  res.json({ success: true, complaint });
});

// The student may remind the assigned caretaker after three days without progress.
router.post('/remind-caretaker', authenticate, requireRole('student'), (req, res) => {
  const { complaintId } = req.body;
  const student = req.auth;
  if (!student || student.role !== 'student') return res.status(404).json({ error: 'Student not found' });

  const complaint = db.findById('complaints', complaintId);
  if (!complaint) return res.status(404).json({ error: 'Complaint not found' });
  if (complaint.studentId !== student.id) return res.status(403).json({ error: 'Only the reporting student can remind the caretaker' });
  if (['CLOSED', 'RESOLVED', 'AWAITING_STUDENT_CONFIRMATION'].includes(complaint.status)) {
    return res.status(409).json({ error: 'This complaint is not waiting for caretaker progress' });
  }

  const now = Date.now();
  const lastActivity = Date.parse(complaint.updatedAt || complaint.createdAt);
  if (!Number.isFinite(lastActivity) || now - lastActivity < REMINDER_AFTER_MS) {
    return res.status(400).json({ error: 'You can remind the caretaker after three days without an update' });
  }
  if (complaint.lastReminderAt && now - Date.parse(complaint.lastReminderAt) < REMINDER_COOLDOWN_MS) {
    return res.status(429).json({ error: 'A reminder was already sent recently. You can send another after 24 hours.' });
  }

  const caretaker = getComplaintCaretaker(complaint);
  if (!caretaker) return res.status(503).json({ error: 'No caretaker is assigned to this complaint yet' });

  complaint.caretakerId = caretaker.id;
  complaint.lastReminderAt = new Date(now).toISOString();
  complaint.reminderCount = (complaint.reminderCount || 0) + 1;
  db.save();
  notifyRecipient('caretaker', caretaker.id, `The student has sent a reminder for ${complaint.category.toLowerCase()} complaint ${complaint.id} in Room ${complaint.roomNumber || 'N/A'}.`, 'Complaint reminder');
  res.json({ success: true, complaint, message: 'A reminder was sent to the caretaker.' });
});

// Dedicated laundry staff queue and updates.
router.get('/laundry/staff/:staffId', authenticate, requireRole('laundry_staff'), (req, res) => {
  if (req.params.staffId !== req.auth.id) return res.status(403).json({ error: 'You cannot view another staff queue' });
  const staff = req.auth;
  if (!staff || staff.role !== 'laundry_staff') return res.status(404).json({ error: 'Laundry staff member not found' });

  const laundryStaff = db.find('users', user => user.role === 'laundry_staff');
  const laundryStaffCount = laundryStaff.length;
  const allLaundryIssues = db.find('complaints', complaint => complaint.type === 'LAUNDRY');

  // This deployment uses one laundry desk. Assign all laundry issues to that
  // desk so legacy hostel labels or stale assignment IDs cannot hide a report.
  if (laundryStaffCount === 1) {
    allLaundryIssues.forEach(complaint => { complaint.laundryStaffId = staff.id; });
    if (allLaundryIssues.length > 0) db.save();
    return res.json({ complaints: allLaundryIssues });
  }

  // With multiple staff members, retain hostel-based assignment boundaries.
  const unassigned = allLaundryIssues.filter(complaint =>
    !complaint.laundryStaffId && (!staff.hostelName || sameHostel(staff.hostelName, complaint.hostelName))
  );
  unassigned.forEach(complaint => { complaint.laundryStaffId = staff.id; });
  if (unassigned.length > 0) db.save();

  res.json({ complaints: db.find('complaints', complaint => complaint.type === 'LAUNDRY' && complaint.laundryStaffId === staff.id) });
});

router.post('/laundry/update-status', authenticate, requireRole('laundry_staff'), (req, res) => {
  const { complaintId, status, notes } = req.body;
  const complaint = db.findById('complaints', complaintId);
  const staff = req.auth;
  if (!complaint || complaint.type !== 'LAUNDRY') return res.status(404).json({ error: 'Laundry issue not found' });
  if (!staff || staff.role !== 'laundry_staff' || complaint.laundryStaffId !== staff.id) return res.status(403).json({ error: 'This issue is not assigned to you' });
  const nextStatus = status === 'RESOLVED' ? 'AWAITING_STUDENT_CONFIRMATION' : status;
  if (!['UNDER_REVIEW', 'IN_PROGRESS', 'REOPENED', 'AWAITING_STUDENT_CONFIRMATION'].includes(nextStatus)) return res.status(400).json({ error: 'Invalid laundry issue status' });
  complaint.status = nextStatus; complaint.caretakerNotes = notes ?? complaint.caretakerNotes; complaint.updatedAt = new Date().toISOString(); db.save();
  notifyStudents(nextStatus === 'AWAITING_STUDENT_CONFIRMATION' ? 'Your laundry issue is ready for confirmation.' : `Your laundry issue is now ${nextStatus.replaceAll('_', ' ').toLowerCase()}.`, 'Laundry issue updated', [complaint.studentId]);
  res.json({ success: true, complaint });
});

// 5. Get Complaints for Student
router.get('/student/:studentId', authenticate, requireRole('student'), (req, res) => {
  const studentId = req.params.studentId;
  if (studentId !== req.auth.id) return res.status(403).json({ error: 'You cannot view another student\'s complaints' });
  const complaints = db.find('complaints', c => c.studentId === studentId);
  res.json({ complaints });
});

// 6. Get Complaints for Hostel Caretaker
router.get('/hostel/:hostelName', authenticate, requireRole('caretaker'), (req, res) => {
  const hostelName = normalizeHostel(req.params.hostelName);
  const caretakerId = req.auth.id;
  if (hostelName !== normalizeHostel(req.auth.hostelName)) return res.status(403).json({ error: 'You cannot view another hostel\'s complaints' });
  const complaints = db.find('complaints', complaint =>
    normalizeHostel(complaint.hostelName) === hostelName &&
    (!caretakerId || complaint.caretakerId === caretakerId)
  );
  res.json({ complaints });
});

// Admin oversight: return all complaints and notify administrators once when an open complaint breaches its SLA.
router.get('/admin/queue', authenticate, requireRole('admin'), (req, res) => {
  escalateOverdueComplaints();
  const now = Date.now();
  const complaints = db.getCollection('complaints');
  const users = db.getCollection('users');
  const results = complaints.map(complaint => ({
    ...complaint,
    caretaker: users.find(user => user.id === complaint.caretakerId) || null,
    slaBreached: complaint.status !== 'CLOSED' && Boolean(complaint.slaDeadline) && Date.parse(complaint.slaDeadline) <= now
  }));
  res.json({ complaints: results, caretakers: users.filter(user => user.role === 'caretaker') });
});

router.post('/admin/assign', authenticate, requireRole('admin'), (req, res) => {
  const { complaintId, caretakerId } = req.body;
  const complaint = db.findById('complaints', complaintId);
  if (!complaint) return res.status(404).json({ error: 'Complaint not found' });
  if (complaint.status === 'CLOSED') return res.status(409).json({ error: 'Closed complaints cannot be reassigned' });
  const caretaker = db.findById('users', caretakerId);
  if (!caretaker || caretaker.role !== 'caretaker') return res.status(400).json({ error: 'Select a valid caretaker' });
  if (normalizeHostel(caretaker.hostelName) !== normalizeHostel(complaint.hostelName)) {
    return res.status(400).json({ error: 'Caretaker must be assigned to the complaint\'s hostel' });
  }

  complaint.caretakerId = caretaker.id;
  complaint.updatedAt = new Date().toISOString();
  db.save();
  notifyRecipient('caretaker', caretaker.id, `Complaint ${complaint.id} has been assigned to you.`, 'Complaint assigned');
  if (complaint.studentId) notifyStudents(`Your complaint ${complaint.id} has been assigned to a caretaker.`, 'Complaint assigned', [complaint.studentId]);
  res.json({ success: true, complaint });
});

// 7. Mess Feedback Routes
router.post('/mess-feedback', authenticate, requireRole('student'), (req, res) => {
  const { mealType, category, rating, comments } = req.body;
  const student = req.auth;
  if (!student || student.role !== 'student') {
    return res.status(404).json({ error: 'Student not found' });
  }

  const numericRating = Number(rating);
  if (!mealType || !category || !comments?.trim() || !Number.isInteger(numericRating) || numericRating < 1 || numericRating > 5) {
    return res.status(400).json({ error: 'Meal, category, a comment, and a rating from 1 to 5 are required' });
  }

  const messName = student.currentHostel ? `${student.currentHostel} Mess` : 'Main Mess';
  const feedback = db.insert('messFeedback', {
    mealType,
    category,
    rating: numericRating,
    comments: comments.trim(),
    anonymous: true,
    reporterId: student.id,
    hostelName: messName,
    date: new Date().toISOString().split('T')[0],
    createdAt: new Date().toISOString()
  });

  const managers = db.find('users', manager =>
    manager.role === 'mess_manager' &&
    normalizeHostel(manager.messName || `${manager.hostelName || ''} Mess`) === normalizeHostel(messName)
  );
  managers.forEach(manager => {
    notifyRecipient('mess_manager', manager.id, `New anonymous feedback has been submitted for ${mealType}.`, 'New mess feedback');
  });

  const { reporterId, ...anonymousFeedback } = feedback;
  res.json({ success: true, feedback: anonymousFeedback });
});

router.get('/mess-feedback/manager/:managerId', authenticate, requireRole('mess_manager'), (req, res) => {
  if (req.params.managerId !== req.auth.id) return res.status(403).json({ error: 'You cannot view another manager\'s feedback' });
  const manager = req.auth;
  if (!manager || manager.role !== 'mess_manager') {
    return res.status(404).json({ error: 'Mess manager not found' });
  }

  const messName = manager.messName || (manager.hostelName ? `${manager.hostelName} Mess` : null);
  if (!messName) return res.status(400).json({ error: 'Assign a mess to this manager first' });

  const feedback = db.find('messFeedback', item => normalizeHostel(item.hostelName) === normalizeHostel(messName))
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .map(({ reporterId, ...anonymousItem }) => anonymousItem);
  res.json({ messName, feedback });
});

router.get('/mess-feedback', authenticate, (req, res) => {
  const messName = req.query.hostelName ? normalizeHostel(req.query.hostelName) : null;
  const assignedMess = normalizeHostel(req.auth.messName || ((req.auth.currentHostel || req.auth.hostelName) ? `${req.auth.currentHostel || req.auth.hostelName} Mess` : ''));
  if (messName && req.auth.role !== 'admin' && assignedMess !== messName) return res.status(403).json({ error: 'You cannot view feedback for another mess' });
  const feedback = db.find('messFeedback', item => !messName || normalizeHostel(item.hostelName) === messName)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .map(({ reporterId, ...anonymousItem }) => anonymousItem);
  res.json({ feedback });
});

export default router;
