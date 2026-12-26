import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { User } from '../models/User.js';
import { Workspace } from '../models/Workspace.js';
import { DocumentModel } from '../models/Document.js';
import { Snapshot } from '../models/Snapshot.js';
import { BoardState } from '../models/BoardState.js';
import { Activity } from '../models/Activity.js';
import { buildBoardYjsState, buildDocumentYjsState } from './yjsHelpers.js';

export const DEMO_SHARE_CODE = 'LIVE-DEMO';

export async function ensureDemoWorkspace() {
  const existing = await Workspace.findOne({ shareCode: DEMO_SHARE_CODE });
  if (existing) {
    return existing;
  }

  // Create seeded owner account (safe demo credentials documented in README)
  let demoOwner = await User.findOne({ email: 'owner@syncspace.demo' });
  if (!demoOwner) {
    const passwordHash = await bcrypt.hash('SyncSpace123!', 10);
    demoOwner = await User.create({
      name: 'Alex Rivera',
      email: 'owner@syncspace.demo',
      passwordHash,
      avatarColor: '#4F46E5',
      isGuest: false
    });
  }

  const workspace = await Workspace.create({
    name: 'SyncSpace Live Demo',
    description: 'Open this workspace in two browser tabs side by side to test CRDT sync, live cursors, offline merge, and RBAC.',
    icon: '⚡',
    ownerId: demoOwner._id,
    shareCode: DEMO_SHARE_CODE,
    defaultShareRole: 'editor',
    isPublicDemo: true,
    members: [{ userId: demoOwner._id, role: 'owner' }]
  });

  // Doc 1: Interactive Live Demo Welcome
  const welcomeBlocks = [
    {
      type: 'heading1',
      text: 'Welcome to SyncSpace — Real-Time Multiplayer Workspace'
    },
    {
      type: 'paragraph',
      text: 'Try the 10-second interview demo: copy the Share Link (or open this exact URL in a second browser tab), click anywhere below, and start typing. Both tabs receive a unique collaborator color and sync keystrokes instantly using Yjs CRDTs.'
    },
    {
      type: 'heading2',
      text: 'Interactive Test Checklist'
    },
    {
      type: 'todo',
      checked: true,
      text: 'Open two tabs side by side and watch live colored carets & selections move'
    },
    {
      type: 'todo',
      checked: false,
      text: 'Click "Simulate Offline" in Tab A, edit this paragraph in BOTH tabs, then reconnect to watch the conflict-free CRDT merge'
    },
    {
      type: 'todo',
      checked: false,
      text: 'Switch to the Multiplayer Kanban board and drag cards concurrently across columns'
    },
    {
      type: 'todo',
      checked: false,
      text: 'Open the Sync Inspector drawer (top right) to view live WebSocket state, vector clock size, and RBAC enforcement'
    },
    {
      type: 'quote',
      text: 'Unlike basic CRUD apps with last-write-wins overwrites, SyncSpace merges concurrent edits mathematically with zero data loss.'
    },
    {
      type: 'heading2',
      text: 'How the Engine Works Under the Hood'
    },
    {
      type: 'bullet',
      text: 'CRDT Convergence: Each page is a Yjs Y.Doc containing a Y.Array of blocks, each backed by a collaborative Y.Text sequence.'
    },
    {
      type: 'bullet',
      text: 'Offline Resilience: Local mutations persist immediately to IndexedDB (y-indexeddb) and reconcile via a 2-step state-vector handshake on reconnect.'
    },
    {
      type: 'bullet',
      text: 'Fractional Indexing: Kanban cards use lexicographical midpoint keys (base-62) so simultaneous drags never collide.'
    },
    {
      type: 'bullet',
      text: 'Zero-Trust RBAC: Viewer permissions are enforced server-side on both Express REST endpoints and Socket.IO Yjs write events.'
    }
  ];

  const doc1State = buildDocumentYjsState('Welcome & Live Demo', welcomeBlocks);
  const doc1 = await DocumentModel.create({
    workspaceId: workspace._id,
    title: 'Welcome & Live Demo',
    icon: '🚀',
    yjsState: doc1State,
    revision: 1,
    excerpt: 'Try the 10-second interview demo: copy the Share Link and open in a second tab to watch Yjs CRDT sync in real time.',
    createdBy: demoOwner._id,
    lastEditedBy: demoOwner._id,
    lastEditedAt: new Date()
  });

  await Snapshot.create({
    documentId: doc1._id,
    workspaceId: workspace._id,
    label: 'Initial seeded version',
    yjsState: doc1State,
    previewBlocks: welcomeBlocks.slice(0, 8).map((b) => ({ type: b.type, text: b.text })),
    wordCount: welcomeBlocks.reduce((sum, b) => sum + b.text.split(/\s+/).length, 0),
    createdBy: demoOwner._id,
    createdByName: demoOwner.name
  });

  // Doc 2: Architecture & Interview Notes
  const archBlocks = [
    {
      type: 'heading1',
      text: 'System Architecture & Concurrency Design'
    },
    {
      type: 'paragraph',
      text: 'This document outlines the distributed systems trade-offs behind SyncSpace so you can explain them clearly in technical interviews.'
    },
    {
      type: 'heading2',
      text: '1. Why CRDTs (Yjs) Instead of Naive REST PUT?'
    },
    {
      type: 'paragraph',
      text: 'With standard CRUD (PUT /docs/:id), User A and User B overwrite each other ("lost update" anomaly). Yjs assigns every character insertion a globally unique Lamport-style ID (clientId, clock) so concurrent edits commute and converge to the exact same state regardless of message arrival order.'
    },
    {
      type: 'heading2',
      text: '2. Two-Step Reconnect Protocol'
    },
    {
      type: 'code',
      text: 'Client  --[sync:step1(stateVector)]-->  Server\nClient <--[sync:step2(missingUpdate)]-- Server\nServer  --[sync:step1(stateVector)]-->  Client\nServer <--[sync:step2(missingUpdate)]-- Client  // Verified against RBAC!'
    },
    {
      type: 'heading2',
      text: '3. Persistence & Snapshots'
    },
    {
      type: 'bullet',
      text: 'Hot path: In-memory Y.Doc room cache broadcasts binary deltas over Socket.IO in sub-millisecond memory latency.'
    },
    {
      type: 'bullet',
      text: 'Warm path: Debounced writes (800ms) compact the Y.Doc state into MongoDB Buffer fields with monotonic revision numbers.'
    },
    {
      type: 'bullet',
      text: 'Cold path: Immutable Snapshots allow instant point-in-time preview and rollback across all connected tabs.'
    }
  ];

  const doc2State = buildDocumentYjsState('Architecture & Concurrency', archBlocks);
  await DocumentModel.create({
    workspaceId: workspace._id,
    title: 'Architecture & Concurrency',
    icon: '🧠',
    yjsState: doc2State,
    revision: 1,
    excerpt: 'Distributed systems trade-offs: Yjs CRDTs vs naive REST PUT, two-step reconnect handshake, and MongoDB snapshot persistence.',
    createdBy: demoOwner._id,
    lastEditedBy: demoOwner._id,
    lastEditedAt: new Date(Date.now() - 1000 * 60 * 18)
  });

  // Doc 3: Sprint Meeting Notes
  const sprintBlocks = [
    {
      type: 'heading1',
      text: 'Sprint 14 — Reliability & Sync Benchmarks'
    },
    {
      type: 'todo',
      checked: true,
      text: 'Enforce server-side Socket.IO RBAC check before applying Yjs updates'
    },
    {
      type: 'todo',
      checked: true,
      text: 'Add fractional indexing midpoint generator for concurrent Kanban reorders'
    },
    {
      type: 'todo',
      checked: false,
      text: 'Test offline reload durability via IndexedDB on throttled 3G networks'
    },
    {
      type: 'paragraph',
      text: 'Notes: Add your own action items here while another collaborator drags cards on the Kanban board.'
    }
  ];

  const doc3State = buildDocumentYjsState('Sprint 14 Notes', sprintBlocks);
  await DocumentModel.create({
    workspaceId: workspace._id,
    title: 'Sprint 14 Notes',
    icon: '📋',
    yjsState: doc3State,
    revision: 1,
    excerpt: 'Sprint reliability checklist, Socket.IO RBAC enforcement, and offline reload benchmarks.',
    createdBy: demoOwner._id,
    lastEditedBy: demoOwner._id,
    lastEditedAt: new Date(Date.now() - 1000 * 60 * 42)
  });

  // Seed Multiplayer Kanban Board
  const boardCards = [
    {
      columnId: 'col_done',
      title: 'Yjs CRDT Sync Engine',
      description: '2-step state-vector handshake over Socket.IO with debounced MongoDB persistence.',
      priority: 'high',
      label: 'Distributed',
      assignee: 'Alex R.',
      updatedBy: 'Alex Rivera'
    },
    {
      columnId: 'col_done',
      title: 'Server-Side Socket RBAC',
      description: 'Verify workspace membership & block viewer writes before applying binary updates.',
      priority: 'high',
      label: 'Security',
      assignee: 'Maya L.',
      updatedBy: 'Alex Rivera'
    },
    {
      columnId: 'col_review',
      title: 'Offline IndexedDB Merge',
      description: 'Simulate network drop, type in both tabs, reconnect and verify zero data loss.',
      priority: 'high',
      label: 'Offline',
      assignee: 'Arjun P.',
      updatedBy: 'Alex Rivera'
    },
    {
      columnId: 'col_review',
      title: 'Live Caret & Selection Overlay',
      description: 'Render pixel-accurate colored remote cursors and name tags inside every block.',
      priority: 'medium',
      label: 'Realtime UX',
      assignee: 'Elena R.',
      updatedBy: 'Alex Rivera'
    },
    {
      columnId: 'col_progress',
      title: 'Fractional Index Card Ordering',
      description: 'Generate lexicographical base-62 midpoints so parallel drags never collide.',
      priority: 'medium',
      label: 'Concurrency',
      assignee: 'Alex R.',
      updatedBy: 'Alex Rivera'
    },
    {
      columnId: 'col_todo',
      title: 'Add Custom Snapshot Labels',
      description: 'Capture point-in-time document versions and broadcast restore events to all tabs.',
      priority: 'low',
      label: 'Versioning',
      assignee: 'Maya L.',
      updatedBy: 'Alex Rivera'
    },
    {
      columnId: 'col_todo',
      title: 'Prepare Live Interview Walkthrough',
      description: 'Share the hosted link and open side-by-side tabs during technical screening.',
      priority: 'medium',
      label: 'Demo',
      assignee: 'You',
      updatedBy: 'Alex Rivera'
    }
  ];

  const boardState = buildBoardYjsState([], boardCards);
  await BoardState.create({
    workspaceId: workspace._id,
    yjsState: boardState,
    revision: 1,
    cardCount: boardCards.length,
    lastEditedBy: demoOwner._id
  });

  await Activity.create({
    workspaceId: workspace._id,
    userId: demoOwner._id,
    userName: demoOwner.name,
    userColor: demoOwner.avatarColor,
    action: 'workspace.seeded',
    target: 'SyncSpace Live Demo',
    details: 'Initialized 3 collaborative CRDT documents and 7 Kanban cards.',
    severity: 'success'
  });

  console.log(`[seed] Created demo workspace (${DEMO_SHARE_CODE}) with 3 docs & Kanban board`);
  return workspace;
}

export function generateShareCode() {
  return crypto.randomBytes(4).toString('hex').toUpperCase();
}
