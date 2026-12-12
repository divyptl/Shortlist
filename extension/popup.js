/* global chrome */
"use strict";

const save = document.getElementById("save");
const status = document.getElementById("status");
const options = document.getElementById("options");
options.addEventListener("click", () => chrome.runtime.openOptionsPage());

/** Runs in the page only when the button is clicked. Returns the title, URL and schema.org JobPosting blocks, nothing else. */
function readPage() {
  const postings = [];
  const isPosting = node => [].concat(node && node["@type"] || []).some(type => String(type).replace(/^https?:\/\/schema\.org\//, "") === "JobPosting");
  const visit = (node, depth) => {
    if (!node || typeof node !== "object" || depth > 4 || postings.length >= 5) return;
    if (Array.isArray(node)) { node.forEach(item => visit(item, depth + 1)); return; }
    if (isPosting(node)) { postings.push(node); return; }
    if (node["@graph"]) visit(node["@graph"], depth + 1);
  };
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    try { visit(JSON.parse(script.textContent || ""), 0); } catch { /* Ignore malformed blocks. */ }
  }
  return { url: location.href, title: document.title.slice(0, 1000), jobPosting: postings };
}

async function settings() {
  const saved = await chrome.storage.local.get(["instanceUrl", "token"]);
  return saved.instanceUrl && saved.token ? saved : null;
}

function show(text, needsOptions = false) {
  status.textContent = text;
  options.hidden = !needsOptions;
}

save.addEventListener("click", async () => {
  const config = await settings();
  if (!config) { show("Add your Shortlist address and capture token first.", true); return; }
  save.disabled = true;
  show("Saving…");
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !/^https?:/.test(tab.url ?? "")) { show("Only web pages can be saved."); return; }
    const [result] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: readPage });
    const page = result?.result;
    if (!page) { show("This page could not be read."); return; }
    const response = await fetch(config.instanceUrl + "/api/capture", {
      method: "POST", credentials: "omit", referrerPolicy: "no-referrer",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + config.token },
      body: JSON.stringify(page),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) { show(body.error?.message ?? "Shortlist returned an error (" + response.status + ").", response.status === 401); return; }
    const where = (body.data.foundOn ? " · Found on " + body.data.foundOn : "")
      + (body.data.alsoIn?.length ? " · Heads up: also tracked in " + body.data.alsoIn.join(", ") : "");
    show(body.data.alreadySaved ? "Already in your pipeline: " + body.data.title + where : "Saved: " + body.data.title + where);
  } catch {
    show("Could not reach Shortlist. Check the address in options and that Shortlist is running.", true);
  } finally {
    save.disabled = false;
  }
});
