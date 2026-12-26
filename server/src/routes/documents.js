import { Router } from 'express';
import * as Y from 'yjs';
import { Workspace } from '../models/Workspace.js';
import { DocumentModel } from '../models/Document.js';
import { Snapshot } from '../models/Snapshot.js';
import { Activity } from '../models/Activity.js';
import { requireAuth } from '../middleware/auth.js';
import { canEdit, canView, getMemberRole } from '../utils/permissions.js';
import { buildDocumentYjsState, extractDocumentSummary } from '../utils/yjsHelpers.js';

const router = Router();

// Create a new document in a workspace
router.post('/workspace/:workspaceId', requireAuth, async (req, res, next) => {
  try {
    const ws = await Workspace.findById(req.params.workspaceId);
    if (!ws) return res.status(404).json({ error: 'Workspace not found.' });

    const role = getMemberRole(ws, req.user._id);
    if (!canEdit(role)) {
      return res.status(403).json({ error: 'Viewers cannot create new documents.' });
    }

    const title = String(req.body.title || 'Untitled Page').trim().slice(0, 140) || 'Untitled Page';
    const icon = String(req.body.icon || '📄').trim().slice(0, 4) || '📄';
    const yjsState = buildDocumentYjsState(title, [
      { type: 'paragraph', text: '' }
    ]);

    const doc = await DocumentModel.create({
      workspaceId: ws._id,
      title,
      icon,
      yjsState,
      revision: 1,
      excerpt: '',
      createdBy: req.user._id,
      lastEditedBy: req.user._id,
      lastEditedAt: new Date()
    });

    const summary = {
      id: String(doc._id),
      title: doc.title,
      icon: doc.icon,
      revision: doc.revision,
      excerpt: doc.excerpt,
      lastEditedAt: doc.lastEditedAt,
      updatedAt: doc.updatedAt
    };

    const io = req.app.get('io');
    if (io) {
      io.to(`ws:${ws._id}`).emit('doc:created', summary);
    }

    await Activity.create({
      workspaceId: ws._id,
      userId: req.user._id,
      userName: req.user.name,
      userColor: req.user.avatarColor,
      action: 'doc.created',
      target: title,
      details: 'Created a new collaborative CRDT page.',
      severity: 'info'
    });

    res.status(201).json({ document: summary });
  } catch (err) {
    next(err);
  }
});

// Get document metadata
router.get('/:id', requireAuth, async (req, res, next) => {
  try {
    const doc = await DocumentModel.findById(req.params.id).select('-yjsState');
    if (!doc) return res.status(404).json({ error: 'Document not found.' });

    const ws = await Workspace.findById(doc.workspaceId);
    const role = getMemberRole(ws, req.user._id);
    if (!canView(role)) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    res.json({
      document: {
        id: String(doc._id),
        workspaceId: String(doc.workspaceId),
        title: doc.title,
        icon: doc.icon,
        revision: doc.revision,
        excerpt: doc.excerpt,
        lastEditedAt: doc.lastEditedAt,
        updatedAt: doc.updatedAt
      },
      role
    });
  } catch (err) {
    next(err);
  }
});

// Rename or delete document
router.delete('/:id', requireAuth, async (req, res, next) => {
  try {
    const doc = await DocumentModel.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Document not found.' });

    const ws = await Workspace.findById(doc.workspaceId);
    const role = getMemberRole(ws, req.user._id);
    if (!canEdit(role)) {
      return res.status(403).json({ error: 'Viewers cannot delete documents.' });
    }

    const total = await DocumentModel.countDocuments({ workspaceId: doc.workspaceId });
    if (total <= 1) {
      return res.status(400).json({ error: 'Workspace must contain at least one page.' });
    }

    await Snapshot.deleteMany({ documentId: doc._id });
    await doc.deleteOne();

    const yjsManager = req.app.get('yjsManager');
    if (yjsManager) {
      yjsManager.evictRoom(`doc:${doc._id}`);
    }

    const io = req.app.get('io');
    if (io) {
      io.to(`ws:${doc.workspaceId}`).emit('doc:deleted', { documentId: String(doc._id) });
    }

    res.json({ deleted: true, documentId: String(doc._id) });
  } catch (err) {
    next(err);
  }
});

