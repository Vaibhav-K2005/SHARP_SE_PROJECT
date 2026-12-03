import express from 'express';
import bcrypt from 'bcryptjs';
import { db } from '../data/db.js';
import { authenticate, requireRole, clearSession, issueSession, sanitizeUser } from '../middleware/auth.js';
import { parseRollNumber } from '../utils/rollParser.js';
import { notifyStudents } from '../utils/notifications.js';

const router = express.Router();

// Public registration metadata. Student hostel choices are filtered again by the API on submission.
function isOfficialEmail(email) {
  if (!email || !email.includes('@')) return false;
  const domain = email.split('@')[1].trim().toLowerCase();
  return domain === 'thapar.edu' || domain.endsWith('.thapar.edu') || domain === 'thapar.ac.in';
}

router.get('/hostels', (req, res) => {
  const hostels = db.getCollection('hostels')
    .filter(hostel => hostel.status !== 'INACTIVE')
    .map(({ id, name, alias, gender, eligibleYears }) => ({ id, name, alias, gender, eligibleYears }));
  res.json({ hostels });
});

// Lookup student by Roll Number (for Parent Registration & Live Confirmation)
router.get('/lookup-student/:rollNumber', (req, res) => {
  const rollNumber = req.params.rollNumber?.trim();
  if (!rollNumber) {
    return res.status(400).json({ error: 'Roll number is required' });
  }

  const student = db.findOne('users', u => 
    u.role === 'student' && u.rollNumber?.toLowerCase() === rollNumber.toLowerCase()
  );

  if (!student) {
    return res.json({ 
      found: false, 
      message: `No student registered with Roll Number "${rollNumber}". Ensure the student registers first.` 
    });
  }

  const rollInfo = parseRollNumber(student.rollNumber);

  res.json({
    found: true,
    student: {
      id: student.id,
      fullName: student.fullName,
      rollNumber: student.rollNumber,
      email: student.email,
      academicYear: student.academicYear,
      admissionYear: rollInfo.admissionYear,
      course: student.course,
      gender: student.gender,
      currentHostel: student.currentHostel,
      currentRoom: student.currentRoom,
      parentEmail: student.parentEmail || '',
      parentName: student.parentName || ''
    }
  });
});

