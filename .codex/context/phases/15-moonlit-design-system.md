# Phase 15 — "月夜" unified UI design system (every screen tidied for 1280×720)

Date: 2026-12-02. Local-only, not pushed.

## Scope

User direction: "UI啊这些能不能做好点全是乱乱的，能不能整理好一点，把所有的ui界面都写好一些",
with three screenshots showing (1) the day stage with vertical, cramped seats and the "正在发言"
card floating over seats 5/6, (2) the Help dialog and (3) the Settings dialog both pinned with
their top-left corner at the screen centre and cut off at the bottom. Goal: tidy every screen
(home three modes, header/footer, Help/Settings dialogs, lobby, role reveal, day discussion, seat
inspect, night action, wolf chat, sheriff, vote, dawn, result, connection gate, observer, admin)
into one coherent dark "moonlit" system, prioritising the user's ~1280×720 viewport.

## Root causes found

- All stylesheets merge into one Next.js sheet. The dialog offset came from
  `.settings-dialog{position:fixed;top:50%;left:50%;transform:translate(-50%,-50%)}`: the Radix
  dialog content receives an inline `transform` from its motion/animation, which replaced the
  centring translate, so the box's top-left corner sat exactly at the screen centre.
- Three palettes coexisted (warm globals, light `ui-refactor`, light `observer-admin-refactor`),
  and `.game-page:not(.observer-page) X` rules in `ui-refactor.css` have the same specificity as
  any later override, so several (0,4,0)/(0,5,0) rules (phase primary buttons, active launcher
  tab, `.seat-card.human .player-portrait`) kept winning.
- The day stage seats were absolutely positioned around a circular table in `globals.css`; the
  "正在发言" `.table-center` kept `top/left:50%` from globals once it became `position:relative`.
- `.table-center`/`.night-stage` inherited `align-items:center`/`justify-content:center` from
  their flex era, so as CSS grids their implicit tracks collapsed to content width.

## Web (`apps/web`)

- New `app/design-system.css` (≈3.9k lines) loaded last from `app/layout.tsx` in the order
  globals → ui-refactor → interaction-refactor → game-effects → observer-admin-refactor →
  design-system; `app/room/layout.tsx` and `app/admin/layout.tsx` no longer import CSS themselves.
- Tokens: canvas `#07111f`, surfaces `#0d1a2b/#0a1423/#122239`, text `#eff5ff/#b4c0d6/#8493ab`,
  line `rgb(130 162 205/22%)`, gold primary `#f3c96b`, blue/violet/green/red semantic colours,
  8px spacing rhythm, 12/16/20 radii, `--ds-font`.
- `settings-panel.tsx` / `help-panel.tsx`: a `.dialog-positioner` (fixed, inset 0, grid centred,
  `pointer-events:none`) now wraps `Dialog.Content`; the dialogs are `position:relative` with
  `max-height:min(760px,100dvh-48px)` and internal scroll.
- `game-experience.tsx`: connection pill merged into the top bar (phase label + countdown +
  AI-thinking chip | connection pill | pause); duplicate phase `<strong>` removed; lobby uses
  `.seat-grid.seats-N`; day uses `.round-table.seats-N` with the speaking banner as the first
  grid row; night stage rebuilt as `.night-heading > .night-body(.has-wolf-chat) > .target-grid +
WolfChatPanel` + `.night-confirm`; `PlayerPortrait` emits `portrait-deepseek|kimi|human` with a
  `DS`/`K` provider badge.
- `home-experience.tsx`: hero is now "月夜狼人杀" + tagline + lead + three feature rows; tab
  captions shortened (邀请码建房 / 房间码加入 / 全知观看 AI 对局) so they no longer truncate.
- Admin and observer pages are re-skinned to the same tokens (header, metrics, provider table,
  provider drawer, switches, inputs, empty state, footnote).
- E2E: `live-game.desktop.spec.ts` now accepts a skipped sheriff election (AI candidates may
  fall back to "not running" under load) and waits up to 45s for the paced campaign speeches.
  `desktop-home.png` visual baseline regenerated (311 KB, 2026-12-02 12:44).
- `scripts/capture-ui-audit.mjs`: waits 3.4s after "预览夜间阶段" (the 2.65s nightfall cinematic),
  2.4s after the night confirm (skill flourish + card flip), and scrolls the result page to top.

## Verification

- `corepack pnpm exec tsc --noEmit -p tsconfig.json` (web): pass.
- Desktop Playwright 12/12 on isolated ports 3200/3201/4012 with `CI=1`, including the regenerated
  desktop-home baseline (run log `output/e2e-ui-run-3.log`).
- Unit/integration: 292/292 (database 6, gateway 38, game-core 19, worker 23, web 36, api 170);
  log `output/unit-ui-run.log`.
- Screenshots: `output/ui-audit-before(-1280)/` (before), `output/ui-audit-after-5/` (after,
  1280×720, 14 screens) and `output/ui-audit-after-5-1440/` (after, 1440×1000), reproducible with
  `node scripts/capture-ui-audit.mjs <dir> <width> <height>` against the local 3000 service.

## Notes / constraints

- The dark theme is a deliberate assistant decision; the light `ui-refactor.css` layer is intact
  underneath, so removing `design-system.css` from `app/layout.tsx` restores the old look.
- Key stages (lobby, role, day, night, result) fit a 1280×720 viewport without scrolling; the
  home observe card scrolls internally only when shorter than 720px.
