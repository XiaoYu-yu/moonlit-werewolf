# Current Execution State

Last updated: 2026-12-06

## Active phase

Phase 17 "PC-only cleanup + GitHub docs refresh" is complete and locally verified. All mobile
remnants are removed: the "轻触反馈" haptics switch (`navigator.vibrate`, `UiPreferences.hapticsEnabled`,
`haptic()` calls in four components), the three touch-only `@media (hover: none)` blocks and stale
`/* Tablet */ /* Mobile */` comments, the seven `imgs_ui/*_mobile.png` prototypes, and every
"桌面端 + 手机端" requirement in `docs/UI_SCREEN_CONTENT_PROMPTS.md` (that doc also no longer lists
警长 as excluded). README now describes the real product (NetEase-style full round, sheriff election,
local demo vs live room, table UI) with six real 1280×720 screenshots under `docs/screenshots/`;
`docs/GETTING_STARTED.md` explains the two game entries and `docs/ARCHITECTURE.md` shows the real
phase list. Repository-wide Prettier was applied (32 previously unformatted Phase 10–16 files).
Pushed to GitHub on 2026-12-06 (`db5f4f2`) together with the Phase 10–16 work; the first CI run
failed on the production dependency audit (39 advisories, `next <=16.4.4`), fixed by `944bf5f`
(next `^16.5.0`, Nest `^11.2.12`, socket.io `^4.8.4`, sharp `^0.35.6`, overrides for
ws/deepmerge-ts/effect). CI run `47648409112` is fully green (verify 1m13s, browser 3m3s,
containers 1m23s).

Phase 16 "NetEase-style complete game" is implemented and locally verified. The engine
(`packages/game-core`) now runs the full hosted-werewolf round — night guard/wolves/seer/witch →
dawn deaths → first-day sheriff election (signup, campaign speeches, weighted vote, badge handover
or tear) → sheriff speech direction → speeches → exile vote → last words → hunter shot → night
loop → faction win. The Web local demo (`/room/DEMO6|DEMO9|DEMO12?mode=demo`) is driven by the real
engine in the browser (`lib/demo-game.ts` DemoDriver) instead of scripted steps, and the game page
is a hosted table (`components/table-stage.tsx`): judge narration column, round table with the
human at seat 1, centre stage timer/speaker/tally, speech record, action dock. Details:
`.codex/context/phases/16-netease-full-game.md`. Local-only and not yet pushed.

Phase 15 "moonlit" unified UI design system is implemented and locally verified. A new
`apps/web/app/design-system.css` (loaded last from the root layout) re-skins every screen — home
(three modes), header/footer, Help/Settings dialogs, lobby, role reveal, day discussion, seat
inspect, night action, wolf chat, sheriff, vote, dawn, result, connection gate, observer, admin —
to one dark navy + gold token set, prioritising the user's 1280×720 viewport. The dialog centring
bug (inline motion transform overwrote `translate(-50%,-50%)`) is fixed with a
`.dialog-positioner` wrapper; the day stage is now a grid with the speaking banner as its first
row; night is heading/body/confirm rows with the wolf chat as a right column. Details:
`.codex/context/phases/15-moonlit-design-system.md`. Local-only and not yet pushed.

Phase 14 "real hosted werewolf" flow is implemented and locally verified. The engine now runs a full
first-night sheriff election (signup → campaign speeches → vote with one runoff → badge handover or
tear on sheriff death), weighted 1.5 sheriff votes in day voting, and a wolves-only night chat channel
(`wolf_chat`, repeatable, never consumes the night submission). The API schedules one wolf chat per
wolf before its kill and prompts every new action type in Simplified Chinese. The Web adds a passive
demo stepper (no clickable phase jumps), click-to-inspect seat dialogs, a four-state sheriff stage,
a wolves-only night-chat panel with a human wolf input, an opening title cinematic that auto-dismisses
into the lobby, a card-dealing cinematic on role reveal, and an "AI 思考中" chip beside the phase
countdown. A separate fix forces all model natural-language output to Simplified Chinese
(`isMostlyChinese` guard on observer summaries and public speech, Chinese fallbacks, Chinese-only
system/repair prompts). Details: `.codex/context/phases/14-real-flow.md`. Local-only and not yet pushed.

