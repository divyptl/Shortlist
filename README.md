# Shortlist

A self-hosted job and internship tracker. Create a search profile, discover matching roles, and follow each application from the first save to the final decision. SQLite keeps the workspace on your machine.

![Shortlist applications board showing three fictional applications at different stages](docs/pipeline.png)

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
git clone https://github.com/divyptl/Shortlist.git
cd Shortlist
npm run setup
```

`npm run setup` copies `.env.example` to `.env` and prints the next step, with a warning if port 3000 is already in use. It never overwrites an existing `.env`. If npm is not installed (Docker way), copy the file yourself: `cp .env.example .env` on macOS/Linux or `Copy-Item .env.example .env` in PowerShell. Every setting in `.env` is optional.

### 3. Run it

Docker way (Docker Desktop must be running):

```sh
docker compose up -d
```

This downloads the ready-made image, so nothing is built on your computer.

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
| Update | `git pull --ff-only`, `docker compose pull`, then `docker compose up -d` | Stop, `git pull --ff-only`, `npm ci`, then `npm run dev` |
| Apply `.env` edits | `docker compose up -d --force-recreate` | Stop, then `npm run dev` |

Compose reads `.env` only when it creates the container, so a plain `docker compose up -d` keeps the old values. Use `--force-recreate` after every `.env` edit.

### Reset to an empty workspace

Resetting deletes every profile, application and note. First choose **Settings → Import and export → JSON backup**. Then:

- Docker: run `docker compose down`, then `docker volume rm shortlist_shortlist-data`, then `docker compose up -d`. Run `docker volume ls` if your folder name differs; the volume name starts with the folder name.
- Node: stop the app, rename the `data` folder (for example to `data-old`) and run `npm run dev`.

To restore, open **Settings → Import data**, choose the JSON backup, preview it and apply it.

### Keep your data safe

- Docker stores the database in the named volume `shortlist-data`. `docker compose down`, rebuilds and updates keep it.
- Never run `docker compose down -v`. The `-v` flag deletes the volume and every record in it.
- Export a JSON backup before updates and resets, and keep it private because it contains your applications and contacts.
- With Node, the database is `data/shortlist.sqlite`. Back up the whole `data` folder while the app is stopped.

### Troubleshooting

- **`docker` is not recognized, or "Cannot connect to the Docker daemon".** Start Docker Desktop and wait until it says the engine is running. On Linux run `sudo systemctl start docker`.
- **Port 3000 is already in use.** Stop the other app, or set `SHORTLIST_PORT=3001` in `.env`, run `docker compose up -d` and open port 3001. For Node use `npm run dev -- --port 3001`.
- **`npm ci` fails or the engine is unsupported.** Run `node --version`. It must start with `v24`. Install Node 24, reopen the terminal and try again.
- **Windows build errors during `npm ci`.** Use official 64-bit Node 24 and run the command from the project folder. Docker avoids this because the image includes the SQLite binaries.
- **Mail settings did nothing.** Docker needs `docker compose up -d --force-recreate` after editing `.env`. At startup the server logs one line beginning `Shortlist mail:` that says whether mail is ready and names any missing variables. See it with `docker compose logs shortlist` or in the Node terminal.
- **Jobs is empty.** Open **Jobs** to see each source's state, select **Add recommended** or **Check now**, or add company boards in **Settings → Job sources**. Select **Failing** above the list to see only the sources that are failing, and remove one with its trash button. Shortlist also removes a company board by itself once it has failed several times in a row for 3 days because the board wasn't found, or for 14 days for any other reason; feeds, searches, email alerts and paused sources are never removed this way. Each failing board shows the date it would go, removed boards stay under **Removed** for 30 days with **Add back**, and Automation does not add them again. Turn this off with **Remove company boards that keep failing**.
- **The page does not load after an update.** Run `docker compose logs shortlist` or read the Node terminal output for the error.

- **"Your resume wasn't saved" after creating a profile.** The file couldn't be read, for example a scanned PDF. The profile itself is saved; upload a Word or text version in **Resume & alerts**.

See the [20-minute walkthrough](docs/MANUAL-TEST.md) to check a new installation.

## Docker details

The image is `ghcr.io/divyptl/shortlist:latest`, for Intel/AMD and ARM computers (including Apple Silicon). It is published from `main` after all checks pass. Each release also has a `sha-` tag if you want to stay on a fixed version.

- **Without cloning:** save [compose.yaml](https://raw.githubusercontent.com/divyptl/Shortlist/main/compose.yaml) in an empty folder named `shortlist` and run `docker compose up -d` there. Add a `.env` file beside it only if you need settings. To update, run `docker compose pull`, then `docker compose up -d`.
- **With your own code changes:** run `docker compose up --build -d` in the cloned folder to build the image yourself.

Compose needs Docker Compose 2.24 or later. It binds port 3000 on loopback only, so other devices on your network cannot open it. For fictional sample applications, run `docker compose exec shortlist npm run seed` and reload.

## Node details

The development server creates `./data/shortlist.sqlite`. Run `npm run seed` for demo data. Set `DATA_DIR` to use a different local directory.

## Finding and tracking jobs

Upload your resume (PDF, Word or text) in **Resume & alerts**. Shortlist keeps only the file name and the skills it recognizes, then ranks every job by your preferences, your target season and how many of its listed skills you have. **Jobs** filters by text, type, season, country, remote, posting age, match level and skills, and can hide jobs you already saved. Expand **Why this match** to see each reason and any missing skills.

How the match works:

- **Skills are read in context.** "Graduating Spring 2028" is not the Spring framework and "$57/hr" is not Human resources. Everyday words such as Go, Excel or C count only where the posting uses them as a skill. Hardware skills such as Verilog, RTOS, firmware and PCB design are recognized too.
- **Skills limit the score.** When a job lists three or more skills, the share you have caps its match at 50% plus half that share: 2 of 10 skills stops at 60%, half of them at 75%. Your other preferences can't make a job you have few skills for look like a strong match.
- **Minimum requirements rule a job out.** Set your **Graduation year** and **Degree** under **What you're looking for**. A job that says who may apply, such as "graduation date in Fall 2027 or Spring 2028", "currently pursuing a PhD", "MS/PhD" in the title or "3+ years of experience", is capped at 49% when you don't qualify, like a job of the wrong type. A job that doesn't say is never ruled out, and **Why this match** notes a requirement it couldn't check until you fill those in.
- **Unrelated work stays low.** A job whose title is outside your roles and that names none of your skills stops at 45%.
- **Countries are read from cities, states and codes.** "San Mateo, CA" is in the United States and "Zurich, CH" in Switzerland. A job open in several places matches when one of them is in your countries.
- **Work permits are flagged.** When a posting says you must already be authorized to work there, or that it won't sponsor a visa, **Why this match** says so, and a job outside your countries is capped at 49%. Wording varies, so check the posting either way.
- **Undated internships stay visible.** The season filter keeps internships, co-ops and research programs that don't name a season, marked "Season not stated". They rank below ones that match your season.
- Still read the posting: requirements written in unusual ways, such as a minimum grade, aren't recognized.

Shortlist reads public job board APIs (Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Recruitee and the feeds below). Employers that only post on their own careers sites, such as Amazon, Google and Microsoft, can't be read automatically; **Search other job sites** at the bottom of Jobs links to their searches, and their job-alert emails can be imported (see [Set up job-alert emails in Gmail](#set-up-job-alert-emails-in-gmail)).

After onboarding, Shortlist enables the public feeds that suit the profile: Remotive for remote roles, Arbeitnow when the profile includes European countries or remote work, and an Adzuna search for the profile's first role and country once `ADZUNA_APP_ID` and `ADZUNA_APP_KEY` are set. It also adds all of the starter company boards (about 110). Jobs then checks them one at a time and shows the progress. Company names come from the board or the starter list, so Lever's `zoox` shows as Zoox. When nothing has arrived yet, Jobs lists the sources with their state, **Add recommended company boards**, **Check now** and a link to Job sources. A source you paused stays paused.

**Automation** in Settings keeps this up to date without pressing anything. Every hour, and when you save a profile, it adds the feeds, searches and starter boards recommended for your profiles, such as the Adzuna search when you change your first role or country. Sources you remove stay removed and paused ones stay paused; **Run now** checks immediately. It is on for new workspaces. A workspace created before this release starts with it off, because sources removed earlier were not recorded and would come back; turn it on in Settings when you are happy with your sources. The panel also shows whether Adzuna, USAJOBS and email alert import are set up and what each still needs.

In **Settings → Job sources** you can add company boards three ways. Shortlist reads the address on your device and never opens the careers page.

- **Paste a careers URL** from Greenhouse (`job-boards.greenhouse.io/name`, `boards.greenhouse.io/embed/job_board?for=name`), Lever (`jobs.lever.co/name`, `jobs.eu.lever.co/name`), Ashby (`jobs.ashbyhq.com/name`), SmartRecruiters (`careers.smartrecruiters.com/Name`, keep its capitals), Workable (`apply.workable.com/name`) or Recruitee (`name.recruitee.com`).
- **Add many boards** by pasting one URL, `provider:name` pair (such as `lever:palantir`, `lever-eu:name`, `smartrecruiters:Freshworks`, `workable:name` or `recruitee:name`) or bare board name per line. Preview shows which lines will be added, which are already configured, repeated or unrecognized, before anything is saved.
- **Starter boards** lists about 110 public company boards grouped by opportunity type and region, filtered to the current profile by default. Choosing one adds it to the bulk list for preview. Each board answered with open postings in December 2026; maintainers can re-check them with `npm run check:starters`.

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
- **Message templates** on each application write a follow-up, referral ask, thank-you or LinkedIn message from the role, company and your contacts (see [Message templates](#message-templates)). **Mark followed up** restarts the reminder.
- **Duplicate guard:** adding the same company and role that you already track, in any profile, shows a warning first. The extension mentions it too.
- **Closed postings:** when a Greenhouse, Lever or Ashby board stops listing a job, its applications show **Posting closed**. You get one email for saved roles that close, unless you turn that off in the profile's notification preferences.
- The dashboard shows how many applications reached each stage, response rate, weekly submissions and progress toward a weekly application goal, plus a **Monthly report** for this month or any of the 12 before it (see [Monthly report](#monthly-report)).

### Apply, resume check and hiding jobs

- **One-click apply:** **Apply** on a Jobs card opens the posting in a new tab and marks the job Applied, adding it to your applications or moving it from Saved. The follow-up reminder counts from that moment. **Undo** in the notice takes it back completely: a new application is removed, and a saved one returns to Saved with its original date, so the dashboard, the monthly report and the follow-up message never count the undone apply. Undo is refused if the application changed in the meantime.
- **Company site:** a job found on a job board such as Adzuna, Remotive or LinkedIn links to that board's page (Adzuna's terms require it). The card also links to the company's own site: for Google and Microsoft, their careers search with the role and city filled in; for Amazon, Apple and Meta, with the role; for any other company, a web search for its careers page and the role.
- **Resume check:** on each Jobs card and on the application page, compares the skills the posting names with your profile skills and resume. It lists what you meet, what is missing, keywords to mirror, and for each gap either a related skill you already have or a fill-in template for a resume line. Only add skills you can talk about in an interview. Without profile skills it asks you to add some; if your profile could not be loaded it says so and offers **Try again** instead of claiming you have no skills.
- **Not interested and hidden companies:** **Not interested** hides one job, and **Hide <company>** (after a confirmation) hides every job from that company, matched by name so "Acme", "Acme Inc." and "ACME, LLC" count as one. Legal suffixes such as Inc, LLC, LLP, Ltd, GmbH, AG, SA, SE, NV, AB, Oy, SpA, SRL, SAS and Pty are ignored. Hidden jobs leave Jobs, Today, job emails, top matches and the email filter preview for that profile; applications you already track stay. Both have **Undo**, and **Settings → Hidden jobs and companies** lists hidden companies to show again.
- **Watch companies:** **Watch** on a Jobs card, or **Watch companies** in **Resume & alerts** (one per line), emails you as soon as a watched company posts a job matching 50% or more that passes your title filters, whatever your email frequency, outside quiet hours. "Google" also covers "Google Cloud". If the job also passes your email filters, it still appears in your digest, and with instant emails the two arrive as one email. **Watched companies only** on Jobs narrows the list to them.

### Research programs (IITs, NITs and science academies)

Summer research internships and fellowships such as IIT Kanpur's SURGE or the Science Academies' Summer Research Fellowship are announced on each institute's own page, not on job boards. In **Settings → Research programs**, add the suggested official pages with one click, or paste any program page (a professor's lab page or an institute's internships page works too).

Shortlist reads each page twice a day. When new text about applications, deadlines, results or dates appears, the program moves to the top of **Jobs** (as a Research or Internship opportunity) and profiles that look for research or internships get an email quoting the new lines. Changes to today's date, visitor counters and "last updated" stamps are ignored. Set a program's application deadline to get reminders 7 days and 1 day before.

Only public web pages are read: not PDFs, not pages that need JavaScript to show their text, and not sites that block automatic visits (each shows the reason in the list). Pages on your own network are refused. Dates and rules change every year, so always confirm them on the official page.

### People you know (LinkedIn contacts)

Shortlist cannot connect to your LinkedIn account. LinkedIn offers no API that lets a personal, self-hosted app read your connections or send messages, and signing in as you or scraping LinkedIn would break its terms and could get your account restricted. Instead, it uses the connections file LinkedIn lets every member download, and it never contacts LinkedIn.

1. Open LinkedIn's [Get a copy of your data](https://www.linkedin.com/mypreferences/d/download-my-data) page (**Settings & Privacy → Data privacy**).
2. Choose **Want something in particular?**, tick **Connections** only and select **Request archive**.
3. LinkedIn emails you when it is ready, usually within an hour. Download and unzip it.
4. In **Connections → People you know**, choose `Connections.csv`, check the preview (added, updated, skipped and any problem rows), then **Import**.

Import again any time to refresh. People are matched by name and company, or by their LinkedIn profile link, so nobody is duplicated: someone who changed jobs moves to their new company. Details missing from a new export never blank ones you have. You can also **Add someone by hand**; hand-added people are kept when you **Remove imported LinkedIn contacts**. Emails are present only for connections who allow it. Exports requested from 20 December 2026 are reported to leave out companies, and Shortlist needs the company to match people to jobs, so request yours before then or add people by hand.

Jobs cards then show "N people you know", and the application page lists them under **People you know**, with companies that extend the name (Google and Google Cloud) shown as possible matches. **Ask for a referral** opens the message composer for that person: an email when they have an address, otherwise a LinkedIn message with **Copy and open LinkedIn profile**. The file and contacts stay on your server; they are included in JSON backups.

### Message templates

Each application's **Message templates** write a follow-up, referral ask, thank-you, cold email to a recruiter, LinkedIn connection note or LinkedIn referral message from the job, the company and the person you pick, short and casual or formal. Edit the text, then copy it, open it in your mail app, or copy it and open the person's LinkedIn profile. LinkedIn messages show a character count against the 200-character connection note limit (300 with some Premium accounts).

Write your own in **Connections → Message templates**, or duplicate a built-in to edit. Placeholders are filled from each job:

| Placeholder | Filled with |
| --- | --- |
| `{firstName}`, `{fullName}` | The person's first or full name |
| `{company}`, `{role}` | The company and job title |
| `{appliedAgo}` | When you applied, such as "9 days ago" |
| `{matchedSkills}` | Your skills the job asks for |
| `{jobUrl}` | Link to the posting |
| `{myName}`, `{signature}` | Your name, from **Sign as** in the composer |

A missing value drops its parenthetical or trailing clause. Add a fallback after a bar, such as `{firstName|there}`. The editor previews the template with sample details. Your templates appear under **Template** in every application's messages.

### Monthly report

The dashboard's **Monthly report** shows one month in your time zone: applications sent, responses and response rate, interviews, offers, the typical wait for a response, where those applications are now, which sources brought them (with strong matches of 70% or more found per source) and your top companies. By default you also get it by email on the 1st of each month from 9:00 your time, covering the month before. It replaces the weekly summary email for every profile, including existing ones.

To go back to the weekly summary, open **Resume & alerts** and set **Activity report** to **Weekly summary** (every Monday: last week's applications and responses and the week's interviews and deadlines), or **Off** for no report emails. The dashboard report is always available.

### Combined emails

When two or more profiles send to the same address (ignoring case and surrounding spaces) with the same time zone, frequency and quiet hours, Shortlist sends one email instead of one per profile: digests, instant job emails, watched-company emails, top matches and reports. Each profile gets its own heading, and a job several profiles match appears once, under the profile it scores best for, noting the others ("also matches Interns 80%"). Turn this off with **Send one email for profiles that share an address** in **Settings → Notifications**; profiles then get separate emails as before. Reminders about one application (events, follow-ups, closed postings) are never combined.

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
- **Minimum match:** 50 to 100%. New profiles start at 60%; profiles created earlier keep their saved value (70% unless changed).
- **Most jobs per digest:** 5 to 100, 25 by default. A digest or bundled instant email lists the best matches first, then the newest, and ends with "And N more on the Jobs page in Shortlist" when there were more.

Job emails only carry the opportunity types the profile looks for. Boards often put working hours in that field, so a title naming an internship or co-op wins over "full-time" or "part-time". Many boards don't state a type; such a job is read from its title ("Intern", "Research") and otherwise counts as an ordinary full-time job, so it stays on the Jobs page but is emailed only to profiles that include full-time. Instant emails are bundled: everything found since the last check arrives as one email. A job posted several times with the same title, company and place is emailed once in 30 days.

The filters apply to instant job emails, digests and daily top matches, and are checked again when an email is sent, so a change also affects emails already waiting. Reminder, follow-up, closed-posting, monthly report and weekly summary emails are not filtered, and neither are the Jobs list or Today. A preview under the filters shows how many of the last 7 days' jobs (matching 50% or more) they would have emailed. Lowering the minimum does not email jobs that were found before the change. A job email reads "you have 2 of 5 listed skills", or "add skills to compare against 5 listed" when your profile has no skills or resume; Jobs and the application page say the same. A job two or more levels above every experience level you chose (Staff or Principal for a student) scores at most 49%, so it is never emailed at the default minimum. The running server schedules matching-listing alerts, deadline and follow-up reminders, interview and assessment reminders, and monthly reports or weekly summaries. While mail is not configured these reminders wait in the queue without using retry attempts, and they send once mail is configured if they are still relevant. Configured providers receive discovery requests and the chosen mail service receives messages. The app serves fonts locally and runs with telemetry disabled in the supplied launch configuration.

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

## Run it on a server

Shortlist checks for jobs and sends email only while it runs. To keep it on all the time, use a small Linux server or a home computer that stays on.

1. Install Git and Docker with the Compose plugin, clone the repository and create `.env` as in the quick start.
2. Set a long, unique `TRACKER_PASSWORD` in `.env`. Anyone who can open the address can otherwise read and change everything.
3. Run `docker compose up --build -d`. It restarts by itself after a reboot.
4. Choose how to reach it. The port stays private to the server on purpose, so don't open it in the firewall.
   - **Only you:** from your computer run `ssh -L 3000:127.0.0.1:3000 you@your-server`, then open http://127.0.0.1:3000. This needs no domain.
   - **From any device:** point a domain at the server and put an HTTPS reverse proxy in front. With [Caddy](https://caddyserver.com/docs/quick-starts/reverse-proxy) the whole configuration is:

     ```text
     jobs.example.com {
       reverse_proxy 127.0.0.1:3000
     }
     ```

     Google Calendar can then subscribe to the calendar address too.

Hosts that erase the disk between runs, such as serverless platforms, don't work: the SQLite database needs a permanent disk and the checks need a process that keeps running.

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
