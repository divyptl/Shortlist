# Shortlist

A self-hosted job and internship tracker. Create a search profile, discover matching roles, and follow each application from the first save to the final decision. SQLite keeps the workspace on your machine.

![Shortlist pipeline showing three fictional applications at different stages](docs/pipeline.png)

## Start with Docker

From the repository directory, run this command with Docker Compose 2.24 or later.

```sh
docker compose up --build -d
```

Open [Shortlist on localhost](http://127.0.0.1:3000). Select your opportunity types and give the profile a name. Roles, compensation and email are optional. Choose **Add application** to enter a role or paste a link. To discover listings, open **Settings → Job sources** and add a board or feed.

Compose binds port 3000 on loopback and stores SQLite in the `shortlist-data` named volume. `docker compose down` stops the service and preserves the volume. For fictional sample applications, run `docker compose exec shortlist npm run seed` and reload.

## Run with Node

Install Node.js 24, then run:

```sh
npm ci
npm run dev
```

Open [the local workspace](http://127.0.0.1:3000). The development server creates `./data/shortlist.sqlite`. Run `npm run seed` for demo data. Set `DATA_DIR` to use a different local directory.

## Discovery and tracking

- Add Greenhouse, Lever and Ashby company boards by slug. Remotive and Arbeitnow use public feeds. Adzuna requires your own API credentials. Each discovery result includes its source link and match reasons.
- Switch between search profiles using the sidebar. Use the board or sortable table, save filters in your browser, and open an application to record contacts, referrals, resume versions, compensation, events and stage history.
- Press **Ctrl/Cmd+K** for commands, **N** to add an application and **/** to focus filters. A stage menu supports keyboard moves on the board.
- The dashboard shows how many applications reached each stage, response rate, and weekly submissions.

## Email, calendar and access

Copy [.env.example](.env.example) to `.env` to configure optional integrations. Apply changes by restarting the dev server or running `docker compose up -d`.

| Setting | Use |
| --- | --- |
| `TRACKER_PASSWORD` | Require a password to open the workspace. |
| `MAIL_FROM`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | Configure SMTP. For Gmail, use the Gmail address as sender and username, an app password, and port 587 with STARTTLS. |
| `MAIL_TRANSPORT=resend`, `RESEND_API_KEY`, `MAIL_FROM` | Send through Resend using a verified sender. |
| `ADZUNA_APP_ID`, `ADZUNA_APP_KEY` | Enable Adzuna discovery with your country and query. |

Set the recipient, digest frequency, time zone and quiet hours in the profile editor. Use **Settings → Send test** to check delivery. The running server schedules matching-listing alerts, deadline and follow-up reminders, interview and assessment reminders, and weekly summaries. Configured providers receive discovery requests and the chosen mail service receives messages. The app serves fonts locally and runs with telemetry disabled in the supplied launch configuration.

Create a calendar URL in Settings and subscribe from a calendar client that can reach the server. The URL grants read access to events across profiles. Rotating it revokes the previous subscription.

## Backups

Export **JSON** for a portable backup containing profiles, sources, applications, listings, events and history. **CSV** provides one application per row for spreadsheets. Settings previews an import before applying it. Keep exports private because they include application and contact details.

## Testing and contributing

```sh
npm run typecheck
npm run lint
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

The browser suite uses an isolated database and a local TLS SMTP inbox. GitHub Actions also builds the Compose image and checks that demo data survives a restart. See [CONTRIBUTING.md](CONTRIBUTING.md) for the source-adapter guide and [SPEC.md](SPEC.md) for architecture and product decisions.

## Roadmap

| Milestone | Scope |
| --- | --- |
| Phase 0 | Shared contracts, database schema and design tokens |
| Phase 1 | Repositories, six discovery adapters, notifications and UI primitives |
| Phase 2 | Onboarding, pipeline, discovery, detail, dashboard and settings |
| Phase 3 | End-to-end, SMTP, accessibility and responsive-layout verification |
| Phase 4 | Self-hosting package, CI, demo data and contributor documentation |

Future work includes additional public feeds and broader browser coverage. Shortlist is licensed under the [MIT License](LICENSE).
