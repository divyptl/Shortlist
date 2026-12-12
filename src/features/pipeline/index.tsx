"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Columns3, Layers3, List, Plus, SlidersHorizontal } from "lucide-react";
import { api } from "@/client/api";
import { Stage, type ApplicationData } from "../../contracts/types";
import { Button, EmptyState, ErrorState, Field, LoadingState } from "../../ui/primitives";
import { AddDialog } from "./add";
import { Discovery } from "./discovery";
import { FilterControls } from "./filters";
import { Board, PipelineTable } from "./views";
import { emptyFilters, errorMessage, readLocal, SavedFilters, stageIcons, visibleRows, writeLocal, type Filters, type Row, type Saved, type StageName } from "./model";
import "./pipeline.css";

type PipelineProps = { profileId: string; view: "pipeline" | "discovery"; add: boolean };
export function Pipeline(props: PipelineProps) {
  return <PipelineView key={props.profileId + props.view} {...props}/>;
}

function PipelineView({ profileId, view, add }: PipelineProps) {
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
  const addButton = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(new Set<string>());
  const layoutKey = `shortlist.v1.pipeline.layout.${profileId}`;
  const filtersKey = `shortlist.v1.pipeline.filters.${profileId}`;
  function openAdd(stage: StageName = "Saved") {
    focusTarget.current = document.activeElement instanceof HTMLElement ? document.activeElement : addButton.current;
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
  const now = Date.now();
  const visible = visibleRows(rows ?? [], filters, now);
  const filtered = !!(filters.text || filters.company || filters.stage !== "all" || filters.deadline !== "all");
  const changeLayout = (next: "board" | "table") => { setLayout(next); writeLocal(layoutKey, next); };
  return <section className="pl-page">
    <header className="pl-head"><div><h1>{discovery ? "Discovery" : "Pipeline"}</h1>
      {!discovery && rows && <p>{rows.length} {rows.length === 1 ? "application" : "applications"}</p>}</div>
      <Button variant="primary" ref={addButton} onClick={() => openAdd()}><Plus/>Add application</Button></header>
    <div className="pl-toolbar">
      <Field label={discovery ? "Search listings" : "Search applications"} className="pl-search"><input ref={search}
        value={filters.text} placeholder="Role, company or location…" onChange={e => setFilters({ ...filters, text: e.target.value })}/></Field>

      {!discovery && <><FilterControls filters={filters} setFilters={setFilters} saved={saved} store={next => {
        setSaved(next); writeLocal(filtersKey, JSON.stringify(next));
      }}/><div className="pl-switch" role="group" aria-label="Pipeline view">
        <Button size="sm" variant="quiet" aria-pressed={layout === "board"} onClick={() => changeLayout("board")}><Columns3/>Board</Button>
        <Button size="sm" variant="quiet" aria-pressed={layout === "table"} onClick={() => changeLayout("table")}><List/>Table</Button>
      </div></>}
    </div>
    {notice && <p role="status" className="pl-notice">{notice}</p>}
    {error ? <ErrorState title="Couldn’t load applications" description={error} onRetry={refresh}/> :
      discovery ? <Discovery profileId={profileId} tracked={rows ?? []} onSave={refresh} text={filters.text} reset={() => setFilters(emptyFilters)}/> :
      !rows ? (layout === "board" ? <div className="pl-board" aria-label="Loading pipeline">
        {Stage.options.map(stage => { const Icon = stageIcons[stage]; return <section className="pl-lane" key={stage}>
          <header className="pl-lane-head"><Icon/><h2>{stage}</h2></header><LoadingState label={`Loading ${stage} applications`} rows={2}/>
        </section>; })}
      </div> : <LoadingState label="Loading application table" rows={5}/>) :
      !rows.length ? <EmptyState icon={<Layers3/>} title="Add your first application" description="Track a role from your first save through the final decision."
        action={<Button onClick={() => openAdd()}><Plus/>Add application</Button>}/> :
      !visible.length ? <EmptyState icon={<SlidersHorizontal/>} title="No applications match these filters" action={<Button onClick={() => setFilters(emptyFilters)}>Reset filters</Button>}/> :
      layout === "board" ? <Board rows={visible} now={now} shown={filtered && filters.stage !== "all" ? [filters.stage] : Stage.options} move={move} busy={busy} add={openAdd}/> :
      <PipelineTable rows={visible} now={now} move={move} busy={busy}/>}
    {adding && <AddDialog profileId={profileId} initialStage={adding} returnFocus={focusTarget.current ?? addButton.current} close={() => setAdding(null)}
      added={() => { setAdding(null); setNotice("Application added to the pipeline."); refresh(); }}/>}
  </section>;
}