Phase 13 PC-only product and model-settings fix is complete and verified locally. Per the user's
direction the product is now desktop-only: all 12 `@media (max-width: …)` mobile/tablet blocks were
removed, the `chromium-mobile` Playwright project and four mobile specs + mobile visual baseline were
deleted, and the model-settings provider-drawer input double-frame bug was fixed. Desktop pixels and
the desktop-home visual baseline are unchanged. A full 1440×1000 browser audit found zero console
errors and zero overflow. Details: `.codex/context/phases/13-pc-only.md`. Local-only and not yet pushed.

Phase 12 game-feel effects layer is complete and verified locally: a route-loaded overlay module
(`game-effects.tsx` + `game-effects.css`) adds hosted-werewolf phase cinematics, faction reveal
burst, per-action skill flourishes, dawn/vote seals, a speaking equalizer, victory rays, countdown
urgency, and WebAudio-synthesized game cues on top of the accepted Phase 09 layout. It also fixes a
Phase 10 bug where the revealed role card was invisible. Resting home/lobby pixels and both visual
baselines are unchanged. Details and evidence: `.codex/context/phases/12-game-feel-effects.md`.
Local-only and not yet pushed.

Phase 11 public documentation polish is complete. The repository now has a full project README
with badges, screenshots, download/use/start/deploy sections, and a dedicated `docs/` system
covering getting started, deployment, architecture, FAQ, contribution, and security. CI remains
green on the publication history.

Phase 10 UI polish layer is complete as a CSS-only follow-up on the accepted Phase 09 interface:
layered shadows, per-accent button sheen/press physics, glass header/footer, gradient hero title,
speaking pulse, role-card settle motion, styled scrollbars, and reduced-motion/hover-none guards.
Details and evidence live in `.codex/context/phases/10-ui-polish.md`. The polish is local-only and
not yet pushed to the public remote.

## 2026-08-03 — GitHub publication

- Created public repository `XiaoYu-yu/moonlit-werewolf` and pushed 239 tracked files (36.1 MB).
- `docs/ui-research/` (387 files, 126.78 MB) is excluded from the repository via `.gitignore`; it
  remains local and is not part of the public source.
- Pre-push scanning found no real provider credentials or private keys in tracked content.
- Initial CI failed on production audit because `next@16.2.10` had high advisories; the Web
  dependency moved to `^16.2.11` and the lockfile resolved `next@16.2.12`. Audit is clean and
  the production Web build passes locally.
- GitHub Actions run `30758580611` is fully green: verify 1m11s, browser 2m53s, and containers
  1m34s; API, worker, Web, and migration images build successfully.
- The image pipeline sets `--config.verify-deps-before-run=false` for the post-deploy Prisma
  generate step, preventing pnpm's non-TTY dependency reinstall prompt inside Docker.
- `README.md` now includes an “获取代码与使用” section with `git clone`, GitHub ZIP download,
  Node/pnpm requirements, the Windows launcher, invite code, and AI key guidance.

## 2026-08-03 — Public documentation polish

- Rewrote `README.md` as a project homepage: badges, hero screenshot, desktop/mobile previews,
  feature list, download and quick-start sections, docs navigation, tech stack, deploy and test
  commands, license note, and contribution callout.
- Added `docs/GETTING_STARTED.md`, `docs/DEPLOYMENT.md`, `docs/ARCHITECTURE.md`,
  `docs/FAQ.md`, `docs/CONTRIBUTING.md`, `docs/SECURITY.md`, and `CHANGELOG.md`.
- Prettier check passes; all README image links point to existing `imgs_ui/` files.

## 2026-08-17 — UI polish layer

- Appended a dated CSS-only polish layer to `apps/web/app/ui-refactor.css` (user-requested UI
  optimization): layered shadow tokens, per-accent primary-button sheen/highlight/press physics,
  glass header/footer with sticky home header, gradient hero title, luminous entry icons, phase-nav
  transitions, table selection ring and speaking pulse, chat hover states and thin scrollbars,
  role-card settle animation, target/vote card spring hover, and tabular-numeral timers.
- DOM, realtime contracts, accessibility names, focus behavior, and test hooks are unchanged;
  reduced-motion and hover-none guards cover every new effect.
- Verification: prettier check pass, Web unit tests 32/32, `next build` pass, and reviewed
  Playwright screenshots (desktop 1440, join panel, mobile 390) from a temporary `next start`
  instance that was fully terminated afterward.
- Playwright visual baselines intentionally not regenerated; they require a no-overflow assertion
  plus human comparison per the Phase 06 decision.

## Work completed

- Approved 14 UI prototypes exist in `imgs_ui/`.
- A complete external UI screen-content prompt package now exists at
  `docs/UI_SCREEN_CONTENT_PROMPTS.md`, with the product background, 15 focused content prompts, and
  a minimum 18-screen list. It does not prescribe colors, typography, layout style, art direction,
  or motion.
