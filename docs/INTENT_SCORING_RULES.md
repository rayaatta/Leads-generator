# Uganda Multi-Source Discovery — Intent Score & Not-a-Fit Rules

Audience: Backend (agent runner, capture, directory adapter, API) and Frontend
(Signals Inbox, lead cards, lead detail). Implemented as pure helpers in
`src/sources/intent-rules.js`; Uganda query/location/keyword data lives in
`src/sources/uganda-queries.js`; public directory list lives in
`src/sources/uganda-directories.js`.

This scoring is **separate** from the existing 0–100 Website Gap Score
(`src/services/leads/scoring-service.js`). That score is unchanged and only
awards points for verified website observations. The intent score below
applies to an unverified candidate/signal and is stored as `leads.intent_score`
(0–100 or `null`) and `lead_signals.signal_strength`.

## 1. Intent score (0–100)

Four additive components. Points are only awarded when evidence exists in the
candidate text/listing; missing data earns zero. `computeIntentScore(input)`
returns `{ score, signal_strength, badge, matched_keywords, reasons, flags }`,
where `reasons` is the **Why it matched** list (`{ key, label, points, evidence }`).

| Component | Max | Rule |
|---|---|---|
| Web/design keyword tier | 35 | Best matching tier wins, not summed (see table below) |
| Recency | 25 | ≤7 days = 25; 8–30 days = 18; 31–90 days = 10; >90 days or unknown = 0 |
| Uganda location match | 20 | Uganda country term, Kampala/suburb/town name, or Ugandan phone (`+256…` / `07…`/`03…`) = 20 |
| Direct contact availability | 20 | Phone or WhatsApp = 20; email only = 12; website/social link only = 5; none = 0 |

Keyword tiers:

| Tier | Points | Trigger |
|---|---|---|
| `explicit_need` | 35 | Phrases such as "need a website", "looking for a web developer", "website quote", "recommend a web designer", "redesign my website" |
| `service_terms` | 20 | Mentions "web developer", "website design", "landing page", "online shop", "booking system", "website" |
| `gap_terms` | 10 | "no website", "only on WhatsApp", "DM to order", "call or WhatsApp", "menu on WhatsApp" |
| `directory_gap` | 15 | `source_type` is `uganda_directory`/`google_places` and website is missing/broken (`website_status` is `no_website`/`unavailable`, or a directory listing has no website link) |
| `none` | 0 | No keyword or directory-gap evidence |

Dates: use `signal_date` only when it is the original observed publication/request date. Never substitute a crawl, import, or `created_at` timestamp. Directory and registry records do not earn recency points from their discovery date. Missing or uncertain dates earn 0. Days are whole 24-hour periods from
the evaluation time (`now`, injectable for tests). Uganda time is EAT (UTC+3);
store ISO timestamps in UTC.

## 2. Signal strength and badges

`signal_strength` is one of the four schema enum values:

- `high_intent` → badge **High Intent**: an explicit request for web/design work is present in the source text. A high numeric score alone never creates buying intent.
- `directory_gap` → badge **Directory Lead**: directory/Places source with a
  missing/broken website and no explicit need/service keyword (gap phrases like
  "order via WhatsApp" still count as `directory_gap`, not high intent).
- `medium_intent` → badge **Medium Intent**: source text mentions relevant web/design services or a specific digital gap, but does not contain an explicit request.
- `business_prospect` → badge **Business Prospect**: a potentially relevant business was found, but no buying-intent statement is recorded.

Precedence: explicit need → `high_intent`; else directory gap without service
terms → `directory_gap`; else service/gap terms → `medium_intent`; else `business_prospect`.

**Website Gap** is *not* an intent badge. It remains the badge for a lead with
a verified Website Gap Score (`scoring-service.js`). A lead can show both the
verified Website Gap badge and an intent badge; do not overwrite one with the
other.

`computeIntentScore` also returns `flags` (`keyword_tier`,
`website_missing_or_broken`, `is_directory_gap`, `uganda_match`, `locations`,
`age_days`, `contact_tier`) for filters and debugging.

Suggested display: show the evidence badge and score separately. Show the score factors, point additions and deductions with their evidence; do not infer reasons from a numeric total. Directory records without a dated source statement are business prospects, not recent buying signals. If `reasons` is empty, show the score as low /
unscored rather than inventing reasons.

## 3. Not-a-Fit reasons

Use these exact ids/labels for the Signals Inbox quick-reason buttons and for
`leads.not_a_fit_reason` / `lead_signals.dismiss_reason`:

| id | label |
|---|---|
| `has_good_website` | Has good website |
| `too_small_no_budget` | Too small / no budget |
| `outside_uganda` | Outside Uganda |
| `not_target_industry` | Not target industry |
| `already_contacted` | Already contacted |

Behaviour:
- Dismissing a signal sets `status='dismissed'`, stores the reason, and the
  agent runner dedupes against dismissed signals so it is not resurfaced.
- `normalizeNotAFitReason` accepts either the id or the exact label and returns
  the id (or `null` if invalid). Reject invalid reasons at the API boundary.
- Dismissed signals are excluded from new agent-run candidates; "Not a Fit" is
  feedback, not deletion.

## 4. Integration notes

- `webSearchAdapter` uses `getUgandaSearchQueries(location)` and
  `withLaunchLinks()` from `uganda-queries.js`; each query carries
  `signal_strength` as a pre-score hint. Social/community queries are launch
  links / public search only — never fetch or scrape gated platforms.
- `ugandaDirectoryAdapter` / Directory URL Importer uses
  `DIRECTORY_SOURCES` and `matchDirectoryUrl(url)` from
  `uganda-directories.js`. All listed directories are public and need no login
  to view listings. Sites marked `public_but_bot_blocked` or
  `public_unverified_fetch` must fall back to "paste listing text" if a fetch
  fails or is blocked; never bypass access controls.
- `quickCapture` should call `computeIntentScore` with parsed contact hints
  (`phones`, `emails`, `whatsapp`, `social`), `source_url` domain, and the
  post/listing date when known.
- Store `intent_score` as an integer 0–100; store `null` when there is no
  signal text to score (e.g. manual entry with no notes).
- Never invent a business record, contact detail, date or statistic to raise a
  score. Scores are explainable heuristics, not measured statistics.
