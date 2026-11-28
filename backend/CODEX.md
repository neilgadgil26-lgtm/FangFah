# Neil's Codex log

Record each ticket's prompt, files produced, checks performed, and any human corrections below.

## 2026-11-28 — Finish backend implementation and local checks

- Prompt: finish the backend and explain where local API keys belong.
- Files changed: added `app/api/search.py` and `app/api/group_plans.py`; registered those routes and `/seed/tile_s2.png` in `app/main.py`; made database reset work without unlinking an open SQLite file in `app/repositories.py`; updated `scripts/build_tile.py` to use WorldCover cropland pixels for fallback sample plot placement and to permit explicit approximate location fallbacks; generated `seed/` outputs; updated `README.md` and `tickets/status.md`.
- Local setup: created ignored `backend/.env` from `.env.example` (credential values remain blank); installed dependencies in ignored `backend/.venv` with Python 3.13.
- Checks: seed scripts completed (30 plots, 77 provinces); `compileall` passed; local API startup, health/read routes, tile PNG, search, listing/pooling, pickup plan, reset, and demo steps 3–6 passed; estimator acceptance values passed; demo DB was reset to the seed state afterward. No pytest suite was added or run.
- Limitations: external Overpass and KTIS geocoding were unavailable, so generated plot geometries and approximate KTIS location are labelled SAMPLE/approx; the fallback plot centres use ESA WorldCover cropland pixels. FIRMS produced no hotspots because `FIRMS_MAP_KEY` is blank. No LINE/OpenAI live call or Ake phone rehearsal was possible without actual credentials and access.
- Human correction: Neil clarified that the previously pasted credential-looking strings were placeholders; no real secrets were supplied or recorded.

## 2026-11-28 — Start local app and verify configured services

- Prompt: Neil said the keys were in and asked me to run the project or explain how.
- Files changed: `scripts/build_tile.py` now loads the ignored `.env` for seed builds and writes plot `fire_check` values after retrieving FIRMS results; `app/repositories.py` now reloads the current seed file on database reset instead of reading stale rows through a second SQLite connection. Regenerated `seed/hotspots.json` and `seed/plots.geojson`; updated `tickets/status.md`.
- Checks: backend and frontend started at localhost ports 8000 and 5173; health/read routes and frontend page returned success; LINE bot-info check returned HTTP 200; FIRMS check returned HTTP 200 and the build saved 406 hotspot rows plus all 30 plot fire checks; OpenAI text assistant and image Responses requests succeeded. `compileall` passed. No credentials or response text were printed.
- Remaining manual step: ngrok is not installed, so a public LINE webhook could not be exercised; Ake's phone rehearsal is still needed. Seed builder used the documented SAMPLE fallbacks when Overpass/KTIS geocoding timed out.

## 2026-11-28 — Fix frontend data and live-event blockers (Claude Code)

- Prompt: Neil reported the web app showed only a bare map and the side chat never loaded; asked to find and fix the cause.
- Root causes (backend): (1) `/api/events` sent every event as an unnamed SSE `message`, because `app/events.py` yielded pre-formatted strings that sse-starlette wraps as `data:`, so browsers never received `plot.listed`/`group.formed`/etc.; (2) `scripts/make_national.py` compared `"Nakhon Sawan Province"` to `"nakhon sawan"`, so no province had `detailed: true` and the 1.8× SAMPLE scale for production provinces never applied; (3) listing, group formation and request answers wrote no Community system messages, so the Activity and group threads stayed empty.
- Files changed: `app/events.py` (yield `{"event", "data"}` dicts); `scripts/make_national.py` (strip " Province" suffix); `seed/national.geojson` (rewritten offline from the existing geometry with the fixed name/sample functions: Nakhon Sawan now `detailed: true`); new `app/services/thread_messages.py`; `app/services/listing_workflow.py`, `app/api/requests.py`, `app/line/handlers.py` now post system lines to `T-ACTIVITY`/group threads and publish `message.created`.
- Checks: ran this backend on port 8001 against a scratch DB; demo steps 3 and 5 produced the expected thread messages; raw SSE stream inspected before/after the fix; full browser loop verified with the frontend.
- Human correction: none yet. Restart uvicorn with `RESET_DB=1` once so the fixed `national.geojson` is served.

## 2026-11-28 — LINE webhook not reaching the backend (Claude Code)

- Prompt: Neil reported LINE did nothing and the side chat stayed blank on the running app.
- Root causes: (1) the LINE channel had no webhook URL set ("Webhook endpoint not found") and no tunnel was running; (2) `LINE_CHANNEL_SECRET` in the ignored `backend/.env` had one character in uppercase, so every LINE-signed request failed signature verification with 401 (confirmed by recomputing the HMAC of LINE's captured test request — only the lowercased secret matches); (3) SSE through the Vite proxy/ngrok only opened after the first 15 s ping.
- Changes: started `ngrok http --url=rundown-quilt-petri.ngrok-free.dev 8000`; set the channel webhook endpoint to `https://rundown-quilt-petri.ngrok-free.dev/line/webhook` via the Messaging API; lowercased the secret in `.env` (value never printed or committed); `app/events.py` now sends an SSE comment on connect. Copied all fixes from the working folder into this checkout.
- Remaining manual steps: restart uvicorn (settings are cached at startup); enable "Use webhook" in LINE Developers (API reports `active: false`); keep auto-reply off in LINE OA Manager; Ake rehearsal.
