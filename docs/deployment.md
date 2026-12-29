# STRATOS deployment

## Frontend (Vercel)

Deploy `frontend/` as the Vercel project root and set `NEXT_PUBLIC_API_BASE` to the public Railway backend URL, without needing a trailing slash. The app defaults to `http://127.0.0.1:8001` for local development.

## Backend (Railway)

The root `railway.json` builds `backend/Dockerfile`; keep the Railway build context at the repository root because the backend imports `backend.app` and uses `data/migrations/001_schema.sql`. Mount a persistent Railway volume at `/data` and configure:

- `STRATOS_DB_PATH=/data/stratos.sqlite`
- `CORS_ORIGINS=https://<your-vercel-domain>,https://<your-custom-frontend-domain>` (comma-separated; custom domains must be listed explicitly)
- `STRATOS_DB_URL=<licensed SQLite snapshot URL>` only when the persistent database is not already present

`STRATOS_DB_URL` may point to a raw `.sqlite` or a `.sqlite.gz` snapshot. The backend downloads it only when the configured database path is absent, validates it, and atomically publishes it. A failed configured download stops startup instead of silently replacing the database with an empty one. Railway's `PORT` is used automatically, with `8001` as the local/default fallback.

Only deploy SQLite snapshots whose distribution is permitted by their data license. Do not bundle or commit raw GRID feeds, compressed event payloads, validation files, or ability supplements; the container copies only the backend application and schema migration.

## Local development

Keep the frontend on `localhost:3001`, the backend on `127.0.0.1:8001`, and the default local CORS origins. `STRATOS_DB_PATH` defaults to the existing `data/cache/stratos.sqlite` location.