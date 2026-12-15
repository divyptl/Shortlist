# 20-minute acceptance walkthrough

Use a disposable workspace, a fictional company and a mailbox you control. Follow the README quick start, but stop before creating a profile. For repeatable region, fit and mail-error results, the mocked tests in `npm test` cover what live feeds and providers cannot.

Record for each step: pass or fail, what you saw, and for failures the provider, board, last successful sync and retry time. Keep private addresses, app passwords, calendar tokens and application data out of bug reports.

## 0–3 min · Install and first sync

1. Run `npm run setup` in the clone. It reports that it created `.env` and prints the next step. Run it again; it reports that `.env` exists and leaves it unchanged.
2. Leave mail unset. Start the app with Docker or Node. The log has one `Shortlist mail: not configured. Missing …` line naming variables only, with no addresses or passwords.
3. Open http://127.0.0.1:3000. Choose Internship, Continue. Search for and select India, then Germany. Enter the role Data analyst, skills Python and SQL, and a graduation year. Continue, enter your own recipient email and create the profile.
4. You land on Jobs. **Finding jobs** shows "Checking <source>, 1 of N" with a progress bar, where N is about 110: the feeds and every starter board. The first check takes a few minutes. Each source shows its result. Without Adzuna keys, the panel names `ADZUNA_APP_ID` and `ADZUNA_APP_KEY`.
5. If no listings matched, the empty state shows the enabled sources, their sync state, **Check now** and a link to Job sources. Select **Check now**: each source reports that it is cooling down.

## 3–7 min · Job sources

1. Open **Settings → Job sources**. Remotive, Arbeitnow and the starter boards are listed as Enabled.
2. Paste `https://job-boards.greenhouse.io/stripe/jobs/123`. The note says it detected the Greenhouse board "stripe" and the board name fills in. Paste `https://example.com/careers`; the note says it is not a supported board. Your browser's network panel shows no request to either site.
3. In **Add many boards**, enter these lines: `jobs.lever.co/palantir`, `ashby:notion`, `palantir`, `stripe`, `lever:palantir`, `not a board!`. Leave the provider for board names as Greenhouse and select **Preview**. Expect Will add for the Lever, Ashby and two Greenhouse rows, Repeated line for the second Palantir, and an explanation of allowed board-name characters for the last line. Nothing is added yet.
4. Select **Add 4 boards**. The rows change to Added and the sources list grows. Preview the same text again; the rows say Already configured.
5. In **Starter boards**, the default filters use this profile: Groww and other India or Europe boards with internships appear. Change Region to All regions and Opportunity type to Research; Anthropic, OpenAI and Cohere appear. Choose one; it moves to the bulk list. Preview and add it.
6. Add `greenhouse:shortlist-nonexistent-board`, sync it, and check its error and next retry time beside the healthy sources.

## 7–10 min · Mail

1. In **Notifications**, the status panel shows Transport, Configuration "Missing MAIL_FROM, SMTP_USER, SMTP_PASS" (or similar), your recipient and "No test sent yet". **Send test** is disabled.
2. Follow README "Set up Gmail" with a real app password, but first set `SMTP_PASS` to a wrong value. Apply with `docker compose up -d --force-recreate` or restart Node. The startup line now says mail is ready.
3. Select **Send test**. Expect "The mail server rejected the sign-in…" mentioning the app password. The log has `reason=auth_rejected code=EAUTH` and no address or password. Last test shows Failed.
4. Fix `SMTP_PASS` and set `SMTP_SECURE=true` while keeping port 587. Restart and test. Expect the TLS mismatch message naming 587/false and 465/true. Restore `SMTP_SECURE=false` and restart.
5. Send test again. Expect "Accepted by Gmail for <your address>. Check inbox and spam." Confirm the message arrived and has readable text and HTML parts. Last test shows Accepted.
6. Remove the recipient from the profile and save. Recipient shows "Not set" and the button is disabled. Restore the recipient.

## 10–13 min · Pipeline and detail

1. Press N, add a fictional company and role, and save. Paste a Simplify or Wellfound link into a second application, confirm the detected platform and save. Paste the same URL again; it finds the local listing.
2. Move the first application through every stage. Use drag or the card menu for Applied through Offer, then open detail and use the keyboard on Application stage for Accepted, Rejected, Ghosted and Withdrawn. Reopen at Saved. The timeline has one entry per real move, in order.
3. Edit notes, a contact with a referral, the resume version and compensation. Add a deadline, an interview and an assessment; edit one time and delete one event. Refresh; values persist in the profile time zone.
4. Switch to Table, sort by role and last movement, filter by stage and company and save the view. Reload, reapply and clear it.

## 13–15 min · Discovery fit and dashboard

1. In Jobs, open **Why this match** and **Resume check** on a listing: reasons, met and missing skills. Set **Skills** to All of my skills, then back. Edit the profile skills and confirm the counts update.
2. Search shortcuts open the provider in a new tab.
3. Open Dashboard and check stage counts, the response numerator and denominator, and weekly counts against the timeline.

## 15–17 min · Calendar and backups

1. Create the calendar URL and open it in a desktop calendar app on this computer. Google Calendar cannot subscribe to a localhost URL. Rotate the URL; the old one returns 404.
2. Export JSON and CSV. Preview the JSON; it reports zero additions. Preview the CSV and inspect its fields.

## Optional · Automation, new boards and alerts

