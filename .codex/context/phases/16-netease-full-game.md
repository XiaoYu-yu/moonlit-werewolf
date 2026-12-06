# Phase 16 — NetEase-style complete game (engine rules + real local demo + hosted-table UI)

Date: 2026-12-03. Local-only, not pushed.

## Scope

User direction (second time, after Phase 15): "我要的是跟真实的狼人杀一样完整的一局，比如网易的那个
狼人杀，一样的玩法呀，你可以去网上找啊，GitHub 上找相同的项目来看看" plus "运行我看看". Goal: a
complete NetEase-hosted-werewolf round — night (guard → wolves → seer → witch) → dawn death →
sheriff signup / campaign speeches / sheriff vote / badge handover or tear → sheriff picks speech
direction → speeches → exile vote → last words → hunter shot → night loop → faction win — with a
hosted-table UI (round table seats, centre stage with timer, judge narration, vote tally, sheriff
badge), and the local demo must actually play a full game to the result screen.

Rule sources: NetEase official rules `https://langrensha.163.com/wanfa/guize/2017/10/18/26899_719311.html`;
GitHub references `google/werewolf_arena`, `Foaster-ai/Werewolf-bench`, `Mai0313/LLMWereWolf`
(prompt/flow structure only; no code copied).

## Engine and contracts (`packages/contracts`, `packages/game-core`)

- New phase sequence: `role_reveal → night_guard → night_werewolves → night_seer → night_witch →
dawn → sheriff_signup → sheriff_campaign → sheriff_vote → sheriff_badge → sheriff_order →
discussion → voting → last_words → hunter_shot → resolution → night_*` until `ended`.
- Sheriff election only on the first night's day; sheriff has 1.5 day votes; on death the sheriff
  hands the badge to a living player or tears it; the sheriff chooses speech direction (left/right).
- Voting tally uses weights and produces `resolution` with `votes`, `tally`, tie handling.
- Views: `getPublicView` hides night actions and unrevealed roles; `getPrivateView` adds the
  player's role, wolf teammates, seer results, witch potions, and the judge log (`publicLog`).
- Deterministic RNG (`random.ts`) so the same seed replays the same game.

## API (`apps/api`)

- `rooms.service.ts` runs the same engine over Socket.IO for live rooms, schedules one AI action per
  new phase with Simplified Chinese prompts (campaign speech, sheriff vote, badge handover, last
  words, hunter shot), and publishes `publicLog` lines to every client.
- Tests: 170/170 API tests pass after the changes.

## Web (`apps/web`)

- `lib/demo-game.ts` — `DemoDriver` wraps the real engine in the browser: subscribes to snapshots,
  drives bot seats with legal actions (including eliminated players in `last_words`,
  `sheriff_badge`, `hunter_shot`), forwards the human's actions, supports pause/resume, a `fast`
  pacing for automation, and restart with a new nonce.
- `lib/use-live-room.ts` — demo mode (`/room/DEMO6|DEMO9|DEMO12?mode=demo[&speed=fast&seed=N]`) now
  runs through `DemoDriver`; `restartDemo()` is exposed; the tick loop runs in demo mode too.
- `components/table-stage.tsx` + `app/table-stage.css` — hosted-table layout: left judge feed,
  centre round table (seat 1 = the human at the bottom, clockwise numbering, centre stage with
  timer, phase prompt, current speaker, speech order, vote tally, candidates), right speech record
  with input, bottom action dock (role card, private chips, action buttons). Covers every phase:
  role reveal (flip + confirm), night skills (seer/guard/witch/wolves), wolf night chat, sheriff
  signup/withdraw/campaign/side/vote/badge, speeches, exile vote with live tally, last words,
  hunter shot, self-destruct with two-step confirm.
- `lib/judge-log.ts` — NetEase-style judge narration (one "天黑请闭眼" per round, dawn deaths,
  sheriff result with 1.5-vote note, "请玩家依次发言", tally lines, badge handover, hunter prompt);
  `lib/chat-messages.ts` — public chat lines from events.
- `components/game-experience.tsx` — rewritten as Lobby / Table / Result; the result timeline uses
  judge lines. Old DayStage/NightStage/SheriffStage/WolfChatPanel/RoleStage were removed.
- `data-testid="table-stage"` with `data-phase-detail` ∈ role | night-action | hunter-shot | dawn |
  resolution | sheriff | discussion | voting | last-words for tests.

## Verification

- `apps/web` strict typecheck pass; E2E typecheck pass.
- Unit/integration: 312/312 (`vitest run --exclude "e2e/**"` from the root; database 6, gateway 38,
  game-core 27, worker 23, web 48, api 170).
- Full-game screenshots with the dev server (1280×720): `output/demo-run-16/*.png` (9-player, 3
  days to the result) and `output/demo-run-16/p12/*.png` (12-player, 4 days, wolves win).
- Playwright desktop: 12/12 on isolated ports 3200/3201/4012 with `CI=1` (log
  `output/demo-run-16/e2e-final.log`); `ai-thought-channel` is timing-sensitive (pause must land
  inside the 2.5 s summary-read window) and needed its retry once. `live-game.desktop.spec.ts`
  was run 3× in a row after its fixes (`e2e-live-game.log`).
- The first full run exposed a hooks-order bug: `useMemo` after the early returns in
  `GameExperience` threw React #310 when a live room flipped from "connecting" to "live", which
  crashed the tab. Fixed by moving the hook before the returns.
- `live-game.desktop.spec.ts` updates for the new rules: the first day announces deaths only after
  the sheriff election, so the public dawn snapshot still shows night deaths as alive — the test
  now reads the human's real aliveness from the private state published after dawn; the human may
  speak last when the sheriff picks the direction, so the AI discussion message is matched anywhere
  in the round (`phase === 'discussion'`), not only after the human's speech.
- `demo-mode.desktop.spec.ts` offline test now goes offline after the room loads (Chromium's
  offline emulation also blocks localhost).

## Known gaps

- No 白痴 / 狼王 / 丘比特 advanced roles; bots never self-destruct or withdraw from the sheriff
  race (the human can). 6/9/12 presets only.
- `ResultStage` on old live APIs without `publicLog` shows a neutral timeline.
- Demo bots are local rule bots on purpose (browser-only, no API/key). The demo lobby now labels
  them "本地规则 bot · 不调用模型" (no dead dropdown) and links to the AI live-room flow, where each
  AI seat has a Kimi/DeepSeek model and personality select. The launcher must be run by the user:
  from the tool session DPAPI cannot decrypt the stored provider keys.
