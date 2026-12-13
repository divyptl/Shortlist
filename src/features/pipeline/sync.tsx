"use client";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { LoaderCircle, Plus, RefreshCw, Trash2 } from "lucide-react";
import { api, ApiFailure } from "@/client/api";
import { Button } from "../../ui/primitives";
import { errorMessage } from "./model";
import { firstSyncTargets, sourceName, sourcePhase, type Source } from "./sources";

type Run = { total: number; done: number; current: string };
const ago = (value: string, now: number) => {
  const minutes = Math.max(0, Math.round((now - Date.parse(value)) / 60_000));
  return minutes < 1 ? "just now" : minutes < 60 ? `${minutes} min ago` : minutes < 1440 ? `${Math.round(minutes / 60)} h ago` : `${Math.round(minutes / 1440)} d ago`;
};
const when = (value: string) => new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));

function phaseText(source: Source, now: number) {
  const phase = sourcePhase(source, now);
  if (phase === "syncing") return "Checking…";
  if (phase === "synced") return "Checked " + when(source.lastSuccessAt!);
  if (phase === "failed") return `${source.lastError}${source.backoffUntil ? " Next retry " + when(source.backoffUntil) + "." : ""}`;
  return "Waiting for first check";
}

/**
 * Lists enabled sources with their sync state and runs syncs one at a time with visible progress.
 * With `setup`, it runs the first sync for sources that have never been attempted.
 */
