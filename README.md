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
npm install        # install the small production dependency set
npm run dev        # http://localhost:3000
```

On first run the server automatically creates `data/db.json` from an empty template. Open `http://localhost:3000`, click **Create account**, sign up with any email/password (stored locally, password hashed with scrypt), and start using the app. Data persists across page refreshes and server restarts in the JSON file.

The project archive contains source code and the lockfile, not a prebuilt `node_modules/` directory. Install dependencies once after extracting. The runtime dependencies are `express`, `cookie-parser`, `dotenv`, `express-rate-limit`, and `helmet`; no frontend build system or external database is required.

Run the project checks and automated tests (no credentials or live services needed):

```bash
npm run check   # parse JavaScript and verify local HTML asset references
npm test        # run the full node:test suite
npm run verify  # run both checks
```

---

## 2. Product experience

The interface is built as one consistent workspace rather than a set of unrelated admin pages. The shared design layer provides:

- A grouped, responsive navigation system with a remembered desktop collapse preference and keyboard-operable mobile drawer.
- A clear prospecting flow: discover businesses, review intent signals, qualify and organise leads, then manage follow-ups.
- Consistent typography, spacing, status colours, forms, tables, loading states and empty states across every screen.
- Accessible dialogs with focus management, escape-to-close behaviour, and visible focus states.
- A focused overview with a live pipeline snapshot and a daily discovery-agent summary.

The visual direction borrows broad product principles from modern prospecting tools: explain the workflow, keep lead evidence visible, make filters and next actions easy to find, and keep review separate from automated execution. It does not rely on external UI frameworks or copy another product's interface.

---

## 3. Sales intelligence and outcome learning

Every saved lead receives a separate, server-computed **Sales Intelligence** snapshot with six explainable dimensions:

- **Ideal customer fit:** compares recorded industry, area, website condition and suggested service against the saved ICP.
- **Website opportunity gap:** distinguishes verified website gaps from unverified or simply unlisted website information.
- **Buying intent:** uses recorded signal text and age; an explicit request is treated differently from a general website mention.
- **Contact confidence:** distinguishes contact details merely recorded from phone/email routes and decision-maker details that have been marked verified.
- **Timing:** considers signal freshness, current pipeline stage and very recent contact attempts.
- **Service fit:** maps the prospect to one of Rayaatta's actual offers—business website, website refresh, product catalogue or enquiry/booking landing page.

The app keeps two scores separate. **Sales priority** includes buying intent and timing; **Service opportunity** prioritises fit for Rayaatta's services, observable website opportunity and contactability, so a good passive target is not buried simply because it has not posted a request. Neither score is a purchase probability. Both are internal prioritisation aids, not guarantees. Each dimension contains evidence, confidence and missing-information notes. An absent directory URL is never proof that a business has no website, and the UI suggests practical next actions instead of inventing a decision-maker.

The Signals Inbox also shows an evidence-backed **Qualification Score** with positive factors, deductions and observations under “Why this score”. An existing website reduces the basic-site opportunity by default; only specific recorded weaknesses (such as a free-hosted subdomain, HTTP-only URL or distinct homepage audit findings) can offset that deduction. A clean audited site reduces the opportunity further. See [`docs/LEAD_SCORING_RULES.md`](docs/LEAD_SCORING_RULES.md) for the exact weights, caps and limitations. Buying intent is separate: directory discovery time, a public phone number and a Google Maps listing do not create a High Intent label.

The Sales Intelligence page includes five Uganda-focused prospecting plays: clinics/pharmacies, hospitality, retail catalogues, professional services, and schools/training. Each play includes one-click Google web and Google Maps search shortcuts, target areas, fit checks and reasons to disqualify a poor-fit record. These search links are a no-API-key workaround, not verified lead lists. Review the business and website before saving it as a prospect. The lead detail page recommends a service-specific offer and discovery questions from the available evidence.

