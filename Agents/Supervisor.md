# Supervisor

The main Claude Code session. Splits work into tasks, assigns them, reviews and approves.

Links: [[Agent Plan]] · [[Board]] · [[Rules]] · [[Chat Application System Design]]

## Working On Now

2026-12-09, new session. Finishing stages 3–5. Memory watcher runs (`chat-app-tools/memory-status.txt`); no agent may start a browser run unless state is OK. `stage-4` and `stage-5` were left mid-merge of `stage-3`; resolve stage 4 first, then stage 5, then merge stage 4 into stage 5. S3-16 and S3-10 resumed. Old shared Docker stack is stopped; only the live server remains.

Every line below is committed unless marked otherwise. Board rows are "in review" unless noted. Follow-ups for each task are on the Board (section "Stage 3 follow-ups" and the dated lines below it).

| Task | Branch | Commit | State |
|------|--------|--------|-------|
| S2-15 + S2-16 demo sandboxes | `demo-sandbox` | `3e09315` | in review; Supervisor has not read the full diff |
| S3-6 group info | `stage-3` | `52d4537` | in review; Supervisor has not read the full diff |
| S3-7 ticks, typing, online | `stage-3` | `e24026f` | in review; `groupedit` was flaky once |
| S3-8 message menu, edit, delete | `stage-3` | `d94b63a` | in review; no browser run |
| S3-9 + S3-12 settings and profile card | `stage-3` | `c256c6d` | in review; no browser run |
| S3-15 setup theme | `stage-3` | `f95919b` | in review; theme is per device, decision open |
| S4-1 attachments server | `stage-4` | `e89ad5e` | in review; `nosniff` test runs only with `CHECK_NOSNIFF=1` |
| S4-2 replies, threads, forwards (server) | `stage-4` | `25729f7` | in review; MUST FIX forward-to-person through `Wall` before stage 4 merges |
| S4-9 attachment screens | `s4-9-web` | `e844490` | in review; no browser run |
| S4-7 push notifications | `s4-7-push` | rename commit (after `531acc8`) | in review; needs Makarand's Firebase setup; real Firebase not tested |
| S5-4 GitHub profile data | `stage-5` | `e0ca6b5` | in review |
| Test speed-ups | `test-speed` | `452765a` | accepted; 2 workers default; smoke set `npm run test:smoke`; server suite unchanged |
| Per-stage Supabase stacks | `supabase-per-stage` | `89d243d`, `87c0e0f` | committed; stage-3 start test passed; browser tests still hardcoded to 55321 in some files |

Still running when paused: S4-7 agent (asked to commit and stop). Everything else is idle.

Not merged anywhere yet. `main` is still stage 2.

Machine: 14 GB. WSL VM (Docker) is the biggest user (about 3.4 GB). `C:\Users\makar\.wslconfig` caps it at 4 GB (`memory=4GB`, `autoMemoryReclaim=gradual`), but this only applies after WSL restarts. The restart stops Docker, so it stops the live server too (`chat-app-server-1`). Do it only when no run is live, then restart `chat-app-server-1`. Not done yet.

Microsoft Defender exclusions for the repo and Docker's WSL folder were requested, but need an admin PowerShell. Makarand runs them himself. Not done.

Reactive-resume containers (`C:\Users\makar\job-agent\reactive-resume`) stopped by Supervisor (not our project; data kept).

### Session 2026-12-09, resumed finish

- Haiku agents resumed after balance enabled. Done: S3-16/S3-19 `b06915a` → stage-3 `09e091c`; S3-17 `76eb7b9`; S3-18 `6ddd5a9` → `0dc76c3`; phone fix `3280ed6` → stage-3 `9587fc9`; S5-5 `f90295e` (241 web tests). Stage-4 complete and pushed `origin/stage-4` `7b3c6cf`: 600 server tests, 265 web tests, build/lint pass. Stage-4 → stage-5 merge agent running. After stage 5: `stage-5-extended` with 5-language message translation and `Ctrl+K`; private/multiple notes skipped.
- Then: resolve stage-5's existing stage-3 merge, merge stage-4 into stage-5, build S5-5, run simple stage-5 smoke/create-ask-approve check, review and fix.
- Requested Gemini Argon / GLM 5.4 are unavailable. GLM 5.3 exists but Claude Code subagents ignored the custom slug and sent Sonnet, which OpenCode Go rejects. Agents now inherit the working session model.
- Old shared Supabase/Docker stack is stopped. Memory recovered to about 4.2 GB free.