export function DiscoverySources({ profileId, setup, adzunaConfigured, empty, onSynced }: {
  profileId: string; setup: boolean; adzunaConfigured: boolean; empty: boolean; onSynced: () => void;
}) {
  const [sources, setSources] = useState<Source[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [run, setRun] = useState<Run | null>(null);
  const [results, setResults] = useState<Record<string, string>>({});
  const [summary, setSummary] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const started = useRef(false);
  const titleId = useId();

  const load = useCallback(async () => {
    try {
      const list = await api<Source[]>("/api/sources");
      setSources(list); setLoadError(""); setNow(Date.now());
      return list;
    } catch (error) { setLoadError(errorMessage(error)); return null; }
  }, []);

  const syncAll = useCallback(async (targets: Source[]) => {
    if (!targets.length) return;
    setResults({}); setSummary("");
    let failed = 0;
    for (const [index, source] of targets.entries()) {
      setRun({ total: targets.length, done: index, current: sourceName(source) });
      let result: string;
      try {
        const { processed } = await api<{ processed: number }>(`/api/sources/${source.id}/sync`, { method: "POST" });
        result = `Found ${processed} ${processed === 1 ? "job" : "jobs"}.`;
      } catch (error) {
        failed++;
        result = error instanceof ApiFailure && error.status === 429 ? "Cooling down. The scheduler syncs it again automatically." : errorMessage(error);
      }
      setResults(previous => ({ ...previous, [source.id]: result }));
    }
    setRun(null);
    setSummary(failed ? `Done. ${failed} of ${targets.length} ${targets.length === 1 ? "source" : "sources"} couldn’t be checked; you can remove them below or in Settings.` : "Done. All sources checked.");
    await load();
    onSynced();
  }, [load, onSynced]);

  useEffect(() => {
    void (async () => {
      const list = await load();
      if (!setup || !list || started.current) return;
      started.current = true;
      window.history.replaceState(null, "", "/discovery");
      await syncAll(firstSyncTargets(list, Date.now()));
    })();
  }, [load, setup, syncAll]);

  // Background syncs started by the scheduler stay visible until they finish.
  const backgroundSync = !run && !!sources?.some(source => source.enabled && sourcePhase(source, now) === "syncing");
  useEffect(() => {
    if (!backgroundSync) return;
    const timer = setInterval(() => { void load().then(list => { if (list && !list.some(s => s.enabled && sourcePhase(s, Date.now()) === "syncing")) onSynced(); }); }, 5000);
    return () => clearInterval(timer);
  }, [backgroundSync, load, onSynced]);

  const enabled = sources?.filter(source => source.enabled) ?? [];
  const failing = enabled.filter(source => sourcePhase(source, now) === "failed");
  const syncNow = () => void syncAll(enabled.filter(source => sourcePhase(source, now) !== "failed" || !source.backoffUntil || Date.parse(source.backoffUntil) <= now));
  const status = run ? `Checking ${run.current}, ${run.done + 1} of ${run.total}.` : summary;

  async function remove(source: Source) {
    if (!window.confirm(`Remove ${sourceName(source)}? Jobs only this source found are removed too. Saved applications stay.`)) return;
    try { await api<unknown>(`/api/sources/${source.id}`, { method: "DELETE" }); await load(); onSynced(); }
    catch (error) { setLoadError(errorMessage(error)); }
  }
  async function addRecommended() {
    try {
      const before = new Set((sources ?? []).map(source => source.id));
      await api<unknown>("/api/sources/defaults", { method: "POST", body: JSON.stringify({ profileId }) });
      const list = await load();
      if (list) await syncAll(list.filter(source => !before.has(source.id) && source.enabled));
    } catch (error) { setLoadError(errorMessage(error)); }
  }

  if (!empty && !run) {
    const latest = enabled.map(s => s.lastSuccessAt).filter((v): v is string => !!v).sort().at(-1);
    return <div className="pl-sources-bar">
      <span>Searching {enabled.length} job {enabled.length === 1 ? "source" : "sources"}{latest ? " · updated " + ago(latest, now) : ""}{backgroundSync ? " · checking for new jobs…" : ""}</span>
      {failing.length > 0 && <Link className="pl-sources-warn" href="/settings#source-settings-title">{failing.length} not working · Review</Link>}
      <span className="pl-sources-bar-actions">
        <Button size="sm" variant="quiet" onClick={() => void addRecommended()}><Plus aria-hidden="true"/>Add recommended</Button>
        <Button size="sm" variant="quiet" disabled={!enabled.length} onClick={syncNow}><RefreshCw aria-hidden="true"/>Check now</Button>
        <Link href="/settings#source-settings-title">Manage</Link>
      </span>
      <span className="ui-sr-only" role="status">{status}</span>
    </div>;
  }

  return <section className="pl-sources" aria-labelledby={titleId} aria-busy={!!run}>
    <h2 id={titleId}>{run ? "Finding jobs" : "No jobs yet"}</h2>
    <p className="pl-sources-status" role="status">
      {run ? <><LoaderCircle className="ui-spinner" aria-hidden="true"/>{status}</> :
        summary || (enabled.length ? "Jobs appear here once a source has been checked. Shortlist checks every hour on its own." : "")}
    </p>
    {run && <progress max={run.total} value={run.done} aria-label="Sync progress"/>}
    {loadError && <p className="pl-error" role="alert">{loadError}</p>}
    {sources && (enabled.length ? <ul className="pl-source-list">
      {enabled.map(source => <li key={source.id}><strong>{sourceName(source)}</strong>
        <span>{run?.current === sourceName(source) ? "Checking…" : results[source.id] ?? phaseText(source, now)}</span>
        {!run && sourcePhase(source, now) === "failed" && <Button size="sm" variant="quiet" aria-label={`Remove ${sourceName(source)}`} onClick={() => void remove(source)}><Trash2 aria-hidden="true"/>Remove</Button>}</li>)}
    </ul> : <p>No job sources yet. Add the recommended company boards to start.</p>)}
    {!adzunaConfigured && !run && <p className="pl-hint">To add Adzuna, set <code>ADZUNA_APP_ID</code> and <code>ADZUNA_APP_KEY</code> in <code>.env</code>, then run <code>docker compose up -d --force-recreate</code> (or restart Shortlist).</p>}
    <div className="pl-sources-actions">
      {!run && <Button variant="primary" onClick={() => void addRecommended()}><Plus aria-hidden="true"/>Add recommended company boards</Button>}
      <Button disabled={!!run || !enabled.length} onClick={syncNow}><RefreshCw aria-hidden="true"/>{run ? "Checking…" : "Check now"}</Button>
      <Link href="/settings#source-settings-title">Manage sources</Link>
    </div>
  </section>;
}