// 4. Register user
router.post('/register', async (req, res) => {
  const {
    role,
    email,
    fullName,
    rollNumber,
    academicYear,
    course,
    gender,
    currentHostel,
    currentRoom,
    cgpa,
    parentName,
    parentEmail,
    parentPhone,
    phone,
    address,
    studentRollNumber, // for parent
    password
  } = req.body;

  if (!role || !email || !fullName || !password) {
    return res.status(400).json({ error: 'Role, Full Name, Email, and Password are required' });
  }
  if (typeof password !== 'string' || password.length < 8) {
    return res.status(400).json({ error: 'Password must contain at least 8 characters' });
  }
  if (!['student', 'parent', 'caretaker', 'mess_manager', 'laundry_staff'].includes(role)) {
    return res.status(403).json({ error: 'This role cannot be registered through the public form' });
  }
  const passwordHash = await bcrypt.hash(password, 12);

  const cleanEmail = email.trim().toLowerCase();

  const existingUser = db.findOne('users', u => u.email.toLowerCase() === cleanEmail);
  if (existingUser) {
    return res.status(400).json({ error: 'An account with this email address already exists' });
  }

  if (role === 'student') {
    if (!isOfficialEmail(cleanEmail)) {
      return res.status(400).json({ error: 'Students must use a Thapar email address ending with @thapar.edu' });
    }

    if (!rollNumber || !gender || !currentHostel) {
      return res.status(400).json({ error: 'Please provide all required profile fields (Roll Number, Gender, Current Hostel)' });
    }

    const selectedHostel = db.findOne('hostels', hostel => hostel.name === currentHostel || hostel.alias === currentHostel);
    if (selectedHostel && selectedHostel.gender && selectedHostel.gender.toLowerCase() !== gender.toLowerCase()) {
      return res.status(400).json({ error: 'The selected hostel is not available for the chosen gender.' });
    }

    const cleanRoll = rollNumber.trim().toUpperCase();
    const rollInfo = parseRollNumber(cleanRoll);
    const resolvedAcademicYear = academicYear ? Number(academicYear) : rollInfo.academicYear;
    if (selectedHostel?.eligibleYears?.length && !selectedHostel.eligibleYears.map(Number).includes(resolvedAcademicYear)) {
      return res.status(400).json({ error: `The selected hostel is not available for Year ${resolvedAcademicYear}.` });
    }

    // Check if roll number already exists
    const existingRoll = db.findOne('users', u => u.role === 'student' && u.rollNumber?.toUpperCase() === cleanRoll);
    if (existingRoll) {
      return res.status(400).json({ error: `A student with roll number ${cleanRoll} is already registered` });
    }

    const parsedCgpa = (cgpa !== undefined && cgpa !== '' && !isNaN(Number(cgpa))) ? Number(cgpa) : 8.0;

    const newUser = db.insert('users', {
      role: 'student',
      fullName: fullName.trim(),
      passwordHash,
      rollNumber: cleanRoll,
      email: cleanEmail,
      academicYear: resolvedAcademicYear,
      admissionYear: rollInfo.admissionYear,
      course: course?.trim() || 'B.Tech Computer Engineering',
      gender,
      cgpa: Math.round(parsedCgpa * 100) / 100,
      cgpaVerified: true,
      currentHostel,
      currentRoom: currentRoom?.trim() || '101',
      currentRoommates: [],
      parentName: parentName?.trim() || '',
      parentEmail: parentEmail ? parentEmail.trim().toLowerCase() : '',
      parentPhone: parentPhone?.trim() || '',
      phone: phone?.trim() || '',
      address: address?.trim() || '',
      verified: true,
      clusterId: null,
      allocationStatus: resolvedAcademicYear === 1 ? 'FIRST_YEAR_ASSIGNED' : 'PRE_ALLOCATION'
    });

    const pendingRoommateRequests = db.find('roommateInvitations', invitation =>
      invitation.toRollNumber === cleanRoll && invitation.status === 'PENDING'
    );
    if (pendingRoommateRequests.length > 0) {
      notifyStudents(
        `You have ${pendingRoommateRequests.length} pending roommate request${pendingRoommateRequests.length === 1 ? '' : 's'}. Open Room Allocation to approve or decline.`,
        'Roommate request received',
        [newUser.id]
      );
    }

    issueSession(res, newUser);
    return res.json({ 
      success: true, 
      user: sanitizeUser(newUser),
      pendingRoommateRequests: pendingRoommateRequests.length,
      message: pendingRoommateRequests.length > 0
        ? 'Student account created. You have a pending roommate request in Room Allocation.'
        : 'Student account created and profile completed successfully!'
    });
  }

  if (role === 'parent') {
    if (!studentRollNumber) {
      return res.status(400).json({ error: 'Student Roll Number is required for parent registration' });
    }

    const cleanStudentRoll = studentRollNumber.trim().toUpperCase();
    const student = db.findOne('users', u => u.role === 'student' && u.rollNumber?.toUpperCase() === cleanStudentRoll);
    if (!student) {
      return res.status(404).json({ 
        error: `Student with roll number "${cleanStudentRoll}" was not found. Please ensure the student creates their account first.` 
      });
    }

    const newParent = db.insert('users', {
      role: 'parent',
      fullName: fullName.trim(),
      passwordHash,
      email: cleanEmail,
      phone: parentPhone || phone || '',
      studentRollNumber: student.rollNumber,
      studentName: student.fullName,
      verified: true
    });

    // Update parent info in student record if empty
    if (!student.parentEmail) {
      student.parentEmail = cleanEmail;
      student.parentName = fullName.trim();
      db.save();
    }

    issueSession(res, newParent);
    return res.json({ 
      success: true, 
      user: sanitizeUser(newParent),
      linkedStudent: sanitizeUser(student),
      message: `Parent registered and linked to ${student.fullName} (${student.rollNumber})!`
    });
  }

  if (role === 'caretaker') {
    const hostelName = req.body.hostelName;
    if (!hostelName) {
      return res.status(400).json({ error: 'Please select an assigned hostel for the caretaker' });
    }

    const hostel = db.findOne('hostels', h => h.name === hostelName || h.id === req.body.hostelId);
    const newCaretaker = db.insert('users', {
      role: 'caretaker',
      fullName: fullName.trim(),
      passwordHash,
      email: cleanEmail,
      phone: phone?.trim() || '',
      verified: true,
      hostelId: hostel ? hostel.id : (req.body.hostelId || null),
      hostelName: hostel ? hostel.name : hostelName
    });

    if (hostel) {
      hostel.caretakerId = newCaretaker.id;
      db.save();
    }

    issueSession(res, newCaretaker);
    return res.json({ 
      success: true, 
      user: sanitizeUser(newCaretaker),
      message: `Caretaker ${newCaretaker.fullName} registered for ${hostel ? hostel.name : hostelName}!`
    });
  }

  if (role === 'mess_manager') {
    const requestedMessName = req.body.messName?.trim();
    if (!requestedMessName) {
      return res.status(400).json({ error: 'Please select the mess assigned to this manager' });
    }

    const hostelName = requestedMessName.replace(/\s+Mess$/i, '').trim();
    const hostel = db.findOne('hostels', item => item.name.toLowerCase() === hostelName.toLowerCase());
    if (!hostel) {
      return res.status(400).json({ error: 'Select a valid hostel mess' });
    }

    const newMessManager = db.insert('users', {
      role: 'mess_manager',
      fullName: fullName.trim(),
      passwordHash,
      email: cleanEmail,
      phone: phone?.trim() || '',
      verified: true,
      hostelId: hostel.id,
      hostelName: hostel.name,
      messName: `${hostel.name} Mess`
    });

    issueSession(res, newMessManager);
    return res.json({
      success: true,
      user: sanitizeUser(newMessManager),
      message: `Mess Manager ${newMessManager.fullName} registered for ${newMessManager.messName}!`
    });
  }

  // Admin / other
  const newUser = db.insert('users', {
    role,
    fullName: fullName.trim(),
    passwordHash,
    email: cleanEmail,
    phone: phone || '',
    verified: true,
    hostelId: req.body.hostelId || null,
    hostelName: req.body.hostelName || null
  });

  issueSession(res, newUser);
  res.json({ success: true, user: sanitizeUser(newUser) });
});

