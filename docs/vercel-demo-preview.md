# Clinic OS — Vercel Demo Preview

This setup keeps the existing Vercel site and the clinic's real data untouched. It creates a separate demo-only Express service and routes browser `/api/*` requests through a same-origin Vercel Function.

## What this deployment does

- Vercel serves the Vite frontend and proxies `/api/*` to the demo backend.
- Render runs the existing Express server and its isolated SQLite demo database.
- Demo mode is explicitly enabled on the Render service.
- The demo database path is separate from the backend's non-demo database path.
- A generated shared secret prevents direct public access to backend API routes. The Render health check is the only API path exempted.
- No credentials or environment secrets are committed to this repository.

## Create the Render demo service

1. In Render, choose **New → Blueprint** and connect `oodi911/clinic-os`.
2. Select the branch `feat/vercel-demo-backend-deployment` while reviewing this PR, or select the merged branch later.
3. Render reads `render.yaml` and creates `clinic-os-demo-api`.
4. Wait for the service to become healthy. Its public URL will look like `https://clinic-os-demo-api.onrender.com`.
5. In the Render service's **Environment** page, reveal/copy the generated `DEMO_PROXY_SECRET` value. Do not paste it into GitHub or a public message.

The blueprint uses Render's free instance and an ephemeral `/tmp` database for a disposable demo. Data and login sessions can reset when the free service sleeps, restarts, or is redeployed. Do not use this service for real patient data or production operations.

## Connect the Vercel Preview environment only

In Vercel → Clinic OS → Settings → Environment Variables, add these variables for **Preview only** (do not select Production):

| Name | Value |
| --- | --- |
| `BACKEND_URL` | The Render service URL, e.g. `https://clinic-os-demo-api.onrender.com` |
| `DEMO_PROXY_SECRET` | The exact generated secret copied from Render |

Then trigger a new deployment for this feature branch / PR. Vercel will create a Preview URL. Keep the existing Production environment variables and deployment unchanged.

## Verify

Open the new Vercel Preview URL and check:

- `/api/health` returns JSON with `ok: true`.
- `/api/auth/demo-accounts` returns the demo usernames and roles only (never passwords).
- Login, role permissions, and the demo dataset work through the Vercel Preview URL.
- Direct requests to Render API routes (other than `/api/health`) return HTTP 403 without the shared secret.

The backend's `DEMO_PROXY_SECRET` and Vercel's Preview `DEMO_PROXY_SECRET` must match exactly. If they do not, the proxy will return HTTP 403.

## Important limitations

- This is a disposable demo environment, not a production deployment.
- Render's free service may sleep and its filesystem is ephemeral; demo edits may be lost after restarts.
- The demo dataset contains synthetic records. Never import real patient information.
- The PR does not change the Vercel Production deployment or merge itself into `main`.