### Session 2026-12-09, 12:20 (parallel push to stage 5)

- `FIREBASE_CREDENTIALS_BASE64` added to `.env` (valid key, project `chat-app-837a2`). Live server not restarted yet, so push is still off.
- Merged by Supervisor: `s4-7-push` and `s4-9-web` into `stage-4`; `main` into `stage-3`, `stage-4`, `stage-5` (stage-5 conflict in test `application.properties`, both lines kept).
- Running in parallel: Backend S2-17 (`demo-sandbox` into `stage-3` plus the wall on stage-3 calls, 8 conflict files); Frontend S3-7/S3-8 fixes (`s3-fixes`); Backend S4-13 then S4-3, S4-5 (`stage-4`); Frontend S4-10 then S4-11 (`s4-10-web`); Frontend S5-7, S5-8, S5-9, then S5-5 (`s5-web`). No browser runs while memory is TIGHT.
- Still to start: S4-12 (after S4-13), S5-6, S5-10, the wall on stage-4/5 calls (after S2-17), S3-10/S4-14/S5-11 stage-end runs.

### Session 2026-12-09, 16:40 (stage 5 to main, Makarand's call)

- Committed stage-4 → stage-5 merge `b402043`; fixed merge breaks `9274fa2` (repo-room Thread missing onThread/jumpTo, now opens ThreadPanel; PublicProfile demo flag in RepoRoomService join requests; duplicate logout labels; SoonTopic narrowed to repoRooms). Web: tsc, build, 319 tests pass.
- Makarand approved merging before server tests ("revert if broken"): `main` fast-forwarded to `9274fa2` and pushed. Live Supabase: 15 migrations pushed (20261208026000 … 20261209060000), incl. remove_shared_demo. Live server rebuilt from the stage-5 worktree (`docker compose -p chat-app --env-file <root>/.env up -d --build server`), health 200. Root `.env` has no FIREBASE_CREDENTIALS_BASE64, so push is off live.
- Kafka on live (`KAFKA_BOOTSTRAP_SERVERS=kafka:9092` in root `.env`, `--profile kafka`), so push works. Push groups: first at once, then one per chat per 5 min (`app.push.group-seconds`).
- Stage-5 extra `ef42487` (Supervisor-built, rough, no tests): New chat "On GitHub" section, `GET /api/v1/github/users?q=` (GitHub-login callers only, non-demo); Message if they're here, Copy invite otherwise. On `main`, live server rebuilt.
- Evening push (Makarand: quick, light tests), all on `main` `b233bd4`, live server rebuilt: demo repo room (`Saberzerker/chat-app`); msg actions beside bubble; rooms.css import; s5x-rooms (Repo rooms page `/rooms`), s5x-overview (505 layout, CI per PR derived client-side), s5x-tour (get-started tour), s5x-palette (Ctrl+K; messages only in 5 recent chats), s5x-fixes (DND + notify prompt CSS never written), s5x-translate + s5x-translate-web (Cloudflare m2m100, source lang guessed by script; en/ar/hi/fr/ja). Firebase web keys in `web/.env.production` (public). CLOUDFLARE_* in root `.env` (token pasted in chat: rotate).
- Known unstyled (no CSS written): SearchPanel, mention picker, group photo in GroupDetails. UI language beyond en/ar not done. No browser checks on any of this.
- Server suite: 724 run, 29 failed. 28 = local stage-5 stack has no storage container (503 on uploads; env, not code). 1 = RepoActivityTests.eightChecksAtOnceMakeOneRowAndOnePost (unexplained, check). Stage-end reviews (code-review, security-review) and browser suites S3-10/S4-14/S5-11 not done.

### Session 2026-12-09, 17:40 (P-6)

