# Contributing to Shortlist

Use Node 24, run `npm ci`, and start the workspace with `npm run dev`. Use fictional data for fixtures, screenshots and bug reports. See [SPEC.md](SPEC.md) for behavior and [CLAUDE.md](CLAUDE.md) for module ownership.

## Add a source adapter

1. Verify the provider offers a documented public feed or official API that permits this use. Record its attribution requirements, permitted links and request limits in the source policy in SPEC.md.
2. Propose the provider name and configuration shape in an issue. Shared wire contracts are versioned decisions. Coordinate schema or contract changes with Integration before implementation.
3. Implement SourceAdapter in `src/sources`. Accept its validated config and injected fetch, credentials and abort signal. Construct requests from approved hosts. Bound pagination and respect cancellation, provider cooldowns and Retry-After.
4. Normalize each published posting into Candidate. Preserve the upstream job ID and attribution URL, convert markup to text, and represent unknown fields with null. Yield records as pages arrive so a later failure preserves prior progress.
5. Register the adapter in getAdapter. Update source setup in Settings and polling intervals in the integration sync service. Store credentials in environment variables and document the names in .env.example.
6. Add mocked-fetch fixtures covering a real response shape, a partial page, missing fields, pagination termination, an aborted request and provider throttling.

## Before opening a pull request

For repository-backed feeds, check the upstream LICENSE and data-specific terms before ingestion. Both SimplifyJobs repositories currently ship as shortcuts because neither default branch publishes a reuse license. If permission changes, validate real fixtures with Zod, enforce host and byte limits, handle ETags and polling intervals, and test 304 responses, active/visible filtering and attribution with mocked fetch. Populate normalized countries and skill requirements using the bundled matchers.

Run `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build`. Install Chromium with `npx playwright install chromium`, then run `npm run test:e2e`. The browser test starts its own production server and TLS SMTP inbox on loopback ports 38463 and 38464 and uses a temporary SQLite database.

Describe the change and verification in the PR. Include migration and compatibility details for changes to persisted data.
