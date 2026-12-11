# syntax=docker/dockerfile:1.7
#
# Openfront container image (Next.js 16 + Keystone 6 + Prisma + PostgreSQL).
#
# This file lives in docker/ on purpose. Railway only auto-detects a Dockerfile at the repository root, so keeping it
# here leaves the "Deploy on Railway" button on its normal builder and the railway.toml commands.
#
# Build from the repository root:
#   docker build -f docker/Dockerfile -t openfront-pilates .
# Run (the database must be reachable from inside the container):
#   docker run --rm -p 3000:3000 \
#     -e DATABASE_URL=postgresql://user:pass@host:5432/db \
#     -e SESSION_SECRET=$(openssl rand -hex 32) \
#     -v openfront-pilates-uploads:/data/uploads -e UPLOAD_DIR=/data/uploads \
#     openfront-pilates
# Then open http://localhost:3000/dashboard to create the first admin.
#
# The image runs the same build and start commands as Railway (docker/railway-command.mjs reads railway.toml), so
# migrations are applied when the container starts, never during the build.

ARG NODE_VERSION=22

FROM node:${NODE_VERSION}-bookworm-slim AS base
# openssl: Prisma's query engine. ca-certificates: outbound HTTPS (payments, S3, SMTP over TLS). tini -g: PID 1 that
# forwards SIGTERM to the whole process group (sh, npm, next) so `docker stop` shuts it down cleanly.
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates tini \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 \
    PATH=/app/node_modules/.bin:$PATH

FROM base AS build
# The whole source goes in before the install because some repos run postinstall scripts (patch-package, asset copies).
# npm ci installs exactly what package-lock.json says, the same tree every time.
COPY . .
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund

# Browser values are inlined by `next build`, and next.config.ts reads S3_* to allow image hosts, so these are
# build arguments. None of them are secrets.
ARG NEXT_PUBLIC_BACKEND_URL=""
ARG NEXT_PUBLIC_SITE_URL=""
ARG NEXT_PUBLIC_STRIPE_KEY=""
ARG NEXT_PUBLIC_PAYPAL_CLIENT_ID=""
ARG S3_BUCKET_NAME=openfront-build
ARG S3_REGION=us-east-1
ARG S3_ENDPOINT=https://s3.us-east-1.amazonaws.com

# The production config check runs while Next collects pages, so the build needs well-formed values. They exist only
# inside this RUN step (never in an image layer) and the database is never contacted. docker/build.env adds any extra
# build-only values one vertical's config check requires.
# `next build` type-checks the whole app; large verticals need more than Node's default heap.
ARG NODE_BUILD_MEMORY_MB=6144
RUN set -eu; \
    export NODE_OPTIONS="--max-old-space-size=${NODE_BUILD_MEMORY_MB}"; \
    export DATABASE_URL="postgresql://build:build@db.invalid:5432/build"; \
    export SESSION_SECRET="$(node -e 'process.stdout.write(require("crypto").randomBytes(32).toString("hex"))')"; \
    export S3_ACCESS_KEY_ID=build-only-access-key S3_SECRET_ACCESS_KEY=build-only-secret-key; \
    if [ -f docker/build.env ]; then set -a; . docker/build.env; set +a; fi; \
    cmd="$(node docker/railway-command.mjs build)"; \
    echo "docker build step: $cmd"; \
    sh -c "$cmd"; \
    node docker/railway-command.mjs start > /app/docker/.start-command; \
    echo "docker start step: $(cat /app/docker/.start-command)"

FROM base AS runtime
ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0
# The runtime keeps the full install: the start command runs `prisma migrate deploy` (prisma is a dev dependency)
# and some verticals run tsx maintenance scripts before `next start`.
COPY --from=build --chown=node:node /app /app
USER node
EXPOSE 3000
# Liveness: the GraphQL endpoint answers even on a fresh database that is still on /dashboard/init.
HEALTHCHECK --interval=30s --timeout=5s --start-period=180s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/graphql',{method:'POST',headers:{'content-type':'application/json'},body:'{\"query\":\"{__typename}\"}'}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "-g", "--"]
CMD ["sh", "-c", ". /app/docker/.start-command"]
