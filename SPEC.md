# Shortlist

Shortlist is a self-hosted workspace for finding opportunities and tracking applications. One installation serves one person. A search profile represents a goal, such as a summer internship or a research position. This document describes the build contract. Phase 0 supplies the schema, wire types, tokens and checks. The running application follows approval.

## First run and everyday use

Start with an empty database. The first screen asks which opportunity types to include, followed by roles and preferences, then optional notifications. Only a profile name and one opportunity type are required. Suggest a name from the selection. Saving creates the profile and selects it atomically. Settings reuses this editor. The shell profile switcher scopes discovery, pipeline, calendar views and metrics. Background matching and reminders run for every profile.

Discovery rows show role, company, location, age, source attribution and an explainable score. Save a row into the pipeline or enter an opportunity manually. Pasting a URL looks for a local canonical URL match. An unknown URL opens the form with the link filled in and asks for company and title. A listing can be tracked once per profile. Applications carry notes, contacts and referral flags, resume version label, additional links, compensation and scheduled events.

The pipeline opens in the user's last board or table view. Both views support stage, text, company and upcoming-deadline filters. Table sorting covers company, role, stage, last movement and next event. Persist named filters in versioned browser localStorage keys scoped to profile ID. Application detail shows editable fields beside a chronological timeline. Allow all nine stage destinations, including reopening. Every creation and real stage change writes one transition with source and UTC time.

### Today

Signed-in users land on Today, scoped to the active profile. It lists, each with one action: events in the next 7 days (deadlines only while the application is Saved, with Mark applied; interviews and assessments with Prepare), follow-ups (Applied, Online Assessment or Interviewing, quiet for followUpDays since the later of the last stage change and followedUpAt, with no interview or assessment booked; Write follow-up or Done), postings closed on Saved applications (Archive moves to Withdrawn) and matches of 70 or more first found in the last 7 days that this profile does not track (Save, flagged when another profile already tracks the listing). Recording a follow-up sets followedUpAt without changing stage or version. A chip shows progress toward the weekly goal.

### Messages, duplicates and closed postings

Application detail offers follow-up, referral-ask and thank-you templates filled from the role, company, a chosen contact, the first Applied time and the latest past interview. Short and casual is the default; formal is optional. Text is editable before copying, an optional signature is kept in browser storage, and a contact email adds an Open in email link. Nothing is sent by Shortlist.

Adding an application warns once when the same company and role, compared case-, punctuation- and legal-suffix-insensitively, is already tracked in any profile; Add anyway proceeds. Detail shows the same notice, and capture responses list other profiles in alsoIn. "Company not listed" never counts as a match.

After a successful sync of a Greenhouse, Lever or Ashby board, a listing from that board that was not returned is closed when every source it came from is such a board whose latest attempt succeeded after the listing was last seen. Feeds, searches and alerts never close a listing, and seeing it again reopens it. Open applications on a closed listing show Posting closed. With notifyClosed (default on), a Saved application whose listing closed in the last 7 days sends one email per closure.

## Runtime and persistence

The initial migration creates one workspace row with an empty active profile. SQLite columns use snake_case and TypeScript properties use camelCase. Shared onboarding and settings defaults come from src/shared/preferences.ts. The caller supplies the IANA time zone. Defaults are a daily digest, email and quiet hours unset, ghosting after 30 days and follow-up after 14 days.

Use Next.js App Router in the Node runtime, strict TypeScript, Drizzle with better-sqlite3, Zod, Tailwind, Radix, self-hosted Geist, Lucide, nodemailer, Vitest and Playwright. Use Node 24 LTS and npm with a committed lockfile. Use one process and a local SQLite volume in Docker. Enable foreign keys on each connection, WAL, busy timeout and transactional migrations before serving requests or starting scheduled work. Keep data under ./data with a configurable directory. Docker Compose binds loopback by default and uses a named volume. Development runs with npm ci then npm run dev. No cloud account is required.

App Router handlers parse contracts and call repositories. Server components may read through the same repository layer. Client mutations use the HTTP boundary. Source adapters only fetch and normalize. A sync service upserts listings, attribution and profile matches. The notification service calculates due work using an injected clock and delivers through a transport interface. Instrumentation registers an idempotent Node-only startup hook. Integration owns the composition root and dependency wiring.

