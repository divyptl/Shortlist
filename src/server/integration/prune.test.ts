import { afterEach, beforeEach, expect, it } from "vitest";
import { openDb } from "../../db/client";
import { NOT_FOUND_DAYS, NOT_FOUND_ERROR } from "../../shared/source-health";
import { createSource, deleteSource, enableSource, getWorkspaceSettings, listSources, setWorkspaceSettings } from "../data/profiles";
import { pruneFailingSources, recentlyRemovedSources } from "./prune";
import { syncSource } from "./sync";

const state = globalThis as typeof globalThis & { shortlistDatabase?: ReturnType<typeof openDb> };
beforeEach(() => { state.shortlistDatabase = openDb(":memory:"); });
afterEach(() => { state.shortlistDatabase?.close(); delete state.shortlistDatabase; });

const DAY = 86_400_000;
const db = () => state.shortlistDatabase!;
const missing = (async () => new Response("not found", { status: 404 })) as unknown as typeof fetch;
const empty = (async () => Response.json({ jobs: [] })) as unknown as typeof fetch;
/** Makes the source due now, whatever its backoff, then syncs it. */
async function sync(id: string, fetcher: typeof fetch) {
  db().prepare("UPDATE sources SET next_poll_at='2000-01-01T00:00:00.000Z', backoff_until=NULL WHERE id=?").run(id);
  return (await syncSource(id, fetcher)).status;
}
const row = (id: string) => db().prepare("SELECT consecutive_failures AS failures, failing_since AS since, last_error AS error FROM sources WHERE id=?")
  .get(id) as { failures: number; since: string | null; error: string | null };
/** Moves the start of the current failure run back by `days`, as if the board had been failing that long. */
const age = (id: string, days: number) => db().prepare("UPDATE sources SET failing_since=? WHERE id=?").run(new Date(Date.now() - days * DAY).toISOString(), id);

it("records when failures start, keeps that time while they continue and clears it on success", async () => {
  const board = createSource({ provider: "greenhouse", slug: "gone" });
  expect(row(board.id).since).toBeNull();
  await sync(board.id, missing);
  const first = row(board.id);
  expect(first).toMatchObject({ failures: 1, error: NOT_FOUND_ERROR });
  expect(first.since).not.toBeNull();
  await sync(board.id, missing);
  expect(row(board.id)).toMatchObject({ failures: 2, since: first.since });
  await sync(board.id, empty);
  expect(row(board.id)).toMatchObject({ failures: 0, since: null, error: null });
  expect(listSources().find(s => s.id === board.id)?.failingSince).toBeNull();
});

it("removes a missing board after the not-found period with enough failures, records why, and keeps healthy ones", async () => {
  const gone = createSource({ provider: "greenhouse", slug: "gone" });
  const fine = createSource({ provider: "greenhouse", slug: "fine" });
  for (let i = 0; i < 3; i++) await sync(gone.id, missing);
  await sync(fine.id, empty);
  age(gone.id, NOT_FOUND_DAYS - 0.5);
  expect(pruneFailingSources()).toEqual([]);
  age(gone.id, NOT_FOUND_DAYS + 0.1);
  expect(pruneFailingSources()).toEqual([{ provider: "greenhouse", slug: "gone" }]);
  expect(listSources().map(s => s.id)).toEqual([fine.id]);
  expect(recentlyRemovedSources()).toEqual([{ config: { provider: "greenhouse", slug: "gone" }, removedAt: expect.any(String),
    reason: `The board wasn’t found for ${NOT_FOUND_DAYS} days.` }]);
});

it("does nothing when turned off, and never removes paused sources or feeds", async () => {
  const gone = createSource({ provider: "lever", slug: "gone", region: "global" });
  const feed = createSource({ provider: "remotive" });
  for (let i = 0; i < 3; i++) { await sync(gone.id, missing); await sync(feed.id, missing); }
  age(gone.id, 60); age(feed.id, 60);
  setWorkspaceSettings({ pruneFailing: false });
  expect(getWorkspaceSettings().pruneFailing).toBe(false);
  expect(pruneFailingSources()).toEqual([]);
  setWorkspaceSettings({ pruneFailing: true });
  enableSource(gone.id, false);
  expect(pruneFailingSources()).toEqual([]);
  enableSource(gone.id, true);
  expect(pruneFailingSources()).toEqual([{ provider: "lever", slug: "gone", region: "global" }]);
  expect(listSources().map(s => s.id)).toEqual([feed.id]);
});

it("lists only automatic removals, and adding a board back clears its entry", async () => {
  const manual = createSource({ provider: "ashby", slug: "manual" });
  deleteSource(manual.id);
  const gone = createSource({ provider: "ashby", slug: "gone" });
  for (let i = 0; i < 3; i++) await sync(gone.id, missing);
  age(gone.id, NOT_FOUND_DAYS + 1);
  pruneFailingSources();
  expect(recentlyRemovedSources().map(entry => entry.config)).toEqual([{ provider: "ashby", slug: "gone" }]);
  createSource({ provider: "ashby", slug: "gone" });
  expect(recentlyRemovedSources()).toEqual([]);
});

it("forgets automatic removals older than the 30-day window", async () => {
  const gone = createSource({ provider: "workable", slug: "gone" });
  for (let i = 0; i < 3; i++) await sync(gone.id, missing);
  age(gone.id, NOT_FOUND_DAYS + 1);
  pruneFailingSources();
  expect(recentlyRemovedSources(new Date(Date.now() + 29 * DAY))).toHaveLength(1);
  expect(recentlyRemovedSources(new Date(Date.now() + 31 * DAY))).toEqual([]);
});
