# 20-minute acceptance walkthrough

Use a disposable workspace, a fictional company and a mailbox you control. Follow the README quick start, but stop before creating a profile. For repeatable region, fit and mail-error results, the mocked tests in `npm test` cover what live feeds and providers cannot.

Record for each step: pass or fail, what you saw, and for failures the provider, board, last successful sync and retry time. Keep private addresses, app passwords, calendar tokens and application data out of bug reports.

## 0–3 min · Install and first sync

1. Run `npm run setup` in the clone. It reports that it created `.env` and prints the next step. Run it again; it reports that `.env` exists and leaves it unchanged.
2. Leave mail unset. Start the app with Docker or Node. The log has one `Shortlist mail: not configured. Missing …` line naming variables only, with no addresses or passwords.
3. Open http://127.0.0.1:3000. Choose Internship, Continue. Search for and select India, then Germany. Enter the role Data analyst, skills Python and SQL, and a graduation year. Continue, enter your own recipient email and create the profile.
4. You land on Discovery. A progress panel shows "Syncing Remotive, 1 of 2" then Arbeitnow, with a progress bar, then "First sync finished." Each source shows its result. Without Adzuna keys, the panel names `ADZUNA_APP_ID` and `ADZUNA_APP_KEY`.
5. If no listings matched, the empty state shows the enabled sources, their sync state, **Sync now** and **Open Job sources**. Select **Sync now**: each source reports that it is cooling down.

## 3–7 min · Job sources

1. Follow **Open Job sources**. Remotive and Arbeitnow are listed as Enabled.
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

1. In Discovery, open a listing's fit details: preference score, met and missing skills. Turn on Fully meets requirements, then off. Edit the profile skills and confirm the counts update.
2. Search shortcuts open the provider in a new tab.
3. Open Dashboard and check stage counts, the response numerator and denominator, and weekly counts against the timeline.

## 15–17 min · Calendar and backups

1. Create the calendar URL and open it in a desktop calendar app on this computer. Google Calendar cannot subscribe to a localhost URL. Rotate the URL; the old one returns 404.
2. Export JSON and CSV. Preview the JSON; it reports zero additions. Preview the CSV and inspect its fields.

## 17–20 min · Data safety, access and restart

1. Docker: run `docker compose down`, then `docker compose up -d`. All profiles, sources, applications and history remain. Do not use `-v`.
2. Set `TRACKER_PASSWORD`, apply with `--force-recreate` (or restart Node), confirm the sign-in gate in a private window, sign in and see the same records.
3. At 390 px wide, check the navigation drawer, horizontal board scrolling, the stage menu, and that Discovery's source panel and Settings' bulk preview fit without horizontal page scrolling.
4. Optional reset: export JSON, follow README "Reset to an empty workspace", then import the backup and compare history and events.
