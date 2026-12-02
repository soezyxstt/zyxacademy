# Zyx Fly.io Browser and PDF Service

Self-hosted Chromium service for Zyx Academy running on Fly.io (`sin`, scale-to-zero).

It replaces Cloudflare Browser Rendering and Steel for:

- **Diktat PDF rendering (`POST /render`)**: drop-in replacement for `workers/diktat-renderer` via `DIKTAT_RENDERER_URL`.
- **Browser PDF.js and V4 Authoring Verification (`POST /v1/sessions`, `WS /v1/sessions/:id/cdp`, `DELETE /v1/sessions/:id`)**: authenticated remote Chromium CDP sessions via `AUTHORING_VERIFICATION_BROWSER_PROVIDER=fly`.

## Setup on Fly.io

### 1. Install `flyctl` and log in

```bash
curl -L https://fly.io/install.sh | sh
fly auth login
```

### 2. Create the Fly.io app

Pick a globally unique app name (or keep `zyx-browser` if available) and update `app = "..."` in `workers/fly-browser/fly.toml`.

```bash
fly apps create zyx-browser
```

For staging, you can create a separate app such as `zyx-browser-staging` and deploy with `--app zyx-browser-staging`.

### 3. Generate and set the shared secret

```bash
SECRET=$(openssl rand -hex 32)
echo "$SECRET"
fly secrets set SHARED_SECRET="$SECRET" --app zyx-browser
```

Save `$SECRET` for your Next.js / worker environment variables (`DIKTAT_RENDERER_SECRET` and `FLY_BROWSER_SECRET`).

### 4. Deploy from `workers/fly-browser`

Deploy with `--ha=false` for the single-machine pilot (or run `fly scale count 1 --yes -a <app>` after first deploy):

```bash
fly deploy workers/fly-browser --config fly.toml --app zyx-browser --ha=false
```

When scaling beyond one Machine, `POST /v1/sessions` returns `machineId` (`FLY_MACHINE_ID`) and the Zyx client forwards `fly-force-instance-id` on the CDP WebSocket upgrade and `DELETE /v1/sessions/:id` so all session calls route to the owning Machine.

### 5. Verify health and PDF rendering

```bash
curl -s https://zyx-browser.fly.dev/health
```

Expected response:

```json
{
  "ok": true,
  "activeSessions": 0,
  "activeRenders": 0,
  "browserVersion": "151.0.7922.34"
}
```

### 6. Wire Zyx Academy environment variables

Set the following in your staging and production environments (Vercel, Neon worker, or `.env.staging` / `.env.prod`):

```env
# Diktat PDF rendering (replaces Cloudflare Worker DIKTAT_RENDERER_URL)
DIKTAT_RENDERER_URL=https://zyx-browser.fly.dev
DIKTAT_RENDERER_SECRET=<same-SHARED_SECRET>

# Browser PDF.js and V4 Authoring Verification (replaces Cloudflare Browser Run / Steel)
AUTHORING_VERIFICATION_BROWSER_PROVIDER=fly
FLY_BROWSER_URL=https://zyx-browser.fly.dev
FLY_BROWSER_SECRET=<same-SHARED_SECRET>
```

Optional: if you ever upgrade Chromium in `workers/fly-browser/package.json` independently of the root repo, pin the exact reviewed version shown in `/health`:

```env
AUTHORING_VERIFICATION_FLY_BROWSER_VERSION=151.0.7922.34
```

### 7. Run the repository smoke and probe checks

```bash
# Diktat PDF smoke test
bun run staging:diktat-renderer:smoke

# V4 browser CDP + screenshot + PDF probe
bun --env-file=.env.staging scripts/authoring/probe-v4-browser.ts
```

## Scaling and cost notes

- `fly.toml` defaults to `primary_region = "sin"` (Singapore), `memory = "2gb"`, `cpus = 2`, `auto_stop_machines = "stop"`, `auto_start_machines = true`, and `min_machines_running = 0`.
- When idle, the Fly Machine stops automatically and stops accruing compute charges. The first request after idle triggers a ~2 to 4 second cold start.
- To eliminate cold starts during heavy authoring batches, set `min_machines_running = 1` in `fly.toml` and redeploy.
