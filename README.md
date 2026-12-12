# Shortlist

A self-hosted job and internship tracker. Create a search profile, discover matching roles, and follow each application from the first save to the final decision. SQLite keeps the workspace on your machine.

![Shortlist pipeline showing three fictional applications at different stages](docs/pipeline.png)

## Quick start for beginners

Install Git and Docker Desktop on Windows (WSL 2 backend) or macOS. On Linux use Docker Desktop or Docker Engine with the Compose plugin. For the Node path on any of these systems, install Git and Node.js 24.

```sh
git clone https://github.com/divyptl/shortlist-tracker.git
cd shortlist-tracker
```

The private repository requires a GitHub account with access. Copy the settings template using `cp .env.example .env` on macOS/Linux or `Copy-Item .env.example .env` in PowerShell. Follow either launch method below.

**Stop and update.** Stop Compose with `docker compose down`, run `git pull --ff-only`, then rebuild with `docker compose up --build -d`. With Node, press Ctrl+C, pull the update, run `npm ci`, and restart with `npm run dev`.

**Reset.** Export JSON first. To permanently remove the Docker database, run `docker compose down -v` before starting again. For Node, stop the app, rename the data directory as a backup, and restart.

**Troubleshooting**

- Docker unavailable: start Docker Desktop and wait for its engine, or start the Docker service on Linux.
- Port 3000 busy: stop the conflicting service or change the Compose mapping to `127.0.0.1:3001:3000`. For Node use `npm run dev -- --port 3001` and open port 3001.
- Wrong Node version: check `node --version`, select Node 24 and reopen the terminal before installing packages.
- Windows native build errors: use official 64-bit Node 24 with the checked-in .npmrc and lockfile, then run `npm ci` from the project directory. Docker also includes the required SQLite binaries.

Google Calendar cannot subscribe to a localhost calendar URL. Its servers need a reachable HTTPS feed, or you can import a downloaded .ics snapshot.

See the [20-minute walkthrough](docs/MANUAL-TEST.md) to verify a new installation.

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

Choose target countries and enter your skills in the profile editor. Discovery shows a preference score alongside the requirements detected in the listing text. Expand the fit details to see missing skills, or filter to listings where you meet every detected requirement. Check the original posting for qualifications the vocabulary does not cover.

In Job sources, paste a Greenhouse, Lever or Ashby careers URL or select a starter board. Review the provider and board name before adding it. Search shortcuts open other platforms in a new tab. The [summer internships](https://github.com/SimplifyJobs/Summer2027-Internships) and [new-grad roles](https://github.com/SimplifyJobs/New-Grad-Positions) collections are available as links credited to Pitt CSC & Simplify.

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

## Set up Gmail

1. Turn on 2-Step Verification in your Google account security settings.
2. Create an [app password](https://myaccount.google.com/apppasswords) for Shortlist.
3. In `.env`, set `MAIL_TRANSPORT=smtp`, `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`, and `SMTP_SECURE=false`. Set both `MAIL_FROM` and `SMTP_USER` to your Gmail address and `SMTP_PASS` to the app password.
4. Restart the development server or run `docker compose up -d` to apply the environment. Set the recipient in the profile editor and click **Settings → Send test**.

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
