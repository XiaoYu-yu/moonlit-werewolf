# Phase 13 — PC-only product and model-settings fix

Status: implemented and verified locally.
Date: 2026-12-01.

## User direction

"删除所有移动端的东西，就主打一个 PC" — make the product desktop-only. Also fix the bug the
user found in the model-settings area, and run a detailed full-app audit.

## Changes

### Model-settings fix (the reported bug)

`apps/web/app/observer-admin-refactor.css` — `.provider-drawer .input-shell` previously only cleared
`border`/`background`, leaving the base `.input-shell` dark-theme `box-shadow: inset 0 2px 8px
rgb(0 0 0 / 42%)`, `display:flex`, `height:43px`, and `padding:0 14px`. The inner input already had its
own light border (`1px solid var(--admin-border-strong)`, `background:#fff`, `min-height:44px`), so each
field rendered as a broken double-frame with a stray scrollbar-like white artifact on the right.

Fix: neutralize the shell (`display:block; height:auto; padding:0; border:0; background:transparent;
box-shadow:none; border-radius:0`) and let the input be a clean standalone field
(`width:100%; height:auto; min-height:44px; border-radius:8px`). Verified by re-captured screenshots
`output/audit-pc/05-admin-deepseek-dialog.png` and `06-admin-kimi-dialog.png`.

### PC-only conversion

- Removed all 12 `@media (max-width: …)` blocks (mobile/tablet reflow) from `globals.css` (4),
  `ui-refactor.css` (3), `observer-admin-refactor.css` (4), `interaction-refactor.css` (1) via a
  brace-matching script (`.runtime/remove-mobile-css.mjs`). Kept `prefers-reduced-motion` and
  `hover: none` guards.
- No mobile JS branch existed; the only `matchMedia` in components is the reduced-motion tier check
  (`app-providers.tsx`), which is retained. The mobile bottom-sheet behavior was CSS-only and is gone.
- `playwright.config.ts`: removed the `chromium-mobile` project.
- Deleted `e2e/responsive.mobile.spec.ts`, `e2e/visual.mobile.spec.ts`, `e2e/ai-observer.mobile.spec.ts`,
  `e2e/ui-refactor-accessibility.mobile.spec.ts`, and `e2e/visual.mobile.spec.ts-snapshots/`.

## Audit

Full browser audit at 1440×1000 (`.runtime/audit-pc.ts`): home, settings panel, admin idle/live,
DeepSeek + Kimi provider drawers, demo lobby/role/reveal/discussion, live lobby/role/night/day,
observer home. Result: 0 console errors, 0 page errors, 0 failed requests, 0 horizontal overflow.
Screenshots in `output/audit-pc/`.

## Acceptance evidence

- Strict typecheck: all workspace packages pass.
- Web production build: pass (CSS parses).
- Unit/integration: 281/281 (gateway 38, database 6, game-core 16, worker 23, web 32, api 166).
- Desktop Playwright: 12/12 on isolated ports 3200/3201/4012 with `CI=1`, including the desktop-home
  visual baseline (no regeneration needed). Log: `.runtime/e2e-pc-only.log`.

## Notes / follow-ups

- The desktop layout is now the single layout; very narrow windows will scroll rather than reflow.
- README/docs still describe mobile previews historically; updating that prose is optional and was not
  part of the frontend change.
- OS reduced-motion still forces the low-effects tier (Phase 12 effects hidden when Windows animation
  effects are off). This is intended accessibility behavior, not a bug.
- Local-only and unpushed, consistent with Phase 10/12.
