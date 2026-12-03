// server/routes/leaves.js
import express from 'express';
import { randomUUID } from 'node:crypto';
import QRCode from 'qrcode';
import { db } from '../data/db.js';
import { authenticate, requireRole } from '../middleware/auth.js';

const router = express.Router();

function normalizeHostel(name = '') {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

function hostelKey(name = '') {
  return normalizeHostel(name).replace(/\s*\([^)]*\)\s*/g, '').trim();
}

function sameHostel(first, second) {
  return Boolean(first && second) && (normalizeHostel(first) === normalizeHostel(second) || hostelKey(first) === hostelKey(second));
}

function parseDisplayDate(value) {
  const raw = String(value || '').trim();
  let day; let month; let year;
  const displayMatch = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(raw);
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (displayMatch) [, day, month, year] = displayMatch;
  else if (isoMatch) [, year, month, day] = isoMatch;
  else return null;

  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  if (date.getUTCFullYear() !== Number(year) || date.getUTCMonth() !== Number(month) - 1 || date.getUTCDate() !== Number(day)) return null;
  return {
    timestamp: date.getTime(),
    display: `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`
  };
}

// 1. Submit Home Leave Request
router.post('/home-leave', authenticate, requireRole('student'), (req, res) => {
  const { fromDate, toDate, reason } = req.body;
  const student = req.auth;
  if (!student) return res.status(404).json({ error: 'Student not found' });

  const parsedFromDate = parseDisplayDate(fromDate);
  const parsedToDate = parseDisplayDate(toDate);
  if (!parsedFromDate || !parsedToDate) {
    return res.status(400).json({ error: 'Use dates in DD/MM/YYYY format.' });
  }
  if (parsedToDate.timestamp < parsedFromDate.timestamp) {
    return res.status(400).json({ error: 'Return date cannot be before departure date.' });
  }

  const newRequest = db.insert('leaveRequests', {
    type: 'HOME_LEAVE',
    studentId: student.id,
    studentName: student.fullName,
    studentRollNumber: student.rollNumber,
    hostelName: student.currentHostel,
    roomNumber: student.currentRoom,
    fromDate: parsedFromDate.display,
    toDate: parsedToDate.display,
    reason,
    parentApproval: 'PENDING',
    caretakerApproval: 'PENDING',
    status: 'PENDING',
    createdAt: new Date().toISOString(),
    passId: null
  });

  // Notify parent
  const parent = db.findOne('users', u => u.role === 'parent' && u.studentRollNumber === student.rollNumber);
  if (parent) {
    db.insert('notifications', {
      recipientRole: 'parent',
      recipientId: parent.id,
      title: 'New Home Leave Request',
      message: `${student.fullName} (${student.rollNumber}) submitted a Home Leave request for ${parsedFromDate.display} to ${parsedToDate.display}. Reason: ${reason}`,
      timestamp: new Date().toISOString(),
      read: false
    });
  }

  res.json({ success: true, request: newRequest });
});

// 2. Submit Local Entry / Late Return Request
router.post('/local-entry', authenticate, requireRole('student'), (req, res) => {
  const { date, startTime, endTime, reason } = req.body;
  const student = req.auth;
  if (!student) return res.status(404).json({ error: 'Student not found' });
  const parsedDate = parseDisplayDate(date);
  if (!parsedDate) return res.status(400).json({ error: 'Use the date format DD/MM/YYYY.' });

  const newRequest = db.insert('localEntryRequests', {
    type: 'LOCAL_ENTRY',
    studentId: student.id,
    studentName: student.fullName,
    studentRollNumber: student.rollNumber,
    hostelName: student.currentHostel,
    roomNumber: student.currentRoom,
    date: parsedDate.display,
    startTime,
    endTime,
    reason,
    parentApproval: 'PENDING',
    caretakerApproval: 'PENDING',
    status: 'PENDING',
    createdAt: new Date().toISOString(),
    passId: null
  });

  // Notify parent
  const parent = db.findOne('users', u => u.role === 'parent' && u.studentRollNumber === student.rollNumber);
  if (parent) {
    db.insert('notifications', {
      recipientRole: 'parent',
      recipientId: parent.id,
      title: 'Local Entry / Late Return Approval Required',
      message: `${student.fullName} has requested to return at ${endTime} on ${parsedDate.display}. Please review.`,
      timestamp: new Date().toISOString(),
      read: false
    });
  }

  res.json({ success: true, request: newRequest });
});

