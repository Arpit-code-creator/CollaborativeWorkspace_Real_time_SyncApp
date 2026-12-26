// End-to-end verification of SyncSpace API, Yjs CRDT sync, offline concurrent merge, snapshots, and RBAC
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Y = require('../server/node_modules/yjs');
const { io } = require('../client/node_modules/socket.io-client');

const BASE = process.env.SYNC_TEST_URL || 'http://127.0.0.1:5000';

async function api(path, options = {}, token = null) {
  const res = await fetch(`${BASE}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {})
    }
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

function connectClient(token) {
  return new Promise((resolve, reject) => {
    const s = io(BASE, { auth: { token }, transports: ['websocket'] });
    s.once('connect', () => resolve(s));
    s.once('connect_error', reject);
  });
}

async function joinAndSync(socket, ydoc, kind, resourceId, workspaceId) {
  const roomKey = `${kind}:${resourceId}`;
  return new Promise((resolve, reject) => {
    const onStep2 = ({ roomKey: rk, update }) => {
      if (rk !== roomKey) return;
      Y.applyUpdate(ydoc, new Uint8Array(update), 'remote');
      socket.off('yjs:sync-step-2', onStep2);
      resolve(roomKey);
    };
    socket.on('yjs:sync-step-2', onStep2);
    socket.emit('room:join', { kind, resourceId, workspaceId }, (ack) => {
      if (!ack?.ok) return reject(new Error(ack?.error || 'join failed'));
      socket.emit('yjs:sync-step-1', { roomKey, stateVector: Y.encodeStateVector(ydoc) });
    });
  });
}

function attachRealtimeListeners(socket, ydoc, roomKey) {
  const onStep1 = ({ roomKey: rk, stateVector }) => {
    if (rk !== roomKey) return;
    const diff = Y.encodeStateAsUpdate(ydoc, new Uint8Array(stateVector));
    if (diff.byteLength > 2) socket.emit('yjs:sync-step-2', { roomKey, update: diff });
  };
  const onUpdate = ({ roomKey: rk, update }) => {
    if (rk !== roomKey) return;
    Y.applyUpdate(ydoc, new Uint8Array(update), 'remote');
  };
  const onLocal = (update, origin) => {
    if (origin === 'remote') return;
    if (socket.connected) {
      socket.emit('yjs:update', { roomKey, update });
    }
  };
  socket.on('yjs:sync-step-1', onStep1);
  socket.on('yjs:update', onUpdate);
  ydoc.on('update', onLocal);
  return () => {
    socket.off('yjs:sync-step-1', onStep1);
    socket.off('yjs:update', onUpdate);
    ydoc.off('update', onLocal);
  };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(predicate, timeoutMs = 6000, intervalMs = 50) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return true;
    await wait(intervalMs);
  }
  return predicate();
}

async function main() {
  console.log('1) Checking /api/health ...');
  const health = await api('/api/health');
  assert.equal(health.status, 200);
  console.log(`   OK (dbMode=${health.data.dbMode}, demo=${health.data.demoShareCode})`);

  console.log('2) Creating Editor A, Editor B, and Viewer C sessions ...');
  const a = (await api('/api/auth/guest', { method: 'POST', body: JSON.stringify({ name: 'Editor Alice', role: 'editor' }) })).data;
  const b = (await api('/api/auth/guest', { method: 'POST', body: JSON.stringify({ name: 'Editor Bob', role: 'editor' }) })).data;
  const v = (await api('/api/auth/guest', { method: 'POST', body: JSON.stringify({ name: 'Viewer Carl', role: 'viewer' }) })).data;
  assert.ok(a.token && b.token && v.token);

  // Create a clean test document so we don't mutate the demo welcome copy
  const docRes = await api(`/api/documents/workspace/${a.workspaceId}`, {
    method: 'POST',
    body: JSON.stringify({ title: 'Smoke Test Doc', icon: '🧪' })
  }, a.token);
  assert.equal(docRes.status, 201);
  const docId = docRes.data.document.id;
  console.log(`   OK (docId=${docId})`);

  console.log('3) Verifying Viewer REST RBAC blocks document creation ...');
  const viewerCreate = await api(`/api/documents/workspace/${v.workspaceId}`, {
    method: 'POST',
    body: JSON.stringify({ title: 'Hacked Page' })
  }, v.token);
  assert.equal(viewerCreate.status, 403);
  console.log('   OK (403 Forbidden)');

  console.log('4) Testing real-time Yjs CRDT sync between Alice and Bob ...');
  const sockA = await connectClient(a.token);
  const sockB = await connectClient(b.token);
  const sockV = await connectClient(v.token);

  const docA = new Y.Doc();
  const docB = new Y.Doc();
  const docV = new Y.Doc();

  const roomKey = await joinAndSync(sockA, docA, 'doc', docId, a.workspaceId);
  await joinAndSync(sockB, docB, 'doc', docId, b.workspaceId);
  await joinAndSync(sockV, docV, 'doc', docId, v.workspaceId);

  const detA = attachRealtimeListeners(sockA, docA, roomKey);
  const detB = attachRealtimeListeners(sockB, docB, roomKey);

  docA.transact(() => {
    const t = docA.getArray('blocks').get(0).get('content');
    t.insert(0, 'Hello ');
  }, 'local');

  await waitFor(() => docB.getArray('blocks').get(0).get('content').toString() === 'Hello ');
  assert.equal(docB.getArray('blocks').get(0).get('content').toString(), 'Hello ');
  console.log('   OK (realtime synced: "Hello ")');

  console.log('5) Testing zero-trust Socket.IO RBAC blocks Viewer writes ...');
  let blockedError = null;
  sockV.once('sync:error', (err) => { blockedError = err; });
  docV.transact(() => {
    docV.getArray('blocks').get(0).get('content').insert(0, 'EVIL ');
  }, 'local');
  const evilUpdate = Y.encodeStateAsUpdate(docV);
  sockV.emit('yjs:update', { roomKey, update: evilUpdate });
  await waitFor(() => blockedError !== null);
  assert.equal(blockedError?.code, 'FORBIDDEN_WRITE');
  assert.equal(docA.getArray('blocks').get(0).get('content').toString(), 'Hello ');
  console.log('   OK (FORBIDDEN_WRITE raised & state protected)');

  console.log('6) Testing offline concurrent edit + CRDT merge on reconnect ...');
  detA();
  detB();
  sockA.disconnect();
  sockB.disconnect();
  await wait(300);

  // Both edit the EXACT same sentence while offline!
  docA.transact(() => {
    const t = docA.getArray('blocks').get(0).get('content');
    t.insert(t.length, '[AliceOffline]');
  }, 'local');
  docB.transact(() => {
    const t = docB.getArray('blocks').get(0).get('content');
    t.insert(t.length, '[BobOffline]');
  }, 'local');

  const sockA2 = await connectClient(a.token);
  const sockB2 = await connectClient(b.token);
  const detA2 = attachRealtimeListeners(sockA2, docA, roomKey);
  const detB2 = attachRealtimeListeners(sockB2, docB, roomKey);
  await joinAndSync(sockA2, docA, 'doc', docId, a.workspaceId);
  await joinAndSync(sockB2, docB, 'doc', docId, b.workspaceId);
  await waitFor(() => {
    const ta = docA.getArray('blocks').get(0).get('content').toString();
    const tb = docB.getArray('blocks').get(0).get('content').toString();
    return ta === tb && ta.includes('[AliceOffline]') && ta.includes('[BobOffline]');
  });

  const textA = docA.getArray('blocks').get(0).get('content').toString();
  const textB = docB.getArray('blocks').get(0).get('content').toString();
  assert.equal(textA, textB, 'Alice and Bob did not converge!');
  assert.ok(textA.includes('[AliceOffline]') && textA.includes('[BobOffline]'), `Lost update! Got: ${textA}`);
  console.log(`   OK (converged with zero data loss: "${textA}")`);

  console.log('7) Testing snapshot save & restore broadcast ...');
  const snapRes = await api(`/api/documents/${docId}/snapshots`, {
    method: 'POST',
    body: JSON.stringify({ label: 'Before wipe' })
  }, a.token);
  assert.equal(snapRes.status, 201);
  const snapId = snapRes.data.snapshot.id;

  docA.transact(() => {
    const t = docA.getArray('blocks').get(0).get('content');
    t.delete(0, t.length);
    t.insert(0, 'WIPED');
  }, 'local');
  await waitFor(() => docB.getArray('blocks').get(0).get('content').toString() === 'WIPED');
  assert.equal(docB.getArray('blocks').get(0).get('content').toString(), 'WIPED');

  const restoreRes = await api(`/api/documents/${docId}/snapshots/${snapId}/restore`, {
    method: 'POST'
  }, a.token);
  assert.equal(restoreRes.status, 200);
  await waitFor(() => docB.getArray('blocks').get(0).get('content').toString() === textA);
  assert.equal(docB.getArray('blocks').get(0).get('content').toString(), textA);
  console.log('   OK (snapshot restored across live tabs)');

  // Clean up test document & sockets
  detA2();
  detB2();
  sockA2.disconnect();
  sockB2.disconnect();
  sockV.disconnect();
  docA.destroy();
  docB.destroy();
  docV.destroy();

  await api(`/api/documents/${docId}`, { method: 'DELETE' }, a.token);
  console.log('\n✅ ALL E2E CHECKS PASSED!');
}

main().catch((err) => {
  console.error('\n❌ SMOKE TEST FAILED:', err);
  process.exit(1);
});