// Version history snapshots
router.get('/:id/snapshots', requireAuth, async (req, res, next) => {
  try {
    const doc = await DocumentModel.findById(req.params.id).select('workspaceId');
    if (!doc) return res.status(404).json({ error: 'Document not found.' });

    const ws = await Workspace.findById(doc.workspaceId);
    if (!canView(getMemberRole(ws, req.user._id))) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    const snapshots = await Snapshot.find({ documentId: doc._id })
      .select('-yjsState')
      .sort({ createdAt: -1 })
      .limit(30);

    res.json({
      snapshots: snapshots.map((s) => ({
        id: String(s._id),
        label: s.label,
        previewBlocks: s.previewBlocks,
        wordCount: s.wordCount,
        createdByName: s.createdByName,
        createdAt: s.createdAt
      }))
    });
  } catch (err) {
    next(err);
  }
});

// Create a snapshot from the latest live Y.Doc state
router.post('/:id/snapshots', requireAuth, async (req, res, next) => {
  try {
    const doc = await DocumentModel.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Document not found.' });

    const ws = await Workspace.findById(doc.workspaceId);
    if (!canEdit(getMemberRole(ws, req.user._id))) {
      return res.status(403).json({ error: 'Viewers cannot create snapshots.' });
    }

    const yjsManager = req.app.get('yjsManager');
    const room = await yjsManager.getOrCreateRoom(`doc:${doc._id}`, 'doc', String(doc._id), String(ws._id));
    const encoded = Buffer.from(Y.encodeStateAsUpdate(room.ydoc));
    const summary = extractDocumentSummary(room.ydoc);

    const label = String(req.body.label || `Snapshot · ${new Date().toLocaleTimeString()}`).trim().slice(0, 120);
    const snap = await Snapshot.create({
      documentId: doc._id,
      workspaceId: ws._id,
      label,
      yjsState: encoded,
      previewBlocks: summary.previewBlocks,
      wordCount: summary.wordCount,
      createdBy: req.user._id,
      createdByName: req.user.name
    });

    await Activity.create({
      workspaceId: ws._id,
      userId: req.user._id,
      userName: req.user.name,
      userColor: req.user.avatarColor,
      action: 'doc.snapshot_saved',
      target: summary.title,
      details: `Saved version "${label}" (${summary.wordCount} words).`,
      severity: 'success'
    });

    res.status(201).json({
      snapshot: {
        id: String(snap._id),
        label: snap.label,
        previewBlocks: snap.previewBlocks,
        wordCount: snap.wordCount,
        createdByName: snap.createdByName,
        createdAt: snap.createdAt
      }
    });
  } catch (err) {
    next(err);
  }
});

// Restore a snapshot and broadcast to all connected clients in real time
router.post('/:id/snapshots/:snapshotId/restore', requireAuth, async (req, res, next) => {
  try {
    const doc = await DocumentModel.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Document not found.' });

    const ws = await Workspace.findById(doc.workspaceId);
    if (!canEdit(getMemberRole(ws, req.user._id))) {
      return res.status(403).json({ error: 'Viewers cannot restore snapshots.' });
    }

    const snap = await Snapshot.findOne({ _id: req.params.snapshotId, documentId: doc._id });
    if (!snap) return res.status(404).json({ error: 'Snapshot not found.' });

    const yjsManager = req.app.get('yjsManager');
    await yjsManager.restoreDocumentFromSnapshot(
      String(doc._id),
      String(ws._id),
      snap.yjsState,
      req.user
    );

    await Activity.create({
      workspaceId: ws._id,
      userId: req.user._id,
      userName: req.user.name,
      userColor: req.user.avatarColor,
      action: 'doc.snapshot_restored',
      target: doc.title,
      details: `Restored version "${snap.label}" across all connected tabs.`,
      severity: 'warning'
    });

    res.json({ restored: true, snapshotId: String(snap._id) });
  } catch (err) {
    next(err);
  }
});

export default router;
