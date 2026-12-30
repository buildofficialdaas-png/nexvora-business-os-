# NEXVORA V1.0 Production Dockerfile for Google Cloud Run (Bun reproducible build)
FROM oven/bun:alpine AS builder

WORKDIR /app

COPY package.json bun.lock* .npmrc* ./
RUN bun install

COPY . .
RUN bun run build

FROM oven/bun:alpine AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080

COPY package.json bun.lock* .npmrc* ./
RUN bun install --production

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server.ts ./server.ts
COPY --from=builder /app/src ./src
COPY --from=builder /app/firebase-applet-config.json ./firebase-applet-config.json
COPY --from=builder /app/tsconfig.json ./tsconfig.json

EXPOSE 8080

CMD ["bun", "run", "server.ts"]
