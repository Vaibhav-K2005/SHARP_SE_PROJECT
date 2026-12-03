import jwt from 'jsonwebtoken';
import { db } from '../data/db.js';

const SESSION_COOKIE = 'sharp_session';
const isProduction = process.env.NODE_ENV === 'production';

function secret() {
  const value = process.env.SESSION_SECRET;
  if (value) return value;
  if (isProduction) throw new Error('SESSION_SECRET must be configured in production');
  return 'local-development-only-secret-change-me';
}

export function issueSession(res, user) {
  const token = jwt.sign({ sub: user.id, role: user.role }, secret(), { expiresIn: '8h' });
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'lax',
    maxAge: 8 * 60 * 60 * 1000,
    path: '/'
  });
}

export function clearSession(res) {
  res.clearCookie(SESSION_COOKIE, { httpOnly: true, secure: isProduction, sameSite: 'lax', path: '/' });
}

export function sanitizeUser(user) {
  if (!user) return null;
  const { passwordHash, passwordResetToken, passwordResetExpiresAt, ...safeUser } = user;
  return safeUser;
}

export function authenticate(req, res, next) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) return res.status(401).json({ error: 'Sign in is required' });
  try {
    const payload = jwt.verify(token, secret());
    const user = db.findById('users', payload.sub);
    if (!user || user.role !== payload.role) return res.status(401).json({ error: 'Your session is no longer valid' });
    req.auth = user;
    next();
  } catch {
    return res.status(401).json({ error: 'Your session has expired. Please sign in again.' });
  }
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.auth) return res.status(401).json({ error: 'Sign in is required' });
    if (!roles.includes(req.auth.role)) return res.status(403).json({ error: 'You do not have permission to perform this action' });
    next();
  };
}
