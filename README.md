# Rayaatta Leads

Internal AI-assisted lead generation, business intelligence and CRM web app for **Rayaatta Web Studio**, a web design and development studio in Kampala, Uganda.

- **Frontend:** HTML5, CSS3, vanilla JavaScript + Fetch API (no frameworks)
- **Backend:** Node.js + Express 5 (ES modules), REST API
- **Storage & Auth:** Local **JSON file** (`data/db.json`) + local password/session auth (Node `crypto.scrypt`, httpOnly cookies) — **no database, no Supabase, no external credentials required**
- **Optional integrations:** Google Places API (New) Text Search (backend only), pluggable AI outreach provider with built-in template fallback, CSV import

> All dashboard numbers are calculated live from your saved JSON data. No business records, statistics or success messages are invented or hardcoded. The data file starts completely empty (no seed data).

---

## 1. Quick start

Requirements: Node.js 20+ only. No Supabase project, database server or `.env` file is needed.

```bash
cd rayaatta-leads
npm install        # already included in the zip bundle's node_modules/ folder
npm run dev        # http://localhost:3000
```

On first run the server automatically creates `data/db.json` from an empty template. Open `http://localhost:3000`, click **Create account**, sign up with any email/password (stored locally, password hashed with scrypt), and start using the app. Data persists across page refreshes and server restarts in the JSON file.

> **Note for this workspace / zip bundle:** `node_modules/` is not kept inside the workspace mount, but the delivered `rayaatta-leads.zip` bundle **includes `node_modules/`**, so it can run with just `npm run dev` after unzipping (no separate install needed). On a normal machine without the bundled dependencies, run `npm install` once inside `rayaatta-leads/` first. Dependencies are the five lightweight packages `express`, `cookie-parser`, `dotenv`, `express-rate-limit`, `helmet`; `@supabase/supabase-js` has been removed.

Run tests (no credentials or network needed):

```bash
npm test
# or: node --test tests/*.test.js
```

---

## 2. Data storage (JSON file)

All data is stored in **one human-readable JSON file**, by default:

```
rayaatta-leads/data/db.json
```

Override the location with the optional `DATA_FILE` environment variable (relative paths resolve from the project root). The file is created automatically from an empty template if missing or empty.

Structure:

```json
{
  "schema_version": 1,
  "meta": { "app": "Rayaatta Leads", "created_at": "...", "updated_at": "..." },
  "tables": {
    "users": [],
    "sessions": [],
    "leads": [],
    "lead_activities": [],
    "follow_up_tasks": [],
    "google_place_refs": [],
    "import_batches": [],
    "icp_profiles": [],
    "discovery_presets": [],
    "saved_discovery_searches": [],
    "lead_signals": [],
    "agent_runs": [],
    "agent_settings": []
  }
}
```

Existing data files are migrated automatically on load: missing tables are added and existing leads receive safe defaults for the optional intent fields (`source_type: "manual"`, `source_url: null`, `intent_signal: null`, `signal_date: null`, `intent_score: null`, `not_a_fit_reason: null`).

