# Setup

Part 1 runs everything on your own computer. Part 2 puts it on the internet (task S1-6). Never paste a key's value into chat, notes or code; keys live in `.env`, which git ignores.

## Part 1: run it locally

You need Docker Desktop (running) and Node.js 22.13 or newer (22 or 24; the locked packages in `web/` and `tests/` need at least that, and vitest rules out 23). To run the server tests you also need JDK 21. Nothing else.

1. Clone the repo and open a terminal in its folder.
2. Optional: `cp .env.example .env` in the repo root and edit it (server settings only). Every value has a working default, so you can skip this. The website reads its own `web/.env` (copy `web/.env.example`), also optional.
3. Start the server:

   ```
   docker compose up --build
   ```

   The first build takes a few minutes. When it is up, `http://localhost:8080/api/v1/health` shows `{"status":"ok"}`. Port 8080 is published on 127.0.0.1 only, so other computers on your network cannot reach it.
4. Start the website in a second terminal:

   ```
   cd web
   npm install
   npm run dev
   ```

   Open `http://localhost:5173`. The page should say connected. The page checks the server only when it loads and when you press Retry, so after stopping or starting the server, reload or press Retry.
5. Stop everything with `Ctrl+C`, then `docker compose down`.

Tests: server `cd server && ./mvnw test`; website `cd web && npm test`.

Browser tests (they start the website and the Docker container themselves, and stop the container when done):

```
cd web && npm ci
cd ../tests && npm ci
npm test
```

**Warning: the browser tests stop the server container when they finish, so a live site goes offline. Restart it with `docker compose up -d`.** Locally they use Microsoft Edge, so nothing else needs installing. Only with `CI` set (as on GitHub) do they use Playwright's bundled Chromium; then run `npx playwright install --with-deps chromium` first. Failures leave screenshots and traces in `tests/test-results`.

GitHub runs all of these on every push (`.github/workflows/ci.yml`); a failed browser run uploads `tests/test-results` as the `test-results` artifact.

### Settings

| Name | File | Used by | Meaning | Default |
|---|---|---|---|---|
| `ALLOWED_ORIGINS` | `.env` (repo root) | server | Websites allowed to call the API. Comma-separated, wildcards allowed. | `http://localhost:5173` |

The website calls the relative path `/api/v1/...`, so it needs no address setting. Locally, `npm run dev` and `npm run preview` (in `web/`) forward `/api` to `http://localhost:8080`. On Vercel, `web/vercel.json` forwards `/api` to the server's Funnel address. Forwarded requests still carry the website's address as their Origin, so `ALLOWED_ORIGINS` is still required.

Supabase and other services are not used yet (stage 2), so there are no keys for them.

## Part 2: go live (S1-6)

The server keeps running on your Windows laptop. Tailscale Funnel gives it a public HTTPS address, and Vercel hosts the website. The laptop must be on, awake and running `docker compose up` for the site to show connected.

### 0. Accounts

1. Vercel: go to https://vercel.com/signup, choose the free Hobby plan, and click **Continue with GitHub**.
2. Tailscale: go to https://login.tailscale.com/start and sign up with GitHub (or another identity provider). Then download Tailscale for Windows from https://tailscale.com/download, install it, open it from the system tray and click **Log in** with the same account. The tray icon should show the device as connected.

### A. Tailscale Funnel in front of port 8080

Docs: https://tailscale.com/kb/1223/funnel and https://tailscale.com/kb/1311/tailscale-funnel

1. Start the server (`docker compose up --build -d`) and check `http://localhost:8080/api/v1/health` answers.
2. Open PowerShell and run `tailscale funnel --bg 8080`. If PowerShell says `tailscale` is not found, run `& "C:\Program Files\Tailscale\tailscale.exe" funnel --bg 8080` instead (the `&` is required). The same goes for the other `tailscale` commands below. The first time, it prints a link; open it and approve Funnel. That turns on HTTPS certificates and adds the `funnel` attribute to your policy file. (MagicDNS must be on; it is by default. Check under Admin console > DNS.)
3. The command prints your public address, `https://<device>.<tailnet-name>.ts.net`. Write it down; this is the API address. A new address can take up to 10 minutes to start working.
4. Check from your phone with Wi-Fi off: open `https://<device>.<tailnet-name>.ts.net/api/v1/health`.
5. `tailscale funnel status` shows what is exposed. To turn it off: `tailscale funnel --https=443 8080 off`, or `tailscale funnel reset` to clear everything.

`--bg` keeps Funnel on across restarts. Funnel only listens on ports 443, 8443 and 10000, and has bandwidth limits; fine for this project.

### B. Vercel for the website

Docs: https://vercel.com/docs/git and https://vercel.com/docs/deployment-protection

1. In Vercel, click **Add New > Project**, choose the GitHub repo (install the Vercel GitHub app for it if asked, allowing this one private repo), and click **Import**.
2. Before you click Deploy, on the configure page set **Root Directory** to `web` and **Framework Preset** to **Vite**. Without this Vercel publishes the repo's own files and the site shows 404.
3. Click **Deploy**. No environment variables are needed: `web/vercel.json` forwards `/api/*` to the Funnel address and sets the Content Security Policy. The Production Branch is `main`, the default.
4. So a phone is never sent to a Vercel login page (preview links are protected by default), also go to **Settings > Deployment Protection**, turn **Vercel Authentication** off, and Save. Test on the phone with Wi-Fi off, in a private tab.
5. Tell the server which website may call it. In the repo-root `.env` (copy `.env.example` if you have none) set:

   ```
   ALLOWED_ORIGINS=http://localhost:5173,https://<project>.vercel.app
   ```

   Use your project's own address (and any custom domain you add). Do not use `https://*.vercel.app`: it would let anyone's Vercel site call your server. Restart with `docker compose up -d` so it takes effect. List only exact addresses, never a pattern: anyone can register a Vercel name that matches one. Preview links change on every deploy, so leave them out.
6. Open `https://<project>.vercel.app` on your phone off home Wi-Fi. It should say connected. If it says offline: check the laptop is awake, Funnel is on (`tailscale funnel status`), the address in `web/vercel.json` (the `destination` under `rewrites`) matches the Funnel address (changing it needs a new deploy), and `ALLOWED_ORIGINS` matches the website's address exactly.

### If the Tailscale address changes

Edit `web/vercel.json`: replace the host in `destination` (currently `https://speedomak04.tail02ee13.ts.net/api/:path*`) with the new Funnel address, keep `/api/:path*` at the end, commit and push so Vercel redeploys.

### Where each value comes from

| Name | Where you get it |
|---|---|
| Funnel address in `web/vercel.json` | The address `tailscale funnel` prints (or Tailscale Admin console > Machines, your device's name plus the tailnet name under DNS). |
| `ALLOWED_ORIGINS` | Your Vercel project's production address (Vercel project > Domains). |
