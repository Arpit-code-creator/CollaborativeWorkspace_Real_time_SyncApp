import { Router } from 'express';
import { Workspace } from '../models/Workspace.js';
import { DocumentModel } from '../models/Document.js';
import { BoardState } from '../models/BoardState.js';
import { Activity } from '../models/Activity.js';
import { requireAuth } from '../middleware/auth.js';
import { canManage, canView, getMemberRole } from '../utils/permissions.js';
import { buildBoardYjsState, buildDocumentYjsState } from '../utils/yjsHelpers.js';
import { generateShareCode } from '../utils/seed.js';

const router = Router();

function serializeWorkspace(ws, currentUserId) {
  const role = getMemberRole(ws, currentUserId);
  return {
    id: String(ws._id),
    name: ws.name,
    description: ws.description,
    icon: ws.icon,
    shareCode: ws.shareCode,
    defaultShareRole: ws.defaultShareRole,
    isPublicDemo: Boolean(ws.isPublicDemo),
    ownerId: String(ws.ownerId),
    role,
    memberCount: ws.members.length,
    createdAt: ws.createdAt,
    updatedAt: ws.updatedAt
  };
}

// List workspaces accessible to current user
router.get('/', requireAuth, async (req, res, next) => {
  try {
    const workspaces = await Workspace.find({
      $or: [{ ownerId: req.user._id }, { 'members.userId': req.user._id }]
    }).sort({ isPublicDemo: -1, updatedAt: -1 });

    res.json({
      workspaces: workspaces.map((ws) => serializeWorkspace(ws, req.user._id))
    });
  } catch (err) {
    next(err);
  }
});

// Create a new workspace with starter document + Kanban board
router.post('/', requireAuth, async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    const description = String(req.body.description || '').trim();
    const icon = String(req.body.icon || '📁').trim().slice(0, 4);

    if (name.length < 2) {
      return res.status(400).json({ error: 'Workspace name must be at least 2 characters.' });
    }

    const ws = await Workspace.create({
      name: name.slice(0, 80),
      description: description.slice(0, 240),
      icon: icon || '📁',
      ownerId: req.user._id,
      shareCode: generateShareCode(),
      defaultShareRole: req.body.defaultShareRole === 'viewer' ? 'viewer' : 'editor',
      isPublicDemo: false,
      members: [{ userId: req.user._id, role: 'owner' }]
    });

    const starterState = buildDocumentYjsState('Getting Started', [
      { type: 'heading1', text: `${ws.name} — Welcome` },
      {
        type: 'paragraph',
        text: 'Share this workspace code with teammates to collaborate in real time with live cursors and offline sync.'
      }
    ]);

    await DocumentModel.create({
      workspaceId: ws._id,
      title: 'Getting Started',
      icon: '📄',
      yjsState: starterState,
      excerpt: 'Share this workspace code with teammates to collaborate in real time.',
      createdBy: req.user._id,
      lastEditedBy: req.user._id
    });

    await BoardState.create({
      workspaceId: ws._id,
      yjsState: buildBoardYjsState([], []),
      cardCount: 0,
      lastEditedBy: req.user._id
    });

    await Activity.create({
      workspaceId: ws._id,
      userId: req.user._id,
      userName: req.user.name,
      userColor: req.user.avatarColor,
      action: 'workspace.created',
      target: ws.name,
      details: 'Created workspace with starter page and Kanban board.',
      severity: 'success'
    });

    res.status(201).json({ workspace: serializeWorkspace(ws, req.user._id) });
  } catch (err) {
    next(err);
  }
});

// Join workspace via share code
router.post('/join', requireAuth, async (req, res, next) => {
  try {
    const shareCode = String(req.body.shareCode || '').trim().toUpperCase();
    if (!shareCode) {
      return res.status(400).json({ error: 'Share code is required.' });
    }

    const ws = await Workspace.findOne({ shareCode });
    if (!ws) {
      return res.status(404).json({ error: 'No workspace found for that share code.' });
    }

    let role = getMemberRole(ws, req.user._id);
    if (!role) {
      role = ws.defaultShareRole || 'editor';
      ws.members.push({ userId: req.user._id, role });
      await ws.save();

      await Activity.create({
        workspaceId: ws._id,
        userId: req.user._id,
        userName: req.user.name,
        userColor: req.user.avatarColor,
        action: 'member.joined',
        target: ws.name,
        details: `Joined via invite code as ${role}.`,
        severity: 'info'
      });
    }

    res.json({ workspace: serializeWorkspace(ws, req.user._id) });
  } catch (err) {
    next(err);
  }
});