- Root pnpm workspace, strict TypeScript config, formatting, ignore rules, and Vitest workspace added.
- `.env.example`, Docker Compose, Caddy, and GitHub CI baseline added.
- Three clean background scenes generated and delivered as responsive AVIF/WebP assets under
  `apps/web/public/art/`; prototype PNG files remain visual references only.
- Shared contracts and deterministic game core completed with 16 unit tests.
- Responsive Next.js frontend completed for home, lobby, role reveal, day, night, results, and
  model administration, including adaptive motion, sound, haptics, and local demo flow.
- NestJS REST/Socket.IO API, BullMQ worker skeleton, AI provider adapters, Prisma schema, and
  server-authoritative room/game services completed as a runnable vertical slice.
- Root `一键启动狼人杀.cmd` and `停止狼人杀.cmd` now provide idempotent, infrastructure-free
  Windows startup and safe process-tree shutdown for the Web + memory API.
- Root `配置AI模型.cmd` and `清除AI密钥.cmd` now provide hidden-input, current-user DPAPI
  protection for local Kimi/DeepSeek credentials. The launcher passes decrypted keys only to the
  API child and the scripts parse cleanly under Windows PowerShell 5.
- `.env.example` now exposes only Kimi/DeepSeek as playable chat providers; DashScope remains
  isolated to speech transcription.
- Model administration now starts empty and reads only server-returned Kimi/DeepSeek configuration,
  usage, latency, error, and budget data; no fabricated counters or inactive chat providers remain.
- AI-only observer rooms now place the authenticated host outside all 6/9/12 AI seats, expose full
  roles/actions only through observer-private state, and advance automatically with a bounded
  display delay.
- Home, route, observer-stage, and administration transitions now use the shared adaptive motion
  system and preserve reduced-motion behavior.
- AI-only observer matches now expose one authoritative current decision at a time and a bounded
  observer-private “AI 思路频道”. Valid Kimi/DeepSeek responses carry an explicit final-decision
  summary; provider failure and deterministic actions are visibly labeled fallback.
- Observer pacing is phase-aware (brief identity acknowledgement, multi-second night/vote windows,
  longest public-speech window) and pause/resume preserves the resolved turn without a duplicate
  model request or charge.
- Administration labels model cost as an estimate with its pricing basis, the explicit local demo
  no longer displays a fabricated AI score, and operating-system reduced-motion always disables
  optional effects including the Canvas particle loop.
- Clean-checkout build order, Prisma generation, proxy identity, AI queue timeout envelopes,
  dependency overrides, and Caddy security headers are hardened and regression-tested.
- Final Phase 05 repair verification is complete; exact current evidence is recorded in
  `.codex/context/phases/05-ai-thought-channel.md`.
- An earlier completion notification was sent before the independent audit reopened Phase 05. The
  final-repair notification is now also confirmed sent after the accepted state was logged; no
  recipient detail is stored in repository context.
- Phase 09 refactored the homepage, connection/recovery, lobby, role reveal, discussion, last words,
  voting, dawn, night actions, Hunter shot, results, AI observer, per-seat analysis, and model
  administration to the approved light-player/dark-observer interface system.
- Live result rendering is neutral until the server supplies a winner, unrevealed roles are not
  counted, non-actionable seats are not focusable buttons, and public timelines no longer expose
  internal event identifiers.
- Homepage tabs and errors, live progress, Help/Settings focus, Provider Dialog focus containment,
  mobile touch targets, contrast, reduced motion, and 320/390 px boundaries pass final review.
- Observer/administration CSS is route-loaded outside the homepage. The hidden administration
  particle loop was removed, and the patched dependency tree resolves `sharp@0.35.3`.

## Active ownership

- Root: completed Phase 09 integration, truthful live-stage mapping, browser acceptance, security
  dependency repair, context, and final verification.
- `/root/normal_game_ui_refactor`: completed the shared light interface, truthful result state,
  homepage keyboard behavior, connection, lobby, role, discussion, night, and result styling.
- `/root/frontend_refactor_audit`: completed the dark AI observer, analysis UI, truthful model
  administration, Radix provider Dialog, hidden-particle removal, and 320 px header repair.
- `/root/ui_guideline_review`: completed the final read-only Web-interface re-review with
  PASS, P0=0, and P1=0.
- `/root/ui_acceptance_e2e`: completed new Phase 09 browser acceptance specs for keyboard, focus,
  Dialog behavior, and 320/390 px content boundaries.
