# Tester

Checks finished features in a real browser and creates the sample data.

Links: [[Agent Plan]] · [[Board]] · [[Rules]] · [[Chat Application System Design]]

## Working On Now

S2-14b (branch `test-speed`, worktree `.claude/worktrees/test-speed`), in review: faster tests. Done so far: ports read from `supabase status` (shared stack 55321 is the fallback), web build reuse, the 12-second retry fast-forwarded on the page clock, 2 workers by default, `@smoke` set (`npm run test:smoke`). Server surefire timing not done.

## Next

- S2-14b: server surefire per-class timing and parallel classes (only classes that share no rows: about 25 call `users.deleteAll`).
- S2-14b: the 20 s "never answers" wait in `connection.spec` needs a test-only setting in `web/src` (product task, Supervisor decides).
- S2-10 break-ui report on the Board.
- Stage 3 Tester tasks when their screens start: tag five `@smoke` flows for stage 3.

## Done

- S1-4: Playwright tests in `tests/` (connected, offline with Retry by mouse, recovery with Retry by keyboard), 1440px and 390px.
- S2-14: faster tests, committed (3dc658d, pushed). Parallel phase: fresh users (`tests/support/people.ts`), 2 workers. Serial phase: `demo.spec.ts` (shared Alice and Bob), `connection.spec.ts` (restarts the server), and the Postgres Changes test in `realtime-privacy.spec.ts` (global publication). Full run about 4.9 min (294 s), 74 runs, all passing in the clean run. Web and server tests pass through the script.
- S2-10 (part): `stage2.spec.ts` converted to fresh users and passes at both widths.

- S2-14b (in review): commits on `test-speed`: 06768b8 (ports from status, build reuse, clock retry, E2E_WORKERS), 966597a (Vitest isolate:false, reverted), 6796a4c (@smoke set), 452765a (2 workers, Vitest back to isolated, setup guide). Timings: parallel phase 2 workers 2.0 min, 6 workers 1.7 min; serial 2.8-2.9 min; full suite about 288 s at 2 workers, 276 s at 6; smoke (11 tests) about 103 s. Vitest 15-18 s (16 s before); with isolate:false 9-10 s but shared state between files, so reverted.

## Rules Learned

- (2026-12-07, Tester) Browser tests share one test server (port 18080) and one dev/preview server (port 5173). Two browser runs at once clash, so `scripts/browser-tests.sh` takes `.git/e2e.lock`.
- (2026-12-07, Tester) Edge is used via `channel: "msedge"` locally. With CI set, Playwright's bundled Chromium is used.
- (2026-12-09, Tester) Never run a browser suite through the old `with-supabase.sh` in another worktree while a new run is live: an old copy resets the database mid-run. Symptom: `could not create the test user (500)` and session failures. The new script holds `supabase.lock` while any run is registered, so old copies wait.
- (2026-12-09, Tester) A new person with no chats sees the first-run setup screen, which covers the page (the avatar button is `inert`). Tests that are not about setup mark it done with `skipSetup` in `tests/support/people.ts`.
- (2026-12-09, Tester) A cookie for `http://127.0.0.1` cannot be Secure. Use `localhost` for the served built site.
- (2026-12-09, Tester) The built site's CSP (`web/vercel.json`) lists only the live Supabase in `connect-src`. Browser tests ignore violations for `127.0.0.1:55321` only (`localRealtime` in `tests/support/dist.ts`).
- (2026-12-09, Tester) Realtime's Postgres Changes feed can fail for a short time right after a local database reset. The publication test then failed once and passed when rerun alone (33.6 s). Rerun before calling it a bug.
- (2026-12-09, Tester) `docker compose up` run by parallel workers at once fails to create the network, so Compose calls take a lock directory (`tests/support/server.ts`).

## Handoff

- Tests: `scripts/with-supabase.sh sh -c 'cd tests && npm test'` (full, 2 workers by default, `E2E_WORKERS` to change). Smoke: `npm run test:smoke` (tests tagged `@smoke`). A spec in `tests/e2e/` that matches no project makes the config fail.
- Ports: from `supabase status` in `tests/support/local.ts`; the shared stack is the fallback. Web build reuse: `tests/support/web-build.mjs`.
- Files: `tests/playwright.config.ts`, `tests/support/*.ts`, `tests/docker-compose.yml`, `scripts/browser-tests.sh`, `scripts/with-supabase.sh`. Docs: `docs/setup.md` (browser tests section).
- Web unit tests: `web/vite.config.ts` keeps per-file isolation (isolate:false is faster but shares state; do not use it).
- Next: S2-14b server surefire timing (see Next).