The lead profile stores optional decision-maker name, role, public source URL and verification date, plus a separate contact-channel verification date. Only mark these as verified after checking a reliable source or confirming the details directly. The lead detail page can run a user-triggered homepage audit against the saved public website URL. It inspects returned HTML for HTTPS, title/description metadata, viewport declaration, language, H1 structure, image alt attributes and contact/enquiry routes. The audit is bounded by response-size and timeout limits and uses the project's SSRF-safe fetcher, which blocks private/internal addresses and gated social platforms. Static HTML findings remain source-recorded evidence, not verified visual defects; inspect the page on a real phone and test its enquiry journey before mentioning problems in outreach.

### Website enrichment and Rayaatta sales hooks

During a discovery-agent run, a bounded automatic research pass checks up to four eligible candidates. If a candidate has no recorded website and has a public phone (or is a large institution that should not be mistaken for a starter-site prospect), the agent searches DuckDuckGo and Bing for a likely official domain. A search result is stored as **inferred**, with its result URL and a manual-confirmation warning; it is never silently treated as a verified official website. When a likely URL is found, the agent attempts a static homepage audit. Eligible existing websites can also be audited directly. The pass is intentionally capped so source timeouts do not turn each run into an unbounded crawl.

The Rayaatta audit looks for commercial hooks that match the studio's offers: free/hosted subdomains (`netlify.app`, `lovable.app`, `vercel.app`, `wixsite.com`, `blogspot.com`, `wordpress.com`), HTTP-only pages, no actionable WhatsApp route, heavy WordPress responses, missing mobile viewport declarations and suspicious visible SEO-spam terms. It stores each finding, a bounded bonus and an observation/recommendation. Plain mentions of WhatsApp do not count as an actionable route. These are static-HTML heuristics and can produce false positives; review the page before making any claim to a business. A missing URL in a directory is not scored like a verified missing website, and hospitals, universities, ministries, banks and corporations without a recorded website are capped as low-priority institution checks until researched.

Every lead can also receive a `recommendedDemo` match from Rayaatta's own demonstration projects: Mirembe Health for healthcare, Prenam Pharmacy for pharmacies, Kampala Carry for retail/catalogues, and Uganda Family Tours for tourism. The same match and service-specific pitch angle are included in template outreach and passed to the optional AI prompt. Each message labels the work as a demonstration concept, not a client case study.

The **Record what happened** form captures positive replies, meetings, proposal requests, wins, non-interest, no response, bad contact details and not-a-fit outcomes. These structured records power the Sales Intelligence page, which compares results by category, discovery source, area and suggested service. Groups with fewer than five outcomes are flagged as small samples; the app does not silently change ICP targets or scoring weights from weak evidence. The score is recalculated when the saved ICP changes, and recent contact attempts are protected from being incorrectly promoted by a manual pipeline-stage change.

## 4. Practical prospecting workflow for Rayaatta

Use this as a repeatable internal routine rather than treating the app as a bulk scraper:

1. **Choose one service lane for the session.** Start with one segment (for example, retail product catalogues or clinics) and one or two target areas. Focused searches are easier to qualify than broad Kampala-wide lists.
2. **Research and capture a small batch.** Use the built-in discovery sources, prospecting search links, public directories and manual referrals. Save the original source URL/query. Do not treat a Google result or a social profile as a verified business record.
3. **Verify the basics before scoring heavily.** Confirm that the business is operating, identify its correct website (including social-only presence), check its customer enquiry path and record a public business contact. Use `verified_at` and contact verification fields only after checking the source.
4. **Run the homepage audit where a public website exists.** Treat static warnings as inspection leads, not proven defects. Check the site on a real phone and test the contact/booking/order route. Save only concrete observations.
5. **Use the suggested offer as a starting hypothesis.** The app proposes a business website, refresh, catalogue or landing page. Confirm the real commercial problem in a conversation before preparing a proposal.
6. **Personalise one useful opening.** Mention one relevant, observable detail and offer one specific improvement. Do not claim a conversion, speed, accessibility or SEO problem unless it has actually been checked. Outreach drafts are drafts only and are never sent automatically.
7. **Record the result.** Log the channel and outcome, set a follow-up, and review patterns by service, area and source only after there are enough outcomes. The app flags small samples; do not change your targeting based on one reply.

