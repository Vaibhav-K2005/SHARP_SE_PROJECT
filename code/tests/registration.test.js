// tests/registration.test.js
import test from 'node:test';
import assert from 'node:assert';
import { db } from '../server/data/db.js';

test('Student and parent registration and login flow', async (t) => {
  db.reset();

  const timestamp = Date.now();
  const thaparEmail = `student.test${timestamp}@thapar.edu`;
  const invalidEmail = `student.test${timestamp}@gmail.com`;
  const studentRoll = `1024${String(timestamp).slice(-6)}`;
  const parentEmail = `parent.test${timestamp}@gmail.com`;
  const registrationData = {
    role: 'student',
    password: 'StudentPass123',
    email: thaparEmail,
    fullName: 'Test Student',
    rollNumber: studentRoll,
    academicYear: 3,
    course: 'B.Tech Computer Science',
    gender: 'Male',
    currentHostel: 'Hostel M',
    currentRoom: '203',
    cgpa: 9.15,
    parentName: 'Test Parent',
    parentEmail,
    parentPhone: '+91 94140 12345'
  };

  await t.test('Reject student registration with a non-Thapar email', async () => {
    const res = await fetch('http://localhost:3000/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...registrationData, email: invalidEmail })
    });
    assert.strictEqual(res.status, 400);
  });

  await t.test('Register student without OTP verification', async () => {
    const res = await fetch('http://localhost:3000/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(registrationData)
    });
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.strictEqual(data.success, true);
    assert.strictEqual(data.user.rollNumber, studentRoll);
    assert.strictEqual(data.user.parentName, 'Test Parent');
  });

  await t.test('Register parent using the student roll number', async () => {
    const res = await fetch('http://localhost:3000/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        role: 'parent',
        password: 'ParentPass123',
        studentRollNumber: studentRoll,
        fullName: 'Test Parent',
        email: parentEmail,
        phone: '+91 94140 12345'
      })
    });
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.strictEqual(data.success, true);
    assert.strictEqual(data.user.studentRollNumber, studentRoll);
  });

  await t.test('Student logs in using roll number and password', async () => {
    const res = await fetch('http://localhost:3000/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'student', identifier: studentRoll, password: 'StudentPass123' })
    });
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.strictEqual(data.user.rollNumber, studentRoll);
  });

  await t.test('Parent logs in using email and password', async () => {
    const res = await fetch('http://localhost:3000/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'parent', identifier: parentEmail, password: 'ParentPass123' })
    });
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.strictEqual(data.user.studentRollNumber, studentRoll);
  });
});