// 3. Parent Review Home Leave Request
router.post('/home-leave/parent-action', authenticate, requireRole('parent'), (req, res) => {
  const { requestId, action } = req.body;
  const parentName = req.auth.fullName;
  const request = db.findById('leaveRequests', requestId);
  if (!request || request.studentRollNumber !== req.auth.studentRollNumber) return res.status(404).json({ error: 'Request not found' });
  if (!['APPROVE', 'REJECT'].includes(action)) return res.status(400).json({ error: 'Choose APPROVE or REJECT' });
  if (request.status !== 'PENDING' || request.parentApproval !== 'PENDING') return res.status(409).json({ error: 'This leave request has already been processed' });

  if (action === 'APPROVE') {
    request.parentApproval = 'APPROVED';
    request.parentApprover = parentName || 'Verified Guardian';
    request.status = 'PENDING_CARETAKER';
    const caretaker = db.findOne('users', user =>
      user.role === 'caretaker' && user.hostelName?.toLowerCase() === request.hostelName?.toLowerCase()
    );
    if (caretaker) db.insert('notifications', {
      recipientRole: 'caretaker', recipientId: caretaker.id, title: 'Home leave approval required',
      message: `${request.studentName} has a parent-approved home leave request to review.`, timestamp: new Date().toISOString(), read: false
    });
  } else {
    request.parentApproval = 'REJECTED';
    request.status = 'REJECTED';
  }

  db.save();
  res.json({ success: true, request });
});

// Admin / Warden review of a parent-approved home leave request.
router.post('/home-leave/admin-action', authenticate, requireRole('admin'), (req, res) => {
  const { requestId, action } = req.body;
  const adminName = req.auth.fullName;
  const request = db.findById('leaveRequests', requestId);
  if (!request) return res.status(404).json({ error: 'Request not found' });
  if (request.parentApproval !== 'APPROVED' || request.status !== 'PENDING_ADMIN') return res.status(409).json({ error: 'This leave request is not awaiting admin approval' });
  if (!['APPROVE', 'REJECT'].includes(action)) return res.status(400).json({ error: 'Choose APPROVE or REJECT' });
  if (action === 'REJECT') {
    request.adminApproval = 'REJECTED'; request.status = 'REJECTED'; db.save();
    return res.json({ success: true, request });
  }
  request.adminApproval = 'APPROVED'; request.adminApprover = adminName || 'Hostel Administrator'; request.status = 'APPROVED';
  const passId = `PASS-HOME-${Date.now().toString().slice(-4)}`;
  const pass = db.insert('passes', { id: passId, passType: 'HOME_LEAVE', studentId: request.studentId, studentName: request.studentName, studentRollNumber: request.studentRollNumber, hostel: request.hostelName, roomNumber: request.roomNumber, date: `${request.fromDate} to ${request.toDate}`, startTime: 'Departure', endTime: 'Return', purpose: `Home Leave: ${request.reason}`, parentApproval: `Approved by Parent (${request.parentApprover || 'Parent'})`, adminApproval: `Approved by Admin (${request.adminApprover})`, status: 'ACTIVE', qrToken: randomUUID(), issuedAt: new Date().toISOString() });
  request.passId = pass.id; db.save();
  res.json({ success: true, request, pass });
});