A practical first pilot is 10–15 carefully checked prospects per service lane, not hundreds of unreviewed listings. Track time spent, valid contact routes, conversations, proposals and wins. This shows whether the workflow saves time and produces real opportunities.

The current app can automate local scoring, bounded public website lookup, static homepage checks, Rayaatta demo matching, record keeping and template drafting. Live discovery coverage depends on configured providers and source availability; email verification, decision-maker enrichment, real-time social listening, browser-rendered audits and automated outreach are not claimed as built-in capabilities.

---

## 4. Data storage (JSON file)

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
    "lead_feedback": [],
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

Existing data files are migrated automatically on load: missing tables are added and existing leads receive safe defaults for optional intent, contact-verification, sales-intelligence and homepage-audit fields. Existing scores and records are preserved.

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

## 5. Optional configuration

Copy `.env.example` to `.env` only if you want optional integrations. Never commit `.env`.

| Variable | Required | Purpose |
|---|---|---|
| `NODE_ENV` | No | `development` / `production` / `test` |
| `PORT` | No | Server port (default `3000`) |
| `APP_URL` | No | Public app URL |
| `DATA_FILE` | No | Path to JSON data file (default `data/db.json`) |
| `COOKIE_SECURE` | No | `true` over HTTPS (defaults to `true` in production) |
| `GOOGLE_PLACES_API_KEY` | No | Enables Google Places / Maps business discovery. Google Places may incur Google Cloud charges depending on your account and usage; it is not required for free web-search discovery. |
| `SEARXNG_ENABLED` | No | Enables free SearXNG public-instance search (default `true`; no API key). Public instances can be unavailable or rate-limited. |
| `SEARXNG_INSTANCES` | No | Comma-separated HTTPS SearXNG instance URLs. Defaults to two community instances; you can replace them with an instance you trust. |
| `EXA_FREE_TIER_ENABLED` | No | Explicitly enables Exa's Free Starter search integration (default `false`). Rayaatta uses at most one Lite query per agent run. |
| `EXA_API_KEY` | No | Exa Free Starter key. Keep the Exa account on its Free Starter plan; the app does not select or activate paid plans. |
| `AI_PROVIDER` | No | `openai`, `anthropic` or `openai-compatible` |
| `AI_API_KEY` | No | Provider API key (backend only) |
| `AI_MODEL` | No | Model name, e.g. `gpt-4o-mini` |
| `AI_BASE_URL` | No | Optional HTTPS base URL for `openai-compatible` providers |

### Free multi-provider web search

