import { getDb } from "../../db/client";
import { mailReadinessLine, startScheduler } from "../../notifications";
import { rescoreMatches } from "../data/matching";
import { autoMaintainSources } from "./discovery";
import { pruneFailingSources } from "./prune";
import { syncDueSources } from "./sync";

const state = globalThis as typeof globalThis & { shortlistWorkerStop?: () => void };

/** Source upkeep runs inside the scheduler's leased tick, before syncing; a failure there never stops syncing. */
async function tick() {
  // Retries a rescore that failed at startup; once done this is one small read.
  try { rescoreMatches(); }
  catch { console.error("Shortlist could not rescore saved matches."); }
  try { autoMaintainSources(); }
  catch { console.error("Shortlist could not update recommended sources."); }
  // Before syncing, so a board due for removal is not tried once more.
  try {
    const removed = pruneFailingSources();
    if (removed.length) console.info(`Shortlist removed ${removed.length} job ${removed.length === 1 ? "board" : "boards"} that kept failing to sync.`);
  } catch { console.error("Shortlist could not remove failing job boards."); }
  await syncDueSources();
}

export function startServices() {
  if (!state.shortlistWorkerStop) {
    console.info(mailReadinessLine());
    // Before the scheduler's first tick, so emails waiting to be sent are judged by the current scoring rules.
    try { if (rescoreMatches()) console.info("Shortlist rescored saved matches with the updated scoring rules."); }
    catch { console.error("Shortlist could not rescore saved matches; it will try again shortly."); }
  }
  state.shortlistWorkerStop ??= startScheduler(getDb(), tick);
}