// Caretaker completes the second approval for home leave.
router.post('/home-leave/caretaker-action', authenticate, requireRole('caretaker'), (req, res) => {
  const { requestId, action } = req.body;
  const caretakerName = req.auth.fullName;
  const request = db.findById('leaveRequests', requestId);
  if (!request || request.hostelName?.toLowerCase() !== req.auth.hostelName?.toLowerCase()) return res.status(404).json({ error: 'Request not found' });
  if (!['APPROVE', 'REJECT'].includes(action)) return res.status(400).json({ error: 'Choose APPROVE or REJECT' });
  if (request.status !== 'PENDING_CARETAKER' || request.caretakerApproval !== 'PENDING') return res.status(409).json({ error: 'This home leave request has already been processed or is not awaiting caretaker approval' });

  request.caretakerApproval = action === 'APPROVE' ? 'APPROVED' : 'REJECTED';
  request.caretakerApprover = caretakerName || 'Hostel Caretaker';
  if (action === 'REJECT') {
    request.status = 'REJECTED';
    db.save();
    return res.json({ success: true, request });
  }

  request.status = 'APPROVED';
  const pass = db.insert('passes', {
    id: `PASS-HOME-${Date.now().toString().slice(-4)}`,
    passType: 'HOME_LEAVE', studentId: request.studentId, studentName: request.studentName,
    studentRollNumber: request.studentRollNumber, hostel: request.hostelName, roomNumber: request.roomNumber,
    date: `${request.fromDate} to ${request.toDate}`, startTime: 'Departure', endTime: 'Return',
    purpose: `Home Leave: ${request.reason}`,
    parentApproval: `Approved by Parent (${request.parentApprover || 'Parent'})`,
    caretakerApproval: `Approved by Caretaker (${request.caretakerApprover})`,
    status: 'ACTIVE', qrToken: randomUUID(), issuedAt: new Date().toISOString()
  });
  request.passId = pass.id;
  db.save();
  res.json({ success: true, request, pass });
});

router.get('/admin/home-leaves', authenticate, requireRole('admin'), (req, res) => {
  res.json({ requests: db.find('leaveRequests', request => request.status === 'PENDING_ADMIN') });
});

// 4. Parent Review Local Entry Request (First part of dual approval)
router.post('/local-entry/parent-action', authenticate, requireRole('parent'), (req, res) => {
  const { requestId, action } = req.body;
  const parentName = req.auth.fullName;
  const request = db.findById('localEntryRequests', requestId);
  if (!request || request.studentRollNumber !== req.auth.studentRollNumber) return res.status(404).json({ error: 'Request not found' });
  if (!['APPROVE', 'REJECT'].includes(action)) return res.status(400).json({ error: 'Choose APPROVE or REJECT' });
  if (request.status === 'REJECTED' || request.status === 'APPROVED' || request.parentApproval !== 'PENDING') return res.status(409).json({ error: 'This parent approval has already been processed' });

  if (action === 'APPROVE') {
    request.parentApproval = 'APPROVED';
    // If caretaker already approved, generate pass!
    if (request.caretakerApproval === 'APPROVED') {
      request.status = 'APPROVED';
      const pass = generateLocalEntryPass(request, parentName, request.caretakerApprover);
      request.passId = pass.id;
    }
  } else {
    request.parentApproval = 'REJECTED';
    request.status = 'REJECTED'; // Either rejects = rejected (Section 10)
  }

  db.save();
  res.json({ success: true, request });
});

// 5. Caretaker Review Local Entry Request (Second part of dual approval)
router.post('/local-entry/caretaker-action', authenticate, requireRole('caretaker'), (req, res) => {
  const { requestId, action } = req.body;
  const caretakerName = req.auth.fullName;
  const request = db.findById('localEntryRequests', requestId);
  if (!request || request.hostelName?.toLowerCase() !== req.auth.hostelName?.toLowerCase()) return res.status(404).json({ error: 'Request not found' });
  if (!['APPROVE', 'REJECT'].includes(action)) return res.status(400).json({ error: 'Choose APPROVE or REJECT' });
  if (request.status === 'REJECTED' || request.status === 'APPROVED' || request.caretakerApproval !== 'PENDING') return res.status(409).json({ error: 'This caretaker approval has already been processed' });

  if (action === 'APPROVE') {
    request.caretakerApproval = 'APPROVED';
    request.caretakerApprover = caretakerName || 'Hostel Caretaker';
    // If parent already approved, generate pass!
    if (request.parentApproval === 'APPROVED') {
      request.status = 'APPROVED';
      const pass = generateLocalEntryPass(request, 'Linked Guardian', request.caretakerApprover);
      request.passId = pass.id;
    }
  } else {
    request.caretakerApproval = 'REJECTED';
    request.status = 'REJECTED'; // Either rejects = rejected (Section 10)
  }

  db.save();
  res.json({ success: true, request });
});