- `/root/real_werewolf_ui_research`: completed official shipped-game research and the newly
  separated voting, dawn, and last-words surfaces.

- Root: Phase 04 integration, launcher/secrets boundary, context, and final verification completed.
- `/root/ai_spectator_backend`: completed AI-only room contracts/API/runtime and tests.
- `/root/provider_runtime`: completed Kimi/DeepSeek runtime and truthful usage/configuration data.
- `/root/web_ai_observer`: completed model administration, AI-only observer UI, and transitions.
- `/root/game_core`: completed `packages/contracts/**` and `packages/game-core/**`.
- `/root/web_finalize`: completed Web finalize and the reused backend P1 audio-session/MIME,
  production-key, and shared-personality security task.
- `/root/backend_finalize`: completed realtime privacy, DTO validation, REST/Socket fan-out, AI
  queue/fallback, public-night contract, Prisma migration, and backend verification.
- `/root/release_audit`: completed read-only requirement and deployment audit.
- `/root/deploy_finalize`: completed Compose/Caddy/environment/CI production-baseline fixes.
- `/root/playwright_e2e`: completed six repeatable real-API/demo/mobile/visual browser tests.
- `/root/web_perf_harden`: completed measured Web bundle/runtime/accessibility hardening and fixed
  the mobile compact-header overlap found by visual QA.
- `/root/docker_migrations`: completed reproducible `pnpm deploy` production images and a
  migration-before-API container path.
- `/root/presence_recovery`: completed multi-socket presence and safe-stage human recovery.
- `/root/admin_provider_persistence`: completed encrypted in-memory/Prisma provider configuration
  persistence; Worker dynamic configuration reload remains out of scope.
- `/root/distributed_budgets`: completed Redis/Lua budget implementation and the independent
  P0-accounting repair pass; second-agent read-only re-review returned PASS.
- `/root/ai_conversation_context`: completed bounded public discussion history, actor-private AI
  memory summaries, prompt context, and reconnect chat restoration.
- `/root/proxy_rate_limit`: completed safe Express trust-proxy configuration and the
  environment-controlled room-create rate limit.
- `/root/real_game_e2e`: completed a real API/Socket single-human plus five-AI
  authoritative-stage Playwright flow.
- `/root/final_release_readonly`: completed final read-only release/security review.
- `/root/queue_timeout_safety`: completed canonical queue/provider timeout envelopes and startup
  validation.
- `/root/ai_thought_backend`: completed structured decision summaries, observer-private state,
  serial phase-aware pacing, pause/resume safety, and backend tests.
- `/root/ai_thought_web`: completed the current-thinker stage, bounded thought channel, mobile and
  reduced-motion behavior, and Web tests.
- `/root/ai_thought_e2e`: completed the controlled OpenAI-compatible provider and privacy/cadence
  browser acceptance.
- Root: Phase 05 was previously handed off, then reopened on 2026-07-19 after a fresh independent
  security and action-integrity audit found release-blocking defects.
- `/root/fix_local_security`: completed the loopback/admin boundary and Docker runtime exclusion.
- `/root/fix_action_integrity`: completed contradictory structured-action and provider-provenance
  repair.
- `/root/fix_web_observer_hardening`: completed observer event validation, failure guidance, and
  mobile-control hardening.
- `/root/investigate_game_prompts`: implementing the shared observer/standard-room role-executable
  boundary, Witch self-save prompt rule, and exact role-target wording/tests; completed.
- `/root/investigate_gateway_failures`: completed the read-only gateway/repair-contract re-review.
- `/root/investigate_observer_pacing`: completed the read-only live-smoke/pause-race re-review.
- Root: completed the restricted-PATH launcher hotfix, exact cold-start/duplicate-start/stop
  re-acceptance, context, and user handoff.
- `/root/launcher_path_review`: completed the read-only Corepack/pnpm launcher review.
- Root: owns Phase 06 integration, React/CSS implementation, privacy boundary, live-provider
  acceptance, context, and final verification.
- `/root/ui_round_audit`: completed the observer discussion timeline, per-AI analysis Dialog,
  responsive typography/mobile layout, Web unit/build verification, and the strengthened paid
  browser smoke.
- `/root/ai_speech_analysis_audit`: completed the observer-only `visibleAnalysis` contract,
  adaptive speech prompt, strict provenance boundary, queue/direct execution parity, backend
  tests, and the bounded paid provider smoke.
- `/root/ui_acceptance_audit`: completed deterministic short/medium/long provider fixtures and
  desktop/mobile UI acceptance.
