import { Router } from 'express';
import { Workspace } from '../models/Workspace.js';
import { Activity } from '../models/Activity.js';
import { BoardState } from '../models/BoardState.js';
import { requireAuth } from '../middleware/auth.js';
import { canView, getMemberRole } from '../utils/permissions.js';

const router = Router();

// Workspace activity / sync audit log
router.get('/:workspaceId/activity', requireAuth, async (req, res, next) => {
  try {
    const ws = await Workspace.findById(req.params.workspaceId);
    if (!ws) return res.status(404).json({ error: 'Workspace not found.' });

    if (!canView(getMemberRole(ws, req.user._id))) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    const items = await Activity.find({ workspaceId: ws._id })
      .sort({ createdAt: -1 })
      .limit(40);

    const board = await BoardState.findOne({ workspaceId: ws._id }).select('revision cardCount updatedAt');

    res.json({
      activity: items.map((a) => ({
        id: String(a._id),
        userName: a.userName,
        userColor: a.userColor,
        action: a.action,
        target: a.target,
        details: a.details,
        severity: a.severity,
        createdAt: a.createdAt
      })),
      boardMeta: board
        ? { revision: board.revision, cardCount: board.cardCount, updatedAt: board.updatedAt }
        : { revision: 0, cardCount: 0 }
    });
  } catch (err) {
    next(err);
  }
});

export default router;
