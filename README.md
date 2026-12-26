# SyncSpace — Real-Time Collaborative Workspace

A full-stack **MERN + HTML/CSS** collaborative workspace featuring conflict-free **CRDT editing (Yjs)**, **live remote cursors & selections**, **offline-first IndexedDB persistence**, a **multiplayer Kanban board with fractional indexing**, **version snapshots**, and **server-enforced RBAC**.

> Built to go far beyond basic CRUD — proving mastery of real-time networking, concurrency, offline resilience, and zero-trust access control.

## Live Demo

- **Production App:** [https://syncspace-app-production.up.railway.app](https://syncspace-app-production.up.railway.app)
- **Instant 2-Tab Demo Link** *(auto-joins as a distinct guest collaborator per tab)*: [https://syncspace-app-production.up.railway.app/?join=LIVE-DEMO](https://syncspace-app-production.up.railway.app/?join=LIVE-DEMO)
- **Health Check:** [https://syncspace-app-production.up.railway.app/api/health](https://syncspace-app-production.up.railway.app/api/health)

Deployed on **Railway** with a persistent **MongoDB** service (500 MB volume) over HTTPS and secure WebSockets (`wss://`).

---

## Core Engineering Highlights

| Pillar | What SyncSpace Actually Does |
| --- | --- |
| **CRDT Conflict Resolution** | Every document is a Yjs `Y.Doc` (`Y.Array` of blocks, each containing a collaborative `Y.Text`). Concurrent edits to the exact same sentence mathematically converge with zero lost updates. |
| **Real-Time Presence & Cursors** | Socket.IO rooms broadcast named, color-coded carets and highlighted selections inside each block (via an exact mirror-div overlay), plus live mouse pointers across the Kanban board. |
| **Offline-First Resilience** | `y-indexeddb` persists every local edit immediately in IndexedDB (surviving page refreshes). On reconnect, clients run a **2-step state-vector handshake** to merge missed updates seamlessly. |
| **Multiplayer Kanban & Concurrency** | Board cards live in a Yjs `Y.Map` ordered with **base-62 lexicographical fractional indexing** so concurrent drags across columns never collide. |
| **Zero-Trust RBAC** | `owner` / `editor` / `viewer` roles are validated **server-side on both Express REST endpoints and every Socket.IO `yjs:update` write event**, with instant live role downgrade broadcasts. |
| **Version History & Telemetry** | Immutable snapshots saved in MongoDB can be previewed and restored as CRDT deltas across all connected tabs. The collapsible **Sync Inspector** exposes live byte size, revisions, offline queue count, and audit logs. |

---

## Tech Stack

- **MongoDB & Mongoose** — Users, Workspaces, Documents (compacted Yjs binary `Buffer` state), Snapshots, BoardState, and Audit Activity logs. *(Automatically falls back to a persisted embedded MongoDB instance via `mongodb-memory-server` if no `MONGODB_URI` is configured!)*
- **Express.js & Node.js** — REST API with `bcryptjs`, `jsonwebtoken` (JWT), `helmet`, CORS, and `express-rate-limit`.
- **Socket.IO & Yjs** — Room-scoped binary CRDT sync engine with JWT handshake auth, debounced persistence (700ms), and live presence.
- **React + Semantic HTML5 + Custom CSS3** — Clean design token system (light & dark themes), responsive layout, zero heavy UI frameworks.
- **y-indexeddb** — Client-side offline CRDT storage.

---

## Quick Start (Zero Setup)

```bash
# 1. Install server & client dependencies
npm run install:all

# 2. Build the frontend bundle
npm run build

# 3. Start the server (serves API, WebSockets, and built UI on one port)
npm start
```

Open **http://localhost:5000**!

For active development with Vite hot reload:
```bash
npm run dev
# Client: http://localhost:5173 (proxies /api & /socket.io to :5000)
```

## Deployment (Railway)

The app is deployed as a containerized Node.js + Socket.IO server serving the built React/HTML/CSS bundle on a single origin, paired with a private Railway MongoDB instance:

| Resource | Details |
| --- | --- |
| **App Service** | `syncspace-app` (`Dockerfile` multi-stage build, `node:20-alpine`, `--omit=optional`) |
| **Database** | Railway managed `MongoDB` with a 500 MB persistent volume at `/data/db` |
| **Env Vars** | `NODE_ENV=production`, `PORT=5000`, `MONGODB_URI`, `JWT_SECRET`, `CLIENT_ORIGIN`, `USE_MEMORY_DB_FALLBACK=false` |

To push updates from this folder:
```bash
railway up --service syncspace-app -m "Update SyncSpace"
```

Alternative deployment configs are also included: `Dockerfile` (any container host) and `render.yaml` (one-click Render blueprint).

### Optional: Use MongoDB Atlas or Local MongoDB
Copy `server/.env.example` to `server/.env` and fill in:
```env
MONGODB_URI=mongodb+srv://<user>:<password>@cluster.mongodb.net/syncspace
JWT_SECRET=your-long-random-production-secret
PORT=5000
CLIENT_ORIGIN=https://your-deployed-url.com
USE_MEMORY_DB_FALLBACK=false
```

---

## 30-Second Interview Demo Script

1. Open **[https://syncspace-app-production.up.railway.app/?join=LIVE-DEMO](https://syncspace-app-production.up.railway.app/?join=LIVE-DEMO)** in **Tab 1** (or visit the root URL and click **Enter Live Demo (Editor)**).
2. Click **Share → Open 2nd Tab ↗** (Tab 2 automatically joins as a *different* guest collaborator with a distinct cursor color!).
3. Put Tab 1 and Tab 2 **side by side**:
   - Type in any block and watch live colored carets, selections, and text appear instantly in the other tab.
   - Click **⚡ Sim Offline** in Tab 1, edit the **same sentence** in *both* tabs, then click **Reconnect Now** — watch both edits merge with **zero data loss**.
   - Open **Inspector** to show live CRDT state size, DB revision, offline queue count, and sync events.
   - Switch to **Kanban Board** and drag cards while watching each other's live pointers and base-62 `key:` values.
   - Open **Share** and switch your guest role to **Viewer (Read-Only)** to demonstrate instant live RBAC lockdown.

---

## Automated Verification

Run the end-to-end verification suite against localhost:

```bash
npm run smoke
```

Or run it against the live production deployment:

```bash
# PowerShell
$env:SYNC_TEST_URL="https://syncspace-app-production.up.railway.app"; npm run smoke

# bash / macOS / Linux
SYNC_TEST_URL=https://syncspace-app-production.up.railway.app npm run smoke
```

This verifies:
- `/api/health` and MongoDB persistence
- Multi-user authentication & workspace isolation
- Viewer REST RBAC (`403 Forbidden`)
- Real-time Yjs CRDT synchronization
- Zero-trust Socket.IO RBAC (`FORBIDDEN_WRITE` blocks tampered viewer updates)
- Offline concurrent edits to the same sentence merging bit-for-bit on reconnect
- MongoDB snapshot creation and live restore broadcast

---

## Resume Bullet Points (Ready to Customize)

- Engineered **SyncSpace**, a real-time collaborative workspace (MERN, Socket.IO, Yjs, IndexedDB) supporting conflict-free multi-user block editing, live remote carets/selections, and a multiplayer Kanban board.
- Implemented a **2-step CRDT state-vector reconciliation protocol** with `y-indexeddb` offline persistence and debounced MongoDB binary snapshots, eliminating lost updates during simultaneous offline edits and reconnects.
- Designed **lexicographical base-62 fractional indexing** for concurrent Kanban drag-and-drop ordering without integer index collisions.
- Enforced **zero-trust Role-Based Access Control (`owner`/`editor`/`viewer`)** across both Express REST routes and every Socket.IO CRDT write event, with real-time permission revocation broadcasts.