// Get workspace details + members + documents
router.get('/:id', requireAuth, async (req, res, next) => {
  try {
    const ws = await Workspace.findById(req.params.id).populate(
      'members.userId',
      'name email avatarColor isGuest'
    );
    if (!ws) return res.status(404).json({ error: 'Workspace not found.' });

    const role = getMemberRole(ws, req.user._id);
    if (!canView(role)) {
      return res.status(403).json({ error: 'You do not have access to this workspace.' });
    }

    const documents = await DocumentModel.find({ workspaceId: ws._id })
      .select('title icon revision excerpt lastEditedAt updatedAt createdAt')
      .sort({ updatedAt: -1 });

    const members = ws.members
      .filter((m) => m.userId)
      .map((m) => ({
        userId: String(m.userId._id),
        name: m.userId.name,
        email: m.userId.email,
        avatarColor: m.userId.avatarColor,
        isGuest: Boolean(m.userId.isGuest),
        role: String(m.userId._id) === String(ws.ownerId) ? 'owner' : m.role,
        joinedAt: m.joinedAt
      }));

    res.json({
      workspace: serializeWorkspace(ws, req.user._id),
      members,
      documents: documents.map((d) => ({
        id: String(d._id),
        title: d.title,
        icon: d.icon,
        revision: d.revision,
        excerpt: d.excerpt,
        lastEditedAt: d.lastEditedAt,
        updatedAt: d.updatedAt
      }))
    });
  } catch (err) {
    next(err);
  }
});

// Update workspace settings (owner only; in public demo owner can update)
router.patch('/:id', requireAuth, async (req, res, next) => {
  try {
    const ws = await Workspace.findById(req.params.id);
    if (!ws) return res.status(404).json({ error: 'Workspace not found.' });

    const role = getMemberRole(ws, req.user._id);
    if (!canManage(role)) {
      return res.status(403).json({ error: 'Only workspace owners can modify workspace settings.' });
    }

    if (typeof req.body.name === 'string' && req.body.name.trim().length >= 2) {
      ws.name = req.body.name.trim().slice(0, 80);
    }
    if (typeof req.body.defaultShareRole === 'string') {
      if (['editor', 'viewer'].includes(req.body.defaultShareRole)) {
        ws.defaultShareRole = req.body.defaultShareRole;
      }
    }
    if (req.body.regenerateShareCode) {
      ws.shareCode = generateShareCode();
    }
    await ws.save();

    res.json({ workspace: serializeWorkspace(ws, req.user._id) });
  } catch (err) {
    next(err);
  }
});

// Update member RBAC role (owner only; for public demo interviews, allow toggling your own guest role between editor/viewer!)
router.patch('/:id/members/:memberId', requireAuth, async (req, res, next) => {
  try {
    const { role: nextRole } = req.body;
    if (!['editor', 'viewer'].includes(nextRole)) {
      return res.status(400).json({ error: 'Role must be "editor" or "viewer".' });
    }

    const ws = await Workspace.findById(req.params.id);
    if (!ws) return res.status(404).json({ error: 'Workspace not found.' });

    const actorRole = getMemberRole(ws, req.user._id);
    const isSelfDemoToggle =
      ws.isPublicDemo &&
      req.user.isGuest &&
      String(req.params.memberId) === String(req.user._id);

    if (!canManage(actorRole) && !isSelfDemoToggle) {
      return res.status(403).json({ error: 'Only workspace owners can change member permissions.' });
    }

    if (String(req.params.memberId) === String(ws.ownerId)) {
      return res.status(400).json({ error: 'Cannot change the workspace owner role.' });
    }

    const target = ws.members.find((m) => String(m.userId) === String(req.params.memberId));
    if (!target) {
      return res.status(404).json({ error: 'Member not found in this workspace.' });
    }

    const prevRole = target.role;
    target.role = nextRole;
    await ws.save();

    await Activity.create({
      workspaceId: ws._id,
      userId: req.user._id,
      userName: req.user.name,
      userColor: req.user.avatarColor,
      action: 'rbac.role_changed',
      target: String(req.params.memberId) === String(req.user._id) ? req.user.name : 'Collaborator',
      details: `Permission updated: ${prevRole} → ${nextRole}`,
      severity: 'security'
    });

    // Broadcast live role update via Socket.IO so connected tabs instantly enforce read-only / edit UI
    const io = req.app.get('io');
    if (io) {
      io.to(`user:${req.params.memberId}`).emit('workspace:role-updated', {
        workspaceId: String(ws._id),
        userId: String(req.params.memberId),
        role: nextRole
      });
    }

    res.json({ memberId: String(req.params.memberId), role: nextRole });
  } catch (err) {
    next(err);
  }
});

// Remove member (owner only)
router.delete('/:id/members/:memberId', requireAuth, async (req, res, next) => {
  try {
    const ws = await Workspace.findById(req.params.id);
    if (!ws) return res.status(404).json({ error: 'Workspace not found.' });

    const actorRole = getMemberRole(ws, req.user._id);
    if (!canManage(actorRole)) {
      return res.status(403).json({ error: 'Only workspace owners can remove members.' });
    }
    if (String(req.params.memberId) === String(ws.ownerId)) {
      return res.status(400).json({ error: 'Cannot remove the workspace owner.' });
    }

    ws.members = ws.members.filter((m) => String(m.userId) !== String(req.params.memberId));
    await ws.save();

    const io = req.app.get('io');
    if (io) {
      io.to(`user:${req.params.memberId}`).emit('workspace:removed', {
        workspaceId: String(ws._id)
      });
    }

    res.json({ removed: true, memberId: String(req.params.memberId) });
  } catch (err) {
    next(err);
  }
});

export default router;
