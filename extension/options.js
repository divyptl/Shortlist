/* global chrome */
"use strict";

const form = document.getElementById("form");
const instance = document.getElementById("instance");
const token = document.getElementById("token");
const status = document.getElementById("status");

chrome.storage.local.get(["instanceUrl", "token"]).then(saved => {
  instance.value = saved.instanceUrl ?? "";
  token.value = saved.token ?? "";
});

form.addEventListener("submit", async event => {
  event.preventDefault();
  let origin;
  try {
    const url = new URL(instance.value.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("protocol");
    origin = url.origin;
  } catch {
    status.textContent = "Enter the full address, such as http://127.0.0.1:3000.";
    return;
  }
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(origin).hostname);
  // Permission is requested for this one origin only; the extension holds no other host access.
  const granted = await chrome.permissions.request({ origins: [origin + "/*"] });
  if (!granted) {
    status.textContent = "Chrome permission was declined, so the extension cannot reach Shortlist.";
    return;
  }
  await chrome.storage.local.set({ instanceUrl: origin, token: token.value.trim() });
  status.textContent = origin.startsWith("http:") && !local
    ? "Saved. This address uses http, so the token travels unencrypted; use https when Shortlist is not on this computer."
    : "Saved. Open a job page and click the extension to save it.";
});
