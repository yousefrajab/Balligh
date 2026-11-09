# بلّغ — one image: builds the web app, then runs the API, which also serves the site.
# Used by docker-compose.yml (with MariaDB and Caddy for HTTPS). See docs/DEPLOY.md.
FROM node:24-bookworm-slim

# Prisma needs OpenSSL; CA certificates for calls to Gemini, SMTP and push services.
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Dependencies first (cached while only source code changes).
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN npm ci --no-audit --no-fund

COPY . .
RUN npm run build -w web \
 && npm run db:generate -w @balligh/api \
 && mkdir -p /data/uploads && chown -R node:node /data /app/apps/api

ENV NODE_ENV=production \
    PORT=4000 \
    STATIC_DIR=/app/apps/web/dist \
    UPLOAD_DIR=/data/uploads

USER node
WORKDIR /app/apps/api
EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=40s \
  CMD node -e "fetch('http://localhost:4000/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# Apply database migrations, then start (exec: the server receives stop signals directly).
CMD ["sh", "-c", "npx prisma migrate deploy && exec node --import tsx src/server.ts"]
