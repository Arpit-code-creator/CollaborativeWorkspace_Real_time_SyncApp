// In-memory presence store per room (tracks live cursors, selections, board pointers, and roles)
export class PresenceStore {
  constructor() {
    // roomKey -> Map<socketId, PresenceEntry>
    this.rooms = new Map();
  }

  join(roomKey, socketId, entry) {
    if (!this.rooms.has(roomKey)) {
      this.rooms.set(roomKey, new Map());
    }
    this.rooms.get(roomKey).set(socketId, {
      ...entry,
      socketId,
      cursor: null,
      pointer: null,
      lastSeen: Date.now()
    });
    return this.getRoomUsers(roomKey);
  }

  updateCursor(roomKey, socketId, cursor) {
    const map = this.rooms.get(roomKey);
    if (!map || !map.has(socketId)) return null;
    const current = map.get(socketId);
    const updated = { ...current, cursor, lastSeen: Date.now() };
    map.set(socketId, updated);
    return updated;
  }

  updatePointer(roomKey, socketId, pointer) {
    const map = this.rooms.get(roomKey);
    if (!map || !map.has(socketId)) return null;
    const current = map.get(socketId);
    const updated = { ...current, pointer, lastSeen: Date.now() };
    map.set(socketId, updated);
    return updated;
  }

  updateUserRole(workspaceId, userId, nextRole) {
    for (const [roomKey, map] of this.rooms.entries()) {
      for (const [socketId, entry] of map.entries()) {
        if (entry.workspaceId === String(workspaceId) && entry.userId === String(userId)) {
          map.set(socketId, { ...entry, role: nextRole });
        }
      }
      void roomKey;
    }
  }

  leave(roomKey, socketId) {
    const map = this.rooms.get(roomKey);
    if (!map) return [];
    map.delete(socketId);
    if (map.size === 0) {
      this.rooms.delete(roomKey);
      return [];
    }
    return this.getRoomUsers(roomKey);
  }

  leaveAll(socketId) {
    const affectedRooms = [];
    for (const [roomKey, map] of this.rooms.entries()) {
      if (map.has(socketId)) {
        map.delete(socketId);
        if (map.size === 0) {
          this.rooms.delete(roomKey);
        }
        affectedRooms.push(roomKey);
      }
    }
    return affectedRooms;
  }

  getRoomUsers(roomKey) {
    const map = this.rooms.get(roomKey);
    if (!map) return [];
    return Array.from(map.values());
  }

  getStats() {
    let totalConnections = 0;
    for (const map of this.rooms.values()) {
      totalConnections += map.size;
    }
    return {
      activeRooms: this.rooms.size,
      totalPresenceEntries: totalConnections
    };
  }
}
