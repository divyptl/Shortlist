# Shortlist

Shortlist is a self-hosted job and internship tracker. It keeps search profiles, opportunities, application history, and reminders in a local SQLite database.

## Project status

Phase 2 adds the product screens. Create a search profile, discover listings, save applications, and track their progress on the board or in the table. Open an application to edit its details, schedule events, or review its stage history. Settings includes profile editing, discovery sources, email testing, calendar subscriptions, and data import and export.

| Phase | Status |
| --- | --- |
| 0 · Architecture, contracts, and design tokens | Complete, tagged `phase-0` |
| 1 · Data, discovery, notifications, and UI foundations | Complete |
| 2 · Product screens | Implemented |
| 3 · Integration, browser tests, and accessibility review | Complete |
| 4 · Docker quickstart, release documentation, and contributor setup | Planned |

## Run Shortlist locally

Use Node.js 24 and npm.

```sh
npm ci
npm run dev
```

Open [Shortlist](http://127.0.0.1:3000) to create your first profile. The server creates the SQLite database under `./data` on first run. To populate fictional demo records, run `npm run seed` and reload the page.

```sh
npm run typecheck
npm run lint
npm test
npm run build
```

See [the specification](SPEC.md) for architecture, source policies, and the release plan.