// 5. Link an existing signed-in parent to a student account.
router.post('/link-student', authenticate, requireRole('parent'), (req, res) => {
  const cleanRoll = req.body.studentRollNumber?.trim().toUpperCase();
  if (!cleanRoll) return res.status(400).json({ error: 'Student roll number is required' });

  const student = db.findOne('users', user => user.role === 'student' && user.rollNumber?.toUpperCase() === cleanRoll);
  if (!student) return res.status(404).json({ error: `Student with roll number ${cleanRoll} was not found` });

  const parent = req.auth;
  parent.studentRollNumber = student.rollNumber;
  parent.studentName = student.fullName;
  if (!student.parentEmail) {
    student.parentEmail = parent.email;
    student.parentName = parent.fullName;
  }
  db.save();
  res.json({ success: true, user: sanitizeUser(parent), linkedStudent: sanitizeUser(student) });
});

// 6. Update the signed-in student's editable contact fields.
router.patch('/profile', authenticate, requireRole('student'), (req, res) => {
  const { phone, address } = req.body;
  if (phone !== undefined && (typeof phone !== 'string' || phone.length > 30)) {
    return res.status(400).json({ error: 'Phone number must be a text value up to 30 characters' });
  }
  if (address !== undefined && (typeof address !== 'string' || address.length > 500)) {
    return res.status(400).json({ error: 'Address must be a text value up to 500 characters' });
  }
  const user = db.update('users', req.auth.id, {
    ...(phone !== undefined ? { phone: phone.trim() } : {}),
    ...(address !== undefined ? { address: address.trim() } : {})
  });
  res.json({ success: true, user: sanitizeUser(user) });
});

// 7. Login
router.post('/login', async (req, res) => {
  const { identifier, email, role, password } = req.body;
  const loginIdentifier = String(identifier ?? email ?? '').trim();
  if (!loginIdentifier || !password) {
    return res.status(400).json({ error: `${role === 'student' ? 'Roll number' : 'Email address'} and password are required` });
  }

  const normalizedIdentifier = loginIdentifier.toLowerCase();
  const user = db.findOne('users', u => {
    const matchesIdentifier = role === 'student'
      ? u.rollNumber?.toLowerCase() === normalizedIdentifier
      : u.email?.toLowerCase() === normalizedIdentifier;
    return matchesIdentifier && (!role || u.role === role);
  });

  if (!user || !user.passwordHash || !(await bcrypt.compare(password, user.passwordHash))) {
    return res.status(401).json({ error: `Invalid ${role === 'student' ? 'roll number' : 'email'}, role, or password` });
  }

  issueSession(res, user);

  // For parent, also fetch linked student info
  let linkedStudent = null;
  if (user.role === 'parent' && user.studentRollNumber) {
    linkedStudent = db.findOne('users', u => u.rollNumber === user.studentRollNumber);
  }

  res.json({
    success: true,
    user: sanitizeUser(user),
    linkedStudent: sanitizeUser(linkedStudent)
  });
});

router.post('/logout', (req, res) => {
  clearSession(res);
  res.json({ success: true });
});

router.get('/me', authenticate, (req, res) => {
  res.json({ user: sanitizeUser(req.auth) });
});

router.get('/linked-student', authenticate, (req, res) => {
  if (req.auth.role !== 'parent') return res.status(403).json({ error: 'Only parents can view a linked student' });
  const student = db.findOne('users', user => user.role === 'student' && user.rollNumber === req.auth.studentRollNumber);
  if (!student) return res.status(404).json({ error: 'Linked student not found' });
  res.json({ student: sanitizeUser(student) });
});

// Development-only account switcher. It is unavailable in a production deployment.
router.post('/demo-login', (req, res) => {
  if (process.env.NODE_ENV === 'production') return res.status(404).end();
  const user = db.findById('users', req.body.userId);
  if (!user) return res.status(404).json({ error: 'Demo account not found' });
  issueSession(res, user);
  res.json({ user: sanitizeUser(user) });
});

// 6. Get all users grouped by role for the Demo Switcher
router.get('/demo-users', (req, res) => {
  if (process.env.NODE_ENV === 'production') return res.status(404).end();
  const users = db.getCollection('users');
  res.json({
    students: users.filter(u => u.role === 'student').map(sanitizeUser),
    parents: users.filter(u => u.role === 'parent').map(sanitizeUser),
    caretakers: users.filter(u => u.role === 'caretaker').map(sanitizeUser),
    messManagers: users.filter(u => u.role === 'mess_manager').map(sanitizeUser),
    laundryStaff: users.filter(u => u.role === 'laundry_staff').map(sanitizeUser),
    admins: users.filter(u => u.role === 'admin').map(sanitizeUser)
  });
});

export default router;