- Root: completed stale-instance recovery, exact double-click restart, stop/restart, context, and
  final runtime verification.
- `/root/launcher_stale_recovery_review`: completed the read-only safety/root-cause review.
- `/root/elevated_stale_cleanup_helper`: completed the narrow, independently validating UAC helper.
- Root: completed the Phase 07 inventory, safe same-volume moves, authorized cleanup, launcher
  validation, and durable context.
- `/root/outside_project_inventory`: read-only audit of Werewolf artifacts outside the project root.
- Root: completed Phase 08 current-screen inventory, redesign prompt integration, handoff
  documentation, and context.
- `/root/ui_prompt_page_inventory`: completed the read-only current frontend screen/state inventory.
- `/root/ui_prompt_visual_system`: completed the read-only prototype and visual-system review.
- `/root/ui_prompt_responsive_specs`: completed responsive, accessibility, motion, and delivery
  acceptance requirements.

## Immediate next actions

1. Phase 10–17 are on GitHub with green CI. Keep waiting for feedback on bot behaviour
   (self-destruct, withdrawing from the sheriff race) and board size before adding roles. For
   model-driven bots the user must double-click `一键启动狼人杀.cmd` themselves — from the tool
   session the launcher fails with "Protected AI keys could not be decrypted by this Windows
   account" (DPAPI user scope), so leave ports 3000/3001 free (no dev server started by the agent)
   before handing over. Then: home → 创建房间 → invite code `MOONLIT-DEV` → 6/9/12 → per-seat
   Kimi/DeepSeek + personality → "补齐 AI 并开始实时对局". After a forced kill of `next dev`,
   delete `apps/web/.next` before the next dev start, otherwise `/room/[code]` serves 404 from a
   stale Turbopack cache (seen once). Screenshots of full games: `output/demo-run-16/p9/` and `p12/`.
2. Continue the documented external gates (Docker/Linux VPS, Redis/PostgreSQL, S3, HTTPS,
   device and load acceptance) before claiming a production deployment.
3. Keep `.runtime/`, `docs/ui-research/`, and real credentials out of future pushes.

## Known environment constraints

- Node 24.14.1, pnpm 11.9.0 available.
- Git repository initialized on 2026-08-03; public GitHub remote `origin` is configured.
- Docker CLI is not installed on this Windows host, so Compose files can be statically checked but
  containers cannot be launched locally in this session.
- No `.openai/hosting.json`; no existing Sites project is attached.

## Resolved integration incidents

- A prior deploy-layout experiment left the local pnpm virtual store damaged. Clean-artifact E2E
  exposed an empty `semver` junction target. Root moved the entire dependency tree aside and
  completed a fresh frozen install of 417 packages from the official npm registry; the lock hash
  did not change.
- Clean-artifact verification also exposed ignored shared `dist/` and ungenerated Prisma Client
  assumptions. Root workflows now build packages first, Playwright builds the API dependency
  closure, and the database build generates Prisma Client.
- The documented `tsx watch` API path omitted Nest constructor decorator metadata and crashed the
  Socket gateway after apparent startup. The quick launcher now rebuilds changed API sources with
  `tsc` and runs `dist/main.js`.
- Windows PowerShell 5 could wait on `localhost` IPv6 while the API listened on IPv4. Launcher
  readiness now probes `127.0.0.1`, while the browser continues to use `localhost`.
- Tree shutdown could report failure when a child exited during `taskkill`. Shutdown now validates
  launcher ownership using PID, command line, workspace path, and process start time, then accepts
  an already-terminated root as success.
- Some Node 24 Windows installations expose Corepack but not a global `pnpm.cmd`. Starting the root
  `build:packages` script through Corepack succeeded only until that script launched a second bare
  pnpm process. The launcher now applies the shared-package workspace filter directly in the first
  Corepack process.

## Validation state

- Phase 17 (2026-12-06): `pnpm format:check` pass (whole repo); `pnpm typecheck` pass (all packages);
  312/312 unit/integration tests; desktop Playwright 12/12 on isolated ports 3200/3201/4012 with
  `CI=1` (3.3 min). E2E uses `.next-e2e`; ports 3000/3001 were left free for the launcher.
- Dependency refresh (2026-12-06, `944bf5f`): production audit clean (`pnpm audit --prod
--audit-level moderate`); Prisma generate/validate pass (`db:validate` needs `DATABASE_URL`, CI
  sets it); full typecheck, 312/312 tests and Playwright 11 passed + 1 flaky-passed-on-retry
  (`ai-thought-channel` pause window) on next 16.5.0 / Nest 11.2.12; GitHub CI green.
