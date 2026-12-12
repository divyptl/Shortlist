# Contributing to Shortlist

Use Node 24, run `npm ci`, and start the workspace with `npm run dev`. Use fictional data for fixtures, screenshots and bug reports. See [SPEC.md](SPEC.md) for behavior and [CLAUDE.md](CLAUDE.md) for module ownership.

## Add a source adapter

1. Verify the provider offers a documented public feed or official API that permits this use: read its current API terms and site terms, not only the docs. Ship only when they allow a self-hosted app to show the listings to its user. If the terms cannot be read, forbid aggregation or republication, or forbid data extraction, do not ship it; add it to the "Reviewed and not shipped" list in SPEC.md with the date and reason. Record attribution requirements, permitted links and request limits in the source policy.
2. Propose the provider name and configuration shape in an issue. Shared wire contracts are versioned decisions. Coordinate schema or contract changes with Integration before implementation.
3. Implement SourceAdapter in `src/sources`. Accept its validated config and injected fetch, credentials and abort signal. Construct requests from fixed, approved hosts with the shared `request` helper, which applies the timeout, the 8 MiB response cap and Retry-After. Bound pagination with MAX_PAGES and respect cancellation and provider cooldowns. Pass extra headers, such as API keys, through `request` rather than the URL where the provider allows it.
4. Normalize each published posting into Candidate. Preserve the upstream job ID and attribution URL, convert markup to text, and represent unknown fields with null. Fill country and requirements with the shared country matcher and skill taxonomy. Yield records as pages arrive so a later failure preserves prior progress. The provider's link is the origin link shown on every listing; when its terms require a followed link back or a named credit, keep that URL and add the credit text to the Settings note.
5. Add the provider to Provider and SourceConfig, register it in getAdapter, and add its label and form fields in `src/features/settings/sources.tsx` and `src/features/pipeline/sources.ts`. Set its polling interval and credentials mapping in `src/server/integration/sync.ts`. Store credentials in environment variables and document the names in .env.example.
6. Add mocked-fetch fixtures covering a real response shape, a partial page, missing fields, pagination termination, an aborted request, provider throttling and required request headers. Sources that do not use HTTP, such as email alerts, receive their reader through AdapterContext so tests can inject it; assert that fetch is never called.

## Before opening a pull request

For repository-backed feeds, check the upstream LICENSE and data-specific terms before ingestion. Both SimplifyJobs repositories currently ship as shortcuts because neither default branch publishes a reuse license. If permission changes, validate real fixtures with Zod, enforce host and byte limits, handle ETags and polling intervals, and test 304 responses, active/visible filtering and attribution with mocked fetch. Populate normalized countries and skill requirements using the bundled matchers.

Run `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build`. Install Chromium with `npx playwright install chromium`, or set `PLAYWRIGHT_CHANNEL=msedge` or `chrome` to use an installed browser, then run `npm run test:e2e`. The browser test answers Remotive and Arbeitnow requests with empty fixtures and refuses other outbound hosts. When changing starter boards in `src/features/settings/boards.ts`, run `npm run check:starters` and drop any board that fails or has no open postings. The browser test starts its own production server and TLS SMTP inbox on loopback ports 38463 and 38464 and uses a temporary SQLite database.

Describe the change and verification in the PR. Include migration and compatibility details for changes to persisted data.
