"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Columns3, Layers3, List, Plus, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { api } from "@/client/api";
import { Stage, type ApplicationData } from "../../contracts/types";
import { Button, Dialog, EmptyState, ErrorState, Field, LoadingState } from "../../ui/primitives";
import { AddDialog } from "./add";
import { Discovery, type DiscoveryOptions } from "./discovery";
import { FilterControls } from "./filters";
import { Board, PipelineTable } from "./views";
import { emptyFilters, errorMessage, readLocal, SavedFilters, stageIcons, visibleRows, writeLocal, type Filters, type Row, type Saved, type StageName } from "./model";
import "./pipeline.css";

type PipelineProps = { profileId: string; view: "pipeline" | "discovery"; add: boolean; discovery?: DiscoveryOptions };
export function Pipeline(props: PipelineProps) {
  return <PipelineView key={props.profileId + props.view} {...props}/>;
}

function PipelineView({ profileId, view, add, discovery: discoveryOptions = { setup: false, adzunaConfigured: false, season: null } }: PipelineProps) {
  const discovery = view === "discovery";
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(i => i + 1), []);
  const [layout, setLayout] = useState<"board" | "table">("board");
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const [saved, setSaved] = useState<Saved>([]);
  const [adding, setAdding] = useState<StageName | null>(add ? "Saved" : null);
  const focusTarget = useRef<HTMLElement | null>(null);
  const search = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(new Set<string>());
  const [removing, setRemoving] = useState<Row | null>(null);
  const layoutKey = `shortlist.v1.pipeline.layout.${profileId}`;
  const filtersKey = `shortlist.v1.pipeline.filters.${profileId}`;
  function openAdd(stage: StageName = "Saved") {
    focusTarget.current = document.activeElement instanceof HTMLElement ? document.activeElement : search.current;
    setAdding(stage);
  }
  useEffect(() => {
    if (readLocal(layoutKey) === "table") setLayout("table");
    try { const result = SavedFilters.safeParse(JSON.parse(readLocal(filtersKey) ?? "[]")); if (result.success) setSaved(result.data); } catch { /* Ignore invalid saved filters. */ }
    if (new URLSearchParams(window.location.search).has("filter")) search.current?.focus();
    const start = () => openAdd();
    const focus = () => search.current?.focus();
    window.addEventListener("shortlist:add", start); window.addEventListener("shortlist:filter", focus);
    return () => { window.removeEventListener("shortlist:add", start); window.removeEventListener("shortlist:filter", focus); };
  }, [layoutKey, filtersKey]);
  useEffect(() => {
    const controller = new AbortController();
    api<Row[]>("/api/applications?" + new URLSearchParams({ profileId }), { signal: controller.signal })
      .then(items => { if (!controller.signal.aborted) { setRows(items); setError(""); } })
      .catch(e => { if (!controller.signal.aborted) setError(errorMessage(e)); });
    return () => controller.abort();
  }, [profileId, revision]);
  async function move(row: Row, stage: StageName) {
    if (stage === row.application.stage || busy.has(row.application.id)) return;
    setBusy(prev => new Set([...prev, row.application.id])); setNotice("");
    try {
      const updated = await api<ApplicationData>(`/api/applications/${row.application.id}/stage`, {
        method: "POST", body: JSON.stringify({ expectedVersion: row.application.version, stage }) });
      setRows(prior => prior?.map(r => r.application.id === updated.id ? { ...r, application: updated } : r) ?? null);
      setNotice(`${row.listing.title} moved to ${stage}.`);
    } catch (e) { setNotice(errorMessage(e)); refresh(); }
    finally { setBusy(prev => { const next = new Set(prev); next.delete(row.application.id); return next; }); }
  }
  async function remove(row: Row) {
    if (busy.has(row.application.id)) return;
    setBusy(prev => new Set([...prev, row.application.id])); setNotice("");
    try {
      await api(`/api/applications/${row.application.id}?expectedVersion=${row.application.version}`, { method: "DELETE" });
      setRows(prior => prior?.filter(r => r.application.id !== row.application.id) ?? null);
      setNotice(`${row.listing.title} at ${row.listing.company} removed.`);
    } catch (e) { setNotice(errorMessage(e)); refresh(); }
    finally { setRemoving(null); setBusy(prev => { const next = new Set(prev); next.delete(row.application.id); return next; }); }
  }
  const now = Date.now();
  const visible = visibleRows(rows ?? [], filters, now);
  const filtered = !!(filters.text || filters.company || filters.stage !== "all" || filters.deadline !== "all");
  const changeLayout = (next: "board" | "table") => { setLayout(next); writeLocal(layoutKey, next); };
  if (discovery) return <section className="pl-page">
    <Discovery profileId={profileId} tracked={rows ?? []} onSave={refresh} options={discoveryOptions}/>
  </section>;
  return <section className="pl-page">
    <div className="pl-toolbar">
      <Field label="Search applications" className="pl-search"><input ref={search}
        value={filters.text} placeholder="Role, company or location…" onChange={e => setFilters({ ...filters, text: e.target.value })}/></Field>

      {<><FilterControls filters={filters} setFilters={setFilters} saved={saved} store={next => {
        setSaved(next); writeLocal(filtersKey, JSON.stringify(next));
      }}/><div className="pl-switch" role="group" aria-label="Pipeline view">
        <Button size="sm" variant="quiet" aria-pressed={layout === "board"} onClick={() => changeLayout("board")}><Columns3/>Board</Button>
        <Button size="sm" variant="quiet" aria-pressed={layout === "table"} onClick={() => changeLayout("table")}><List/>Table</Button>
      </div><Link className="pl-stats-link" href="/dashboard">Stats</Link></>}
    </div>
    {notice && <p role="status" className="pl-notice">{notice}</p>}
    {error ? <ErrorState title="Couldn’t load applications" description={error} onRetry={refresh}/> :
      !rows ? (layout === "board" ? <div className="pl-board" aria-label="Loading pipeline">
        {Stage.options.map(stage => { const Icon = stageIcons[stage]; return <section className="pl-lane" key={stage}>
          <header className="pl-lane-head"><Icon/><h2>{stage}</h2></header><LoadingState label={`Loading ${stage} applications`} rows={2}/>
        </section>; })}
      </div> : <LoadingState label="Loading application table" rows={5}/>) :
      !rows.length ? <EmptyState icon={<Layers3/>} title="No applications yet" description="Save a job from Jobs, or add one you found elsewhere."
        action={<div className="pl-empty-actions"><Link className="ui-button ui-button-primary ui-button-md" href="/discovery">Browse jobs</Link><Button variant="secondary" onClick={() => openAdd()}><Plus/>Add manually</Button></div>}/> :
      !visible.length ? <EmptyState icon={<SlidersHorizontal/>} title="No applications match these filters" action={<Button onClick={() => setFilters(emptyFilters)}>Reset filters</Button>}/> :
      layout === "board" ? <Board rows={visible} now={now} shown={filtered && filters.stage !== "all" ? [filters.stage] : Stage.options} move={move} remove={setRemoving} busy={busy} add={openAdd}/> :
      <PipelineTable rows={visible} now={now} move={move} remove={setRemoving} busy={busy}/>}
    <Dialog.Root open={!!removing} onOpenChange={open => { if (!open && !(removing && busy.has(removing.application.id))) setRemoving(null); }}>
      {removing && <Dialog.Portal><Dialog.Overlay/><Dialog.Content className="pl-dialog">
        <Dialog.Title>Remove application?</Dialog.Title>
        <Dialog.Description>Remove {removing.listing.title} at {removing.listing.company}, with its notes, events and timeline? This can’t be undone. The job stays in Jobs, so you can save it again.</Dialog.Description>
        <footer><Button disabled={busy.has(removing.application.id)} onClick={() => setRemoving(null)}>Cancel</Button>
          <Button variant="danger" disabled={busy.has(removing.application.id)} onClick={() => void remove(removing)}>Remove application</Button></footer>
      </Dialog.Content></Dialog.Portal>}
    </Dialog.Root>
    {adding && <AddDialog profileId={profileId} initialStage={adding} returnFocus={focusTarget.current ?? search.current} close={() => setAdding(null)}
      added={() => { setAdding(null); setNotice("Application added to the pipeline."); refresh(); }}/>}
  </section>;
}
