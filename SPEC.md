# Shortlist

Shortlist is a self-hosted workspace for finding opportunities and tracking applications. One installation serves one person. A search profile represents a goal, such as a summer internship or a research position. This document describes the build contract. Phase 0 supplies the schema, wire types, tokens and checks. The running application follows approval.

## First run and everyday use

Start with an empty database. The first screen asks which opportunity types to include, followed by roles and preferences, then optional notifications. Only a profile name and one opportunity type are required. Suggest a name from the selection. Saving creates the profile and selects it atomically. Settings reuses this editor. The shell profile switcher scopes discovery, pipeline, calendar views and metrics. Background matching and reminders run for every profile.

Discovery rows show role, company, location, age, source attribution and an explainable score. Save a row into the pipeline or enter an opportunity manually. Pasting a URL looks for a local canonical URL match. An unknown URL opens the form with the link filled in and asks for company and title. A listing can be tracked once per profile. Applications carry notes, contacts and referral flags, resume version label, additional links, compensation and scheduled events.

The pipeline opens in the user's last board or table view. Both views support stage, text, company and upcoming-deadline filters. Table sorting covers company, role, stage, last movement and next event. Persist named filters in versioned browser localStorage keys scoped to profile ID. Application detail shows editable fields beside a chronological timeline. Allow all nine stage destinations, including reopening. Every creation and real stage change writes one transition with source and UTC time.

## Runtime and persistence

The initial migration creates one workspace row with an empty active profile. SQLite columns use snake_case and TypeScript properties use camelCase. Shared onboarding and settings defaults come from src/shared/preferences.ts. The caller supplies the IANA time zone. Defaults are a daily digest, email and quiet hours unset, ghosting after 30 days and follow-up after 14 days.

Use Next.js App Router in the Node runtime, strict TypeScript, Drizzle with better-sqlite3, Zod, Tailwind, Radix, self-hosted Geist, Lucide, nodemailer, Vitest and Playwright. Use Node 24 LTS and npm with a committed lockfile. Use one process and a local SQLite volume in Docker. Enable foreign keys on each connection, WAL, busy timeout and transactional migrations before serving requests or starting scheduled work. Keep data under ./data with a configurable directory. Docker Compose binds loopback by default and uses a named volume. Development runs with npm ci then npm run dev. No cloud account is required.

App Router handlers parse contracts and call repositories. Server components may read through the same repository layer. Client mutations use the HTTP boundary. Source adapters only fetch and normalize. A sync service upserts listings, attribution and profile matches. The notification service calculates due work using an injected clock and delivers through a transport interface. Instrumentation registers an idempotent Node-only startup hook. Integration owns the composition root and dependency wiring.

Use UUIDs for entity IDs and canonical UTC ISO timestamps with milliseconds for persistence and sorting. Store monetary amounts in stated major units with currency and period. Input dates use the profile's IANA zone before conversion. An all-day deadline entered without a time defaults to 17:00 local, shown before saving. Stable foreign keys connect applications, listings, profiles, events and history. Structured personal details use Zod-validated JSON. Keep operational leases and delivery receipts separate from portable user records.

Creation, optimistic version checks, stage updates and timeline writes share transactions. Same-stage requests leave history unchanged. A version conflict returns 409 and the UI reloads the current record. Manual notes and events do not reset the stage movement clock. Ghosting defaults to 30 days and may be disabled. It applies to Applied, Online Assessment and Interviewing with no future interview or assessment. Recheck version, stage and eligibility inside the write transaction.

## Source policy and ranking

Record the attempt time before polling. Count consecutive failures and persist the next allowed retry time. Reset both on success. Adapter credentials are optional server-side Adzuna credentials. A SourceError can carry a provider retry interval in milliseconds. Refresh lastSeenAt when a listing is observed and clear closedAt on rediscovery. Close only on confirmed closure across its origins. Partial fetches and missing results from paginated searches leave the listing open. matchedAt records the first match for a profile/listing pair. sortAt is the listing's postedAt or firstSeenAt fallback.

All six adapters implement SourceAdapter from src/contracts/types.ts. Accept board names and validated search configuration. Use fixed provider hosts, bounded page count, timeouts, validated pagination and a descriptive user agent. Honor Retry-After and persist backoff even across restarts. The sync button follows the same cooldown as the scheduler. On partial failure retain successful records and show source status and last successful completion. Keep original provider links, display attribution in listings and emails, and convert external markup to plain text.

