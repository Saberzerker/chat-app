# Setup

Part 1 runs everything on your own computer. Part 2 puts it on the internet (task S1-6). Never paste a key's value into chat, notes or code; keys live in `.env`, which git ignores.

## Part 1: run it locally

You need Docker Desktop (running) and Node.js 20 or newer. Nothing else.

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

   Open `http://localhost:5173`. The page should say connected. Stop the server and it says offline; start it again and press retry.
5. Stop everything with `Ctrl+C`, then `docker compose down`.

Tests: server `cd server && ./mvnw test`; website `cd web && npm test`.

Browser tests (they start the website and the Docker container themselves, and stop the container when done):

```
cd web && npm ci
cd ../tests && npm ci
npx playwright install chromium   # first time only; add --with-deps on Linux
npm test
```

On this laptop they use Edge. With `CI` set (as on GitHub) they use Playwright's bundled Chromium. Failures leave screenshots and traces in `tests/test-results`.

GitHub runs all of these on every push (`.github/workflows/ci.yml`); a failed browser run uploads `tests/test-results` as the `test-results` artifact.

### Settings

| Name | File | Used by | Meaning | Default |
|---|---|---|---|---|
| `ALLOWED_ORIGINS` | `.env` (repo root) | server | Websites allowed to call the API. Comma-separated, wildcards allowed. | `http://localhost:5173` |
| `VITE_API_URL` | `web/.env` (on Vercel: Environment Variables) | website, at build time | Where the website finds the server. | `http://localhost:8080` |

Supabase and other services are not used yet (stage 2), so there are no keys for them.

## Part 2: go live (S1-6)

The server keeps running on your Windows laptop. Tailscale Funnel gives it a public HTTPS address, and Vercel hosts the website. The laptop must be on, awake and running `docker compose up` for the site to show connected.

### A. Tailscale Funnel in front of port 8080

Docs: https://tailscale.com/kb/1223/funnel and https://tailscale.com/kb/1311/tailscale-funnel

1. Start the server (`docker compose up --build -d`) and check `http://localhost:8080/api/v1/health` answers.
2. Open PowerShell and run `tailscale funnel --bg 8080`. The first time, it prints a link; open it and approve Funnel. That turns on HTTPS certificates and adds the `funnel` attribute to your policy file. (MagicDNS must be on; it is by default. Check under Admin console > DNS.)
3. The command prints your public address, `https://<device>.<tailnet-name>.ts.net`. Write it down; this is the API address. A new address can take up to 10 minutes to start working.
4. Check from your phone with Wi-Fi off: open `https://<device>.<tailnet-name>.ts.net/api/v1/health`.
5. `tailscale funnel status` shows what is exposed. To turn it off: `tailscale funnel --https=443 8080 off`, or `tailscale funnel reset` to clear everything.

`--bg` keeps Funnel on across restarts. Funnel only listens on ports 443, 8443 and 10000, and has bandwidth limits; fine for this project.

### B. Vercel for the website

Docs: https://vercel.com/docs/git and https://vercel.com/docs/deployment-protection

1. In Vercel, click **Add New > Project**, choose the GitHub repo (install the Vercel GitHub app for it if asked, allowing this one private repo), and click **Import**.
2. On the configure page set **Root Directory** to `web`. The framework should show Vite; leave build settings as detected.
3. Open **Environment Variables** and add `VITE_API_URL` = the Funnel address from step A.3 (no trailing slash). Click **Deploy**.
4. Make the first deployment from `stage-0`. `main` has no website yet, so a build from `main` would fail. Go to **Settings > Environments**, click **Production**, open **Branch Tracking**, change the branch to `stage-0`, **Save**, then in **Deployments** use **Create Deployment** with the branch name `stage-0`. Because stage-0 is now the production branch, the site gets the production address `https://<project>.vercel.app`, and Vercel's default Standard Protection does not put a login in front of production addresses. Once `main` has the website, switch Branch Tracking back to `main`.
5. So a phone is never sent to a Vercel login page (preview links are protected by default), also go to **Settings > Deployment Protection**, turn **Vercel Authentication** off, and Save. Test on the phone with Wi-Fi off, in a private tab.
6. Tell the server which website may call it. In the repo-root `.env` (copy `.env.example` if you have none) set:

   ```
   ALLOWED_ORIGINS=http://localhost:5173,https://<project>.vercel.app
   ```

   Use your project's own address (and any custom domain you add). Do not use `https://*.vercel.app`: it would let anyone's Vercel site call your server. Restart with `docker compose up -d` so it takes effect. If you later want preview links to work too, list them by exact name or a pattern tied to your project, such as `https://<project>-*.vercel.app`.
7. Open `https://<project>.vercel.app` on your phone off home Wi-Fi. It should say connected. If it says offline: check the laptop is awake, Funnel is on (`tailscale funnel status`), `VITE_API_URL` matches the Funnel address (changing it needs a redeploy, since it is baked in at build time), and `ALLOWED_ORIGINS` matches the website's address exactly.

### Where each value comes from

| Name | Where you get it |
|---|---|
| `VITE_API_URL` | The address `tailscale funnel` prints (or Tailscale Admin console > Machines, your device's name plus the tailnet name under DNS). |
| `ALLOWED_ORIGINS` | Your Vercel project's production address (Vercel project > Domains). |
