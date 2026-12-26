import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import { fileURLToPath } from 'node:url';
import { env } from './env.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let memoryServer = null;
let dbMode = 'unconnected';

export function getDbMode() {
  return dbMode;
}

export async function connectDatabase() {
  mongoose.set('strictQuery', true);

  if (env.mongodbUri) {
    try {
      await mongoose.connect(env.mongodbUri, {
        serverSelectionTimeoutMS: 5000
      });
      dbMode = 'mongodb-uri';
      console.log(`[db] Connected to MongoDB at configured MONGODB_URI`);
      return dbMode;
    } catch (err) {
      console.warn(`[db] Failed to connect to MONGODB_URI: ${err.message}`);
      if (!env.useMemoryDbFallback) {
        throw err;
      }
      console.warn('[db] Falling back to embedded MongoMemoryServer...');
    }
  } else {
    // Try local default mongod quickly before falling back
    try {
      await mongoose.connect('mongodb://127.0.0.1:27017/syncspace', {
        serverSelectionTimeoutMS: 1200
      });
      dbMode = 'mongodb-local';
      console.log('[db] Connected to local MongoDB (127.0.0.1:27017/syncspace)');
      return dbMode;
    } catch {
      if (!env.useMemoryDbFallback) {
        throw new Error('No MONGODB_URI configured and local MongoDB is unreachable.');
      }
    }
  }

  // Embedded MongoDB fallback with optional disk persistence folder for restarts
  const { MongoMemoryServer } = await import('mongodb-memory-server');
  const dbPath = path.resolve(__dirname, '../../.mongodb-data');
  fs.mkdirSync(dbPath, { recursive: true });

  memoryServer = await MongoMemoryServer.create({
    instance: {
      dbName: 'syncspace',
      dbPath,
      storageEngine: 'wiredTiger'
    }
  });

  const uri = memoryServer.getUri('syncspace');
  await mongoose.connect(uri);
  dbMode = 'mongodb-memory-persisted';
  console.log(`[db] Started embedded MongoDB (persisted at server/.mongodb-data)`);
  return dbMode;
}

export async function disconnectDatabase() {
  await mongoose.disconnect();
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = null;
  }
}
