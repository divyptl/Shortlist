import { getDb } from "../../db/client";
import { startScheduler } from "../../notifications";
import { syncDueSources } from "./sync";

const state = globalThis as typeof globalThis & { shortlistWorkerStop?: () => void };

export function startServices() {
  state.shortlistWorkerStop ??= startScheduler(getDb(), syncDueSources);
}
