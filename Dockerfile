# Build & serve SyncSpace (Node.js + Socket.IO + React static bundle)
FROM node:20-alpine AS builder
WORKDIR /app

COPY client/package*.json ./client/
RUN npm install --prefix client

COPY client ./client
RUN npm run build --prefix client

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY server/package*.json ./server/
# Skip optional mongodb-memory-server download in production container
RUN npm install --prefix server --omit=dev --omit=optional

COPY server ./server
COPY --from=builder /app/client/dist ./client/dist

EXPOSE 5000
CMD ["npm", "start", "--prefix", "server"]