- Git proxy note: the repo-level `http.proxy` points at `127.0.0.1:7897`, which now aborts TLS to
  github.com; pushing with `-c http.proxy=http://127.0.0.1:12450` (current system proxy) works.
  `output/` and `.workbuddy/` are intentionally untracked and were not pushed.
- Phase 16 (2026-12-03): web strict typecheck + E2E typecheck pass; 312/312 unit/integration tests
  (database 6, gateway 38, game-core 27, worker 23, web 48, api 170; run with
  `vitest run --exclude "e2e/**"` from the root); desktop Playwright 12/12 on isolated ports
  3200/3201/4012 with `CI=1` (`ai-thought-channel` needed its retry once: pause must land inside
  the 2.5 s summary-read window). The demo E2E plays a complete 6-player game to the result and
  restarts. Evidence: `output/demo-run-16/p9/` (9-player full game, 24 screens, 4 days to a
  wolves win) and `output/demo-run-16/p12/` (12-player, 28 screens), both 1280×720 and
  reproducible with `node e2e/support/demo-shots.mjs <6|9|12> <outDir>` against the dev server;
  logs `e2e-final.log`, `vitest-full.log`. Dev server left running on 3000.
- Phase 15 (2026-12-02): web strict typecheck pass; 292/292 unit/integration tests (database 6,
  gateway 38, game-core 19, worker 23, web 36, api 170); desktop Playwright 12/12 on isolated ports
  3200/3201/4012 with `CI=1` after regenerating the `desktop-home.png` baseline (311 KB) and making
  the live-game sheriff-election wait tolerant of an AI fallback. Evidence: `output/ui-audit-after-5/`
  (14 screens at 1280×720) and `output/ui-audit-after-5-1440/`, reproducible with
  `node scripts/capture-ui-audit.mjs <dir> <width> <height>`.
- Phase 14 (2026-12-02): strict typecheck pass (all packages); 292/292 unit/integration tests
  (database 6, gateway 38, game-core 19, worker 23, web 36, api 170). Desktop Playwright 12/12 on
  isolated ports 3200/3201/4012 with `CI=1`, including the desktop-home visual baseline (no
  regeneration). API dist rebuilt and restarted with DPAPI-decrypted Kimi/DeepSeek keys; health 200
  on `/api/v1/health`. Evidence screenshots in `output/phase14-flow/` (opening, deal, seat inspect,
  wolf night chat, sheriff signup/campaign), reproducible via `scripts/capture-phase14.mjs`.
- Phase 13 (2026-12-01): strict typecheck pass (all packages); web production build pass; 281/281
  unit/integration tests; desktop Playwright 12/12 on isolated ports 3200/3201/4012 with `CI=1`,
  including the desktop-home visual baseline (no regeneration). Full browser audit at 1440×1000:
  0 console errors, 0 overflow. Mobile CSS breakpoints, mobile E2E project/specs, and mobile baseline
  removed; desktop layout is now the single layout.
- Phase 12 (2026-12-01): Prettier pass on changed files; strict typecheck pass (all packages + E2E);
  281/281 unit/integration tests (gateway 38, database 6, game-core 16, worker 23, web 32, api 166);
  web production build pass; Playwright 17/17 on isolated ports 3200/3201/4012 with `CI=1`, including
  both visual baselines (no regeneration), the one-human/five-AI authoritative flow, demo five-stage
  flow, and 320/390px boundaries. Evidence screenshots in `output/phase12-effects/`. Corepack-only
  host used a session-local `.runtime/bin` pnpm shim; root scripts and system PATH unchanged.
- Frozen clean install: 417 packages restored from the official registry; lock SHA-256 unchanged.
- Formatting and strict typecheck: pass.
- Unit/integration tests: 213 tests pass across gateway, database, game core, Web, Worker, and API.
- Prisma generate/validate: pass; the 349-line initial migration exactly matches the current schema
  diff from empty.
- Production build: pass across all packages and applications.
- Production dependency audit at moderate severity: no known vulnerabilities.
- Playwright: 11/11 pass across desktop 8/8 and mobile 3/3. It includes a real
  one-human/five-AI room through private role, public night, dawn, public speech, and first voting;
  desktop/mobile AI-only observer rooms; truthful model administration; and the controlled
  OpenAI-compatible HTTP path for provider summary, cadence, pause/resume, fallback, and privacy.
