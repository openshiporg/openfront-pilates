# Docker

`docker/Dockerfile` builds a production image of this app. It sits in `docker/` rather than the repository root so the
**Deploy on Railway** button keeps using Railway's normal builder and `railway.toml`: Railway only picks up a
Dockerfile automatically when it sits at the root.

## Build

From the repository root:

```bash
docker build -f docker/Dockerfile -t openfront-pilates .
```

Values the browser needs are baked in at build time; pass the ones you use:

```bash
docker build -f docker/Dockerfile -t openfront-pilates \
  --build-arg NEXT_PUBLIC_STRIPE_KEY=pk_... \
  .
```

`next build` runs with a 6 GB Node heap (`--build-arg NODE_BUILD_MEMORY_MB=...` to change it); give Docker at
least 8 GB of memory.

## Run

```bash
docker run --rm -p 3000:3000 \
  -e DATABASE_URL=postgresql://user:pass@host:5432/openfront-pilates \
  -e SESSION_SECRET=$(openssl rand -hex 32) \
  -v openfront-pilates-uploads:/data/uploads -e UPLOAD_DIR=/data/uploads \
  openfront-pilates
```

The container applies pending migrations, then starts the server on `PORT` (default 3000). Open
`http://localhost:3000/dashboard` to create the first admin. Then click **Get started** in the dashboard to load the
sample data.

Publish the same port the server listens on (`-p 3000:3000`, or `-p 8080:8080 -e PORT=8080`). The dashboard's
server-side auth check calls back to the request's own host, so a remapped port such as `-p 8080:3000` leaves
those apps unable to reach `/dashboard/init`.

A Postgres on your own machine is reachable as `host.docker.internal` from Docker Desktop/OrbStack. For
everything in containers:

```bash
docker network create openfront-pilates
docker run -d --name openfront-db --network openfront-pilates -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=openfront-pilates postgres:17
docker run --rm -p 3000:3000 --network openfront-pilates \
  -e DATABASE_URL=postgresql://postgres:postgres@openfront-db:5432/openfront-pilates \
  -e SESSION_SECRET=$(openssl rand -hex 32) \
  -v openfront-pilates-uploads:/data/uploads -e UPLOAD_DIR=/data/uploads \
  openfront-pilates
```

Uploaded photos are kept in `UPLOAD_DIR` on the server's disk (mount a volume there so they outlive a redeploy), or in
an S3-compatible bucket when `S3_BUCKET_NAME`, `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` are set (`S3_REGION` and
`S3_ENDPOINT` as your provider needs; pass `S3_BUCKET_NAME` and `S3_ENDPOINT` as build args too, for image hosts).
Any other settings this app requires in production are listed in its main README and `.env.example`.

## How it stays in step with Railway

`docker/railway-command.mjs` reads `buildCommand` and `startCommand` from `railway.toml`, so the image builds and
starts exactly like the Railway deploy. `docker/build.env` (only in repos that need it) holds extra build-only
values that the production config check requires while `next build` runs. They are never copied into the image.
