# Shortlist

Shortlist is a self-hosted job and internship tracker. It keeps search profiles, opportunities, application history, and reminders in a local SQLite database.

## Project status

Phase 1 is complete. The database, API, six job-source adapters, notification worker, calendar feed, and shared UI components are implemented. The next phase builds the screens for onboarding, discovery, the application pipeline, dashboard, and settings.

| Phase | Status |
| --- | --- |
| 0 · Architecture, contracts, and design tokens | Complete, tagged `phase-0` |
| 1 · Data, discovery, notifications, and UI foundations | Complete |
| 2 · Product screens | Planned |
| 3 · Integration, browser tests, and accessibility review | Planned |
| 4 · Docker quickstart, release documentation, and contributor setup | Planned |

## Run the development API

Use Node.js 24 and npm.

```sh
npm ci
npm run dev
```

Open [the workspace endpoint](http://127.0.0.1:3000/api/workspace) to check the installation. The server creates the SQLite database under `./data` on first run. To populate fictional demo records, run `npm run seed`.

```sh
npm run typecheck
npm run lint
npm test
npm run build
```

See [the specification](SPEC.md) for architecture, source policies, and the release plan.
