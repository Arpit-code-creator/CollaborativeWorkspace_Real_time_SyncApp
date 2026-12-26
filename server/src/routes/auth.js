import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { User } from '../models/User.js';
import { Workspace } from '../models/Workspace.js';
import { Activity } from '../models/Activity.js';
import { requireAuth, signToken } from '../middleware/auth.js';
import { pickColor, randomGuestProfile } from '../utils/colors.js';
import { DEMO_SHARE_CODE, ensureDemoWorkspace } from '../utils/seed.js';

const router = Router();

const authLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Please wait a moment.' }
});

let guestCounter = 1;

router.post('/register', authLimiter, async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    if (name.length < 2) {
      return res.status(400).json({ error: 'Name must be at least 2 characters.' });
    }
    if (!email.includes('@') || email.length < 5) {
      return res.status(400).json({ error: 'Please provide a valid email address.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }

    const exists = await User.findOne({ email });
    if (exists) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const totalUsers = await User.countDocuments();
    const user = await User.create({
      name: name.slice(0, 60),
      email,
      passwordHash,
      avatarColor: pickColor(totalUsers),
      isGuest: false
    });

    // Also add new users to the public demo workspace so they immediately see live collaboration
    const demo = await ensureDemoWorkspace();
    const alreadyMember = demo.members.some((m) => String(m.userId) === String(user._id));
    if (!alreadyMember) {
      demo.members.push({ userId: user._id, role: demo.defaultShareRole || 'editor' });
      await demo.save();
    }

    const token = signToken(user);
    res.status(201).json({ token, user: user.toSafeJSON() });
  } catch (err) {
    next(err);
  }
});

router.post('/login', authLimiter, async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    const user = await User.findOne({ email }).select('+passwordHash');
    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const token = signToken(user);
    res.json({ token, user: user.toSafeJSON() });
  } catch (err) {
    next(err);
  }
});

// One-click Guest / Interview Demo session.
// Creates a distinct collaborator identity per browser tab so two tabs opened side by side
// immediately show two live cursors inside the shared workspace.
router.post('/guest', authLimiter, async (req, res, next) => {
  try {
    const requestedName = String(req.body.name || '').trim();
    const requestedRole = req.body.role === 'viewer' ? 'viewer' : null;
    const shareCode = String(req.body.shareCode || DEMO_SHARE_CODE).trim().toUpperCase();

    const seed = guestCounter++;
    const profile = randomGuestProfile(seed + Math.floor(Math.random() * 100));
    const finalName = requestedName.length >= 2 ? requestedName.slice(0, 60) : profile.name;
    const slug = crypto.randomBytes(4).toString('hex');
    const passwordHash = await bcrypt.hash(crypto.randomBytes(16).toString('hex'), 6);

    const user = await User.create({
      name: finalName,
      email: `guest_${slug}@syncspace.local`,
      passwordHash,
      avatarColor: profile.avatarColor,
      isGuest: true
    });

    // Attach to requested workspace (or default live demo workspace)
    let targetWs =
      (await Workspace.findOne({ shareCode })) || (await ensureDemoWorkspace());

    const assignedRole =
      requestedRole && targetWs.isPublicDemo
        ? requestedRole
        : targetWs.defaultShareRole || 'editor';

    const already = targetWs.members.some((m) => String(m.userId) === String(user._id));
    if (!already) {
      targetWs.members.push({ userId: user._id, role: assignedRole });
      await targetWs.save();
    }

    await Activity.create({
      workspaceId: targetWs._id,
      userId: user._id,
      userName: user.name,
      userColor: user.avatarColor,
      action: 'member.joined',
      target: targetWs.name,
      details: `Joined as ${assignedRole} (live guest session)`,
      severity: 'info'
    });

    const token = signToken(user);
    res.status(201).json({
      token,
      user: user.toSafeJSON(),
      workspaceId: String(targetWs._id),
      shareCode: targetWs.shareCode,
      role: assignedRole
    });
  } catch (err) {
    next(err);
  }
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user.toSafeJSON() });
});

export default router;
