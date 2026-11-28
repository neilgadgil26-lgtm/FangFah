# Rio's Codex log

Record each ticket's prompt, files produced, checks performed, and any human corrections below.

## FE-02 — CT-01 nullable estimate compatibility

- Prompt: align the frontend plot contract and map layer with CT-01; include an unknown-crop fixture; avoid estimate rendering/extrusion when `est` is null and avoid zero-energy division.
- Files: `src/api/types.ts`, `src/api/fixtures/demo.json`, `src/map/layers/plots.ts`.
- Checks: not run in this workspace.
- Human correction: unknown crops use the neutral estimated-plot fill instead of being colored as sugarcane.

## FE-00 — Frontend scaffold correction

- Prompt: Align the starter with SPEC §9.5 and §9.1; add responsive shell, design tokens, fonts, required tooling/dependencies, Vite env types, and a first real test.
- Files produced: `frontend/src/theme/tokens.css`, `frontend/src/theme/theme.ts`, `frontend/src/App.tsx`, `frontend/src/vite-env.d.ts`, `frontend/src/lib/format.ts`, `frontend/src/lib/format.test.ts`, `frontend/tailwind.config.ts`, `frontend/postcss.config.js`, `frontend/eslint.config.js`, `frontend/vitest.config.ts`; updated package scripts/dependencies, `tsconfig.json`, and `index.html`.
- Checks: `npm run lint`, `npm run build`, `npm test`, and `git diff --check` passed.
- Human corrections: none recorded.

## FE-01 — API fixtures and mock demo stream

- Prompt: Implement the Section 10.1 API shapes, SAMPLE fixtures for every frontend endpoint, mock/real API switch, and the spacebar event replay for demo beats three through six.
- Files produced: `frontend/src/api/types.ts`, `frontend/src/api/client.ts`, `frontend/src/api/fixtures/demo.json`; updated `frontend/src/App.tsx` to wire mock replay shortcuts.
- Checks: `npm run lint`, `npm run build`, `npm test`, and `git diff --check` passed.
- Human corrections: none recorded.

## FE-10 — Map core

- Prompt: Add MapLibre with an interleaved deck.gl overlay, Esri imagery and CARTO Positron basemaps, satellite-only Terrarium terrain, the Sentinel-2 image overlay, camera presets and intro, and panel-aware camera padding.
- Files produced: `frontend/src/map/MapView.tsx`, `frontend/src/map/basemaps.ts`, `frontend/src/map/camera.ts`, `frontend/src/map/views.ts`; updated `frontend/src/App.tsx`, `frontend/src/state/store.ts`, `frontend/src/theme/tokens.css`, `frontend/src/api/fixtures/demo.json`, and `frontend/vite.config.ts`.
- Checks: `npm run lint`, `npm run build`, `npm test`, and `git diff --check` passed; verified live map rendering and the `[` panel shortcut in the browser.
- Human corrections: none recorded.

## FE-12 — Map layers and live status

- Prompt: Render plots, groups, and buyers as pickable deck.gl layers; show hover details and listing pulses; keep map data current from API events.
- Files produced: `src/map/layers/types.ts`, `src/map/layers/plots.ts`, `src/map/layers/groups.ts`, `src/map/layers/buyers.ts`; updated `src/map/MapView.tsx` and `src/theme/tokens.css`; added `@deck.gl/extensions` for dashed group hulls.
- Checks: `npm run lint`, `npm run build`, `npm test`, and `git diff --check` passed. Vite reports the existing large MapLibre and deck.gl chunk advisory.
- Human corrections: none recorded.

## FE-13 — View switcher

- Prompt: Add Satellite, Map, and 3D energy selection in the header, cycle them with `V`, and update the map legend for each view.
- Files produced: `src/map/Legend.tsx`; updated `src/App.tsx`, `src/map/MapView.tsx`, and `src/theme/tokens.css`.
- Checks: `npm run lint`, `npm run build`, `npm test`, and `git diff --check` passed. Vite reports the existing large MapLibre and deck.gl chunk advisory.
- Human corrections: none recorded.

## FE-11 — National layer and province selection