- API smoke: health, invite, room create, and second-player join return 200/201 as expected, with
  separate player cookies.
- Production Web: home 200; 241,550 bytes initial JavaScript gzip and 150,910 bytes initial scene
  art, both within budget. All 14 prototype images have the required dimensions.
- YAML semantics and Caddy 2.11.4 validation pass. Source scan contains no real provider credential
  or completion-recipient data.
- Windows quick-launch acceptance: exact root `.cmd` cold start returned success; API health and Web
  returned 200; a six-seat room was created with one HttpOnly player cookie; duplicate launch kept
  the same two launcher PIDs and one listener per port; exact stop removed both process trees,
  state, and ports; a final cold restart used dependency/package/API build fast paths and returned
  ready. All three PowerShell files parse without errors and root formatting passes.
- Phase 04 quick-launch re-acceptance: API health and `localhost` Web returned 200; administration
  returned exactly DeepSeek/Kimi with missing-credential and zero real usage when unconfigured; a
  six-seat all-AI room kept the observer outside seats, hid roles from its public snapshot, rejected
  an unauthenticated observer read with 403, and increased private action history from 2 to 6 in
  2.2 seconds. Duplicate launch reused both service roots with one listener per port; stop returned
  zero and cleared state and both ports.
- Final independent read-only Phase 04 audit returned PASS with P0=0, P1=0, and P2=0 after the cost
  labeling, demo-score removal, and reduced-motion fixes.
- Phase 05 final root gates: formatting, strict typecheck, 213 unit/integration tests, Prisma schema
  validation, production build, and moderate-or-higher production dependency audit all pass.
  Source/context scans find no provider-style plaintext key outside explicit synthetic security
  test fixtures.
- Phase 05 independent backend and Web re-reviews: P0=0 and P1=0. The final Playwright run passed
  all 11 tests in one invocation on the final source while synthetic conflicting parent
  provider/admin/budget/Redis variables were present, proving the E2E process uses only its
  controlled local provider and isolated settings.
- The user-requested Phase 05 completion notification was confirmed sent through the connected
  Gmail account after final acceptance. Recipient details are deliberately omitted from repository
  context.
- The live 3000/3001 processes were started before Phase 05 and remain intentionally untouched.
  Launcher ownership verification could not safely identify the Explorer-started command line from
  this tool session, so the user must run the documented stop/start handoff before judging the new
  runtime UI.
- A Phase 04 completion notification was confirmed sent through the connected Gmail account after
  all acceptance gates passed. Recipient details are deliberately omitted from repository context.
- 2026-07-19 release re-verification revoked Phase 05 acceptance despite fresh passing gates. Root
  reran formatting, strict typecheck, all 213 unit/integration tests, production build, Prisma
  validation, the official-registry production audit, and all 11 Playwright tests successfully.
  Minimal paid gateway calls also confirmed that the current official Kimi and DeepSeek default
  models each return a valid action plus `decisionSummary`; no credential was persisted or placed in
  a listening service.
- The same audit independently reproduced three release blockers: the local API listens on every
  interface while a documented default development admin key authorizes the provider-management
  endpoint (P0); contradictory provider action fields can make the displayed summary disagree with
  the executed action (P1); and `.dockerignore` does not exclude `.runtime/` from Docker build
  context (P1). The currently running API has no configured provider credential, so no active-key
  leak was observed.
- Acceptance is deliberately limited to a local single-process integration candidate. No public
  deployment has been performed. Real Docker/Linux, Redis/PostgreSQL, multi-instance persistence,
  dynamic Worker provider reload, async S3 audio/event persistence, supplier billing
  reconciliation, device performance, 100-room load, and VPS/domain deployment remain external
  work.
- 2026-07-19 final repair acceptance supersedes the revoked Phase 05 result: formatting, full
  strict typecheck, production build, Prisma validation, official-registry production audit, and
  261/261 unit/integration tests pass. The final isolated-port Playwright invocation passes 11/11.
- The strengthened isolated paid browser smoke rendered a real server `thinking` state, displayed
  authenticated provider summaries from Kimi and DeepSeek, received server-confirmed pause, and
  recorded a run delta of four calls, four successes, and zero failures. The count remained stable
  after pause.
- Both configured local provider credentials are current-user DPAPI protected, decryptable by the
  launcher, absent from plaintext source/history/context, and excluded from Git and Docker build
  contexts. All five PowerShell scripts parse.
- Final isolated listeners are closed; the old user-started 3000/3001 listeners still have PIDs
  33576 and 10800 and require the documented user stop/start handoff.