- Repo: `main` = `origin/main` = `stage-5` = `b233bd4`. Live server container rebuilt 17:34 from it, health 200; Vercel deployed `b233bd4`. CI on `b233bd4` was still running at 17:40. Root checkout sits on old `stage-2` with uncommitted removal of `model: sonnet` in three agent files.
- P-6 group/room cases confirmed (Board). Backend running P-6 server in worktree `p6-delete` (from `stage-5`), migration `20261209070000`. Frontend after it.
- Agent files commit `b6099b6` on `main` (root checkout now on `main`), not pushed. P-7 resizable repo room chat: Frontend in worktree `p7-room-resize`, running alongside P-6 Backend.
- 18:00: `main` pushed (`b6099b6`). P-7 `01b0615` reviewed OK, browser look pending (memory TIGHT). Board P-8..P-15 added from Makarand's list. Running: Backend P-6 (`p6-delete`); Frontend P-12+P-8 (`p7-room-resize`); Frontend P-15, P-9, P-13 (`p-chat-fixes`); Integrations P-14 language files (`p14-langs`).
- 18:20: P-7, P-12, P-8, P-17 (`p7-room-resize`) and P-15, P-9, P-13, P-16 (`p-chat-fixes`) reviewed and merged into `stage-5` `7d8fb3a` (not pushed): tsc, 337 web tests, build pass. No browser look yet (memory TIGHT). Follow-up running on stage-5: drop pane RTL flip, `unicode-bidi: plaintext` for Arabic labels. P-13 was read as the message hover bars (no tooltips exist): confirm with Makarand.
- 18:30: Makarand approved: `stage-5` `b41e6e4` merged into `main` `98cc466`, pushed; Vercel deployed (website only, live server unchanged). Full browser suite queued on stage-5 (waits for memory OK), log in scratchpad `e2e-stage5.log`. P-18 phone room tabs: Frontend on `p18-room-tabs`. Branch previews cannot sign in (ALLOWED_ORIGINS has only the production domain).
- 18:45: P-6 server `34db3ee` accepted (room delete case-sensitive; member DELETE on room = exit-and-delete, UI offers Leave). Frontend P-6 screens on `p6-web` (p6-delete + stage-5). Backend P-10 then P-21 server on `p10-follow`. P-18 `0613538`, P-19 `6d0cb4f` pushed as branches, waiting for Makarand's yes to merge to main (classifier blocks main pushes without it). P-20 bug (chatMissing on fresh login) Frontend `p20-empty-chat`. P-21 Discover queued.
- Browser run 1 on stage-5: stack stopped mid-run (backend's with-supabase stopped it). `.git/supabase.keep.stage-5` now set; remove after stage end. Real failures seen before the stop: chat.spec (link in last bubble), edit-delete (bubble not found), folders, newchat (Coming soon dialog gone) — look like stale specs; rerun 2 in progress (`e2e-stage5-2.log`).
- 19:00: Makarand approved: P-18, P-19, P-20 merged into `main` `13e09c7`, pushed, Vercel live (web only). tsc, 340 web tests, build pass. P-6 server+web accepted (`p6-delete` `34db3ee`, `p6-web` `20ff3e8`), not live: needs live migration `20261209070000` + server rebuild. P-11 running on `p11-row-actions` (from p6-web). P-14 `d3810d2` waiting to merge (keep P-16: no html dir). Third browser run on stage-5 via with-supabase in progress (`e2e-stage5-3.log`).
- Queue: Backend P-10 server after P-6 → Frontend P-6 screens → Frontend P-10 + P-11 (profile card + row hover icons) → P-2, P-3, P-1, P-4 → P-5 leftovers.

## Next

1. Read the full diffs of S2-16 and S3-6 before they go to `main`.
2. Fix the S4-2 forward-through-`Wall` gap when `demo-sandbox` merges.
3. Makarand decisions (listed on the Board): theme per device or per account; upload cards above the composer or in the list; whether someone who left a chat can still forward; the phone message menu (plain sheet or lifted over a scrim); photos for profiles (not built).
4. Makarand Firebase steps (`docs/setup.md` Part 5) before S4-7 can be tested live; Web Push key pair before S4-12.
5. Remaining coding: S3-10 (stage-3 browser checks, at stage end), S4-3 (search and mentions, after S4-2), S4-5 (Redis cache, after S4-2), S4-10 (reply and forward screens, after S4-2 and S4-9), S4-11 (search and mention screens), S4-12 (notification prompt and mute and do-not-disturb screens, after S4-7 and S4-13), S4-13 (server extras: mute, do-not-disturb hours, group photo and description), S5-5 (GitHub section on the profile card, after S3-12 and S5-4; S3-12 is done, so it can start).
6. Stage-end for each stage: merge `main` into the stage first; one full server run through `with-supabase.sh` on the stage's stack; one browser smoke run (`npm run test:smoke`) and then the full browser suite once (`scripts/browser-tests.sh`) at 2 workers; live `nosniff` check by hand (`CHECK_NOSNIFF=1`, once per stage); Makarand's sign-off; merge to `main`.
7. Merge order: stage 3 first (it's the base the others touch), then stage 4 (S4-2 forward fix included), then stage 5.
8. WSL cap and restart when no run is live; restart `chat-app-server-1` afterwards.
9. Browser tests still hardcode port 55321 in some files; fix before a stage-end run on a per-stage stack.

## Done

- Stage 1 (2026-12-07): merged into `main`, live.
- Stage 2 (2026-12-09): fixes reviewed, S2-14 faster tests (294 s from 601 s), merged into `main` (`eb78470`), live DB migrated, laptop server rebuilt, Alice and Bob checked live both ways at both widths.
- Stage 2 extras: S2-15 and S2-16 committed `3e09315` on `demo-sandbox` (in review, not merged).
- Stage 3 server: S3-1 to S3-4, S3-11 done on `stage-3`.
- Stage 3 screens: S3-5, S3-6, S3-7, S3-8, S3-9, S3-12, S3-13, S3-14, S3-15 all committed (in review). S3-10 is the stage-end browser suite.
- Stage 4 server: S4-1, S4-2 (in review), S4-4 (folders, archive), S4-6 (Kafka outbox) done.
- Stage 4 screens: S4-8 (folders, archive) done; S4-9 (attachments) committed (in review).
- Stage 4 integrations: S4-7 (push) committed on `s4-7-push` (in review).
- Stage 5 server: S5-1 to S5-4 done on `stage-5`.

## Rules Learned

- Test pyramid (Makarand, 2026-12-09): per feature, unit tests (website) and server API tests only. For stages 3 to 5 (12:40): smoke set after each merge, full suite once at the end on `stage-5`, 2 workers.
- Login is tested once in `login.spec`; every other browser test starts signed in.
- Memory is the real limit, not agent count. Browsers and server tests run only when `memory-status.txt` reads OK.
- WSL is Docker's backend here: the Supabase stacks and the live server run inside it. Shutting WSL down stops all of them.
- Each stage has its own Supabase stack (`chat-app-stage-3` 55330–39, `-stage-4` 55340–49, `-stage-5` 55350–59, `chat-app-test` for main 55360–69). The old shared stack (55320–29) remains the fallback. A stage stack stops after its last run unless `.git/supabase.keep.<stage>` exists.
- Migration timestamps must be unique across all stage branches. Current latest: `20261209060000` (S4-3 search); `20261209050000` is stage-3 presence wall, `20261209055000` S4-13. Check `git ls-files supabase/migrations` on every branch before adding one.
- Forwarding to a person must go through `Wall` (sandbox wall); it's only on `demo-sandbox` until it merges.
- Flaky: `groupedit.spec` failed 4 times in one run at TIGHT memory, then passed 6/6. Watch it in the stage run.
- Attribution for commits is the session setting: `Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>`. Agents' own instructions may say Sonnet 5.5; the session setting wins. `52d4537`, `e89ad5e` and some others carry Sonnet lines; not amended.
- Nosniff: local Storage doesn't send `X-Content-Type-Options`. The test runs only with `CHECK_NOSNIFF=1`; live site checked by hand once per stage.
- Usage limits stop agents mid-task; resume them with SendMessage rather than starting new ones. Agents sometimes repeat their last report; don't reply to a repeat.

## Handoff

- Code: `C:\Users\makar\Coding\01_Projects\chat-app`. Worktrees per stage and per task in `.claude/worktrees/` (git-ignored): `stage-3`, `stage-4`, `stage-5`, `demo-sandbox`, `test-speed`, `supabase-per-stage`, `s4-7-push`, `s4-9-web`, plus older ones. `main` is what Vercel shows at https://chat-app-wheat-eta-jqrauf7x5p.vercel.app.
- The live server is the container `chat-app-server-1` on 127.0.0.1:8080, behind Tailscale Funnel at https://speedomak04.tail02ee13.ts.net. Restart it after any WSL restart.
- Live Supabase: https://ameuvtkmmwwszubaeiec.supabase.co (ES256 signing key, GitHub and Google login on). `.env` in the repo root is complete; never print it.
- Local Supabase: per-stage stacks above; fallback is `npx supabase@2.122.0`, ports 55320–29. Signing key in `supabase/signing_keys.json`.
- Test DB role `agent_test` exists on the local shared stack; its password is in `supabase/.env.local-test` (git-ignored). Never print it.
- Memory watcher: `chat-app-tools/memory-watch.ps1` writes `memory-status.txt` every 30 s. If it's not running in the new session, start it with `powershell -NoProfile -File C:\Users\makar\Coding\01_Projects\chat-app-tools\memory-watch.ps1` (hidden).
- Board's "For Later Stages" has every decision Makarand made, including pins and delete chat.
- Chrome is not installed; tests use Edge. Cloudflare WARP stays off.
