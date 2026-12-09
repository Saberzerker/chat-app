# Integrations

Connects the server to outside services: Kafka, Firebase, GitHub and Cloudflare. Also looks after Docker.

Links: [[Agent Plan]] · [[Board]] · [[Rules]] · [[Chat Application System Design]]

## Working On Now

P-14 script half on branch p14-langs (committed), waiting for review. S4-7 on branch s4-7-push (committed, 5dbdf66), waiting for review and for Makarand's Firebase key. S5-4 on stage-5 (committed), waiting for review. S4-6 on stage-4, waiting for review. Per-stage Supabase (S2-14 follow-up) committed on branch supabase-per-stage, waiting for review.

## Next

S1-6 support if asked. Fix any CI problem the Supervisor sends back.

## Done

- P-14 script half (2026-12-09, branch p14-langs): scripts/translate-labels.mjs (run `node --experimental-strip-types scripts/translate-labels.mjs [codes]`) fills web/src/lang/<code>.ts from en.ts with Cloudflare m2m100; only missing labels, so re-runs are cheap and hand fixes stay. Placeholders and GitHub/Google masked as X0, X1 (retry with <0>); a lost token = label left out (English) and listed. Plurals get every Intl form. i18n.ts: 14 LANGUAGES, lazy loading through import.meta.glob. Tests: scripts/tests/translate-labels.test.mjs (node --test), lang.test.ts over every file.

- S4-7 (2026-12-09, branch s4-7-push): push through Firebase. Migration 20261209040000_push_notifications.sql (user_devices, push_state). server/.../push/: PushSender (interface), FirebasePushSender (only Firebase caller; key FIREBASE_CREDENTIALS_BASE64, off when empty), PushConsumer (only reader of chat.events, group "push"), PushService (handle = count per person+chat, flushOnce every 5 s = send), DeviceController (POST /devices, DELETE /devices/{id}, POST /devices/{id}/seen). Rules: online = a device seen in last 120 s (app pings /seen); dnd; first push at once then one per 300 s with count; retry 60 s, drop after 1 h; dead token = device off. Tests: chat/PushTests with a fake sender. docs/setup.md Part 5.

- S1-3: Dockerfile (non-root user app, uid 999), .dockerignore, docker-compose.yml (127.0.0.1 only), root .env.example (ALLOWED_ORIGINS only; VITE_API_URL lives in web/.env), docs/setup.md. Clean compose up: health 200, id uid=999; downed.

- S1-5: .github/workflows/ci.yml (jobs server, web, browser; read-only perms; concurrency cancel; timeouts 15/10/25 min; npm and maven caches; uploads tests/test-results on failure). actionlint clean. Not yet run on GitHub (Supervisor proves pass and failure). docs/setup.md has browser test commands.

- S1 review fixes: setup.md (accounts, Vercel on main with Root Directory web + Vite, Config var, no wildcard origins, Node 22.13, JDK 21, test warning, PowerShell tailscale path, Tailscale 100.x troubleshooting); CorsConfig comment; web/tsconfig.app.json vitest/globals removed.

- S2-12: web/vercel.json (/api rewrite to Funnel address, no CDN caching of API, strict CSP header on every page); Vite dev+preview proxy /api to :8080; VITE_API_URL and web/.env.example removed; Health calls /api/v1/health; setup.md updated. Proved in Edge under the exact CSP: Connected, no console errors.

- S2-5 (2026-12-08): browser tests use their own compose project `chat-app-e2e` (`tests/docker-compose.yml`, port 18080, local Supabase only, `--env-file tests/support/compose.env` so no .env is read; a socat `bridge` container shares its network so the server sees Supabase at 127.0.0.1:55321 = the token issuer). Vite proxy target from `API_PROXY_TARGET` (default 8080); Playwright never reuses a dev server. Real local user's token: GET /me 200 on 18080. CI: `.github/actions/local-supabase` (key made per run). config.toml: edge runtime and analytics off. setup.md Part 3 = live Supabase steps; .env.example updated. Email provider off also blocks existing email-password logins (tried locally).

- S5-1 (2026-12-08): repo viewer in server/.../github/ (GitHubClient = only GitHub caller; GitHubCache = in-memory, swap for Redis in S4-5). Public-only from GitHub's own `private` field on every path; same 404 repo_not_found for private/missing. Results wrap data with fetched_at, age_seconds, stale. Codes: 400 invalid_request, 404 repo_not_found/not_found, 422 too_large (cached, not a 503), 429 rate_limited, 503 github_unavailable. Optional GITHUB_TOKEN (fine-grained, public repos, no permissions; setup.md). Tests use support/FakeGitHub, no Supabase; 27 repo tests, full suite green.

