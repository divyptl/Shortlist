"use client";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { LoaderCircle, RefreshCw } from "lucide-react";
import { api, ApiFailure } from "@/client/api";
import { Button } from "../../ui/primitives";
import { errorMessage } from "./model";
import { firstSyncTargets, sourceName, sourcePhase, type Source } from "./sources";

type Run = { total: number; done: number; current: string };
const when = (value: string) => new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));

function phaseText(source: Source, now: number) {
  const phase = sourcePhase(source, now);
  if (phase === "syncing") return "Syncing…";
  if (phase === "synced") return "Last synced " + when(source.lastSuccessAt!);
  if (phase === "failed") return `${source.lastError}${source.backoffUntil ? " Next retry " + when(source.backoffUntil) + "." : ""}`;
  return "Waiting for first sync";
}

/**
 * Lists enabled sources with their sync state and runs syncs one at a time with visible progress.
 * With `setup`, it runs the first sync for sources that have never been attempted.
 */
export function DiscoverySources({ setup, adzunaConfigured, empty, onSynced }: {
  setup: boolean; adzunaConfigured: boolean; empty: boolean; onSynced: () => void;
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

  const syncAll = useCallback(async (targets: Source[], first: boolean) => {
    if (!targets.length) return;
    setResults({}); setSummary("");
    let failed = 0;
    for (const [index, source] of targets.entries()) {
      setRun({ total: targets.length, done: index, current: sourceName(source) });
      let result: string;
      try {
        const { processed } = await api<{ processed: number }>(`/api/sources/${source.id}/sync`, { method: "POST" });
        result = `Synced ${processed} ${processed === 1 ? "listing" : "listings"}.`;
      } catch (error) {
        failed++;
        result = error instanceof ApiFailure && error.status === 429 ? "Cooling down. The scheduler syncs it again automatically." : errorMessage(error);
      }
      setResults(previous => ({ ...previous, [source.id]: result }));
    }
    setRun(null);
    const label = first ? "First sync" : "Sync";
    setSummary(failed ? `${label} finished. ${failed} of ${targets.length} ${targets.length === 1 ? "source" : "sources"} did not sync.` : `${label} finished.`);
    await load();
    onSynced();
  }, [load, onSynced]);

  useEffect(() => {
    void (async () => {
      const list = await load();
      if (!setup || !list || started.current) return;
      started.current = true;
      window.history.replaceState(null, "", "/discovery");
      await syncAll(firstSyncTargets(list, Date.now()), true);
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
  const syncNow = () => void syncAll(enabled, false);
  const status = run ? `Syncing ${run.current}, ${run.done + 1} of ${run.total}.` : summary;

  if (!empty && !run) {
    const latest = enabled.map(s => s.lastSuccessAt).filter((v): v is string => !!v).sort().at(-1);
    return <div className="pl-sources-bar">
      <span>{enabled.length} {enabled.length === 1 ? "source" : "sources"} enabled{latest ? " · Last synced " + when(latest) : ""}{backgroundSync ? " · Syncing…" : ""}</span>
      <Button size="sm" variant="quiet" disabled={!enabled.length} onClick={syncNow}><RefreshCw aria-hidden="true"/>Sync now</Button>
      <span className="ui-sr-only" role="status">{status}</span>
    </div>;
  }

  return <section className="pl-sources" aria-labelledby={titleId} aria-busy={!!run}>
    <h2 id={titleId}>{run ? "Finding listings" : "No listings yet"}</h2>
    <p className="pl-sources-status" role="status">
      {run ? <><LoaderCircle className="ui-spinner" aria-hidden="true"/>{status}</> :
        summary || (enabled.length ? "Listings appear here after a source syncs. Sources also sync on a schedule." : "")}
    </p>
    {run && <progress max={run.total} value={run.done} aria-label="Sync progress"/>}
    {loadError && <p className="pl-error" role="alert">{loadError}</p>}
    {sources && (enabled.length ? <ul className="pl-source-list">
      {enabled.map(source => <li key={source.id}><strong>{sourceName(source)}</strong>
        <span>{run?.current === sourceName(source) ? "Syncing…" : results[source.id] ?? phaseText(source, now)}</span></li>)}
    </ul> : <p>No job sources are enabled. Add a company board or public feed in Job sources.</p>)}
    {!adzunaConfigured && <p className="pl-hint">To add Adzuna, set <code>ADZUNA_APP_ID</code> and <code>ADZUNA_APP_KEY</code> in <code>.env</code> and restart Shortlist.</p>}
    <div className="pl-sources-actions">
      <Button disabled={!!run || !enabled.length} onClick={syncNow}><RefreshCw aria-hidden="true"/>{run ? "Syncing…" : "Sync now"}</Button>
      <Link href="/settings#source-settings-title">Open Job sources</Link>
    </div>
  </section>;
}