The `web_search` source combines the existing DuckDuckGo and Bing public-result fallbacks with SearXNG. SearXNG is open-source; Rayaatta uses a small number of requests to community-operated public instances and retries normal HTML when an instance has disabled JSON output. Public instances are best-effort, can rate-limit or disappear, and are not guaranteed by Rayaatta. You can set `SEARXNG_INSTANCES` to an HTTPS instance you trust or turn it off with `SEARXNG_ENABLED=false`. See the [SearXNG Search API documentation](https://docs.searxng.org/dev/search_api.html) and the [public instance directory](https://searx.space/).

Exa is an optional additional provider, not required for the app to work. Exa currently advertises a Free Starter tier with monthly credits and no payment method requirement. Rayaatta only calls it when both `EXA_FREE_TIER_ENABLED=true` and `EXA_API_KEY` are set, and it sends at most one `lite` request per agent run. Keep the Exa account on its Free Starter tier; do not add a payment method or upgrade if you want to keep search at zero cost. See [Exa's current free-tier terms](https://exa.ai/pricing/) and [Search API documentation](https://exa.ai/docs/search/quickstart).

No Brave API, SerpApi, Parallel paid API, Mojeek scraping, headless browser, or paid SERP service is included. Google Search and X-ray remain available as manual launch links, while Google Maps / Places is a separate optional Google Cloud integration that may be billable.

### Google Places setup (optional)

1. In Google Cloud Console enable **Places API (New)** and create an API key restricted to that API.
2. Put the key in `GOOGLE_PLACES_API_KEY`.
3. Discovery calls `https://places.googleapis.com/v1/places:searchText` from the backend with a field mask, page tokens and attribution. Results are **temporary** and never auto-copied into the CRM. Only a `place_id` reference is stored in `google_place_refs` when the user verifies a business and saves it.

### AI provider setup (optional)

Set `AI_PROVIDER`, `AI_API_KEY` and `AI_MODEL`. Supported adapters live in `src/services/outreach/ai-provider.js`. When the AI provider is missing or fails, outreach drafts automatically fall back to the built-in template generator. The AI prompt only includes verified business facts, forbids invented claims, and the backend rejects AI output that claims "no website" without verification. Drafts are never sent automatically.

### Supabase (optional / unused)

Supabase is **no longer required or used** by the application. The old SQL migrations in `supabase/migrations/` are retained only as an optional historical reference for anyone who wants to migrate the JSON schema into Postgres later; they are not executed or read at runtime.

---

## 6. Project structure

```
rayaatta-leads/
├── data/
│   └── db.json                  # auto-created local JSON data file (empty template)
├── public/
│   ├── index.html, login.html, discover.html, leads.html, lead-details.html,
│   │   pipeline.html, follow-ups.html, imports.html, settings.html, signals.html, intelligence.html
│   ├── css/{main,components,responsive,polish}.css
│   ├── js/{api,auth,ui,dashboard,discover,leads,lead-details,intelligence,pipeline,follow-ups,imports,settings}.js
│   └── assets/logo.svg
├── src/
│   ├── server.js, app.js
│   ├── config/{environment,constants}.js
│   ├── database/{json-store,db-errors}.js
│   ├── middleware/{auth,validate,error-handler}.js
│   ├── routes/{auth,storage,dashboard,discovery,discovery-presets,saved-searches,leads,activities,intelligence,follow-ups,icp,imports,capture,signals,agent-runs}.routes.js
│   ├── services/
│   │   ├── auth/auth-service.js
│   │   ├── discovery/{google-places,presets,query-builder}.js
│   │   ├── leads/{lead-service,scoring-service,qualification-service,sales-intelligence-service,feedback-service,website-audit-service}.js
│   │   ├── signals/{capture-service,intent-service}.js
│   │   ├── agent/agent-runner.js
│   │   ├── imports/csv-service.js
│   │   └── outreach/{draft-service,ai-provider}.js
│   ├── data/discovery-presets.js
│   └── utils/http.js
├── supabase/migrations/          # legacy optional reference only (unused)
├── scripts/check.js               # dependency-free JavaScript / asset checks
├── tests/ (node:test; includes local JSON/auth and source-adapter tests)
├── docs/PHASE_REPORT.md
├── .env.example
├── .gitignore
├── package.json
└── README.md
```

### Key backend decisions

- **JSON store query interface:** `src/database/json-store.js` exposes a small `.from(table).select/insert/update/delete` builder so routes and services keep clear, validated queries. It implements filters, search (`or`/`ilike`), sorting, pagination, single/maybeSingle, unique constraints (`users.email`, owner+name on custom presets/saved searches), UUID ids, timestamps and atomic persistence.
- **Local sessions + ownership:** `src/middleware/auth.js` verifies the httpOnly session token and attaches the local user; every route still filters by `req.user.id` (`owner_id`), preserving owner-scoped data isolation.
- **Never trust the client:** `owner_id`, `opportunity_score`, `score_reasons`, qualification scores/reasons and sales-intelligence snapshots are ignored if sent by the browser. Scores are always computed server-side from recorded evidence.
- **Validation & errors:** every write validates whitelisted fields first (`src/middleware/validate.js`); consistent JSON errors `{ error: { code, message, details? } }`.
- **Security:** Helmet with CSP (same-origin scripts only), `x-powered-by` disabled, rate limiting on `/api` and stricter on `/api/auth`, `/api/discovery/search`, `/api/capture` and `/api/agent-runs/run-now`, JSON body limit 2 MB, CSV max 1 MB / 2,000 rows, safe CSV parser. Quick-Capture URL fetches only public `http(s)` pages with a 5-second timeout, size cap, manual redirect validation and private/localhost address blocking (SSRF guard); no headless browsers and no scraping of gated platforms.
- **Archive, don't delete:** archiving sets `archived_at` and keeps all history. Permanent delete exists but is confirmation-gated and secondary in the UI.
- **Duplicate detection:** normalized names, Ugandan phone normalization and website domains; returns a 409 warning that requires explicit confirmation and never auto-merges.

---

## 6. API overview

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

## 7. Lead source & qualification metadata

Leads store source and qualification metadata (accepted through `POST /api/leads` and `PATCH /api/leads/:id`):

| Field | Rules |
|---|---|
| `source_preset_id`, `source_query` | Optional strings recorded from discovery. |
| `source_metadata` | Object; only whitelisted non-Google keys are stored (`preset_id`, `preset_name`, `query`, `category`, `location`, `source_label`, `captured_at`). Google Places business content is never persisted. |
| `qualification_status` | `unreviewed`, `likely_needs_website`, `needs_review`, `unlikely`. On create it defaults to the server suggestion unless explicitly provided; PATCH can override after manual review. |
| `qualification_score`, `qualification_reasons`, `qualification_updated_at` | Server-computed only (client values ignored). Deterministic rules live in `src/services/leads/qualification-service.js` (`rule_version: 2026-12-v1`). |

Built-in search presets are read-only code (`src/data/discovery-presets.js`); custom presets live in `discovery_presets` and saved searches in `saved_discovery_searches`, both owner-scoped in the JSON store.

---

## 8. Signals inbox, Quick-Capture & agent runs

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

`POST /api/leads` and `PATCH /api/leads/:id` also accept `source_type` (extended source list), `source_url`, `intent_signal`, `signal_date`, `intent_score` (0–100 or null) and `not_a_fit_reason`. When an `intent_signal` is supplied without an `intent_score`, the server computes a deterministic 0–100 evidence score from explicit web-need keywords, Uganda location, an observed original publication date and contact availability (`src/sources/intent-rules.js`). Directory/import timestamps never count as buying-signal recency, and numeric score alone never creates a High Intent label. The separate manual `opportunity_score` remains based on verified observations.

---

## 9. Scoring model (0–100, server-side)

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

## 10. Testing

```bash
npm test
```

Tests use Node's built-in test runner. They include:

- `tests/json-store-auth.test.js` — real local JSON store + local auth end-to-end: auto-creation of the data file, scrypt password hashing, signup/login/logout/me cookies, leads CRUD, duplicate detection, archive/restore, activities, CSV preview/commit/history, follow-ups, DNC blocking, outreach template fallback, owner isolation, persistence after reopening the file.
- `tests/signals-api.test.js` — schema auto-migration, Quick-Capture raw-text signal extraction, signals inbox list/filter/dismiss/ownership, add-to-CRM conversion, agent-run settings and run-now logging.
- Existing mock-based suites (`api`, `security`, `csv`, `scoring`, `outreach`, `google-places`, `discovery-*`) covering validation, ownership 404s, rate limits, security headers, scoring/qualification rules, CSV edge cases, outreach safety and mocked Google Places requests.

**Not tested live:** live Google Places requests and live AI provider calls (mocked/fallback paths tested; no credentials needed for core app).

---

## 11. Deployment notes

- Run `npm run dev` locally, or `npm start` in production. The server serves both the API and the static frontend from `public/`.
- Persist the `data/` directory (or the file pointed to by `DATA_FILE`) on your host/volume and back it up regularly.
- Use HTTPS in production and set `COOKIE_SECURE=true` (also default when `NODE_ENV=production`).
- If deploying behind a reverse proxy, configure trust proxy appropriately for rate limiting.
- Respect Uganda's Data Protection and Privacy Act and Google Maps Platform terms when collecting and using business information.


## Evidence-first prospect qualification

Maps, directories and public registers are discovery inputs only. The agent researches candidates before they can enter the Signals Inbox; ordinary business listings are filtered out. See [`docs/PROSPECT_QUALIFICATION.md`](docs/PROSPECT_QUALIFICATION.md) for the qualification gates, evidence standards, run counters and audit limitations.
