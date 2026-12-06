# Phase 12 — Game-feel effects layer

Status: implemented and verified (local single-process candidate).
Date: 2026-12-01.

## Goal

Bring the player-facing table closer to a hosted/official werewolf presentation —
ceremonial phase transitions, skill flourishes, reveal bursts, elimination/vote
seals, speaking ambience and countdown urgency — without changing the accepted
Phase 09 light-card layout, the realtime contracts, accessibility names, focus
behavior, or test hooks.

## Scope of change

New files:

- `apps/web/components/game-effects.tsx` — `PhaseCinematic`, `SkillBurst`,
  `SpeakingEqualizer`, `RevealBurst`, `VictoryRays`, `DeathStamp`, `VoteSeal`,
  and the `roleFactionClass` map. All overlays are `aria-hidden`,
  `pointer-events: none`, transient (removed from the DOM after their window),
  and gated off under the low performance tier.
- `apps/web/app/game-effects.css` — transform/opacity-first keyframes (`fx-*`),
  route-loaded from `apps/web/app/room/layout.tsx` so it stays off the homepage
  bundle. Includes `prefers-reduced-motion` and `[data-performance-tier]` guards.

Edited files:

- `apps/web/lib/sensory.ts` — added `playGameCue` (night/dawn/wolf/seer/poison/
  heal/guard/hunter/vote/death) as WebAudio-synthesized cues respecting the
  existing sound/volume preferences. No audio assets; no AI voice output.
- `apps/web/components/game-experience.tsx` — wired the effects into the player
  stages: phase cinematic on night/day entry, faction reveal burst + card accent,
  per-action skill burst on night commit, dawn death stamp + death toll, vote
  seal + vote thud, discussion equalizer, victory rays, and a `fx-timer-urgent`
  class for the last 10 seconds.
- `apps/web/app/room/layout.tsx` — import `../game-effects.css`.
- `apps/web/app/ui-refactor.css` — Phase 10 bug fix (see below).

## Bug fix carried in this phase

The Phase 10 `ui-card-settle` animation targeted
`.role-card-wrap.revealed .role-card-face`. Animating `transform` on a face
overrode the front face's `rotateY(180deg)`, so after the flip both faces were
backface-hidden and the revealed role card was invisible. The settle animation
now targets `.role-card-wrap.revealed` (the whole card), preserving the flip.
The reduced-motion guard selector was updated to match. Evidence: the role card
renders correctly in `output/phase12-effects/01-role-reveal.png`.

The vote seal uses no animation delay and a 300ms stamp because live votes can
resolve within ~200ms once AI fallback votes are in; a delayed seal would never
be seen.

## Design boundaries honored

- Resting home and demo-lobby pixels are unchanged; both Playwright visual
  baselines pass without regeneration.
- All continuous motion is transform/opacity; one-shot seals/stamps are short.
- Reduced motion removes every decorative overlay; the low tier renders none.
- Observer and administration surfaces are untouched.
- No change to public/private state authorization or socket contracts.

## Acceptance evidence

- Prettier check: pass on all changed files.
- Strict typecheck: all workspace packages + E2E pass.
- Unit/integration: 281/281 (ai-gateway 38, database 6, game-core 16, worker 23,
  web 32, api 166).
- Web production build (`next build`): pass.
- Playwright E2E: 17/17 on isolated ports 3200/3201/4012 with `CI=1`, including
  both visual baselines, the one-human/five-AI authoritative flow, demo five-stage
  flow, and 320/390px boundaries. (Final re-run on the corrected source recorded
  in `.runtime/e2e-phase12-final.log`.)
- Visual evidence screenshots: `output/phase12-effects/01-role-reveal.png`,
  `02-discussion.png`, `03-night-cinematic.png`, `04-seer-burst.png`,
  `05-result.png`, `06-dawn-cinematic.png`, `07-dawn-board.png`.

## Notes / follow-ups

- The vote seal (`08`) is hard to photograph in automated capture because AI
  fallback votes resolve the tally almost immediately after the human vote; it
  shares the exact `fx-stamp-in` animation proven by the dawn death stamp.
- Effects are local-only and not yet pushed to the public remote, consistent with
  the still-unpushed Phase 10 polish.
- Corepack-only host: verification used a session-local `.runtime/bin/pnpm.cmd`
  shim (`@corepack pnpm %*`); no system PATH or root scripts were modified.
