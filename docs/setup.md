# Setup

Part 1 runs everything on your own computer. Part 2 puts it on the internet (task S1-6). Never paste a key's value into chat, notes or code; keys live in `.env`, which git ignores.

## Part 1: run it locally

You need Docker Desktop (running) and Node.js 22.13 or newer (22 or 24; the locked packages in `web/` and `tests/` need at least that, and vitest rules out 23). To run the server tests you also need JDK 21. The server also needs a Supabase project: the live one (Part 3) for `docker compose`, or the local one (below) for tests and local-only work.

1. Clone the repo and open a terminal in its folder.
2. `cp .env.example .env` in the repo root and fill it in (Part 3 says where each value comes from). The server stops at start if `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `SITE_URL` or the `DATABASE_*` settings are empty. The website reads no root `.env`; for live chat it needs two values of its own (step 4).
3. Start the server (this is the live server, using the live Supabase):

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

   Without the two `VITE_` values the page works but new messages only show after a reload. For live chat create `web/.env.local` (git ignores it) with `VITE_SUPABASE_URL=<the SUPABASE_URL value>` and `VITE_SUPABASE_PUBLISHABLE_KEY=<the SUPABASE_PUBLISHABLE_KEY value>`, then restart `npm run dev`. Open `http://localhost:5173`. The sign-in screen should appear. If the server is off, the page says it can't reach the server, tries again every 12 seconds by itself, and has a Try now button.
5. Stop everything with `Ctrl+C`, then `docker compose down`.

Tests: server `cd server && ./mvnw test`; website `cd web && npm test`.

### Local Supabase (for the server tests and the browser tests)

A Supabase that runs in Docker on your computer, with nothing in it you care about. Ports are 55320-55329 (Windows reserves the default ones). From the repo root:

```
echo [] > supabase/signing_keys.json
npx supabase@2.122.0 gen signing-key --algorithm ES256 --append
npx supabase@2.122.0 start
```

The first two lines make a private signing key once (the file is git-ignored; without it local tokens use the weaker shared-secret kind and the server refuses them). Only login, the Data API, Postgres and Realtime run (`supabase/config.toml` turns off the rest). `npx supabase@2.122.0 stop` stops it. The server tests read its addresses and keys from `npx supabase@2.122.0 status -o env`; nothing is stored. A migration you add under `supabase/migrations/` is applied to a running local Supabase by `npx supabase@2.122.0 migration up` (`db reset` also does it, but empties the database first).

### Local Supabase per stage

Each stage has its own local Supabase, so runs on different stages never wait for each other and a reset on one never touches another. `scripts/with-supabase.sh` picks the stack from the git branch name, points `supabase/config.toml` at it (project_id and ports; do not commit that change), starts it if it is not running, stops it when the last run on it ends (unless `.git/supabase.keep.<stage>` exists, for stage-end runs), and resets it to the branch's migrations. The lock is now per stack: it only queues runs on the same stack.

| Branch | project_id | Ports | API / database |
|---|---|---|---|
| any other branch (shared fallback) | `chat-app` | 55320-55329 | 55321 / 55322 |
| `stage-3` | `chat-app-stage-3` | 55330-55339 | 55331 / 55332 |
| `stage-4` | `chat-app-stage-4` | 55340-55349 | 55341 / 55342 |
| `stage-5` | `chat-app-stage-5` | 55350-55359 | 55351 / 55352 |
| `main` | `chat-app-test` | 55360-55369 | 55361 / 55362 |

`SUPABASE_STAGE=stage-3 scripts/with-supabase.sh ...` forces a stack. Server tests find the right stack on their own (`supabase status` reads the rewritten config). The browser tests still expect 55321, so until `tests/` reads the port from `supabase status`, run them on the shared stack. Stop a stage's stack with `npx supabase@2.122.0 stop` from that worktree. Each stack costs roughly 0.8 GB; stop the ones you are not using.

### Browser tests

```
cd web && npm ci
cd ../tests && npm ci
npm test
```

The local Supabase must be running. Run the browser tests through the script so that runs on other migrations wait for this one: `scripts/with-supabase.sh sh -c 'cd tests && npm test'`. `npm test` runs the parallel specs first (2 workers by default; `E2E_WORKERS=6` to change it; 2 and 6 took about the same time on the laptop, 288 s and 276 s), then `demo.spec.ts` (the shared Alice and Bob accounts), `connection.spec.ts` and the Postgres Changes test, one at a time. `npm run test:smoke` runs only the tests tagged `@smoke` (one set per stage, five flows for stage 2, about 2 minutes); run the full suite once at the end of a stage.

