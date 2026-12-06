# Phase 10 — UI Polish Layer

Status: complete (local verification)

## Goal

User-requested follow-up UI optimization on top of the accepted Phase 09 interface, delivered as a
CSS-only polish layer that preserves DOM structure, realtime contracts, accessibility names, focus
behavior, and test hooks.

## Implementation

- Appended a dated polish layer to `apps/web/app/ui-refactor.css` (after all Phase 09 rules and
  media queries). No component, markup, or contract changes.
- Layered shadow tokens (`--ui-shadow-sm/md/lg` redefined in `:root`), consumed by existing rules.
- Primary buttons: top-sheen `background-image`, inset highlight, per-accent (blue/orange/violet/
  green) shadows restated per family so phase-specific color identity is preserved; hover lift and
  `:active` press physics; quiet press for secondary/ghost buttons.
- Glass header/footer (`backdrop-filter` blur + saturate), sticky home header.
- Home hero title gradient text; luminous entry-card icon tiles with per-accent hover glow; deeper
  card hover lift.
- Phase nav underline/color transitions and active-step pop; discussion table selection ring and
  speaking pulse (`ui-speaking-pulse`); chat message hover states and styled thin scrollbars;
  stronger input focus rings; role-card settle animation (`ui-card-settle`); target/vote card
  spring hover and press; victory-emblem and phase-pill depth; settings dialog uses `--ui-shadow-lg`.
- Tabular numerals for countdown timers; antialiased text; transparent tap highlight; themed text
  selection.
- Every new transition/animation is neutralized under `prefers-reduced-motion`, and hover lifts are
  disabled under `(hover: none)`, matching the existing adaptive-motion contract.

## Acceptance evidence

- `prettier --check apps/web/app/ui-refactor.css`: pass.
- Web unit tests: 32/32 pass (vitest run in `apps/web`).
- `next build` (Next 16.2.12, Turbopack): compiled successfully, TypeScript pass, all routes
  generated.
- Temporary `next start -p 7100` + Playwright screenshots (desktop 1440, join-tab panel, mobile 390) reviewed: gradient hero title, glass header, sheen buttons, card depth render as intended;
  no mobile overflow. Server process tree terminated afterward; port 7100 free.
- Screenshots and the temporary script live under ignored `.runtime/` (`ui-polish-*.png`,
  `ui-polish-screenshot.cjs`).

## Follow-ups required

- Playwright visual-baseline specs will mismatch the polished rendering; baselines may only be
  regenerated after a no-overflow responsive assertion and human comparison per the Phase 06
  decision. Not regenerated here.
- Full root gates (all 281 unit/integration tests, E2E 17/17) were not rerun for this CSS-only
  change; rerun before any release handoff.
- Environment note: this session's shell exposes no `pnpm`/`corepack`; validation used the bundled
  Node 24.15.0 with package binaries invoked directly.
