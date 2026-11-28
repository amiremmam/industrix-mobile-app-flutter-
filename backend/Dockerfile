# ─────────────────────────────────────────────────────────────────────────────
# INDUSTRIX API — production image for Google Cloud Run.
#
# Build from the REPOSITORY ROOT (the image also serves the static web + admin
# clients):
#   docker build -f backend/Dockerfile -t industrix-api .
#
# Design notes:
#  * Non-root user, read-only-friendly, no build toolchain in the final layer.
#  * No migration and no seed on boot: `npm run migrate` runs as a separate
#    Cloud Run Job under a dedicated step, so a bad migration cannot crash-loop
#    every revision and demo data can never reach production.
#  * No secrets baked in. Everything arrives from Secret Manager at runtime.
# ─────────────────────────────────────────────────────────────────────────────
FROM node:22.20-alpine AS deps
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json* ./
# --omit=dev keeps the runtime image lean; @electric-sql/pglite is a devDependency
# and is never installed into the production image.
RUN npm ci --omit=dev && npm cache clean --force

FROM node:22.20-alpine AS runtime
ENV NODE_ENV=production \
    PORT=8080 \
    LOG_LEVEL=info
WORKDIR /app

# curl is used by the container HEALTHCHECK; tini reaps child processes.
RUN apk add --no-cache curl tini && \
    addgroup -S -g 10001 industrix && \
    adduser -S -u 10001 -G industrix -h /app industrix

COPY --from=deps /app/backend/node_modules ./backend/node_modules
COPY backend/package.json backend/package-lock.json* ./backend/
COPY backend/src ./backend/src
COPY backend/db ./backend/db

# Static clients served by the API (web platform + admin dashboard).
COPY web ./web
COPY admin ./admin
COPY design-tokens.json ./
COPY industrx-professional-logo.png ./

# Writable location for the local storage driver (development only). In staging
# and production STORAGE_DRIVER=supabase and nothing is written here.
RUN mkdir -p /app/backend/data/uploads && chown -R industrix:industrix /app

USER 10001:10001
EXPOSE 8080

# Cloud Run uses /api/v1/ready for traffic gating; this is for plain Docker runs.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD curl -fsS "http://127.0.0.1:${PORT}/api/v1/ready" || exit 1

ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "backend/src/server.js"]
