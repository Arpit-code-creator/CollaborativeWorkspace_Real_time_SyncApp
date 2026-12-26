import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { User } from '../models/User.js';

export function signToken(user) {
  return jwt.sign(
    {
      sub: String(user._id),
      name: user.name,
      email: user.email,
      isGuest: Boolean(user.isGuest)
    },
    env.jwtSecret,
    { expiresIn: '7d' }
  );
}

export async function verifyTokenString(token) {
  if (!token) return null;
  const payload = jwt.verify(token, env.jwtSecret);
  const user = await User.findById(payload.sub);
  return user || null;
}

export async function requireAuth(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null;
    if (!token) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    const user = await verifyTokenString(token);
    if (!user) {
      return res.status(401).json({ error: 'Session expired or user not found.' });
    }
    req.user = user;
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired authentication token.' });
  }
}