The ports come from `supabase status` (`tests/support/local.ts`), so a stage's own stack works (see "Local Supabase per stage"). The shared stack, 55321 and 55322, is the fallback. `tests/support/web-build.mjs` rebuilds `web/dist` only when `web/src`, `web/public`, the config, the lock file or the Supabase address and key changed. A second browser run in another worktree waits for the first (`.git/e2e.lock`). To run only some specs, from `tests/`: `npx playwright test e2e/chat.spec.ts`, which runs at both widths. The browser tests use port 18080 for their own server and the ports above for Supabase. Before the first test, `tests/support/setup.ts` asks it for its values once (kept only in memory, never written or printed) and builds the test server's image once, so each test only starts and stops the container. The tests start the website and their own server container, and remove nothing of yours:

- The test server is a separate Compose project, `chat-app-e2e` (`tests/docker-compose.yml`), on `http://127.0.0.1:18080`. It uses only local Supabase values, never reads the repo's `.env`, and never touches the live `chat-app-server-1` or port 8080. The live site keeps running while they run.
- The website for the tests is started with `API_PROXY_TARGET=http://127.0.0.1:18080`. (`web/vite.config.ts` forwards `/api` to `API_PROXY_TARGET`, default `http://localhost:8080`.) They never reuse a dev server that is already running, so stop yours first: the test run fails at once if port 5173 is taken.
- Inside the container, the local Supabase's API and database ports (from `supabase status`; 55321 and 55322 on the shared stack) are forwarded to your computer by a small `alpine/socat` helper container. The server insists a token's issuer equals `SUPABASE_URL`, and local tokens say `http://127.0.0.1:55321/auth/v1`, so the server must see Supabase at exactly that address.
- To use this server by hand: `docker compose -p chat-app-e2e -f tests/docker-compose.yml --env-file tests/support/compose.env up -d --build` with `E2E_DATABASE_PASSWORD`, `E2E_PUBLISHABLE_KEY` and `E2E_SECRET_KEY` set to the local values from `supabase status -o env` (`DATABASE_URL`'s password, `PUBLISHABLE_KEY`, `SECRET_KEY`), then `API_PROXY_TARGET=http://127.0.0.1:18080 npm run dev` in `web/`. Remove it with the same command ending in `down`. Always keep the `-p` and `-f` flags: a plain `docker compose down` would stop the live server.

Locally they use Microsoft Edge, so nothing else needs installing. Only with `CI` set (as on GitHub) do they use Playwright's bundled Chromium; then run `npx playwright install --with-deps chromium` first. Failures leave screenshots and traces in `tests/test-results`.

GitHub runs all of these on every push (`.github/workflows/ci.yml`). The server and browser jobs start the local Supabase themselves (`.github/actions/local-supabase`) with a signing key made during the run, so no secrets are stored in GitHub. A failed browser run uploads `tests/test-results` as the `test-results` artifact.

### Settings

| Name | File | Used by | Meaning | Default |
|---|---|---|---|---|
| `ALLOWED_ORIGINS` | `.env` (repo root) | server | Websites allowed to call the API. Comma-separated, wildcards allowed. | `http://localhost:5173` |

The website calls the relative path `/api/v1/...`, so it needs no server address. Only live chat needs the two `VITE_SUPABASE_*` values (Part 3, step 9). Locally, `npm run dev` and `npm run preview` (in `web/`) forward `/api` to `http://localhost:8080`. On Vercel, `web/vercel.json` forwards `/api` to the server's Funnel address. Forwarded requests still carry the website's address as their Origin, so `ALLOWED_ORIGINS` is still required.

`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `SITE_URL`, `DATABASE_URL`, `DATABASE_USER`, `DATABASE_PASSWORD` and `FEATURED_USERNAME` are explained in `.env.example` and in Part 3. `SITE_URL` is the website's address: the server builds every address it gives out from it (never from the request) and accepts refresh and logout calls only when their Origin is exactly that address. For local use it is `http://localhost:5173`. `SUPABASE_SECRET_KEY` is required: the demo login (`POST /auth/demo`) uses it, and it goes only to Supabase's admin API, never into logs, errors or answers. `SUPABASE_TIMEOUT_SECONDS` is optional (default 5; `docker-compose.yml` passes it on). `FEATURED_USERNAME` is optional: the username of the account listed first when someone opens people search with nothing typed (for example your own, so a new visitor finds you); empty means nobody is suggested. `DEMO_EMAIL_DOMAIN` is optional (default `demo.chat-app.invalid`): the demo accounts get addresses like `alice@<that domain>`, and no email is ever sent to them.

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
3. Click **Deploy**. No environment variable is needed for the API: `web/vercel.json` forwards `/api/*` to the Funnel address and sets the Content Security Policy. (Live chat adds two build-time values; see Part 3, step 9.) The Production Branch is `main`, the default.
4. So a phone is never sent to a Vercel login page (preview links are protected by default), also go to **Settings > Deployment Protection**, turn **Vercel Authentication** off, and Save. Test on the phone with Wi-Fi off, in a private tab.
5. Tell the server which website may call it. In the repo-root `.env` (copy `.env.example` if you have none) set:

   ```
   ALLOWED_ORIGINS=http://localhost:5173,https://<project>.vercel.app
   ```

   Use your project's own address (and any custom domain you add). Do not use `https://*.vercel.app`: it would let anyone's Vercel site call your server. Restart with `docker compose up -d` so it takes effect. List only exact addresses, never a pattern: anyone can register a Vercel name that matches one. Preview links change on every deploy, so leave them out.
6. Open `https://<project>.vercel.app` on your phone off home Wi-Fi. The sign-in screen should appear. If it says it can't reach the server: check the laptop is awake, Funnel is on (`tailscale funnel status`), the address in `web/vercel.json` (the `destination` under `rewrites`) matches the Funnel address (changing it needs a new deploy), and `ALLOWED_ORIGINS` matches the website's address exactly.

### If the Tailscale address changes

Edit `web/vercel.json`: replace the host in `destination` (currently `https://speedomak04.tail02ee13.ts.net/api/:path*`) with the new Funnel address, keep `/api/:path*` at the end, commit and push so Vercel redeploys.

### Where each value comes from

| Name | Where you get it |
|---|---|
| Funnel address in `web/vercel.json` | The address `tailscale funnel` prints (or Tailscale Admin console > Machines, your device's name plus the tailnet name under DNS). |
| `ALLOWED_ORIGINS` | Your Vercel project's production address (Vercel project > Domains). |

## Part 3: the live Supabase project (stage 2)

Supabase holds the accounts and the database. Menu names below are from Supabase's current dashboard (https://supabase.com/dashboard); if one has moved, search for it in the project's search box. Docs: https://supabase.com/docs/guides/auth/signing-keys, https://supabase.com/docs/guides/getting-started/api-keys, https://supabase.com/docs/guides/auth/redirect-urls.

You need your website's address below, written `<website>` (for example `https://<project>.vercel.app`). `<project-ref>` is the short id in your Supabase project's address.

### 1. Create the project

1. https://supabase.com/dashboard > **New project**. Pick a region near you and a strong database password. Save the password in `.env` as `DATABASE_PASSWORD` right away.
2. `SUPABASE_URL` is `https://<project-ref>.supabase.co`: **Project Settings > Data API > Project URL**.

### 2. Check the JWT signing key is asymmetric

**Project Settings > JWT Keys > JWT Signing Keys** tab. The **Current key** must be **ECC (P-256)** (or RSA). If it says **Legacy HS256 (Shared Secret)**, click **Migrate JWT secret**, then on the new standby key click **Rotate keys**. The server refuses HS256 tokens, so with a shared-secret key every login would fail. Check from your computer (this prints only public keys): open `https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json`; it must list a key with `"alg":"ES256"` (or `RS256`).

### 3. Apply the database tables

The tables are the files in `supabase/migrations/`. Apply them once, and again after any new migration is added (the second file, `20261208010000_demo_accounts.sql`, reserves the usernames `alice` and `bob` and renames anyone who already has them; `20261208025000_demo_metadata.sql` stops visitors from filling demo accounts' data with junk; `20261208026000_demo_sandboxes.sql` adds the private demo sandboxes, and `20261208027000_remove_shared_demo.sql` deletes the old shared Alice and Bob).

Use the database address and password; `supabase login` is not needed, and it would create a token for your whole Supabase account. Take the **Session pooler** string from step 4 (the same one `.env` uses), and keep the password out of your shell history:

```
read -s -p "Database password: " PGPW; echo          # bash or Git Bash: typing is hidden, nothing is saved
PGPASSWORD="$PGPW" npx supabase@2.122.0 db push --dry-run --db-url "postgresql://postgres.<project-ref>@<pooler host>:5432/postgres?sslmode=require"
PGPASSWORD="$PGPW" npx supabase@2.122.0 db push --db-url "postgresql://postgres.<project-ref>@<pooler host>:5432/postgres?sslmode=require"
unset PGPW
```

PowerShell: `$env:PGPASSWORD = Read-Host -MaskInput "Database password"`, then the same two `db push` commands without the prefix, then `Remove-Item Env:PGPASSWORD`. The address has no password in it, so it is safe to be saved. `--dry-run` lists what would run without changing anything. (Alternative with no CLI: **SQL Editor** > paste each migration file in order > **Run**; but then Supabase does not record it as applied, so use the CLI after that only if you reset the database first.)

### 4. Database connection (session pooler)

Click **Connect** at the top of the project. Under **Connection string**, set **Method** to **Session pooler** (the direct connection is IPv6 only, which Docker Desktop on Windows usually cannot reach). From it fill in `.env`:

- `DATABASE_URL=jdbc:postgresql://<pooler host>:5432/postgres?sslmode=require` (host and port from the string; note the `jdbc:` start and `?sslmode=require` end)
- `DATABASE_USER=postgres.<project-ref>`

### 5. API keys and website address

The server uses the new key kinds only. **Project Settings > API Keys**:

- `SUPABASE_PUBLISHABLE_KEY`: the **Publishable key** tab, the key starting `sb_publishable_`.
- `SUPABASE_SECRET_KEY`: the **Secret keys** tab > **New secret key** > copy the value (starts `sb_secret_`; shown in full only when you reveal it). It can do anything in the project, so it goes only in `.env`. The server uses it for the demo login (Alice and Bob), only to ask Supabase's admin API for a one-time login, and stops at start if it is empty.
- Never use the **Legacy API Keys** tab (`anon`, `service_role`). They are the old kind, are tied to the shared-secret signing key, and the server does not accept them.
- `SITE_URL` is `<website>` with no trailing slash.

The server stops at start if `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` or `SITE_URL` is empty. Restart it (`docker compose up --build -d`) after changing `.env`.

### 6. Login redirect addresses

**Authentication > URL Configuration**:

- **Site URL**: `<website>`.
- **Redirect URLs** > **Add URL**, add both: `<website>/api/v1/auth/callback` and `http://localhost:5173/api/v1/auth/callback`. (Supabase matches the full address; local development at `http://localhost:5173` goes through the same path because the dev server forwards `/api`.) Remove any other entries.

### 7. GitHub and Google login

**Authentication > Sign In / Providers**. Open **GitHub** and **Google**; each shows a **Callback URL** like `https://<project-ref>.supabase.co/auth/v1/callback`. That address (not the website's) is what GitHub and Google must be told.

- GitHub (https://supabase.com/docs/guides/auth/social-sign-in/auth-github): https://github.com/settings/developers > **OAuth Apps > New OAuth App**. Application name: anything. Homepage URL: `<website>`. Authorization callback URL: Supabase's Callback URL. **Register application**, then **Generate a new client secret**. Paste the **Client ID** and **Client Secret** into Supabase's GitHub provider, switch **Enable Sign in with GitHub** on, and **Save**.
- Google (https://supabase.com/docs/guides/auth/social-sign-in/auth-google): https://console.cloud.google.com > create or pick a project > **Google Auth Platform** (older name: APIs & Services > OAuth consent screen): set it up (External, app name, support email), then **Clients > Create client**, type **Web application**. Leave **Authorized JavaScript origins** empty (the website never talks to Google; the server's login goes through Supabase). Under **Authorized redirect URIs** add Supabase's Callback URL. Copy the **Client ID** and **Client secret** into Supabase's Google provider, switch it on, and **Save**. Leave **Skip nonce checks** off.

These secrets live only in the Supabase dashboard, not in `.env`.

### 8. Turn off email sign-in

People log in only with GitHub or Google. Still on **Authentication > Sign In / Providers**, open **Email** and switch **Enable Email provider** off, then **Save**.

Know what this does before you do it: it turns the whole email login method off, not just sign-up. Tried on the local Supabase: a new sign-up is refused ("Email signups are disabled") and an existing user's email-and-password login is refused too ("Email logins are disabled"). Accounts that log in through GitHub or Google are not affected. Do not use **Allow new users to sign up** instead: it also refuses first-time GitHub and Google logins, so nobody new could join.

The demo accounts Alice and Bob are not affected either, because they do not log in by email or password. The server creates them itself the first time someone presses their button (nothing for you to run), and logs in by asking Supabase's admin API for a one-time login with the secret key. This was tried on the local Supabase with the Email provider switched off: the one-time login still works, a visitor's own email, password or sign-up call is refused. So switching Email off is safe, and it is what stops strangers signing up by email. If you do it before anyone has pressed a demo button, that still works: the accounts are created by the admin API, which ignores the switch.

If the live project ever refuses the demo addresses (the server logs `Supabase Auth answered 422 ... email_address_invalid`, or `invalid_email_dns`), set `DEMO_EMAIL_DOMAIN` in `.env` to a domain that has an A or MX record, such as your website's host name, and restart the server. The accounts are put right automatically at the next login.

**Demo sandboxes.** Every visitor who presses "Try as Alice" or "Try as Bob" gets a private Alice and Bob, with the sample chat, in a sandbox that holds only those two. Sandbox accounts find and message only each other, never real people or other sandboxes (the database function `private.same_sandbox`, called by the server everywhere people are found or linked). The browser's `__Host-sandbox` cookie (a random key; the database keeps only its hash) takes it back to its own sandbox, until it logs out: logging out ends the demo, and the last browser out deletes the sandbox. One browser is one person at a time, so to be both, open the share link in a private window. "Share" gives a link that lets another browser join (asking again replaces the link). A sandbox with no login and no message for 24 hours is deleted by the server every 15 minutes, with its chats and its two Supabase accounts. Limits: 20 new sandboxes per hour per visitor address (429 with `Retry-After`) and 500 sandboxes in total (503 with `Retry-After`). The visitor address is `X-Real-IP`, which Vercel sets when it forwards `/api` (Tailscale Funnel overwrites `X-Forwarded-For`, which is only the fallback); someone who reaches the server directly could invent it and dodge the per-address limit, but not the total.

**Rate limits that apply (Supabase's defaults, Authentication > Rate Limits).** Every demo login is one call to `/auth/v1/verify`, limited to 30 per 5 minutes per IP address, and everyone shares this computer's address, so at most 30 demo logins in any 5 minutes (a busy minute gets 503 with `Retry-After`; the website should wait and try again). Page loads (refresh) use `/auth/v1/token`: 150 per 5 minutes per address. The admin call that makes the one-time login (`generate_link`) has no listed limit. Raise "Rate limit for token verifications" there if a demo day needs more. Your own project's numbers are shown on that page.

### 9. Live updates (Realtime)

New messages reach the browser through Supabase Realtime. The server announces them with the secret key from step 5 (nothing more to set on the server); browsers may only listen, and only on their own private channel `user:<their id>`. Both rules live in the migration `20261208020000_realtime_privacy.sql`, which step 3's `db push` applies. It only adds policies on `realtime.messages` (Supabase lets the `postgres` role do that; it never runs `ALTER TABLE` there, which would fail), so it works on the live project without extra rights. Docs: https://supabase.com/docs/guides/realtime/authorization.

1. Do step 3 again so `db push` applies the new migration.
2. Turn off public channels: **Realtime > Settings** (https://supabase.com/dashboard/project/_/realtime/settings) > **Allow public access to channels** off > **Save**. This is not needed for privacy (a test proves nothing sent on a public channel of the same name reaches a private one, and the migration refuses every browser send), but with it on, anyone holding the publishable key can open public channels and use up the free plan's 200 connections and 100 messages a second. Saving disconnects connected browsers once. (Not checked on the local Supabase, whose switch could not be flipped from outside.)
3. Never switch on the per-table **Realtime** toggle for `profiles`, `conversations`, `conversation_members` or `messages` (Database > Tables). The migration removes them from the publication if they are there, but a toggle after that would undo it.
4. The website needs the project address and the publishable key at build time, named `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`: add both in Vercel (project > Settings > Environment Variables, environment **Production**, type **Config** (not Sensitive: the build must read them)) with the **Project URL** and the **Publishable key** from step 5. The publishable key is meant to be public; never put the secret key there. The Content Security Policy in `web/vercel.json` must list `wss://<project-ref>.supabase.co` in `connect-src`, and nothing broader.

Free plan limits (https://supabase.com/docs/guides/realtime/limits): 200 concurrent connections (one per open browser tab), 100 messages a second (one message to two people counts as 2), 100 channel joins a second, 100 channels per connection, 256 KB per message. A 1-to-1 chat uses one connection per open tab and one channel each.

### GitHub token (optional, for the repo viewer)

The server reads public repos through GitHub's API (`/api/v1/repos/...`, `/api/v1/github/preview`). Without `GITHUB_TOKEN` it still starts and everything else works; the viewer then uses GitHub's no-token limit (60 requests an hour for the whole server). Cached answers help, but a busy day shows "try later" (503 `github_unavailable`) for repos not seen recently, and the repo overview is built from 4 small requests instead of 1. With a token the limit is 5000 an hour.

Make a token that can see nothing private:

1. Sign in to GitHub as your own account, then Settings > Developer settings > Personal access tokens > **Fine-grained tokens** > Generate new token. (Never a classic token: classic tokens can reach private repos.)
2. Name it `chat-app-server`, set an expiry (a year is the longest that suits you), and under **Repository access** choose **Public repositories (read-only)**.
3. Add **no** permissions (leave every list at "No access"). Public data needs none.
4. Generate, copy the token once, and put it in `.env` as `GITHUB_TOKEN=...`. Then `docker compose up -d --build`.
5. Check: a private repo of yours opened in the app must say the repo was not found. If it opens, the token is wrong: delete it and redo step 1.

When it expires or is revoked GitHub answers 401; the server logs "GitHub rejected GITHUB_TOKEN" and the viewer says "try later" until you replace it.

### 10. Files (Storage, stage 4)

Attachments live in one **private** Storage bucket named `attachments`. The migration `20261209020000_attachments.sql` (applied by step 3's `db push`) makes the table and the bucket (private, 50 MiB per file, only the allowed types) and adds no policy on `storage.objects`, so browsers cannot list, read or write it: they only use short links the server makes with the secret key. Nothing more to set on the server. Docs: https://supabase.com/docs/guides/storage.

1. Do step 3 again so `db push` applies the new migration.
2. Check the bucket: **Storage** in the dashboard lists `attachments` as **Private**. If it does not, `db push` ran before Storage existed on the project: create it by hand (private, file size limit 50 MiB) or run the `insert into storage.buckets ...` part of the migration in the SQL editor.
3. **Project Settings > Storage > Global file size limit** must be at least 50 MiB (the free plan's own maximum is 50 MiB; 50 MiB is also the bucket's limit). Never make the bucket public and never add a policy on `storage.objects`.
4. The Content Security Policy in `web/vercel.json` must list the project address in `img-src` and `media-src` (file previews, audio, video) and in `connect-src` (uploads, downloads), as `https://<project-ref>.supabase.co`. The Supabase `wss://` entry stays.
5. A server that is running keeps working with Storage off: only uploads and file views fail (503).

### Upgrading the live site (from stage 1)

Do these in order. Pushing `main` before the server is upgraded breaks the live site, because the new website calls login and chat routes that the old server does not have.

1. Check the signing key (step 2): the JWKS address must list `ES256` or `RS256`.
2. Apply the database changes (step 3): `db push --dry-run`, read the list, then `db push`.
3. In Supabase: **Authentication > URL Configuration** redirect addresses (step 6), and **Realtime > Settings > Allow public access to channels** off (step 9, item 2).
4. Fill in `.env` (steps 4 and 5, and `ALLOWED_ORIGINS`/`SITE_URL`), and in Vercel add `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (Production, type Config; step 9, item 4).
5. Build and restart the server: `docker compose up --build -d`.
6. Check it. The health call: `curl -s http://localhost:8080/api/v1/health` shows `{"status":"ok"}`. A demo login (it prints only the status; the answer holds a token, so it is thrown away): `curl -s -o /dev/null -w "%{http_code}
" -X POST http://localhost:8080/api/v1/auth/demo -H "Origin: <website>" -H "Content-Type: application/json" -d '{"username":"alice"}'` must print `200`.
7. Merge `main` (Vercel deploys the new website).
8. Open the live site in two browsers, log in as Alice in one and Bob in the other, and send a message each way. Then turn off Supabase's Email provider (step 8) and check both again.

### Upgrading the live site (from the shared Alice and Bob to demo sandboxes)

The live site is on stage 2. This replaces the shared accounts, and deletes them: the shared Alice and Bob, their chat, and any chat a real person had with them. Nothing else is touched. Do these in order, so the old server cannot make the shared accounts again after they are removed:

1. Stop the server: `docker compose stop`.
2. Apply the database changes: `db push --dry-run`, check it lists `20261208026000_demo_sandboxes.sql` and `20261208027000_remove_shared_demo.sql`, then `db push` (step 3 above). The second one deletes the two old accounts from Supabase's `auth.users`, with their login sessions.
3. Build and start the new server: `docker compose up --build -d`. It needs no new settings.
4. Check: the health call, then `curl -s -o /dev/null -w "%{http_code}
" -X POST http://localhost:8080/api/v1/auth/demo -H "Origin: <website>" -H "Content-Type: application/json" -d '{"username":"alice"}'` prints `200`. In the SQL editor, `select count(*) from auth.users where id in ('a11ce000-0000-4000-8000-000000000001','b0b00000-0000-4000-8000-000000000002')` must be 0.
5. Merge the website change that uses sandboxes (S2-16). Visitors who are logged in as the old Alice or Bob are logged out (their accounts are gone) and see the sign-in page.

### Where each value comes from (Supabase)

| Name | Where you get it |
|---|---|
| `SUPABASE_URL` | Project Settings > Data API > Project URL |
| `DATABASE_URL`, `DATABASE_USER` | Connect > Connection string > Method: Session pooler |
| `DATABASE_PASSWORD` | The password you set when creating the project (Project Settings > Database to reset it) |
| `SUPABASE_PUBLISHABLE_KEY` | Project Settings > API Keys > Publishable key |
| `SUPABASE_SECRET_KEY` | Project Settings > API Keys > Secret keys |
| `SITE_URL` | Your Vercel project's production address |
| GitHub and Google client ID and secret | GitHub OAuth App and Google Cloud client (step 7); pasted into Supabase only |

## Part 4: Kafka (stage 4)

Kafka carries background events (push notifications later) and is optional: chat saves to Postgres first and works the same with Kafka off, stopped or crashed. Every new message, edit, delete and membership change also writes a row to the `outbox_events` table in the same transaction (migration `20261208070000_outbox_events.sql`, applied by step 3 above). The server's publisher sends the rows to the topic `chat.events`, keyed by chat id so one chat's events stay in order.

**Without Kafka** (the default): leave `KAFKA_BOOTSTRAP_SERVERS` empty or unset and run `docker compose up -d` as before. Unsent rows wait in the table and are deleted after 7 days.

**With Kafka**: it is a compose service in the profile `kafka`, so plain `docker compose up` does not start it.
1. In `.env` set `KAFKA_BOOTSTRAP_SERVERS=kafka:9092`. This is an address, not a secret; there is no key to get.
2. `docker compose --profile kafka up -d` (starts both; add `--build server` if the server image changed). To stop only Kafka: `docker compose stop kafka`; the server keeps working and the backlog drains when it returns.
3. Memory: the broker runs with a 256 MB Java heap and the container is capped at 640 MB. Measure it with `docker stats --no-stream`.
4. From the host (to look at events) it listens on `127.0.0.1:9094` only.

Settings (all optional, server environment): `app.outbox.poll-ms` 500, `app.outbox.batch` 100, `app.outbox.keep-sent-hours` 24 (sent rows are deleted after this), `app.outbox.max-age-hours` 168 (unsent rows older than this are dropped with a warning; chat is unaffected, but a push for them is never sent), `app.kafka.topic` chat.events.

Test with a real Kafka: `scripts/kafka-e2e.sh` (starts a throwaway Kafka on port 19094, stops and restarts it mid-test, removes it). Run it on its own. The normal server tests use a fake Kafka and need no Docker.

## Part 5: Push notifications through Firebase (stage 4)

A push goes only to a person who allowed notifications (their browser or phone registered with `POST /api/v1/devices`), is offline (no open app for two minutes), and has not set do-not-disturb. It carries the sender's name and a count, never message text. Messages from one person in one chat are grouped: the first goes at once, then at most one push per five minutes ("Alice sent 3 messages"). Push is optional: with no key, chat works the same, people can still allow notifications, but nothing is sent (the register call answers `push_available: false`).

You need a Google account. Firebase's free plan (Spark) covers Cloud Messaging; no card is needed.

1. Open https://console.firebase.google.com and click **Create a project** (or **Add project**). Name it, for example, `chat-app`. Turn Google Analytics off. Click **Create project**, then **Continue**.
2. Click the gear next to **Project Overview**, then **Project settings**, then the **Service accounts** tab. Click **Generate new private key**, then **Generate key**. A `.json` file downloads. This file is a secret: keep it outside the repo, never commit it, never paste it in a chat.
3. Turn the file into one line of base64. In PowerShell, from the folder holding the file (replace the file name):
   `[Convert]::ToBase64String([IO.File]::ReadAllBytes("chat-app-firebase-adminsdk.json")) | Set-Clipboard`
4. Open `.env` in the repo root and add one line, pasting from the clipboard: `FIREBASE_CREDENTIALS_BASE64=` followed by the pasted text. (The name is already in `.env.example`.) Then delete the downloaded `.json` file, or keep it somewhere private.
5. Restart the server: `docker compose up -d --build server`. If the key is wrong, the server log says "FIREBASE_CREDENTIALS_BASE64 is set but not a usable service account key; push is off" and chat is unaffected.
6. Still in Project settings, **General** tab, scroll to **Your apps**, click the web icon `</>`, name the app, leave Firebase Hosting off, click **Register app**. Copy these four values from the `firebaseConfig` shown (they are public, not secret) for the website's notification prompt (task S4-12; nothing reads them yet): `apiKey`, `projectId`, `messagingSenderId`, `appId`.
7. Same page, **Cloud Messaging** tab, **Web configuration**, **Web Push certificates**, click **Generate key pair**. Copy the **Key pair** (public) value.
8. For S4-12, these go into `web/.env.local` and the Vercel project's Environment Variables, under the names `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`, `VITE_FIREBASE_VAPID_KEY`. The CSP in `web/vercel.json` will need Firebase's addresses added by S4-12.

Needs Kafka (Part 4): pushes are triggered by the events on `chat.events`. With `KAFKA_BOOTSTRAP_SERVERS` empty no push is ever sent.

When Firebase is down or its free limit is reached, or it refuses the key, waiting pushes are retried every minute for up to an hour, then dropped; chat is unaffected. A device Firebase reports as dead (logged out, app removed) is switched off. Settings (optional): `app.push.group-seconds` 300, `app.push.max-age-seconds` 3600, `app.push.retry-seconds` 60, `app.push.poll-ms` 5000.

## Part 6: Redis hot copy of active chats (stage 4)

When someone opens a chat, the server can answer from a Redis copy of the chat's newest 50 messages instead of asking Postgres. It is optional: with Redis off, stopped or broken, chat reads Postgres and works the same (a dead Redis costs one slow call, then the server leaves it alone for 30 seconds). Postgres is always saved first. Who may read is always checked in Postgres, never from Redis, and the copy is used only while the chat's `last_seq` and `change_seq` are unchanged, so an edit, delete, new message or removal never shows a stale page.

**Without Redis** (the default): leave `REDIS_URL` empty.

**With Redis**: a compose service in the profile `redis`.
1. In `.env` set `REDIS_URL=redis://redis:6379` (an address, not a secret).
2. `docker compose --profile redis up -d` (add `--build server` if the server image changed). Redis keeps data in memory only, capped at 48 MB (64 MB container); a restart just empties the cache.

Settings (server environment, optional): `REDIS_TTL_SECONDS` 3600 (a copy expires after this long even if unchanged), `app.redis.pause-ms` 30000.

Test with a real Redis: `scripts/redis-e2e.sh` (throwaway Redis on port 16379, stopped and restarted mid-test). The normal server tests use a fake store and need no Docker.
