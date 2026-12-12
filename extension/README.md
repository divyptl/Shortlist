# Save to Shortlist (Chrome extension)

Saves the job page you are looking at to your own Shortlist with one click. It reads only the open tab's title, address and any schema.org `JobPosting` data, and sends them to the Shortlist address you set. It has no background worker, does not read other tabs and does not crawl.

Requires Chrome 116 or later (or another Chromium browser such as Edge or Brave).

## 1. Install

1. Start Shortlist and sign in.
2. In Chrome, open `chrome://extensions`.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and choose this `extension` folder.
5. Optional: click the puzzle icon in the toolbar and pin **Save to Shortlist**.

To update after pulling new code, click the reload arrow on the extension's card in `chrome://extensions`.

## 2. Create a capture token

1. In Shortlist, open **Settings → Save from any page**.
2. Click **Create token**, then **Copy token**. The token is shown only once; Shortlist stores only its hash.

Clicking **Replace token** later disconnects any extension using the old one. **Revoke** disconnects all of them.

## 3. Set the options

1. Right-click the extension icon and choose **Options** (or click **Open options** in the popup).
2. **Shortlist address:** the address you open Shortlist at, such as `http://127.0.0.1:3000` or `https://shortlist.example.com`.
3. **Capture token:** paste the token you copied.
4. Click **Save settings**. Chrome asks once for permission to reach that one address; allow it. The extension has no access to any other site.

If Shortlist runs on another computer, use an `https` address. Over plain `http` the token travels unencrypted.

## 4. Save a page

Open a job posting, click the extension, then **Save this page**. It is added to your active profile at **Saved**, with a "Found on" label when the site is a known platform (for example Internshala, Unstop, Naukri, LinkedIn or Indeed India). Saving the same job again reports that it is already in your pipeline.

## Troubleshooting

| Message | What to do |
| --- | --- |
| Add your Shortlist address and capture token first. | Complete step 3. |
| Capture token is missing or revoked. | Create a new token in Settings and paste it into the options again. |
| Could not reach Shortlist. | Check that Shortlist is running and the address in options matches the one in your browser, including `http`/`https` and the port. Re-save options if you declined Chrome's permission prompt. |
| Create a profile in Shortlist before saving pages. | Finish onboarding in Shortlist first. |
| Too many capture requests. | Wait a minute; Shortlist limits saves and failed token checks per minute. |
| Only web pages can be saved. | Chrome pages, the Web Store and local files cannot be read by extensions. |

## Remove

Revoke the token in Shortlist Settings, then click **Remove** on the extension's card in `chrome://extensions`.