1. In **Settings → Automation**, the toggle is on for a new workspace. Remove a starter board in Job sources, select **Run now**, and confirm it is not added back. Pause another; it stays paused. On a workspace upgraded from an earlier release that already had sources, the toggle starts off.
2. Without Adzuna or USAJOBS keys, the panel names the missing variables and the `docker compose up -d --force-recreate` step. With an Adzuna key and an India profile, **Run now** adds one Adzuna search: the first role, in India. With `ADZUNA_SEARCHES=3` it adds one per role for the first three roles. After a sync, the source's next check is 12 hours later.
3. In **Add many boards**, preview `smartrecruiters:Freshworks`, `workable:huggingface` and `recruitee:bunq`, add them and sync. Jobs from each show the proper company name (Freshworks, Hugging Face, bunq), not a lowercase ID.
4. Follow README "Set up job-alert emails in Gmail" with a test label. Forward a LinkedIn or amazon.jobs alert into it. With `ALERT_IMPORT_ENABLED=true`, Email alert import shows Configured and the Email alerts source imports the job links without marking the message read.
5. Leave Jobs for more than 30 minutes, let a sync add listings, and return. The summary shows "N new since your last visit" counted under the current filters, even when the new listings score too low for the first page. **Show only new** lists them all.
6. Turn on **Email my top matches every day** with mail configured. One "Your top matches today" email arrives after 9:00 local time. Stop mail for two days, then fix it: only the current day's email is sent.
7. At 390 px wide, the Jobs filters fold behind one **Filters** button showing the active count.
8. In **Resume & alerts → Email alerts**, enter `SDE` under **Only jobs titled**. Within a second the preview reads "In the last 7 days, N of M jobs matching 50% or more would have been emailed", with example titles such as Software Engineer or SDE Intern and none like SDET. Add `Senior` under **Never jobs titled**: N drops and no example contains Senior. Set **Minimum match** to 49: the preview asks for 50 to 100 and **Save** explains the range. Save valid values, reload, and confirm they persist; then save **All matching preferences** and confirm the filters are unchanged.
9. With **How often** set to Daily and **Most jobs per digest** at 5, let a sync find more than five matching jobs. The next digest lists five, best match first, and ends with "And N more on the Jobs page in Shortlist". On a profile with no skills or resume, job lines read "add skills to compare against N listed" instead of "you have 0 of N".

## Optional · Apply, hiding, contacts, templates and reports

1. On Jobs, select **Apply** on an untracked job. The posting opens in a new tab and the notice says "Marked Applied at <company>." Select **Undo**: the job is untracked again. Save another job, then **Apply** and **Undo**: it is back at Saved, its timeline has no Applied step, and the Dashboard's weekly count, Applied stage count and this month's report are unchanged.
2. Open **Resume check** on a Jobs card. With profile skills it shows "Resume check · N of M matched" and the top gaps; with none it asks you to add skills. With the network panel set to block `/api/profiles/`, reload and open it again: it says it couldn't load your profile skills and **Try again** works once unblocked.
3. Select **Not interested** on one job and **Hide <company>** on another, confirming. Both disappear with **Undo** available. A listing whose company differs only by a suffix (for example "Acme LLP" and "Acme") is hidden too. **Settings → Hidden jobs and companies** lists the company; **Unhide** brings its jobs back.
4. Select **Watch** on a job. The card shows Watching and **Watched companies only** appears in the filters. With mail configured and an instant profile, a new matching posting from that company arrives as one "New at <company>" email, not two.
5. Request your LinkedIn data (Connections only) as the README describes, or build a small `Connections.csv` with the same header. In **Connections → People you know**, choose the file: the preview counts added, updated and skipped rows and lists problem rows, and nothing is saved until **Import**. Edit the file so one person has a new company with the same profile URL, and import again: the preview says 1 updated, and afterwards that person appears once, at the new company. Jobs at that company show "1 person you know"; on the application page, **Ask for a referral** fills the message with their first name.
6. In **Connections → Message templates**, select **New template**. While it is open, **Edit** and **Duplicate to edit** are disabled. Insert `{firstName|there}` and `{company}` with the placeholder buttons; the preview fills in sample details. Save it, then pick it under **Template** in an application's messages. For a LinkedIn message longer than 200 characters, a screen reader announces once that it is over the limit, not on every keystroke.
7. On Dashboard, pick a month in **Monthly report** and check applications, responses and sources against your timeline. With mail configured, a profile left at the default gets "Your <month> Shortlist report" on the 1st after 9:00 local time and no Monday summary. Set **Activity report** to **Weekly summary** to get the Monday summary instead.
8. Give two profiles the same recipient, time zone, frequency and quiet hours. Their digests and top matches arrive as one email with a heading per profile, each job once with "also matches". Turn off **Send one email for profiles that share an address** in **Settings → Notifications**: each profile gets its own email again.
9. At 375 px wide, a Jobs card's score, skills, Apply and Save wrap onto more lines and the page does not scroll sideways.

## 17–20 min · Data safety, access and restart

1. Docker: run `docker compose down`, then `docker compose up -d`. All profiles, sources, applications and history remain. Do not use `-v`.
2. Set `TRACKER_PASSWORD`, apply with `--force-recreate` (or restart Node), confirm the sign-in gate in a private window, sign in and see the same records.
3. At 390 px wide, check the navigation drawer, horizontal board scrolling, the stage menu, and that the Jobs source panel and Settings' bulk preview fit without horizontal page scrolling.
4. Optional reset: export JSON, follow README "Reset to an empty workspace", then import the backup and compare history and events.