Use UUIDs for entity IDs and canonical UTC ISO timestamps with milliseconds for persistence and sorting. Store monetary amounts in stated major units with currency and period. Input dates use the profile's IANA zone before conversion. An all-day deadline entered without a time defaults to 17:00 local, shown before saving. Stable foreign keys connect applications, listings, profiles, events and history. Structured personal details use Zod-validated JSON. Keep operational leases and delivery receipts separate from portable user records.

Creation, optimistic version checks, stage updates and timeline writes share transactions. Same-stage requests leave history unchanged. A version conflict returns 409 and the UI reloads the current record. Manual notes and events do not reset the stage movement clock. Ghosting defaults to 30 days and may be disabled. It applies to Applied, Online Assessment and Interviewing with no future interview or assessment. Recheck version, stage and eligibility inside the write transaction.

## Source policy and ranking

Record the attempt time before polling. Count consecutive failures and persist the next allowed retry time. Reset both on success. Adapter credentials are optional server-side Adzuna or USAJOBS credentials read from the environment and never stored with a source. A SourceError can carry a provider retry interval in milliseconds. Refresh lastSeenAt when a listing is observed and clear closedAt on rediscovery. Close only on confirmed closure across its origins. Partial fetches and missing results from paginated searches leave the listing open. matchedAt records the first match for a profile/listing pair. sortAt is the listing's postedAt or firstSeenAt fallback.

All nine adapters implement SourceAdapter from src/contracts/types.ts. Accept board names and validated search configuration. Use fixed provider hosts, bounded page count, timeouts (15 seconds a request, four minutes a sync), a response byte cap of 8 MiB, validated pagination and a descriptive user agent. Honor Retry-After and persist backoff even across restarts. The sync button follows the same cooldown as the scheduler. On partial failure retain successful records and show source status and last successful completion. Keep original provider links, display attribution in listings and emails, and convert external markup to plain text.