- The requested final-repair notification was confirmed sent through Gmail after all acceptance
  evidence and context logs were complete. Recipient details are intentionally omitted.
- Explorer launcher hotfix acceptance: under a PATH with Node/Corepack and Windows system tools but
  no pnpm shim, cold start rebuilt four shared packages and the API, reported both configured
  providers, and returned API/Web 200. Duplicate start preserved API PID 37916 and Web PID 36356;
  safe stop removed state and left zero listeners on ports 3000/3001. Full formatting and
  PowerShell parse 5/5 pass.
- Phase 06 final root gates pass on the accepted source: formatting, strict typecheck, 271/271
  unit/integration tests, and the full production build.
- Phase 06 final isolated-port Playwright passes 12/12 after a human-reviewed mobile baseline
  update. The same run covers 63/133/260-character adaptive speeches, 390 px no-overflow behavior,
  16 px reading text, 44 px controls, actor-filtered analysis drawers, focus restoration, and
  public/private isolation.
- Paid Phase 06 verification passes for the currently protected Kimi and DeepSeek configurations.
  Direct gateway checks returned legal actions and bounded visible analyses without fallback; the
  isolated browser run displayed both providers inside their per-seat drawers and recorded four
  calls, four successes, and zero failures. All isolated listeners were closed afterward.
- The stale-instance handoff issue is resolved by the accepted launcher hotfix. Exact HTTP and
  process-tree verification plus one UAC approval removed the elevated old instance; the new
  ordinary-user instance has a valid version-2 state, readable workspace-owned wrapper command
  lines, Web/API 200, and both protected providers enabled.
- Exact shortcut acceptance: repeated `一键启动狼人杀.cmd` exits 0 without replacing the two
  wrapper PIDs; `停止狼人杀.cmd` removes state and leaves zero 3000/3001 listeners; the next cold
  start uses dependency/package/API fast paths, loads Kimi + DeepSeek, and returns ready. All six
  PowerShell scripts parse under Windows PowerShell 5, and the two launcher/recovery scripts contain
  zero non-ASCII bytes.
- Phase 07 consolidation acceptance: `D:\20278\code` has no loose files and now contains only the
  five deliberate roots `111`, `ai langren_kill`, `Campus part-time job`,
  `Codex_tokens_managr`, and `Study`. The three unused Moonlit recovery/build directories are absent
  both beside the project and below `.runtime/recovery`; the temporary cleanup script is absent,
  the active pnpm virtual store remains intact, Web/API return 200, and an exact duplicate
  `一键启动狼人杀.cmd` run exits 0 while preserving API/Web wrapper PIDs 37472/45428.
- Phase 09 final root gates pass on the integrated source: repository formatting, strict workspace
  and E2E typecheck, 281/281 unit/integration tests, and the full production build.
- The official-registry production audit reports no known vulnerabilities after resolving one
  patched `sharp@0.35.3` copy for both the root image pipeline and Next.
- Phase 09 final Playwright passes 17/17 in one invocation. It covers truthful Kimi/DeepSeek
  administration, desktop/mobile AI observation and per-seat analysis, fallback and five-stage
  demo flows, one human plus five AI through authoritative voting, two isolated human sessions,
  keyboard/Dialog focus, 320/390 px content boundaries, and reviewed visual baselines.
- Independent final interface re-review returns PASS with P0=0 and P1=0. Homepage initial
  JavaScript is 205,007 bytes gzip; homepage CSS is 30,526 bytes gzip, while the route-only
  observer/admin CSS is excluded. Final verification leaves 3000/3001/4010 free.

## 2026-08-02 — Independent run smoke re-check

- Fresh typecheck: all workspace packages plus E2E pass; 281/281 unit/integration tests pass.
- API dev start (memory mode) is healthy: GET /api/v1/health returns ok, storage memory, redis
  not-configured; POST /api/v1/rooms with DEV_INVITE_CODE=MOONLIT-DEV creates a room (code JI2Q5W).
- Web dev start (Next.js 16.2.10) serves the home page with HTTP 200; both service logs stay clean.
- Full Playwright E2E re-run passes 17/17 (2.3 min) on isolated ports 3100/3101 with CI=1.
- No functional bugs found. Non-blocking observations: the workspace root has no .git directory
  (version control is unavailable); E2E webServer uses next start with output: standalone, which
  warns but passes, while the production Dockerfile correctly runs apps/web/server.js.
- At the end of the re-check, dev services were left running on 3000 (web) and 3001 (api) for the
  user; E2E ports 3100/3101 were released.
