# Evidence-first prospect qualification

The discovery agent treats Maps, directories, public registers and search results as research leads—not as qualified buyers. It researches a bounded number of candidates and only saves a candidate to the Signals Inbox when the evidence meets one of the gates below. Search results and static audits are heuristics; they do not prove purchase intent or guarantee a business needs a new site.

## Qualification gates

| Tier | Required evidence |
|---|---|
| **Hot** | Source text explicitly asks for web/design work, comes from a non-directory source, has a public source URL, and is dated within 90 days. A quick-captured or manually recorded request is treated as current when captured. A public search result must also have a source URL, an observed date within 90 days, and a business-name match from the search adapter. |
| **Warm** | A person manually verified that the business has no dedicated website. An absent URL in a Maps or directory record is not verification. |
| **Opportunity** | An existing website was successfully inspected and at least two distinct, positive Rayaatta audit findings were recorded for that same site. One finding alone is not enough. |

Routine business listings, a public phone number, recent directory discovery, website mentions without a request, a social profile by itself, and undated or stale search snippets do not qualify. If research times out or returns no usable result, the agent records that uncertainty instead of treating it as proof that a website or profile does not exist.

## Scoring and evidence

The 0–100 Qualification Score is the existing lead-fit score from [`LEAD_SCORING_RULES.md`](LEAD_SCORING_RULES.md). It helps order qualified prospects; it does not replace the qualification gates, measure purchase probability, or by itself qualify an ordinary listing. The score breakdown includes positive evidence, deductions and caveats. Buying intent is separate: only dated, attributable requests earn the Hot tier.

Every qualifying reason keeps its source URL and observation date when available. The Inbox should retain the qualification tier, score, reasons and research results so a reviewer can check why a record was included. Search-derived official websites and social profiles remain inferred and require manual confirmation before they are described as verified.

## Research budgets and run counters

Each agent run has independent bounded budgets for official-website searches, social searches, buying-signal searches and homepage audits. The `auto_research_limit` setting controls each budget and is clamped by the server. Candidates are investigated in small concurrent batches; results are persisted in source order. The run summary reports discovered, researched, filtered and saved counts, saved qualification tiers, and filter reasons. A research error is not silently converted to a negative finding.

## Limitations

- Search snippets may be stale, incomplete, misattributed or generated from another business with a similar name.
- Social profile matches are inferred from public indexed results; the application does not log in to or scrape gated social pages.
- Homepage inspection reads bounded public HTML. It does not render a browser, measure Core Web Vitals, validate a contact flow, or assess visual/mobile usability.
- A recorded audit finding should be checked on the live site before outreach. Do not state an inferred weakness as a verified fact.
- Verify the business, contact route, current website and relevance of any request before contacting it.