- S5-2 (2026-12-08): repo rooms. Migration 20261208030000_repo_rooms.sql (repo_rooms, join_requests, one-pending partial unique index). chat/RepoRoomService+Controller: GET /me/repos (in github/RepoController), POST /conversations type repo, GET preview, join-requests (POST, GET, PATCH, DELETE to withdraw). Repo room = group rules (Members.group() accepts repo; GroupService.addLocked is the one add path, also used by approve). Event join_request.updated on user:{id}. Withdraw keeps the row (status withdrawn) so the daily limit counts it. Limits: 5 rooms/h, 20 total, 10 open + 20/day requests, 200 pending per room, 7 day wait after a decline. Tests: chat/RepoRoomTests.

- S5-3 (2026-12-08): repo activity. Migration 20261208050000_repo_activity.sql (repo_activity + repo_rooms columns last_viewed_at, baselined_at, checking_until lease, unavailable_at, etags). github/RepoFeed (6 conditional calls per check), chat/RepoActivityService+Controller+Properties+Changed. GET /conversations/{id}/activity, POST .../refresh. Job every 15s checks 5 due rooms (active 150s, idle 30min, dormant never). Rows + posts + etags in one transaction. Realtime event repo_activity. Tests: chat/RepoActivityTests (19).

- S4-6 (2026-12-09): outbox + Kafka. Migration 20261208070000_outbox_events.sql (table locked; triggers on messages and conversation_members write the rows). server/.../outbox/: EventSender (interface), KafkaEventSender (only Kafka caller, one record at a time so order holds), OutboxPublisher (500ms poll, id order, cleanup hourly). Events message.created/edited/deleted, member.added/removed; ids only; consumer dedupes on id. Kafka = compose profile `kafka` (256 MB heap, 640 MB cap, ~330 MB used); off when KAFKA_BOOTSTRAP_SERVERS is empty. scripts/kafka-e2e.sh = real Kafka test, run alone.

- Per-stage Supabase (2026-12-09, branch supabase-per-stage): with-supabase.sh picks project_id `chat-app-<stage>` and ports from the branch (stage-3 5533x, stage-4 5534x, stage-5 5535x, main 5536x; shared stack 5532x for other branches), rewrites config.toml in the working tree (never commit it), starts the stack if down, lock/mutex/applied/users are per stack. Tried: stage-3 started, migrations applied, status shows 55331/55332, old stack untouched. Open: tests/ hardcode 55321 (browser tests); e2e.lock still shared (ports 5173/18080).

- S5-4 (2026-12-09): GET /users/{id}/github in github/RepoController + RepoService.profile (one GraphQL query, privacy:PUBLIC, forks not counted for languages, top 5 as percent). Login = profiles.github_username (already in the initial schema, no migration). No GitHub login, no profile or bad id = 404 not_found without calling GitHub; GitHub says no such user = 404; no GITHUB_TOKEN = 503 github_unavailable (contributions need GraphQL). Cached github.profile-fresh-seconds (default 14400); GitHub down = saved copy with stale and age_seconds (up to 6 h). Tests: chat/GithubProfileTests (6).

## Rules Learned

- m2m100 loses named placeholders like {name} (7 of 48 kept); X0-style tokens survive (47 of 48). Its UI wording is literal ("Sign in" → "señales en"), so generated files need a human pass.

- Vite reads .env only from web/, so VITE_API_URL never goes in the root .env.
- Never run plain `docker compose down`/`stop` for tests: always `-p chat-app-e2e -f tests/docker-compose.yml`, or the live server goes down.
- Vercel Standard Protection leaves production addresses open, so making stage-0 the Production Branch avoids the preview login wall.
- Mute (S4-2) is not in push yet: add it to the "wanted" query in PushService.flushOnce. Web (S4-12) must call POST /devices/{id}/seen about every minute while open, or the person never counts as online.
- Kafka consumers (S4-7): read topic chat.events, key = conversation_id, skip an event whose id you already handled; see OutboxPublisher javadoc.

## Handoff

Compose has one service (server). Redis and Kafka join in stage 4. Funnel and Vercel are not set up yet (S1-6). Tailscale address change: edit destination in web/vercel.json. S2-11 must also pass SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY, SITE_URL in docker-compose.yml (and tests/docker-compose.yml with local values). connect-src in web/vercel.json is not changed: add Supabase's address only if the browser calls it directly.

Repo viewer: calls are listed in RepoController; shapes in github/Api.java. Repo activity: see RepoActivityService javadoc; knobs are repo-activity.* properties. S5-2/S5-3 should call RepoService, not GitHub, so the cache, per-user budget and wait-on-limit apply.
