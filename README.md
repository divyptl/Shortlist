# Shortlist

A self-hosted job and internship tracker. Create a search profile, discover matching roles, and follow each application from the first save to the final decision. SQLite keeps the workspace on your machine.

![Shortlist pipeline showing three fictional applications at different stages](docs/pipeline.png)

## Quick start for beginners

You need about ten minutes. Shortlist runs on your own computer and keeps its data there.

### 1. Install the tools

Choose **one** way to run Shortlist. Docker is the simplest because it needs no Node setup.

| System | Docker way | Node way |
| --- | --- | --- |
| Windows 10/11 | [Git](https://git-scm.com/download/win) and [Docker Desktop](https://www.docker.com/products/docker-desktop/) with the WSL 2 backend | Git and 64-bit [Node.js 24](https://nodejs.org/) |
| macOS | Git (run `git --version` to be offered the Command Line Tools) and Docker Desktop | Git and Node.js 24 |
| Linux | Git plus Docker Desktop, or Docker Engine with the Compose plugin | Git and Node.js 24 from your package manager or nodejs.org |

Open a terminal: PowerShell on Windows, Terminal on macOS or your usual shell on Linux. The commands below are the same on every system.

### 2. Get the code and create your settings file

```sh
git clone https://github.com/divyptl/shortlist-tracker.git
cd shortlist-tracker
npm run setup
```

The repository is private, so Git asks you to sign in with a GitHub account that has access. `npm run setup` copies `.env.example` to `.env` and prints the next step. It never overwrites an existing `.env`. If npm is not installed (Docker way), copy the file yourself: `cp .env.example .env` on macOS/Linux or `Copy-Item .env.example .env` in PowerShell. Every setting in `.env` is optional.

### 3. Run it

Docker way (Docker Desktop must be running):

```sh
docker compose up --build -d
```

Node way:

```sh
npm ci
npm run dev
```

### 4. Open it

Go to [http://127.0.0.1:3000](http://127.0.0.1:3000). Choose your opportunity types and target season (such as Summer 2027), then roles, countries, skills and optionally your resume, then an optional email address. When you create the profile, Shortlist turns on the public feeds and the company boards that fit it and runs the first check. Jobs shows the progress for each source.

### Stop, update and restart

| Task | Docker | Node |
| --- | --- | --- |
| Stop | `docker compose down` | Press Ctrl+C in the terminal |
| Start again | `docker compose up -d` | `npm run dev` |
| Update | `git pull --ff-only`, then `docker compose up --build -d` | Stop, `git pull --ff-only`, `npm ci`, then `npm run dev` |
| Apply `.env` edits | `docker compose up -d --force-recreate` | Stop, then `npm run dev` |

Compose reads `.env` only when it creates the container, so a plain `docker compose up -d` keeps the old values. Use `--force-recreate` after every `.env` edit.

### Reset to an empty workspace

Resetting deletes every profile, application and note. First choose **Settings → Import and export → JSON backup**. Then:

- Docker: run `docker compose down`, then `docker volume rm shortlist-tracker_shortlist-data`, then `docker compose up -d`. Run `docker volume ls` if your folder name differs; the volume name starts with the folder name.
- Node: stop the app, rename the `data` folder (for example to `data-old`) and run `npm run dev`.

To restore, open **Settings → Import data**, choose the JSON backup, preview it and apply it.

### Keep your data safe

- Docker stores the database in the named volume `shortlist-data`. `docker compose down`, rebuilds and updates keep it.
- Never run `docker compose down -v`. The `-v` flag deletes the volume and every record in it.
- Export a JSON backup before updates and resets, and keep it private because it contains your applications and contacts.
- With Node, the database is `data/shortlist.sqlite`. Back up the whole `data` folder while the app is stopped.

### Troubleshooting

- **`docker` is not recognized, or "Cannot connect to the Docker daemon".** Start Docker Desktop and wait until it says the engine is running. On Linux run `sudo systemctl start docker`.
- **Port 3000 is already in use.** Stop the other app, or change the port mapping in `compose.yaml` to `127.0.0.1:3001:3000` and open port 3001. For Node use `npm run dev -- --port 3001`.
- **`npm ci` fails or the engine is unsupported.** Run `node --version`. It must start with `v24`. Install Node 24, reopen the terminal and try again.
- **Windows build errors during `npm ci`.** Use official 64-bit Node 24 and run the command from the project folder. Docker avoids this because the image includes the SQLite binaries.
- **Mail settings did nothing.** Docker needs `docker compose up -d --force-recreate` after editing `.env`. At startup the server logs one line beginning `Shortlist mail:` that says whether mail is ready and names any missing variables. See it with `docker compose logs shortlist` or in the Node terminal.
- **Jobs is empty.** Open **Jobs** to see each source's state, select **Add recommended** or **Check now**, or add company boards in **Settings → Job sources**. Remove a source that keeps failing with its trash button.
- **The page does not load after an update.** Run `docker compose logs shortlist` or read the Node terminal output for the error.

See the [20-minute walkthrough](docs/MANUAL-TEST.md) to check a new installation.

## Docker details

Compose needs Docker Compose 2.24 or later. It binds port 3000 on loopback only, so other devices on your network cannot open it. For fictional sample applications, run `docker compose exec shortlist npm run seed` and reload.

## Node details

The development server creates `./data/shortlist.sqlite`. Run `npm run seed` for demo data. Set `DATA_DIR` to use a different local directory.

## Discovery and tracking

Upload your resume (PDF, Word or text) in **Resume & alerts**. Shortlist keeps only the file name and the skills it recognizes, then ranks every job by your preferences, your target season and how many of its listed skills you have. **Jobs** filters by text, type, season, country, remote, posting age, match level and skills, and can hide jobs you already saved. Expand **Why this match** to see each reason and any missing skills. Check the original posting for qualifications the vocabulary does not cover.

Shortlist reads public job board APIs (Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Recruitee and the feeds below). Employers that only post on their own careers sites, such as Amazon, Google and Microsoft, can't be read automatically; **Search other job sites** at the bottom of Jobs links to their searches, and their job-alert emails can be imported (see [Set up job-alert emails in Gmail](#set-up-job-alert-emails-in-gmail)).

After onboarding, Shortlist enables the public feeds that suit the profile: Remotive for remote roles, Arbeitnow when the profile includes European countries or remote work, and an Adzuna search for the profile's first role and country once `ADZUNA_APP_ID` and `ADZUNA_APP_KEY` are set. It also adds all of the starter company boards (about 90). Jobs then checks them one at a time and shows the progress. Company names come from the board or the starter list, so Lever's `zoox` shows as Zoox. When nothing has arrived yet, Jobs lists the sources with their state, **Add recommended company boards**, **Check now** and a link to Job sources. A source you paused stays paused.

**Automation** in Settings keeps this up to date without pressing anything. Every hour, and when you save a profile, it adds the feeds, searches and starter boards recommended for your profiles, such as the Adzuna search when you change your first role or country. Sources you remove stay removed and paused ones stay paused; **Run now** checks immediately. It is on for new workspaces. A workspace created before this release starts with it off, because sources removed earlier were not recorded and would come back; turn it on in Settings when you are happy with your sources. The panel also shows whether Adzuna, USAJOBS and email alert import are set up and what each still needs.

In **Settings → Job sources** you can add company boards three ways. Shortlist reads the address on your device and never opens the careers page.

- **Paste a careers URL** from Greenhouse (`job-boards.greenhouse.io/name`, `boards.greenhouse.io/embed/job_board?for=name`), Lever (`jobs.lever.co/name`, `jobs.eu.lever.co/name`), Ashby (`jobs.ashbyhq.com/name`), SmartRecruiters (`careers.smartrecruiters.com/Name`, keep its capitals), Workable (`apply.workable.com/name`) or Recruitee (`name.recruitee.com`).
- **Add many boards** by pasting one URL, `provider:name` pair (such as `lever:palantir`, `lever-eu:name`, `smartrecruiters:Freshworks`, `workable:name` or `recruitee:name`) or bare board name per line. Preview shows which lines will be added, which are already configured, repeated or unrecognized, before anything is saved.
- **Starter boards** lists about 90 public company boards grouped by opportunity type and region, filtered to the current profile by default. Choosing one adds it to the bulk list for preview. Each board answered with open postings on 12 December 2026; maintainers can re-check them with `npm run check:starters`.

Search shortcuts open other platforms in a new tab. The [summer internships](https://github.com/SimplifyJobs/Summer2027-Internships) and [new-grad roles](https://github.com/SimplifyJobs/New-Grad-Positions) collections are available as links credited to Pitt CSC & Simplify. Shortlist never scrapes LinkedIn, Indeed, Naukri or any site whose terms forbid automated access.

- Add Greenhouse, Lever, Ashby, SmartRecruiters, Workable and Recruitee company boards by name. SmartRecruiters is used by companies such as Freshworks and Swiggy, Workable and Recruitee by many European startups. Remotive, Arbeitnow and Remote OK use public feeds. Adzuna and USAJOBS require your own API credentials. Each discovery result includes its source link and match reasons.
- **Adzuna** collects listings from many job sites, including Indian ones, and is the biggest single addition for India. Register at [developer.adzuna.com](https://developer.adzuna.com) and choose personal job search. You get a free evaluation key straight away, with no payment details; its call limits are shown only in your Adzuna account and can change, and paid plans raise them. Use by a company, or in anything that earns money, needs a licence from Adzuna after a 14-day trial. Set `ADZUNA_APP_ID` and `ADZUNA_APP_KEY` in `.env`, run `docker compose up -d --force-recreate`, then press **Add recommended** on Jobs (or let Automation add it).
  To stay within a small allowance, Shortlist recommends one search (the profile's first role in its first Adzuna country), reads at most 3 pages (the 150 newest results) per sync, and syncs Adzuna every 12 hours: about 6 calls a day per search. Set `ADZUNA_SEARCHES` (1 to 6) for more searches, role by role and then the next country, if your plan allows it. Searches you add by hand in Job sources count too.
- **USAJOBS** lists US government roles. Request a free key at [developer.usajobs.gov](https://developer.usajobs.gov), set `USAJOBS_EMAIL` (the address you registered) and `USAJOBS_API_KEY`, and restart the same way. Only profiles open to the US get a USAJOBS search.
- **Save from any page:** load the `extension` folder in Chrome (chrome://extensions → Developer mode → Load unpacked). Create a capture token under **Settings → Save from any page**, then paste this Shortlist's address and the token into the extension's options. Clicking the extension saves the open job page to the active profile, using the page's own job posting data when it has some. Revoke the token in Settings to disconnect it. Step-by-step setup and troubleshooting: [extension/README.md](extension/README.md).
- **Search shortcuts** include Internshala, Unstop, Naukri, LinkedIn and Indeed India alongside the startup and campus boards. Internshala and Naukri open prefilled with your role; the others open their search page. Saved pages from these sites show a "Found on" label, and their job links are accepted from email alerts.
- **Email alerts (experimental):** filter job alert emails into one label, set `ALERT_IMPORT_ENABLED=true`, and Shortlist adds an **Email alerts** source for the label named by `ALERT_MAILBOX` (default "Job alerts"); you can also add one by hand. Shortlist reads the label with your mail app password without marking anything read, keeps links to known job sites, and never opens them. Accepted links include LinkedIn, Naukri, Internshala, Unstop, Instahyre, Indeed, Glassdoor, Wellfound, the supported company boards, Workday, and the careers sites of Amazon (`amazon.jobs`), Google and Microsoft. See [Set up job-alert emails in Gmail](#set-up-job-alert-emails-in-gmail).
- **New since your last visit:** Jobs marks listings that arrived since your previous visit and shows how many match your current filters. **Show only new** narrows the list to them.
- **Daily top matches:** turn on **Email my top matches every day** in **Resume & alerts** to get up to ten of the week's best open matches (50% or more) that you are not tracking, once a day from 9:00 your time and outside quiet hours. Your email filters apply to it, and a minimum match above 70% replaces the 50% floor. If mail was down for a few days you get only that day's email, not a backlog.
- On phones, the Jobs filters fold behind one **Filters** button that shows how many are active.
- Switch between search profiles using the sidebar. Use the board or sortable table, save filters in your browser, and open an application to record contacts, referrals, resume versions, compensation, events and stage history.
- Press **Ctrl/Cmd+K** for commands, **N** to add an application and **/** to focus filters. A stage menu supports keyboard moves on the board.
- **Jobs** is the home page. **Today** lists deadlines and interviews in the next 7 days, applications waiting on a follow-up, saved postings that closed, and new matches of 70% or more, each with a one-click action. A chip tracks your weekly goal.
- **Message templates** on each application write a follow-up, referral ask or thank-you from the role, company and your contacts. They are short and casual by default, with a formal option. Edit, then copy or open in your mail app. **Mark followed up** restarts the reminder.
- **Duplicate guard:** adding the same company and role that you already track, in any profile, shows a warning first. The extension mentions it too.
- **Closed postings:** when a Greenhouse, Lever or Ashby board stops listing a job, its applications show **Posting closed**. You get one email for saved roles that close, unless you turn that off in the profile's notification preferences.
- The dashboard shows how many applications reached each stage, response rate, weekly submissions and progress toward a weekly application goal.

## Email, calendar and access

Configure optional integrations in `.env`, then restart (`docker compose up -d --force-recreate` or restart `npm run dev`).

| Setting | Use |
| --- | --- |
| `TRACKER_PASSWORD` | Require a password to open the workspace. |
| `MAIL_FROM`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | Send through SMTP. See [Set up Gmail](#set-up-gmail). |
| `MAIL_TRANSPORT=resend`, `RESEND_API_KEY`, `MAIL_FROM` | Send through Resend using a verified sender. |
| `ADZUNA_APP_ID`, `ADZUNA_APP_KEY` | Enable Adzuna discovery with your country and query. |
| `ADZUNA_SEARCHES` | Adzuna searches recommended per profile, 1 to 6 (default 1). Each uses about 6 calls a day. |
| `USAJOBS_EMAIL`, `USAJOBS_API_KEY` | Enable USAJOBS discovery. Use the email you registered the key with. |
| `ALERT_IMPORT_ENABLED`, `IMAP_HOST`, `IMAP_PORT`, `ALERT_MAILBOX` | Experimental email alert import over IMAP with `SMTP_USER` and `SMTP_PASS`. `IMAP_HOST` is derived for Gmail and Outlook. `ALERT_MAILBOX` names the label to read (default "Job alerts"). |

**Settings → Notifications** shows the mail status: the transport, the names of any missing variables (never their values), whether this profile has a recipient, and the last test result. **Send test** reports a specific reason when it fails: no recipient, mail not configured, sign-in rejected, server unreachable or port blocked, a TLS setting mismatch, or a message the provider refused. The server log records the provider's error code. On success it shows "Accepted by Gmail for you@example.com. Check inbox and spam." Acceptance means the provider took the message; check that it arrived.

Set the alert email and frequency in **Resume & alerts** (time zone and quiet hours are under **All matching preferences**). When a company opens a role that passes your email filters, Shortlist emails you; jobs that were already open when a source was first added don't trigger emails.

**Email filters** (in **Resume & alerts → Email alerts**) decide which jobs are emailed:

- **Only jobs titled:** emails only for titles naming one of these roles, compared by whole words. Common synonyms count, so `SDE` also covers Software Development Engineer, Software Engineer and SWE, but not SDET, Sales Development Executive, or manager, director, head-of, VP and recruiter titles (enter `Software Engineering Manager` to get those). Extra words narrow a role in any order, so `SDE Intern` also covers "Intern, Software Engineer" and "Software Engineering Internship". Blank means any title.
- **Never jobs titled:** words or phrases such as `Senior`, `Principal`, `Staff` or `Manager` that block an email, by whole words in any case. They win over **Only jobs titled**.
- **Minimum match:** 50 to 100%, 70% by default.
- **Most jobs per digest:** 5 to 100, 25 by default. A daily or weekly digest lists the best matches first, then the newest, and ends with "And N more on the Jobs page in Shortlist" when there were more.

The filters apply to instant job emails, digests and daily top matches, and are checked again when an email is sent, so a change also affects emails already waiting. Reminder, follow-up, closed-posting and weekly summary emails are not filtered, and neither are the Jobs list or Today. A preview under the filters shows how many of the last 7 days' jobs (matching 50% or more) they would have emailed. Lowering the minimum does not email jobs that were found before the change. A job email reads "you have 2 of 5 listed skills", or "add skills to compare against 5 listed" when your profile has no skills or resume; Jobs and the application page say the same. A job two or more levels above every experience level you chose (Staff or Principal for a student) scores at most 49%, so it is never emailed at the default minimum. The running server schedules matching-listing alerts, deadline and follow-up reminders, interview and assessment reminders, and weekly summaries. While mail is not configured these reminders wait in the queue without using retry attempts, and they send once mail is configured if they are still relevant. Configured providers receive discovery requests and the chosen mail service receives messages. The app serves fonts locally and runs with telemetry disabled in the supplied launch configuration.

Create a calendar URL in Settings and subscribe from a calendar client that can reach the server. The URL grants read access to events across profiles. Rotating it revokes the previous subscription. Google Calendar cannot subscribe to a localhost URL, because Google's servers fetch the feed and cannot reach your computer. Use a desktop calendar app such as Apple Calendar, Outlook or Thunderbird on the same computer, or serve Shortlist over a reachable HTTPS address.

## Set up Gmail

1. Turn on [2-Step Verification](https://myaccount.google.com/signinoptions/twosv) for your Google account. Gmail only offers app passwords after this.
2. Open [App passwords](https://myaccount.google.com/apppasswords), enter the name `Shortlist` and select **Create**. Copy the 16-character password. Google shows it once.
3. Open `.env` in a text editor and set these values, using your own address:

   ```sh
   MAIL_TRANSPORT=smtp
   MAIL_FROM=you@gmail.com
   SMTP_HOST=smtp.gmail.com
   SMTP_PORT=587
   SMTP_SECURE=false
   SMTP_USER=you@gmail.com
   SMTP_PASS=your16letterapppassword
   ```

   Paste the app password without spaces. Do not use your normal Google password, and never commit `.env` or share it.
4. Restart: `docker compose up -d --force-recreate` for Docker, or stop and rerun `npm run dev` for Node.
5. In **Settings → Search profile**, enter the notification email and save. Under **Notifications**, check that Configuration says Ready, then select **Send test**. Check the inbox and the spam folder.

If the test reports a rejected sign-in, create a new app password. If it cannot reach the server, your network may block port 587; try port 465 with `SMTP_SECURE=true`.

## Set up job-alert emails in Gmail

Sites such as LinkedIn, Naukri, Internshala and Amazon's careers site can't be read directly, but they can email you job alerts. Shortlist can pick up the job links from those emails. This is experimental.

1. Set up Gmail sending first ([Set up Gmail](#set-up-gmail)). Alert import signs in with the same `SMTP_USER` and app password.
2. Create job alerts on the sites you use, sent to that Gmail address: LinkedIn job alerts, Naukri job alerts, Internshala preferences and Amazon's job alerts at amazon.jobs.
3. In Gmail, create a label named `Job alerts` (left sidebar → **More** → **Create new label**).
4. Create a filter: in the search box open **Show search options** and put this in **From**:

   ```text
   jobalerts-noreply@linkedin.com OR naukri OR internshala OR amazon.jobs
   ```

   Select **Create filter**, tick **Apply the label** → `Job alerts`, and optionally **Skip the Inbox (Archive it)**. Tick **Also apply filter to matching conversations** to include alerts you already have.
5. Check that IMAP is on: Gmail **Settings** → **See all settings** → **Forwarding and POP/IMAP** → **Enable IMAP**, then **Save Changes**. Recent Gmail accounts have it on already.
6. In `.env`, set `ALERT_IMPORT_ENABLED=true`. If you named the label differently, set `ALERT_MAILBOX` to the exact name. Run `docker compose up -d --force-recreate`.
7. In **Settings → Automation**, Email alert import should say Configured. With automation on, an **Email alerts** source appears within the hour, or right away with **Run now**. Otherwise add an Email alerts source with the label name in Job sources.

Shortlist reads recent messages in the label without marking them read, keeps only links to known job sites, and never opens the links.

## Backups

Export **JSON** for a portable backup containing profiles, sources, applications, listings, events and history. **CSV** provides one application per row for spreadsheets. Settings previews an import before applying it. Keep exports private because they include application and contact details.

## Testing and contributing

```sh
npm run typecheck
npm run lint
npm test
npm run build
npx playwright install chromium   # or set PLAYWRIGHT_CHANNEL=msedge or chrome
npm run check:starters            # optional, contacts the starter boards' public APIs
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