- Every record gets a UUID `id`, `created_at` / `updated_at` timestamps and an `owner_id` (the signed-in local user's id). Reads/writes in routes filter by `owner_id`, so multiple local accounts on the same machine stay isolated.
- **Atomic + safe writes:** every mutation is serialized through an in-process queue, applied to a cloned copy, written to a temporary file in the same directory, then renamed over `data/db.json`. A crash or concurrent request cannot leave a half-written file; if the disk write fails the in-memory state is rolled back.
- **Backup:** copy `data/db.json` to snapshot all CRM data. It is plain JSON you can inspect.
- **Settings page:** shows the active JSON file path, file size, last-write time, schema version and record counts per collection (from `GET /api/storage`).

### Local auth

- Signup/login/logout/me/refresh endpoints use local accounts stored in the `users` table.
- Passwords are hashed with Node's built-in `crypto.scryptSync` + a random 16-byte salt (`scrypt$<salt>$<hash>`), verified with `timingSafeEqual`.
- Sessions are random 32-byte tokens stored only as SHA-256 hashes in `sessions`; the raw token is sent in an httpOnly, SameSite=Lax cookie (`rayaatta_session`, 30 days). No tokens are stored in localStorage.
- No Supabase configuration is required; the old Supabase adapter has been removed.

---

## 3. Optional configuration

Copy `.env.example` to `.env` only if you want optional integrations. Never commit `.env`.

| Variable | Required | Purpose |
|---|---|---|
| `NODE_ENV` | No | `development` / `production` / `test` |
| `PORT` | No | Server port (default `3000`) |
| `APP_URL` | No | Public app URL |
| `DATA_FILE` | No | Path to JSON data file (default `data/db.json`) |
| `COOKIE_SECURE` | No | `true` over HTTPS (defaults to `true` in production) |
| `GOOGLE_PLACES_API_KEY` | No | Enables Business Discovery. When empty, discovery is disabled with a clear setup message; manual entry and CSV import keep working. |
| `AI_PROVIDER` | No | `openai`, `anthropic` or `openai-compatible` |
| `AI_API_KEY` | No | Provider API key (backend only) |
| `AI_MODEL` | No | Model name, e.g. `gpt-4o-mini` |
| `AI_BASE_URL` | No | Optional HTTPS base URL for `openai-compatible` providers |

### Google Places setup (optional)

1. In Google Cloud Console enable **Places API (New)** and create an API key restricted to that API.
2. Put the key in `GOOGLE_PLACES_API_KEY`.
3. Discovery calls `https://places.googleapis.com/v1/places:searchText` from the backend with a field mask, page tokens and attribution. Results are **temporary** and never auto-copied into the CRM. Only a `place_id` reference is stored in `google_place_refs` when the user verifies a business and saves it.

### AI provider setup (optional)

Set `AI_PROVIDER`, `AI_API_KEY` and `AI_MODEL`. Supported adapters live in `src/services/outreach/ai-provider.js`. When the AI provider is missing or fails, outreach drafts automatically fall back to the built-in template generator. The AI prompt only includes verified business facts, forbids invented claims, and the backend rejects AI output that claims "no website" without verification. Drafts are never sent automatically.

### Supabase (optional / unused)

Supabase is **no longer required or used** by the application. The old SQL migrations in `supabase/migrations/` are retained only as an optional historical reference for anyone who wants to migrate the JSON schema into Postgres later; they are not executed or read at runtime.

---

## 4. Project structure

```
rayaatta-leads/
├── data/
│   └── db.json                  # auto-created local JSON data file (empty template)
├── public/
│   ├── index.html, login.html, discover.html, leads.html, lead-details.html,
│   │   pipeline.html, follow-ups.html, imports.html, settings.html
│   ├── css/{main,components,responsive}.css
│   ├── js/{api,auth,ui,dashboard,discover,leads,lead-details,pipeline,follow-ups,imports,settings}.js
│   └── assets/logo.svg
├── src/
│   ├── server.js, app.js
│   ├── config/{environment,constants}.js
│   ├── database/{json-store,db-errors}.js
│   ├── middleware/{auth,validate,error-handler}.js
│   ├── routes/{auth,storage,dashboard,discovery,discovery-presets,saved-searches,leads,activities,follow-ups,icp,imports,capture,signals,agent-runs}.routes.js
│   ├── services/
│   │   ├── auth/auth-service.js
│   │   ├── discovery/{google-places,presets,query-builder}.js
│   │   ├── leads/{lead-service,scoring-service,qualification-service}.js
│   │   ├── signals/{capture-service,intent-service}.js
│   │   ├── agent/agent-runner.js
│   │   ├── imports/csv-service.js
│   │   └── outreach/{draft-service,ai-provider}.js
│   ├── data/discovery-presets.js
│   └── utils/http.js
├── supabase/migrations/          # legacy optional reference only (unused)
├── tests/ (node:test; includes local JSON/auth end-to-end tests)
├── docs/PHASE_REPORT.md
├── .env.example
├── .gitignore
├── package.json
└── README.md
```

### Key backend decisions

- **JSON store query interface:** `src/database/json-store.js` exposes a small `.from(table).select/insert/update/delete` builder so routes and services keep clear, validated queries. It implements filters, search (`or`/`ilike`), sorting, pagination, single/maybeSingle, unique constraints (`users.email`, owner+name on custom presets/saved searches), UUID ids, timestamps and atomic persistence.
- **Local sessions + ownership:** `src/middleware/auth.js` verifies the httpOnly session token and attaches the local user; every route still filters by `req.user.id` (`owner_id`), preserving owner-scoped data isolation.
- **Never trust the client:** `owner_id`, `opportunity_score`, `score_reasons`, qualification scores/reasons are ignored if sent by the browser. Scores are always computed server-side from verified observations.
- **Validation & errors:** every write validates whitelisted fields first (`src/middleware/validate.js`); consistent JSON errors `{ error: { code, message, details? } }`.
- **Security:** Helmet with CSP (same-origin scripts only), `x-powered-by` disabled, rate limiting on `/api` and stricter on `/api/auth`, `/api/discovery/search`, `/api/capture` and `/api/agent-runs/run-now`, JSON body limit 2 MB, CSV max 1 MB / 2,000 rows, safe CSV parser. Quick-Capture URL fetches only public `http(s)` pages with a 5-second timeout, size cap, manual redirect validation and private/localhost address blocking (SSRF guard); no headless browsers and no scraping of gated platforms.
- **Archive, don't delete:** archiving sets `archived_at` and keeps all history. Permanent delete exists but is confirmation-gated and secondary in the UI.
- **Duplicate detection:** normalized names, Ugandan phone normalization and website domains; returns a 409 warning that requires explicit confirmation and never auto-merges.

---

## 5. API overview

All `/api/*` routes except `/api/health` and `/api/auth/*` require a signed-in local session. All data is scoped to the signed-in user.

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/health` | Status + secret-free configuration flags + scoring weights |
| POST | `/api/auth/signup` | Create local account (sets httpOnly session cookie) |
| POST | `/api/auth/login` | Sign in (sets httpOnly session cookie) |
| POST | `/api/auth/refresh` | Confirm/refresh session cookie |
| POST | `/api/auth/logout` | Delete session and clear cookie |
| GET | `/api/auth/me` | Current local user |
| GET | `/api/storage` | JSON data file path, size, last-write time, record counts |
| GET | `/api/dashboard/summary` | Live metrics, stage counts, upcoming follow-ups, recent activity/leads |
| POST | `/api/discovery/search` | Google Places Text Search (temporary results, ICP prioritisation, qualification triage) |
| GET | `/api/discovery/status` | Discovery configuration status |
| GET | `/api/discovery/presets` | Built-in category × Kampala neighbourhood presets merged with user's custom presets |
| POST | `/api/discovery/presets` | Create custom discovery preset |
| PATCH/DELETE | `/api/discovery/presets/:id` | Update / delete owned custom preset |
| GET/POST | `/api/discovery/searches` | List / save discovery searches |
| GET/PATCH/DELETE | `/api/discovery/searches/:id` | Read / update / delete owned saved search |
| POST | `/api/discovery/searches/:id/run` | Record a run (`last_run_at`, optional `result_count`) |
| GET/POST | `/api/leads` | List (search/filter/sort/paginate) / create (duplicate check, server scoring) |
| GET/PATCH/DELETE | `/api/leads/:id` | Lead profile detail / update / permanent delete |
| POST | `/api/leads/import` | CSV preview (`mode: "preview"`) or commit (`mode: "commit"`) |
| POST | `/api/leads/:id/archive`, `/restore` | Archive / restore |
| POST | `/api/leads/:id/score` | Recalculate opportunity score |
| POST | `/api/leads/:id/qualify` | Recalculate qualification metadata (optional `qualification_status` override) |
| POST | `/api/leads/:id/suppress` | Mark Do Not Contact (blocks outreach + follow-ups) |
| POST | `/api/leads/:id/outreach-draft` | Generate editable drafts (AI or template fallback); 403 for DNC |
| GET/POST | `/api/leads/:id/activities` | Contact history / log activity |
| GET/POST | `/api/follow-ups` | List grouped (`overdue`, `due_today`, `upcoming`, `completed`) / create |
| PATCH | `/api/follow-ups/:id` | Complete, reopen, reschedule, edit |
| GET/POST | `/api/icp` | ICP profiles |
| PATCH | `/api/icp/:id` | Update ICP profile |
| GET | `/api/imports` | CSV import history |
| POST | `/api/capture` | Quick-Capture: paste a public URL or raw text → creates a `lead_signals` row with extracted contacts and intent score |
| GET | `/api/signals` | List owned signals inbox (filters: `status`, `source_type`, `signal_strength`, `lead_id`, `limit`) |
| GET/PATCH | `/api/signals/:id` | Read / update an owned signal (`status`, `dismiss_reason`, `signal_strength`) |
| POST | `/api/signals/:id/dismiss` | Mark signal dismissed with an optional reason (alias: `/not-a-fit`) |
| POST | `/api/signals/:id/add-to-crm` | Convert a signal into a lead (optional overrides), mark signal `saved` and link `lead_id` |
| GET | `/api/agent-runs` | List owned agent run history (newest first) |
| GET/PATCH/PUT | `/api/agent-runs/settings` | Get / update daily agent run settings (`enabled`, `run_time`, `max_candidates`, `sources`, `timezone`) |
| POST | `/api/agent-runs/run-now` | Trigger a manual agent run and log it in `agent_runs` |

---

## 6. Lead source & qualification metadata

Leads store source and qualification metadata (accepted through `POST /api/leads` and `PATCH /api/leads/:id`):

| Field | Rules |
|---|---|
| `source_preset_id`, `source_query` | Optional strings recorded from discovery. |
| `source_metadata` | Object; only whitelisted non-Google keys are stored (`preset_id`, `preset_name`, `query`, `category`, `location`, `source_label`, `captured_at`). Google Places business content is never persisted. |
| `qualification_status` | `unreviewed`, `likely_needs_website`, `needs_review`, `unlikely`. On create it defaults to the server suggestion unless explicitly provided; PATCH can override after manual review. |
| `qualification_score`, `qualification_reasons`, `qualification_updated_at` | Server-computed only (client values ignored). Deterministic rules live in `src/services/leads/qualification-service.js` (`rule_version: 2026-12-v1`). |

Built-in search presets are read-only code (`src/data/discovery-presets.js`); custom presets live in `discovery_presets` and saved searches in `saved_discovery_searches`, both owner-scoped in the JSON store.

---

## 7. Signals inbox, Quick-Capture & agent runs

### `lead_signals` table

| Field | Notes |
|---|---|
| `id`, `owner_id`, `created_at` | UUID id, owner-scoped, timestamps |
| `lead_id` | Null until the signal is added to the CRM |
| `source_type` | `web_search`, `uganda_directory`, `rss_intent`, `quick_capture`, `google_places`, `csv` or `manual` |
| `source_name`, `source_url` | Provenance of the signal |
| `title`, `snippet` | Listing title / intent quote or excerpt |
| `contact_hints` | Object with extracted `emails`, `phones`, `whatsapp_links`, `urls`, `website_url` |
| `website_url` | Website extracted from the page/text (or null) |
| `signal_date` | ISO date/time of the signal |
| `signal_strength` | `high_intent`, `medium_intent` or `directory_gap` |
| `status` | `new`, `saved` or `dismissed` |
| `dismiss_reason` | Optional quick reason (`Has good website`, `Too small / no budget`, `Outside Uganda`, `Not target industry`, `Already contacted`) |

### `agent_runs` table

`id`, `owner_id`, `trigger` (`manual` / `scheduled`), `sources_checked`, `candidates_found`, `duplicates_skipped`, `errors` (array of non-fatal warnings), `started_at`, `finished_at`, `status` (`running`, `completed`, `partial`, `failed`).

Agent settings are stored per owner in `agent_settings` (`enabled`, `run_time` in 24-hour `HH:MM` EAT, `max_candidates`, `sources`, `timezone`). `POST /api/agent-runs/run-now` records a run, deduplicates candidates against existing leads/signals and inserts new signals into the inbox.

### Optional lead intent fields

`POST /api/leads` and `PATCH /api/leads/:id` also accept `source_type` (extended source list), `source_url`, `intent_signal`, `signal_date`, `intent_score` (0–100 or null) and `not_a_fit_reason`. When an `intent_signal` is supplied without an `intent_score`, the server computes a deterministic 0–100 intent score from explicit web-need keywords, Uganda location, recency and contact availability (`src/services/signals/intent-service.js`). The existing website-gap `opportunity_score` is unchanged.

---

## 8. Scoring model (0–100, server-side)

Points are only awarded when `verified_at` is set (manual research marked verified):

| Criterion | Points |
|---|---|
| No dedicated website (verified) | +30 |
| Significant mobile usability problems (verified) | +20 |
| Important business information difficult to find (verified) | +15 |
| No clear customer enquiry option (verified) | +15 |
| Product/service presentation needs improvement (verified) | +10 |
| Good fit with offered services (ICP target industries / category) | +10 |

Classification: **High ≥ 70**, **Medium 40–69**, **Low < 40**. The score is internal prioritisation, not purchase probability. Weights live in `src/services/leads/scoring-service.js` and are displayed in Settings.

---

## 9. Testing

```bash
npm test
```

Tests use Node's built-in test runner. They include:

- `tests/json-store-auth.test.js` — real local JSON store + local auth end-to-end: auto-creation of the data file, scrypt password hashing, signup/login/logout/me cookies, leads CRUD, duplicate detection, archive/restore, activities, CSV preview/commit/history, follow-ups, DNC blocking, outreach template fallback, owner isolation, persistence after reopening the file.
- `tests/signals-api.test.js` — schema auto-migration, Quick-Capture raw-text signal extraction, signals inbox list/filter/dismiss/ownership, add-to-CRM conversion, agent-run settings and run-now logging.
- Existing mock-based suites (`api`, `security`, `csv`, `scoring`, `outreach`, `google-places`, `discovery-*`) covering validation, ownership 404s, rate limits, security headers, scoring/qualification rules, CSV edge cases, outreach safety and mocked Google Places requests.

**Not tested live:** live Google Places requests and live AI provider calls (mocked/fallback paths tested; no credentials needed for core app).

---

## 10. Deployment notes

- Run `npm run dev` locally, or `npm start` in production. The server serves both the API and the static frontend from `public/`.
- Persist the `data/` directory (or the file pointed to by `DATA_FILE`) on your host/volume and back it up regularly.
- Use HTTPS in production and set `COOKIE_SECURE=true` (also default when `NODE_ENV=production`).
- If deploying behind a reverse proxy, configure trust proxy appropriately for rate limiting.
- Respect Uganda's Data Protection and Privacy Act and Google Maps Platform terms when collecting and using business information.
