import crypto from 'node:crypto';
import dotenv from 'dotenv';

dotenv.config();

export const env = {
  port: Number(process.env.PORT || 5000),
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  mongodbUri: process.env.MONGODB_URI || '',
  jwtSecret:
    process.env.JWT_SECRET ||
    (process.env.NODE_ENV === 'production'
      ? crypto.randomBytes(32).toString('hex')
      : 'syncspace-local-dev-jwt-secret-key-2026'),
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  useMemoryDbFallback: process.env.USE_MEMORY_DB_FALLBACK !== 'false'
};
