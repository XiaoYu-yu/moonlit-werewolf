# Phase 14 — Real hosted-werewolf flow (sheriff election, wolf night chat, Chinese-only AI, cinematics)

Date: 2026-12-01. Local-only, not pushed.

## Scope

User direction: make the table feel like a real hosted werewolf game — opening cinematic that
auto-lands in the lobby, start → deal animation → automatic nightfall, wolves-only night chat with a
thinking countdown, dawn death announcement, full sheriff election (signup → campaign → vote →
1.5 vote weight → badge handover/tear on death), otherwise round-robin speech → vote → loop. All
decisions come from real model calls. Participant and pure-AI observer modes both stay switchable;
6/9/12 presets all stay. Fix the clickable demo stepper and the dead AI-seat clicks. PC only.
Interrupt fix: AI occasionally emitted English; now forced to Simplified Chinese.

## Engine / contracts (`packages/contracts`, `packages/game-core`)

- New public phases: `sheriff_signup`, `sheriff_campaign`, `sheriff_vote`, `sheriff_badge`
  (exposed verbatim in `PUBLIC_GAME_PHASES`; they leak no identity).
- New actions: `sheriff_run{run}`, `sheriff_vote{targetId|null}`, `sheriff_badge{targetId|null}`,
  `wolf_chat{message}`. New events: `sheriff.elected`, `sheriff.badge`, `wolf.chat`.
- `GameState` gains `sheriffId?`, `sheriffElectionDone?`.
- `wolf_chat` is validated separately (night-werewolves phase, living wolf, non-empty message),
  repeatable, never consumes the night submission; emits `action.accepted` (SERVER) + `wolf.chat`
  to living wolves only.
- Election runs only after night 1 via `resumeAfterSpeeches` → `enterSheriffSignup`.
  Signup with zero runners → no sheriff. Campaign reuses `speakerQueue`. Vote electorate = living
  non-candidates; empty electorate → no sheriff; one runoff round, second tie → no sheriff.
  `finishElection` sets `sheriffId` + `sheriffElectionDone` and enters discussion.
- Day voting uses `weightedPlurality` (sheriff = 1.5 votes). Sheriff death routes through
  `sheriff_badge` (handover or tear) before last words. `chooseFallbackAction` covers new phases
  (only seer/werewolf run by default).
- `exactOptionalPropertyTypes`: tearing the badge deletes `sheriffId` via destructuring rest,
  never by assigning `undefined`.
- 19/19 game-core tests.

## Gateway / API (`packages/ai-gateway`, `apps/api`)

- `AiActionType` extended with `sheriff_run/sheriff_vote/sheriff_badge/wolf_chat`; `AiAction.run?`.
  Structured-action keys/controls/parse and deterministic fallbacks cover the new types.
- API maps every new type to Chinese instructions; `wolfChatFallback(room, actorId)` synthesizes one
  chat per AI wolf per night before its kill (default line "我先听听队友的意见再定刀口。");
  `AI_WOLF_CHAT='0'` disables it (used by legacy flow tests).
- Private-view `legalTargets` cover sheriff vote candidates / badge living others; public view adds
  `sheriffId` and lists sheriff phases in `actorIdsArePublic`.
- Chinese-only guard: exported `isMostlyChinese(text)` (CJK count >= ASCII letter count and CJK > 0);
  observer provider summaries accepted only when both summary and visibleAnalysis pass, else Chinese
  fallback; public speech replaced by "我暂时保留意见，先听其他人的发言再判断。" when not Chinese;
  system prompts and gateway repair messages demand Simplified Chinese for all natural-language fields.
- 170/170 api tests, 38/38 gateway tests.

## Web (`apps/web`)

- `game-view-phase.ts`: `DaySurface` gains `'sheriff'`, mapping the four sheriff phases (+4 tests).
- Demo stepper is now a passive `<ol><li>` (no clickable phase jumps); stage transitions still use
  `goToDemoPhase` internally.
- `SeatInspectDialog`: clicking any non-targetable seat opens seat/name/kind/alive/model/personality/
  revealed-role facts; wired into DiscussionStage (and sheriff stage seats).
- `SheriffStage`: four states (signup/campaign/vote/badge) with candidate/sheriff/current-speaker meta,
  seat buttons for targets or inspection, and run/decline/finish-speech/vote/abstain/handover/tear actions.
- `WolfChatPanel` inside NightStage for living human wolves during night_werewolves: wolves-only feed
  from `wolf.chat` events plus a send input; "商量刀口中…" pulse.
- `IntroCinematic` (opening title, auto-dismiss ~2.9s into lobby) and `DealCinematic` (card fan on
  role reveal) in `game-effects.tsx` + `game-effects.css`; both decorative, reduced-motion/low-tier safe.
- "AI 思考中" chip beside the phase countdown when the current public actor is an AI seat.
- Observer phase labels include sheriff phases.
- 36/36 web tests.

## Verification

- Strict typecheck: all packages pass.
- Unit/integration: 292/292 (database 6, gateway 38, game-core 19, worker 23, web 36, api 170).
- Desktop Playwright 12/12 on isolated ports 3200/3201/4012 with `CI=1` (2026-12-02), including the
  desktop-home visual baseline without regeneration.
- API dist rebuilt; restarted with DPAPI-decrypted Kimi/DeepSeek keys; `/api/v1/health` 200.
- Screenshots: `output/phase14-flow/01-intro … 06-sheriff-campaign`, reproducible with
  `node scripts/capture-phase14.mjs` against the local 3000/3001 services.

## E2E alignment notes

- The mock OpenAI provider now answers `wolf_chat`, `sheriff_run`, `sheriff_vote`, `sheriff_badge`
  so controlled runs exercise the new phases instead of falling back.
- Observer pacing treats `wolf_chat` like night actions and sheriff decisions like votes, so a
  resolved turn stays on screen long enough to read.
- Web observer thought normalization accepts the new action types; previously they were silently
  dropped from the thought channel.
- The live-game spec declines the sheriff run and abstains in the sheriff vote for the human seat;
  the observer summary spec isolates the provider call that authored a turn (a wolf legitimately
  spends one call on night chat and one on its kill) and pauses before asserting fallback entries.
- Non-selectable discussion seats remain `article.table-seat` with an inner inspect button, keeping
  the accepted Phase 09 DOM counts while making every AI seat clickable.

## Notes / constraints

- Windows "reduce motion" forces the low tier, so optional cinematics are hidden by design.
- Legacy api flow tests stub `AI_WOLF_CHAT='0'` because wolf chat changes first-night request counts.
