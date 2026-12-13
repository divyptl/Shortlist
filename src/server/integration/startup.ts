import { getDb } from "../../db/client";
import { mailReadinessLine, startScheduler } from "../../notifications";
import { autoMaintainSources } from "./discovery";
import { syncDueSources } from "./sync";

const state = globalThis as typeof globalThis & { shortlistWorkerStop?: () => void };

/** Source upkeep runs inside the scheduler's leased tick, before syncing; a failure there never stops syncing. */
async function tick() {
  try { autoMaintainSources(); }
  catch { console.error("Shortlist could not update recommended sources."); }
  await syncDueSources();
}

export function startServices() {
  if (!state.shortlistWorkerStop) console.info(mailReadinessLine());
  state.shortlistWorkerStop ??= startScheduler(getDb(), tick);
}
