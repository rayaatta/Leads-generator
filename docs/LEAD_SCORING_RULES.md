# Rayaatta Lead Qualification Score

The Signals Inbox **Qualification Score** is a deterministic 0–100 heuristic for prioritising businesses that may need Rayaatta Web Studio's services. It is not a probability of purchase, a quality rating for the business, or evidence that the owner is looking for an agency.

The score is recomputed from the recorded candidate data. Each non-zero factor and deduction is shown under **Why this score**, with source evidence where available. A zero-point observation may also be shown to make clear when a condition was checked but did not affect the score.

## Core principle

**Having a website is not a positive sales signal by itself.** An existing website starts with an 8-point deduction from the basic-site opportunity. Specific, recorded weaknesses can offset that deduction. A clean homepage audit adds a further 12-point deduction. A website that has not been audited is not assumed to be good or bad.

Likewise, a missing URL in a directory is not proof that a business has no website. Such records receive only a small provisional website-gap value and are capped until the absence is checked.

## Point model

### Website opportunity

| Evidence | Points | Interpretation |
|---|---:|---|
| Verified no dedicated website | +25 | A genuine website gap, but only when absence is verified |
| No website URL listed, not verified | +8 | Provisional signal only; total score capped at 64 |
| Social-only presence | +30 | A social page is the only known web presence |
| Dead, broken or placeholder website | +30 | Recorded website is unusable or a placeholder |
| Existing website URL | −8 | Reduces the basic-site opportunity; URL presence earns no points |
| Free/hosted subdomain | +15 | Recorded URL uses Netlify, Lovable, Vercel, Wixsite, Blogspot or WordPress.com hosting |
| HTTP-only URL | +10 | Recorded URL uses HTTP; check redirects and TLS before outreach |
| Clean audited website | −12 additional | Matching homepage audit has technical score ≥90, no warning checks and no sales-hook findings |
| Other distinct homepage audit findings | Up to +25 | 35% of the finding points, capped at 25; duplicate free-domain/HTTP findings are excluded |

A free subdomain or HTTP URL can offset the existing-website deduction because it represents a specific upgrade opportunity. The score does not claim that the website is insecure or poorly designed without confirming the live behaviour.

### Fit, reputation, reachability and profile completeness

| Factor | Evidence | Points |
|---|---|---:|
| Category fit | Health, professional services, hospitality, education or construction | +25 |
| Category fit | Beauty, food, auto, printing or events | +18 |
| Category fit | Retail | +8 |
| Category fit | Other / uncategorised | +5 |
| Reviews | ≥25 reviews and rating ≥4.0 (rating ≤4.9) | +20 |
| Reviews | ≥12 reviews and rating ≥4.0 | +16 |
| Reviews | ≥5 reviews and rating ≥4.0 in a high-ticket category | +12 |
| Rating | 3.0–3.49 | +5 |
| Rating | Below 3.0 | +0 |
| Contactability | Ugandan mobile plus WhatsApp or email | +15 |
| Contactability | Phone only | +10 |
| Contactability | WhatsApp only | +12 |
| Contactability | Email only | +6 |
| Profile completeness | Hours, address, recent review and photos all present | +10 |
| Profile completeness | One to three of those fields present | +5 |

Category, reviews and contactability describe business fit and reachability; they do **not** prove buying intent. A public phone number is not a verified decision-maker contact.

## Caps and deductions

| Rule | Maximum / adjustment | Why |
|---|---:|---|
| Overall score ceiling | 100 | Keeps the scale bounded |
| Unverified missing website | 64 | A missing directory URL must not appear to be a confirmed website gap |
| Hospital, university, ministry, bank or corporation with no recorded website | 40 | Require official-site and procurement research rather than assuming a starter-site sale |

The score breakdown includes the exact negative adjustment used for any cap, so the displayed reasons add up to the final score.

## Buying intent is a separate label

The Qualification Score is separate from the Intent badge and from Sales Priority. A Google Maps listing discovered today is a **Business Prospect** or **Directory Lead**, not a **High Intent** buyer. Crawl/import timestamps and directory descriptions do not count as buying signals. **High Intent** requires source text that explicitly expresses a need for web/design work; general website mentions may qualify only as medium intent.

The app keeps these distinctions separate:

- **Qualification Score:** commercial fit and observable website opportunity for Rayaatta.
- **Intent badge/score:** what the source text actually says about a need for web services.
- **Sales Priority:** broader blend of ICP fit, website opportunity, buying intent, contact confidence and timing.

## Evidence and limitations

- A Google Maps `website` field proves only that the source recorded a URL; it does not prove that the URL is official, healthy, or owned by the business.
- A search result that suggests an official website remains inferred until confirmed.
- Homepage audit findings are static HTML observations. They do not test rendered design, real-device responsiveness, page speed, form submission, accessibility in a browser, or conversion performance.
- WhatsApp is counted as a conversion route only when a link or action is detected; a text mention alone is insufficient.
- Review count and rating may be stale or incomplete in the source.
- Scores should be calibrated against Rayaatta's own verified outcomes (replies, meetings, proposals and wins), not treated as measured probabilities.

Before contacting a business, open its source and website, verify the details, inspect the actual customer journey, and make only claims supported by the evidence shown on the record.