| Provider | Configuration and upstream |
| --- | --- |
| Greenhouse | Board token, public jobs GET with content. [Job Board API](https://docs.greenhouse.io/job-board.html) |
| Lever | Company site and global or EU region, paginated published postings. [Postings API](https://github.com/lever/postings-api) |
| Ashby | Board name, published listed jobs and optional compensation. [Job Postings API](https://developers.ashbyhq.com/docs/public-job-posting-api) |
| Remotive | One shared feed per installation, at most one fetch every six hours. Preserve Remotive's job URL and credit. The public feed has a 24-hour delay. [Public API terms and limits](https://github.com/remotive-com/remote-jobs-api) |
| Adzuna | Country and search query. Enable when the operator supplies app ID and key. Retain redirect URL and required branding. [API documentation](https://developer.adzuna.com/activedocs) |
| Arbeitnow | Public paginated feed, retain original job link. [Provider guide](https://www.arbeitnow.com/blog/job-board-api) |

Poll configured ATS boards hourly and aggregators every six hours, subject to provider terms and account limits. Source settings are installation-wide. Enabling discovery is explicit. Source requests carry only required query parameters. Never fetch arbitrary pasted pages or scrape LinkedIn, Naukri or Indeed.

Upsert by (source configuration, external ID), then by canonical posting URL. Remove fragments and known campaign parameters, preserving job IDs in paths and queries. Distinct requisitions can share a title and location, so keep uncertain matches separate. Entries without a URL receive independent manual keys. Preserve all source origins on a merged listing.

Score from 0 to 100 using configured criteria only. Weights are role 30, type 20, keyword 15, location/remote 15, experience 10, company 5 and pay 5. Each criterion earns its weight on a match, with case-folded whole phrases and any-of matching within lists. Unknown listing fields earn half credit with an explicit reason. Normalize by the sum of active weights. A known contradictory type, required remote status or comparable pay below minimum caps the score at 49. Compare pay only within the same currency and period. Rank by score, then recency and ID. Alert at 70 or above. Editing a profile recomputes rankings without flooding the inbox with historical matches.

## Notifications and privacy

### Region, requirements and link discovery

ProfileInput accepts countries (unique uppercase ISO 3166-1 alpha-2 codes, default empty), skills (labels, default empty), and graduationYear (nullable, default null). These fields live with the other profile settings in SQLite JSON. The shared profile editor guesses a country from a browser time zone on creation. Existing profiles retain their saved choices. Adzuna configuration initially uses the first selected country in lowercase, with US as the fallback.

Listing country defaults to null and requirements defaults to an empty list. Source normalization prefers structured country information and unambiguous location names. Country uses the existing location weight. A known outside-country listing caps preference fit at 49 unless remote work is allowed for that listing. Unknown country gets half location credit with an explanation. Skills and graduation year do not change preference weights.

The independent requirement fit contains met and missing skill labels and their total. A deterministic bundled taxonomy normalizes aliases in listing text and profile skills. The UI displays detected skill evidence, and the fully-meets filter requires at least one identified requirement. Graduation year is stored for reference. A zero requirement count means there is insufficient skill evidence. Additive defaults, Drizzle migrations and a real Phase 4 export fixture maintain version-1 backup compatibility.

Settings interprets supported careers URLs locally. Selecting a starter fills the source form, and adding it enables polling. Discovery search shortcuts open the platform's own search in a separate tab. A pasted listing URL supplies its platform label by hostname, including recognized subdomains. The application does not fetch shortcut destinations. The Summer2027-Internships and New-Grad-Positions repositories both expose active and is_visible flags on the dev branch. Neither default branch published a reuse license at review, so both are attributed outbound shortcuts only.

Run a minute tick with a renewable SQLite lease. Persist a unique delivery key built from profile, rule, subject and occurrence (including revised event time or movement). Claim due work transactionally, send outside the transaction, and record success or retry with capped backoff. Recheck quiet hours, current recipient, stage and event time before sending. SMTP may accept mail just before a crash, so retries can occasionally duplicate a message. Reuse a stable Message-ID. Collapse missed reminders to the most recent relevant one on startup.

Instant listing alerts use the next eligible tick. Send daily digests at 09:00 local and weekly digests Mondays at 09:00. Quiet hours are half-open and may cross midnight. Defer to the next permitted local time. An unset email disables email. Deadline reminders are due 7, 3 and 1 local calendar days before the deadline. Interviews and assessments get a 24-hour reminder. Follow up once per movement after 14 days by default. Weekly summaries include new applications, responses and upcoming events. Combine summaries and weekly discovery for the same recipient/profile when due together.

SMTP supports STARTTLS/implicit TLS and Gmail app passwords. Resend is an optional operator-selected transport. Test email goes to the configured recipient and reports delivery-provider acceptance. Templates share a short subject, readable single-column HTML, escaped content, source links and equivalent text. Disable app/framework telemetry. Bundle fonts and assets locally. The configured job feeds and mail transport are the intentional outbound connections.

Use an opaque, revocable high-entropy feed URL for calendar clients. Store only its hash. Expose a combined feed across profiles with stable UIDs, UTC times, escaped values, folded CRLF lines and neutral event titles that identify the application. Treat calendar URLs as secrets. Rotation invalidates the old URL. Optional TRACKER_PASSWORD enables a rate-limited sign-in and signed, expiring HttpOnly SameSite session cookies. Guard pages and API routes server-side. Enforce same-origin browser mutations. Keep credentials in environment variables and redact secrets from logs, exports and errors.

## HTTP and portability

The named wire schemas in types.ts describe the contents of the data envelope. ListingView includes attribution even when several providers share a listing. ImportPreview counts proposed additions, unchanged records and all issues, returning at most the first 100 diagnostics with one-based row numbers. Backup caps are 100 profiles, 1,000 sources, 100,000 listings, 25,000 applications, 250,000 transitions, 100,000 events and 250,000 origins. Bound upload size to 32 MiB before parsing. Report excess size with HTTP 413 and payload_too_large. HTTP 429 uses rate_limited and an integer retryAfterSeconds in both the error body and the Retry-After header.

Base path /api. JSON success returns the named record or collection under data. Successful deletion returns 204. Failures use ApiError. A collection supporting pagination returns nextCursor beside data with a stable tie-breaker. Always pass the intended profile ID on scoped reads and creation so switching tabs cannot redirect writes. All mutation bodies are validated server-side.

| Route | Method and contract |
| --- | --- |
| /profiles, /profiles/:id | List, POST ProfileInput, GET/PUT Profile. PUT accepts ProfileInput. |
| /workspace, /workspace/active | GET activeProfileId, PUT {profileId}. |
| /sources, /sources/:id/sync | List configs/status, POST SourceConfig, PATCH /sources/:id enabled, POST sync. |
| /listings | GET profile matches and origins by profileId, POST ListingInput. GET by URL supports paste lookup. |
| /applications | GET by profileId, POST AddApplication returning Application. |
| /applications/:id | GET application, listing, events and history. PATCH EditApplication. |
| /applications/:id/stage | POST MoveStage returning the updated Application. |
| /applications/:id/events, /events/:id | POST EventInput, PUT EventInput, DELETE event. |
| /dashboard | GET by profileId with funnel counts, response numerator/denominator and week buckets. |
| /notifications/test, /calendar/rotate | POST {profileId} to send a test, POST to rotate and reveal a feed URL once. |
| /calendar/:token | GET text/calendar by bearer token. |
| /export, /import | GET by format, POST bounded multipart file with format and preview or apply mode. |
| /session | POST password, DELETE session. |

Version 1 JSON Backup preserves IDs, profile settings, sources, origins, listings, applications, events and stage history. Preview validates bounds, references and history consistency. Apply in one transaction, skip identical IDs and reject conflicting edits with row diagnostics. Rebuild matches. Imported history must not enqueue historical alerts. CSV uses a documented UTF-8 application-per-row layout with profile, company, title, stage, URL, notes, resume, compensation and next deadline. Preview reports unsupported or malformed fields. Quote multiline text and neutralize spreadsheet formula cells with reversible escaping. Demo data is explicitly seeded and entirely fictional.

## Interface and metrics

Stages are monochrome. Distinguish them with labels and icon shapes. Reserve danger for destructive actions or errors and warning for conditions needing attention. The shared tokens define overlay opacity and stacking order for sticky controls, overlays, dialogs, popovers and toasts.

Use design/tokens/index.css as the CSS variable source for Tailwind theme mappings and primitives. True black canvas, two raised surfaces, mint for selection and focus. One type family and tabular data. Give the pipeline the main canvas, with a narrow navigation rail, profile switcher, compact toolbar and aligned column counts. At narrow widths use a navigation drawer and horizontal board scroll. Forms retain visible labels. Pair stage icons with text and use a keyboard-accessible move menu alongside drag and drop.

Cmd/Ctrl+K opens the command palette. N adds an application, / focuses filters, Escape closes the topmost layer. Suppress single-key shortcuts in editable controls. Keep focus visible, restore it after dialogs, respect reduced motion and announce stage changes. Empty pipeline copy leads directly to adding an application. Filtered empty states offer a reset. Source failures identify the affected feed and last success. Use layout-matched loading placeholders.

Dashboard uses a horizontal conversion funnel and a weekly volume plot with accessible tabular equivalents. Count unique applications reaching each milestone from logged stages. Skipped intermediate steps are never inferred. Use distinct applications ever entering Applied as the submission cohort. Response rate counts those with an assessment, interview, offer, acceptance or rejection after submission. Bucket first Applied transitions by local Monday for the last 12 weeks. Display an em dash for a zero denominator.

## Delivery and acceptance

1. Phase 0 freezes these contracts, design tokens and directory boundaries. Pause for owner approval.
2. Phase 1 builds data/API, adapters, notification worker and UI foundations in parallel. Each owner receives the shared contracts and its assignment. Integration owns dependency changes.
3. Phase 2 builds onboarding, pipeline, application detail, dashboard and settings in disjoint feature folders. Discovery lives with the pipeline team.
4. Phase 3 integrates routes, instrumentation and Docker. Exercise onboarding, manual add, every stage, timeline, source failure, import/export, test email and calendar feed. Use an isolated SMTP inbox for repeatable email assertions. A real recipient must confirm inbox arrival to satisfy the external delivery criterion. Check keyboard flow, focus, contrast, mobile and desktop screenshots and fix defects.
5. Phase 4 ships MIT license, CI, issue/PR templates, contributor adapter guide, README screenshot, roadmap, optional demo seed, environment example and a measured fresh-clone setup with Docker Compose. Verify the npm dev path separately.

Run typecheck, lint and tests at every phase boundary. Build and Playwright become additional gates once the app is integrated. See CLAUDE.md for the directory layout and editing boundaries.