- Prompt: Render sample province data, an energy legend, the Nakhon Sawan pilot focus, and a province detail card; clicking the pilot province flies to its tile.
- Files produced: `src/map/layers/provinces.ts`; updated `src/state/store.ts`, `src/map/MapView.tsx`, `src/map/Legend.tsx`, `src/App.tsx`, and `src/theme/tokens.css`.
- Checks: `npm run lint`, `npm run build`, `npm test`, and `git diff --check` passed. Vite reports the existing large MapLibre and deck.gl chunk advisory.
- Human corrections: none recorded.

## FE-40 — Farm view

- Prompt: Add a plot farm inset/modal with Satellite, NDVI, and Energy modes, harvest markers, and a selectable twelve-month NDVI timeline.
- Files produced: `src/farm3d/FarmView.tsx`; updated `src/map/layers/plots.ts`, `src/map/MapView.tsx`, `src/state/store.ts`, `src/App.tsx`, and `src/theme/tokens.css`.
- Checks: `npm run lint`, `npm run build`, `npm test`, and `git diff --check` passed. Vite reports the existing large MapLibre and deck.gl chunk advisory.
- Human corrections: none recorded.

## FE-80 — Demo controls and replay

- Prompt: Add `?demo=1` and `D` demo mode, Space/Shift+Space replay, keyboard help, and keep map shortcuts available.
- Files produced: updated `src/App.tsx`, `src/api/client.ts`, `src/map/MapView.tsx`, and `src/theme/tokens.css`.
- Checks: `npm run lint`, `npm run build`, `npm test`, and `git diff --check` passed. Vite reports the existing large MapLibre and deck.gl chunk advisory.
- Human corrections: none recorded.

## Integration — nullable estimate contract

- Prompt: Neil asked to bring the backend and Rio's latest frontend changes onto `main`.
- Files adjusted: merged FE-02 nullable-estimate guards into the later FE-80 plot layers; updated `src/farm3d/FarmView.tsx` to show an unavailable-estimate message and use zero extrusion for unknown estimates.
- Checks: integrated `npm run build` passed. Vite emitted its existing advisory about MapLibre/deck.gl chunks exceeding 500 kB.
- Human corrections: none.

## Fix — blank map and empty side panels (Claude Code, at Neil's request)

- Prompt: Neil reported the app showed only a bare map; asked to find and fix the problem. Note: this edits Rio-owned `frontend/` at Neil's direct request; Rio should review.
- Root causes: (1) `map/camera.ts` threw when the real API named the province "Nakhon Sawan Province", aborting the intro and showing "Map data unavailable"; (2) `theme/theme.ts` returned alpha on a 0–1 scale but deck.gl expects 0–255, so every plot, group hull and province rendered at ~0.4% opacity (invisible); (3) the Community and Details panels were static placeholders — FE-20/21/30/50/60 had not been built; (4) group labels lacked glyphs for `· ≈ –` and were hidden by terrain depth testing.
- Files changed: `src/map/camera.ts` (pilot province via `detailed`, no throw), `src/theme/theme.ts` (0–255 alpha), `src/map/layers/{provinces,groups,plots,types}.ts` (pilot flag, translucent choropleth, `characterSet: "auto"`, flat layers drawn without depth test), `src/map/MapView.tsx` (reads shared store, 50 km buyer ring, fly-to/camera events, right-click Clicky), `src/state/store.ts` (shared live data + event reducer, personas, toasts, search state), `src/api/client.ts` (SSE status callback), new `src/api/live.ts` (initial load, SSE, polling fallback every 4 s), new `src/panels/left/Community.tsx`, `src/panels/right/Details.tsx`, `src/assistant/{Clicky.tsx,clickyEvents.ts}`, `src/map/Toasts.tsx`, `src/lib/format.ts` (+ worked-example tests), `src/App.tsx` (persona switcher, panels), `src/theme/tokens.css`.
- Checks: `tsc -b`, `npm run lint`, `npm test` (3 passed), `vite build` passed. Browser-verified at 1440×900 against the real API (listing → toasts/gold plot → group hull + thread → buyer search → Request to buy → accepted) and in mock mode (Space replay).
- Human corrections: none yet.
