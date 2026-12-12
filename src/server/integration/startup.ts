import { getDb } from "../../db/client";
import { mailReadinessLine, startScheduler } from "../../notifications";
import { syncDueSources } from "./sync";

const state = globalThis as typeof globalThis & { shortlistWorkerStop?: () => void };

export function startServices() {
  if (!state.shortlistWorkerStop) console.info(mailReadinessLine());
  state.shortlistWorkerStop ??= startScheduler(getDb(), syncDueSources);
}