| Provider | Configuration and upstream |
| --- | --- |
| Greenhouse | Board token, public jobs GET with content. [Job Board API](https://docs.greenhouse.io/job-board.html) |
| Lever | Company site and global or EU region, paginated published postings. [Postings API](https://github.com/lever/postings-api) |
| Ashby | Board name, published listed jobs and optional compensation. [Job Postings API](https://developers.ashbyhq.com/docs/public-job-posting-api) |
| Remotive | One shared feed per installation, at most one fetch every six hours. Preserve Remotive's job URL and credit. The public feed has a 24-hour delay. [Public API terms and limits](https://github.com/remotive-com/remote-jobs-api) |
| Adzuna | Country and search query. Enable when the operator supplies app ID and key. Retain redirect URL and required branding. [API documentation](https://developer.adzuna.com/activedocs) |
| Arbeitnow | Public paginated feed, retain original job link. [Provider guide](https://www.arbeitnow.com/blog/job-board-api) |
| Remote OK | One shared feed, at most one fetch every six hours. Skip the leading legal element. Every listing keeps its remoteok.com URL as a followed origin link labeled Remote OK, as the API notice requires; never show the Remote OK logo. [API](https://remoteok.com/api) |
| USAJOBS | Keyword and optional location, paginated at 100 rows with at most ten pages. Requires USAJOBS_EMAIL (sent as User-Agent) and USAJOBS_API_KEY (Authorization-Key). Public data may be reused; name USAJOBS as the source and do not imply OPM endorsement. [Search API](https://developer.usajobs.gov/api-reference/get-api-search), [Terms](https://developer.usajobs.gov/guides/terms-of-service) |
| Email alerts | Experimental, off unless ALERT_IMPORT_ENABLED=true. Reads one user-chosen mailbox label over IMAP (IMAP_HOST, or derived from SMTP_HOST) with SMTP_USER and SMTP_PASS, read-only, at most 200 messages from the last 14 days. Keeps only links to allow-listed job pages (LinkedIn, Indeed, Glassdoor, ZipRecruiter, Greenhouse, Lever, Ashby, Wellfound, Built In, Simplify, Work at a Startup, Handshake, Internshala, Unstop, Naukri, USAJOBS), canonicalizes them and never requests them. Stores no message bodies. |

Reviewed on 12 December 2026 and not shipped: The Muse and We Work Remotely (their terms pages refuse automated reads, so permission could not be verified), Himalayas (its API terms forbid passing jobs to other job boards or aggregators), Jooble (its terms forbid republishing content without written permission), Hacker News "Who is hiring" (the Y Combinator terms forbid data mining and extraction and grant no reuse of comment content), and the SimplifyJobs listings.json feeds (no reuse license). Revisit a provider only when its terms change, and record the new review here.

Poll configured ATS boards hourly and aggregators every six hours, subject to provider terms and account limits. Source settings are installation-wide. Enabling discovery is explicit. Source requests carry only required query parameters. Never fetch arbitrary pasted pages or scrape LinkedIn, Naukri or Indeed.

Upsert by (source configuration, external ID), then by canonical posting URL. Remove fragments and known campaign parameters, preserving job IDs in paths and queries. Distinct requisitions can share a title and location, so keep uncertain matches separate. Entries without a URL receive independent manual keys. Preserve all source origins on a merged listing.

Score from 0 to 100 using configured criteria only. Weights are role 30, type 20, keyword 15, location/remote 15, experience 10, company 5 and pay 5. Each criterion earns its weight on a match, with case-folded whole phrases and any-of matching within lists. Unknown listing fields earn half credit with an explicit reason. Normalize by the sum of active weights. A known contradictory type, required remote status or comparable pay below minimum caps the score at 49. Compare pay only within the same currency and period. Rank by score, then recency and ID. Alert at 70 or above. Editing a profile recomputes rankings without flooding the inbox with historical matches.

## Notifications and privacy

### Region, requirements and link discovery

ProfileInput accepts countries (unique uppercase ISO 3166-1 alpha-2 codes, default empty), skills (labels, default empty), and graduationYear (nullable, default null). These fields live with the other profile settings in SQLite JSON. The shared profile editor guesses a country from a browser time zone on creation. Existing profiles retain their saved choices. Adzuna configuration initially uses the first selected country in lowercase, with US as the fallback.

Listing country defaults to null and requirements defaults to an empty list. Source normalization prefers structured country information and unambiguous location names. Country uses the existing location weight. A known outside-country listing caps preference fit at 49 unless remote work is allowed for that listing. Unknown country gets half location credit with an explanation. Skills and graduation year do not change preference weights.

The independent requirement fit contains met and missing skill labels and their total. A deterministic bundled taxonomy normalizes aliases in listing text and profile skills. The UI displays detected skill evidence, and the fully-meets filter requires at least one identified requirement. Graduation year is stored for reference. A zero requirement count means there is insufficient skill evidence. Additive defaults, Drizzle migrations and a real Phase 4 export fixture maintain version-1 backup compatibility.

Settings interprets supported careers URLs locally. Selecting a starter fills the source form, and adding it enables polling. Discovery search shortcuts open the platform's own search in a separate tab with rel="noopener noreferrer". A shortcut adds the first role keyword or country only when that platform's public search URL was verified to honor it (currently Built In's search keyword); otherwise it opens the search page unchanged. A pasted listing URL supplies its platform label by hostname, including recognized subdomains. The application does not fetch shortcut destinations. The Summer2027-Internships and New-Grad-Positions repositories both expose active and is_visible flags on the dev branch. Neither default branch published a reuse license at review, so both are attributed outbound shortcuts only.

### Save from any page

POST /api/capture accepts CaptureInput (page URL, page title and up to five schema.org JobPosting objects) with a 256 KiB body limit. It authenticates with `Authorization: Bearer <capture token>` instead of the session cookie and is the only write route exempt from the same-origin check. Settings creates, replaces or revokes one installation-wide capture token; only its SHA-256 hash is stored and the token is shown once. Ten failed token checks or thirty saves per minute return 429 with Retry-After. A capture adds the page to the active profile at Saved, reusing an existing listing with the same canonical URL; a repeat reports alreadySaved. Listing fields come from the page's JobPosting when present, otherwise from a "Role at Company" title. The response names the platform from the hostname for the "Found on" label. The route answers the CORS preflight (OPTIONS, allowing POST with Authorization and Content-Type, no credentials) and echoes Access-Control-Allow-Origin only for chrome-extension:// origins with a 32-letter extension ID; other origins get 403 on preflight and no CORS headers. No other route sends CORS headers.

The Manifest V3 extension in /extension has one popup button and an options page. It holds activeTab, scripting and storage, plus optional host access granted for the configured instance origin only. On click it reads the active tab's title, URL and JobPosting JSON-LD, and posts them to the user's own instance. It has no background worker, content scripts or crawling, and stores the address and token in chrome.storage.local.

### Setup, discovery defaults and mail readiness

Creating a profile through onboarding calls POST /sources/defaults with the profile ID. It adds and enables the no-configuration feeds that fit the profile: Remotive always; Arbeitnow when the profile has no countries, allows only remote work or includes a European country it covers; Adzuna when operator credentials exist, using the first profile country Adzuna supports (US when none are chosen) and the first role, keyword or opportunity term. Existing enabled sources are reused and paused sources stay paused. The DiscoveryDefaults response lists the active defaults and skipped providers with reasons. Onboarding then opens Discovery, which syncs never-attempted enabled sources one at a time with visible progress through the existing per-source sync route and its cooldown. A source's phase (waiting, syncing, synced, failed) derives from attempt, success and backoff times; an unfinished attempt older than five minutes counts as waiting. Empty Discovery lists enabled sources and their phase, Sync now, a Job sources link and the Adzuna variable names.

Job sources parse Greenhouse, Lever and Ashby page and API URLs locally and never fetch them. Bulk entry accepts at most 100 lines of URLs, provider:name pairs (lever-eu for the EU region) or bare names using a selected provider, and previews new, configured, repeated and invalid lines before adding. The starter pack lists public boards tagged by opportunity type and region, each confirmed through the provider's public job board API with at least one open posting on 2026-12-12; npm run check:starters repeats that check. Starters fill the bulk list rather than adding directly.

Mail readiness uses only the presence of environment variables. SMTP requires MAIL_FROM and SMTP_HOST, plus SMTP_USER and SMTP_PASS for Gmail or Outlook hosts or when either is set; Resend requires MAIL_FROM and RESEND_API_KEY. GET /notifications/status returns MailStatus: transport, provider label, readiness, missing variable names, whether the profile has a recipient and the last test outcome. The last outcome is stored in the nullable workspace.mail_last_test column without the recipient address. Test failures map to MailFailureReason: no_recipient, not_configured, auth_rejected (EAUTH, ENOAUTH, 530/534/535, HTTP 401/403), tls_mismatch (ETLS, SSL errors, greeting timeout), unreachable (connection, DNS and socket codes) and provider_rejected. Messages name variables and never values; the server logs reason, code, original code, response code and command only. TestEmailResult gains provider, defaulting to "the mail provider". Startup logs one readiness line. While mail is not ready the scheduler still plans deliveries but claims none, so pending work keeps zero attempts and sends after mail becomes ready if still eligible. npm run setup copies .env.example to .env without overwriting.

Compatibility: all new fields have defaults, migration 0003 adds the nullable column, the backup format and formatVersion 1 are unchanged, and the Phase 4 backup fixture still imports.

### Notification scheduling

Run a minute tick with a renewable SQLite lease. Persist a unique delivery key built from profile, rule, subject and occurrence (including revised event time or movement). Claim due work transactionally, send outside the transaction, and record success or retry with capped backoff. Recheck quiet hours, current recipient, stage and event time before sending. SMTP may accept mail just before a crash, so retries can occasionally duplicate a message. Reuse a stable Message-ID. Collapse missed reminders to the most recent relevant one on startup.

Instant listing alerts use the next eligible tick. Send daily digests at 09:00 local and weekly digests Mondays at 09:00. Quiet hours are half-open and may cross midnight. Defer to the next permitted local time. An unset email disables email. Deadline reminders are due 7, 3 and 1 local calendar days before the deadline. Interviews and assessments get a 24-hour reminder. Follow up once per movement or recorded follow-up after 14 days by default. Weekly summaries include new applications, responses and upcoming events. Combine summaries and weekly discovery for the same recipient/profile when due together.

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
| /sources/defaults | POST {profileId} returning DiscoveryDefaults. |
| /listings | GET profile matches and origins by profileId, POST ListingInput. GET by URL supports paste lookup. |
| /applications | GET by profileId, POST AddApplication returning Application. |
| /applications/:id | GET application, listing, events and history. PATCH EditApplication. |
| /applications/:id/stage | POST MoveStage returning the updated Application. |
| /applications/:id/follow-up | POST to record a follow-up now, returning the Application. |
| /applications/duplicates | GET Duplicate[] by company and title, optional exclude application ID and profileId. |
| /today | GET Today by profileId. |
| /profiles/:id/goal | PUT {weeklyGoal: 1–100 or null} returning the Profile without rebuilding matches. |
| /applications/:id/events, /events/:id | POST EventInput, PUT EventInput, DELETE event. |
| /dashboard | GET by profileId with funnel counts, response numerator/denominator and week buckets. |
| /notifications/test, /calendar/rotate | POST {profileId} to send a test, POST to rotate and reveal a feed URL once. A failed test returns ApiError with a reason-specific message: invalid_input for no recipient, unavailable otherwise. |
| /notifications/status | GET MailStatus by profileId. |
| /calendar/:token | GET text/calendar by bearer token. |
| /export, /import | GET by format, POST bounded multipart file with format and preview or apply mode. |
| /session | POST password, DELETE session. |

Version 1 JSON Backup preserves IDs, profile settings, sources, origins, listings, applications, events and stage history. Preview validates bounds, references and history consistency. Apply in one transaction, skip identical IDs and reject conflicting edits with row diagnostics. Rebuild matches. Imported history must not enqueue historical alerts. CSV uses a documented UTF-8 application-per-row layout with profile, company, title, stage, URL, notes, resume, compensation and next deadline. Preview reports unsupported or malformed fields. Quote multiline text and neutralize spreadsheet formula cells with reversible escaping. Demo data is explicitly seeded and entirely fictional.

## Interface and metrics

Stages are monochrome. Distinguish them with labels and icon shapes. Reserve danger for destructive actions or errors and warning for conditions needing attention. The shared tokens define overlay opacity and stacking order for sticky controls, overlays, dialogs, popovers and toasts.

Use design/tokens/index.css as the CSS variable source for Tailwind theme mappings and primitives. True black canvas, two raised surfaces, mint for selection and focus. One type family and tabular data. Give the pipeline the main canvas, with a narrow navigation rail, profile switcher, compact toolbar and aligned column counts. At narrow widths use a navigation drawer and horizontal board scroll. Forms retain visible labels. Pair stage icons with text and use a keyboard-accessible move menu alongside drag and drop.

Cmd/Ctrl+K opens the command palette. N adds an application, / focuses filters, Escape closes the topmost layer. Suppress single-key shortcuts in editable controls. Keep focus visible, restore it after dialogs, respect reduced motion and announce stage changes. Empty pipeline copy leads directly to adding an application. Filtered empty states offer a reset. Source failures identify the affected feed and last success. Use layout-matched loading placeholders.

Dashboard uses a horizontal conversion funnel and a weekly volume plot with accessible tabular equivalents. Count unique applications reaching each milestone from logged stages. Skipped intermediate steps are never inferred. Use distinct applications ever entering Applied as the submission cohort. Response rate counts those with an assessment, interview, offer, acceptance or rejection after submission. Bucket first Applied transitions by local Monday for the last 12 weeks. Display an em dash for a zero denominator. The weekly goal panel shows this week's submissions against weeklyGoal, how many of the 12 weeks met it, and edits the goal in place.

## Delivery and acceptance

1. Phase 0 freezes these contracts, design tokens and directory boundaries. Pause for owner approval.
2. Phase 1 builds data/API, adapters, notification worker and UI foundations in parallel. Each owner receives the shared contracts and its assignment. Integration owns dependency changes.
3. Phase 2 builds onboarding, pipeline, application detail, dashboard and settings in disjoint feature folders. Discovery lives with the pipeline team.
4. Phase 3 integrates routes, instrumentation and Docker. Exercise onboarding, manual add, every stage, timeline, source failure, import/export, test email and calendar feed. Use an isolated SMTP inbox for repeatable email assertions. A real recipient must confirm inbox arrival to satisfy the external delivery criterion. Check keyboard flow, focus, contrast, mobile and desktop screenshots and fix defects.
5. Phase 4 ships MIT license, CI, issue/PR templates, contributor adapter guide, README screenshot, roadmap, optional demo seed, environment example and a measured fresh-clone setup with Docker Compose. Verify the npm dev path separately.

Run typecheck, lint and tests at every phase boundary. Build and Playwright become additional gates once the app is integrated. See CLAUDE.md for the directory layout and editing boundaries.
