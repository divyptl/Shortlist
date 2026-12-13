// Maintainer check: confirms each starter board still answers on its provider's public job board API
// with at least one open posting. Run with `npm run check:starters`; it needs network access.
import { starters, type BoardConfig } from "../src/features/settings/boards";

const userAgent = "Shortlist starter check (self-hosted job tracker)";

function endpoint(board: BoardConfig) {
  const slug = encodeURIComponent(board.slug);
  if (board.provider === "greenhouse") return `https://boards-api.greenhouse.io/v1/boards/${slug}/jobs`;
  if (board.provider === "lever") return `https://api${board.region === "eu" ? ".eu" : ""}.lever.co/v0/postings/${slug}?mode=json&limit=1`;
  if (board.provider === "ashby") return `https://api.ashbyhq.com/posting-api/job-board/${slug}`;
  if (board.provider === "smartrecruiters") return `https://api.smartrecruiters.com/v1/companies/${slug}/postings?limit=1`;
  if (board.provider === "workable") return `https://apply.workable.com/api/v1/widget/accounts/${slug}`;
  return `https://${slug.toLowerCase()}.recruitee.com/api/offers/`;
}

async function openPostings(board: BoardConfig) {
  const response = await fetch(endpoint(board), { redirect: "error", signal: AbortSignal.timeout(20_000),
    headers: { "User-Agent": userAgent, Accept: "application/json" } });
  if (!response.ok) return "HTTP " + response.status;
  const body = await response.json() as unknown;
  const { jobs, content, offers } = body as { jobs?: unknown; content?: unknown; offers?: unknown };
  const list = Array.isArray(body) ? body : jobs ?? content ?? offers;
  return Array.isArray(list) && list.length > 0 ? null : "no open postings";
}

let failed = 0;
for (const starter of starters) {
  let problem: string | null;
  try { problem = await openPostings(starter.board); }
  catch (error) { problem = error instanceof Error ? error.name : "request failed"; }
  console.log(`${problem ? "FAIL" : "ok  "} ${starter.board.provider}/${starter.board.slug}${problem ? " · " + problem : ""}`);
  if (problem) failed++;
  await new Promise(resolve => setTimeout(resolve, 300));
}
console.log(failed ? `${failed} starter board(s) failed. Remove them from src/features/settings/boards.ts.` : "All starter boards answered with open postings.");
process.exitCode = failed ? 1 : 0;