// Helper: Generate local entry digital pass
function generateLocalEntryPass(request, parentName, caretakerName) {
  const passId = `PASS-LOCAL-${Date.now().toString().slice(-4)}`;
  return db.insert('passes', {
    id: passId,
    passType: 'LOCAL_ENTRY',
    studentId: request.studentId,
    studentName: request.studentName,
    studentRollNumber: request.studentRollNumber,
    hostel: request.hostelName,
    roomNumber: request.roomNumber,
    date: request.date,
    startTime: request.startTime,
    endTime: request.endTime,
    purpose: request.reason,
    parentApproval: `Approved by Parent (${parentName || 'Parent'})`,
    caretakerApproval: `Approved by Caretaker (${caretakerName || 'Hostel Caretaker'})`,
    status: 'ACTIVE',
    qrToken: randomUUID(),
    issuedAt: new Date().toISOString()
  });
}

// Render a scannable QR code for an issued pass. The QR payload is the pass's unique random token.
router.post('/passes/verify', authenticate, requireRole('admin', 'caretaker'), (req, res) => {
  const token = req.body.qrToken?.trim();
  if (!token) return res.status(400).json({ error: 'QR token is required' });
  const pass = db.findOne('passes', item => item.qrToken === token);
  if (!pass || pass.status !== 'ACTIVE') return res.status(404).json({ valid: false, error: 'Invalid or inactive pass' });
  if (req.auth.role === 'caretaker' && !sameHostel(pass.hostel, req.auth.hostelName)) return res.status(403).json({ valid: false, error: 'This pass is not for your hostel' });
  res.json({ valid: true, pass: { id: pass.id, passType: pass.passType, studentName: pass.studentName, studentRollNumber: pass.studentRollNumber, hostel: pass.hostel, roomNumber: pass.roomNumber, date: pass.date, startTime: pass.startTime, endTime: pass.endTime, purpose: pass.purpose, status: pass.status } });
});

router.get('/passes/:passId/qr', authenticate, async (req, res, next) => {
  try {
    const pass = db.findById('passes', req.params.passId);
    const permitted = pass && (req.auth.role === 'admin' || (req.auth.role === 'student' && pass.studentId === req.auth.id) || (req.auth.role === 'parent' && pass.studentRollNumber === req.auth.studentRollNumber));
    if (!permitted || !pass.qrToken) return res.status(404).json({ error: 'Pass not found' });
    const svg = await QRCode.toString(pass.qrToken, { type: 'svg', errorCorrectionLevel: 'M', margin: 1, width: 220 });
    res.type('image/svg+xml').send(svg);
  } catch (error) { next(error); }
});

// 6. Get Requests for Student
router.get('/student/:studentId', authenticate, (req, res) => {
  const studentId = req.params.studentId;
  if (req.auth.role !== 'admin' && (req.auth.role !== 'student' || req.auth.id !== studentId)) return res.status(403).json({ error: 'You cannot view these requests' });
  const leaves = db.find('leaveRequests', l => l.studentId === studentId);
  const entries = db.find('localEntryRequests', e => e.studentId === studentId);
  const passes = db.find('passes', p => p.studentId === studentId);

  res.json({
    homeLeaves: leaves,
    localEntries: entries,
    passes
  });
});

// 7. Get Requests for Parent (by student roll number)
router.get('/parent/:rollNumber', authenticate, requireRole('parent'), (req, res) => {
  const rollNumber = req.params.rollNumber;
  if (rollNumber !== req.auth.studentRollNumber) return res.status(403).json({ error: 'You cannot view these requests' });
  const leaves = db.find('leaveRequests', l => l.studentRollNumber === rollNumber);
  const entries = db.find('localEntryRequests', e => e.studentRollNumber === rollNumber);
  const passes = db.find('passes', p => p.studentRollNumber === rollNumber);

  res.json({
    homeLeaves: leaves,
    localEntries: entries,
    passes
  });
});

// 8. Get Requests for Caretaker (by hostel)
router.get('/caretaker/:hostelName', authenticate, requireRole('caretaker'), (req, res) => {
  const hostelName = req.params.hostelName;
  if (!sameHostel(hostelName, req.auth.hostelName)) return res.status(403).json({ error: 'You cannot view another hostel\'s requests' });
  const entries = db.find('localEntryRequests', e => sameHostel(e.hostelName, hostelName));
  const homeLeaves = db.find('leaveRequests', e => sameHostel(e.hostelName, hostelName));
  res.json({ localEntries: entries, homeLeaves });
});

export default router;
