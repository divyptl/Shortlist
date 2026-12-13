"use client";

import * as React from "react";
import { Check, Eye, Plus, RefreshCw, Trash2 } from "lucide-react";
import { Opportunity, type ProfileData, type RemovedSource, type SourceConfig, type SourceStatus } from "../../contracts/types";
import { FAILING_DAYS, NOT_FOUND_DAYS, removalDue, sourceHealth } from "../../shared/source-health";
import { Button, Field, LabeledSelect } from "../../ui/primitives";
import { api, ApiFailure } from "@/client/api";
import { boardKey, boardProviders, boardUrl, bulkLimit, detectBoard, filterStarters, isBoardConfig, isBoardProvider, parseBulk, profileRegions,
  starterRegions, unsupportedUrl, type BoardConfig, type BoardProvider, type BulkRow, type StarterRegion } from "./boards";

type SourceStatusData = typeof SourceStatus._output;
type RemovedData = typeof RemovedSource._output;
type SourceFilter = "all" | "failing" | "paused" | "removed";
type SourceConfigData = typeof SourceConfig._output;
type Provider = SourceConfigData["provider"];

const providers: Array<{ value: Provider; label: string }> = [
  ...boardProviders.map(({ value, label }) => ({ value, label })),
  { value: "remotive", label: "Remotive" }, { value: "adzuna", label: "Adzuna" }, { value: "arbeitnow", label: "Arbeitnow" },
  { value: "remoteok", label: "Remote OK" }, { value: "usajobs", label: "USAJOBS" }, { value: "email-alerts", label: "Email alerts (experimental)" },
];
const bulkProviders = providers.filter((p): p is { value: BoardProvider; label: string } => isBoardProvider(p.value));
const providerLabel = (provider: Provider) => providers.find(p => p.value === provider)?.label ?? provider;
const restart = "then run docker compose up -d --force-recreate (or restart Shortlist).";
/** How to enable a keyed feed. Keys live only in .env, so the source can only report that they are missing. */
const keySetup: Partial<Record<Provider, string>> = {
  adzuna: `Adzuna needs a key from developer.adzuna.com. Its free evaluation key has small call limits, shown in your Adzuna account; each Adzuna source uses about 6 calls a day. Put ADZUNA_APP_ID and ADZUNA_APP_KEY in .env, ${restart}`,
  usajobs: `USAJOBS needs a free key from developer.usajobs.gov. Put USAJOBS_EMAIL and USAJOBS_API_KEY in .env, ${restart}`,
};
const needsKey = (source: SourceStatusData) => Boolean(keySetup[source.config.provider] && source.lastError && /credential|_API_KEY|_APP_KEY/i.test(source.lastError));
const typeLabels: Record<typeof Opportunity._output, string> = {
  internship: "Internships", "full-time": "Full-time", "part-time": "Part-time", "co-op": "Co-ops", research: "Research", freelance: "Freelance",
};

function sourceLabel(source: Pick<SourceStatusData, "config">): string {
  const config = source.config;
  if (config.provider === "adzuna") return `Adzuna · ${config.country.toUpperCase()} · ${config.query}`;
  if (config.provider === "remotive") return "Remotive remote jobs";
  if (config.provider === "arbeitnow") return "Arbeitnow";
  if (config.provider === "remoteok") return "Remote OK remote jobs";
  if (config.provider === "usajobs") return `USAJOBS · ${config.query}${config.location ? ` · ${config.location}` : ""}`;
  if (config.provider === "email-alerts") return `Email alerts · ${config.mailbox}`;
  if (config.provider === "program") return `Research program · ${config.name} · ${config.institute}`;
  return `${providerLabel(config.provider)} · ${config.slug}${config.provider === "lever" ? ` · ${config.region.toUpperCase()}` : ""}`;
}
const boardConfigs = (sources: SourceStatusData[]) => sources.map(s => s.config).filter(isBoardConfig);
const rowText: Record<BulkRow["status"], string> = { new: "Will add", configured: "Already configured", duplicate: "Repeated line", invalid: "Not recognized" };
const message = (error: unknown) => error instanceof Error ? error.message : "The request could not be completed.";
const formatDate = (value: string) => new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));

export function SourceSettings({ profile, notify }: { profile: ProfileData; notify: (text: string) => void }) {
  const [sources, setSources] = React.useState<SourceStatusData[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState("");
  const [working, setWorking] = React.useState<string | null>(null);
  const [provider, setProvider] = React.useState<Provider>("greenhouse");
  const [pasted, setPasted] = React.useState("");
  const [slug, setSlug] = React.useState("");
  const [region, setRegion] = React.useState<"global" | "eu">("global");
  const [countryOverride, setCountry] = React.useState<string | null>(null);
  const country = countryOverride ?? profile.countries[0]?.toLowerCase() ?? "us";
  const [query, setQuery] = React.useState("");
  const [place, setPlace] = React.useState("");
  const [mailbox, setMailbox] = React.useState("Job alerts");
  const [bulk, setBulk] = React.useState("");
  const [bulkProvider, setBulkProvider] = React.useState<BoardProvider>("greenhouse");
  const [bulkRegion, setBulkRegion] = React.useState<"global" | "eu">("global");
  const [preview, setPreview] = React.useState<BulkRow[] | null>(null);
  const [bulkResults, setBulkResults] = React.useState<Record<number, string>>({});
  const [starterType, setStarterType] = React.useState<string>("profile");
  const [starterRegion, setStarterRegion] = React.useState<string>("profile");
  const [filter, setFilter] = React.useState<SourceFilter>("all");
  const [search, setSearch] = React.useState("");
  const [removed, setRemoved] = React.useState<RemovedData[]>([]);
  const [pruneFailing, setPruneFailing] = React.useState<boolean | null>(null);

  const refresh = React.useCallback(async () => {
    setLoading(true); setError("");
    // The removed list and the setting are extras: if either fails, the sources still show.
    const [list, gone, workspace] = await Promise.allSettled([api<SourceStatusData[]>("/api/sources"),
      api<RemovedData[]>("/api/sources/removed"), api<{ pruneFailing: boolean }>("/api/workspace")]);
    if (list.status === "fulfilled") setSources(list.value); else setError(message(list.reason));
    if (gone.status === "fulfilled") setRemoved(gone.value);
    if (workspace.status === "fulfilled") setPruneFailing(workspace.value.pruneFailing);
    setLoading(false);
  }, []);
  React.useEffect(() => { void refresh(); }, [refresh]);

  const detected = pasted ? detectBoard(pasted) : null;
  const boardField = boardProviders.find(p => p.value === provider);
  function paste(value: string) {
    setPasted(value);
    const board = detectBoard(value);
    if (board) { setProvider(board.provider); setSlug(board.slug); setRegion(board.provider === "lever" ? board.region : "global"); }
  }

  async function addSource(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pasted && !detected) { setError(`${unsupportedUrl} Clear the field to configure a source manually.`); return; }
    const config = buildConfig(provider, slug, region, country, query, place, mailbox);
    if (!config) { setError("Complete the required source details first."); return; }
    setWorking("new"); setError("");
    try {
      await api<SourceStatusData>("/api/sources", { method: "POST", body: JSON.stringify(config) });
      setSlug(""); setPasted(""); setQuery(""); notify(`${sourceLabel({ config })} added. Scheduled sync is on.`);
      await refresh();
    } catch (cause) { setError(message(cause)); }
    finally { setWorking(null); }
  }

  async function toggle(source: SourceStatusData) {
    setWorking(source.id); setError("");
    try {
      await api<SourceStatusData>(`/api/sources/${source.id}`, { method: "PATCH", body: JSON.stringify({ enabled: !source.enabled }) });
      await refresh();
    } catch (cause) { setError(message(cause)); }
    finally { setWorking(null); }
  }

  async function sync(source: SourceStatusData) {
    setWorking(source.id); setError("");
    try {
      const { processed } = await api<{ processed: number }>(`/api/sources/${source.id}/sync`, { method: "POST" });
      notify(`${sourceLabel(source)} synced ${processed} ${processed === 1 ? "listing" : "listings"}.`);
    } catch (cause) { setError(message(cause)); }
    finally { setWorking(null); await refresh(); }
  }

  async function remove(source: SourceStatusData) {
    if (!window.confirm(`Remove ${sourceLabel(source)}? Jobs only this source found are removed too. Saved applications stay.`)) return;
    setWorking(source.id); setError("");
    try { await api<unknown>(`/api/sources/${source.id}`, { method: "DELETE" }); notify(`${sourceLabel(source)} removed.`); await refresh(); }
    catch (cause) { setError(message(cause)); }
    finally { setWorking(null); }
  }

  async function setPrune(value: boolean) {
    setWorking("prune"); setError("");
    try {
      setPruneFailing((await api<{ pruneFailing: boolean }>("/api/workspace", { method: "PATCH", body: JSON.stringify({ pruneFailing: value }) })).pruneFailing);
      notify(value ? "Boards that keep failing will be removed automatically." : "Failing boards will stay until you remove them.");
    } catch (cause) { setError(message(cause)); }
    finally { setWorking(null); }
  }

  async function removeShown(list: SourceStatusData[]) {
    if (!list.length || !window.confirm(`Remove ${list.length} failing ${list.length === 1 ? "source" : "sources"}? Jobs only they found are removed too. Saved applications stay.`)) return;
    setWorking("bulk-remove"); setError("");
    let done = 0;
    for (const source of list) {
      try { await api<unknown>(`/api/sources/${source.id}`, { method: "DELETE" }); done++; }
      catch (cause) { setError(message(cause)); }
    }
    notify(`Removed ${done} of ${list.length} failing ${list.length === 1 ? "source" : "sources"}.`);
    setWorking(null); await refresh();
  }

  async function addBack(entry: RemovedData) {
    setWorking("add-back"); setError("");
    try { await api<SourceStatusData>("/api/sources", { method: "POST", body: JSON.stringify(entry.config) }); notify(`${sourceLabel(entry)} added back.`); await refresh(); }
    catch (cause) { setError(message(cause)); }
    finally { setWorking(null); }
  }

  async function addAll(boards: BoardConfig[]) {
    const fresh = boards.filter(board => !configured.has(boardKey(board)));
    setWorking("starters"); setError("");
    let added = 0;
    for (const board of fresh) {
      try { await api<SourceStatusData>("/api/sources", { method: "POST", body: JSON.stringify(board) }); added++; }
      catch (cause) { if (!(cause instanceof ApiFailure && cause.status === 409)) setError(message(cause)); }
    }
    setWorking(null);
    notify(`Added ${added} company ${added === 1 ? "board" : "boards"}. Shortlist checks them for new jobs every hour.`);
    await refresh();
  }

  function editBulk(value: string) { setBulk(value); setPreview(null); setBulkResults({}); }
  const showPreview = () => { setPreview(parseBulk(bulk, bulkProvider, bulkRegion, boardConfigs(sources))); setBulkResults({}); };
  const toAdd = preview?.filter((row): row is Extract<BulkRow, { config: BoardConfig }> => row.status === "new") ?? [];

  async function addBulk() {
    setWorking("bulk"); setError("");
    let added = 0;
    for (const row of toAdd) {
      let result: string;
      try { await api<SourceStatusData>("/api/sources", { method: "POST", body: JSON.stringify(row.config) }); result = "Added"; added++; }
      catch (cause) { result = cause instanceof ApiFailure && cause.status === 409 ? "Already configured" : message(cause); }
      setBulkResults(previous => ({ ...previous, [row.line]: result }));
    }
    setWorking(null);
    notify(`Added ${added} of ${toAdd.length} ${toAdd.length === 1 ? "board" : "boards"}. Scheduled sync is on.`);
    await refresh();
  }

  const types = starterType === "profile" ? profile.opportunities : starterType === "all" ? [] : [starterType as typeof Opportunity._output];
  const regions = starterRegion === "profile" ? profileRegions(profile.countries, profile.remoteOnly) : starterRegion === "all" ? [] : [starterRegion as StarterRegion];
  const shown = filterStarters(types, regions);
  const configured = new Set(boardConfigs(sources).map(boardKey));
  const listed = new Set(parseBulk(bulk, bulkProvider, bulkRegion).flatMap(row => row.config ? [boardKey(row.config)] : []));
  function addStarters(boards: BoardConfig[]) {
    const lines = boards.filter(board => !configured.has(boardKey(board)) && !listed.has(boardKey(board))).map(boardUrl);
    if (lines.length) editBulk([bulk.trimEnd(), ...lines].filter(Boolean).join("\n"));
  }

  const failing = sources.filter(source => sourceHealth(source) === "failing");
  const paused = sources.filter(source => !source.enabled);
  const needle = search.trim().toLowerCase();
  const visibleSources = (filter === "failing" ? failing : filter === "paused" ? paused : sources)
    .filter(source => !needle || sourceLabel(source).toLowerCase().includes(needle));

  return <section className="settings-section" aria-labelledby="source-settings-title">
    <div className="settings-section-heading"><div><h3 id="source-settings-title">Job sources</h3><p>The company boards and job feeds Shortlist checks for new postings. Shared by all profiles; each is checked automatically.</p></div>
      <Button variant="quiet" size="sm" onClick={() => void refresh()} aria-label="Refresh source status"><RefreshCw aria-hidden="true" /></Button></div>
    {error && <p className="settings-error" role="alert">{error}</p>}
    <div className="settings-panel">
      {loading && !sources.length ? <p className="settings-muted" role="status">Loading configured sources…</p> : sources.length === 0 && !removed.length ? <p className="settings-muted">No sources configured. Add a company board or public feed below.</p> : <>
        <div className="settings-source-toolbar">
          <div className="settings-source-filters" role="group" aria-label="Show sources">
            {([["all", "All", sources.length], ["failing", "Failing", failing.length], ["paused", "Paused", paused.length], ["removed", "Removed", removed.length]] as const).map(([value, label, count]) =>
              <Button key={value} size="sm" variant={filter === value ? "secondary" : "quiet"} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label} <span className="settings-count">{count}</span></Button>)}
          </div>
          {filter !== "removed" && <input type="search" className="settings-source-search" aria-label="Find a source" placeholder="Find a source" value={search} maxLength={120} onChange={event => setSearch(event.target.value)} />}
        </div>
        {pruneFailing !== null && <label className="settings-prune">
          <input type="checkbox" checked={pruneFailing} disabled={working !== null} onChange={event => void setPrune(event.target.checked)} />
          <span><strong>Remove company boards that keep failing</strong> A board that wasn’t found is removed after {NOT_FOUND_DAYS} days, one failing for any other reason after {FAILING_DAYS} days. Feeds, searches, email alerts and paused sources are never removed. Removed boards are listed under Removed for 30 days and are not added back automatically.</span>
        </label>}
        {filter === "failing" && visibleSources.length > 0 && <div className="settings-inline-actions settings-bulk-remove"><Button size="sm" variant="secondary" disabled={working !== null} onClick={() => void removeShown(visibleSources)}><Trash2 aria-hidden="true" /> {working === "bulk-remove" ? "Removing…" : `Remove ${visibleSources.length === 1 ? "this source" : `these ${visibleSources.length}`} now`}</Button></div>}
        {filter === "removed" ? (removed.length === 0 ? <p className="settings-muted">No boards were removed automatically in the last 30 days.</p> :
          <div className="settings-source-scroll" role="region" aria-label="Removed sources" tabIndex={0}><ul className="settings-source-list">
            {removed.map(entry => <li key={entry.removedAt + sourceLabel(entry)} className="settings-source-row">
              <div className="settings-source-copy"><strong>{sourceLabel(entry)}</strong><span>Removed {formatDate(entry.removedAt)}. {entry.reason}</span></div>
              <div className="settings-source-actions"><Button size="sm" variant="secondary" disabled={working !== null} onClick={() => void addBack(entry)}><Plus aria-hidden="true" /> Add back</Button></div>
            </li>)}
          </ul></div>) : visibleSources.length === 0 ? <p className="settings-muted">{search.trim() ? "No source matches that search." : filter === "failing" ? "No source is failing." : filter === "paused" ? "No source is paused." : "No sources configured. Add a company board or public feed below."}</p> : <>
        <p className="settings-muted settings-source-count" aria-live="polite">Showing {visibleSources.length} of {sources.length} {sources.length === 1 ? "source" : "sources"}</p>
        <div className="settings-source-scroll" role="region" aria-label="Configured sources" tabIndex={0}><ul className="settings-source-list">
          {visibleSources.map(source => { const health = sourceHealth(source); const due = pruneFailing ? removalDue(source) : null; return <li key={source.id} className="settings-source-row">
            <div className="settings-source-copy"><strong>{sourceLabel(source)}</strong><span>{source.lastSuccessAt ? `Last checked ${formatDate(source.lastSuccessAt)}` : "Not checked yet"}</span>{source.lastError && <span className="settings-error-text">{needsKey(source) ? `Not set up. ${keySetup[source.config.provider]}` : source.lastError}</span>}
              {health === "failing" && source.failingSince && <span>Failing since {formatDate(source.failingSince)}{due ? (due.getTime() <= Date.now() ? ". Shortlist will remove it if its next sync also fails." : `. Shortlist will remove it on ${formatDate(due.toISOString())} if it is still failing.`) : "."}</span>}</div>
            <div className="settings-source-actions"><span className={`settings-status${health === "failing" ? " is-failing" : source.enabled ? " is-enabled" : ""}`}>{health === "failing" ? "Failing" : source.enabled ? "Enabled" : "Paused"}</span>
              <Button size="sm" variant="quiet" disabled={!source.enabled || working !== null} onClick={() => void sync(source)}><RefreshCw aria-hidden="true" /> {working === source.id ? "Syncing…" : "Sync"}</Button>
              <Button size="sm" variant="secondary" disabled={working !== null} onClick={() => void toggle(source)}>{source.enabled ? "Pause" : "Enable"}</Button>
              <Button size="sm" variant="quiet" disabled={working !== null} aria-label={`Remove ${sourceLabel(source)}`} onClick={() => void remove(source)}><Trash2 aria-hidden="true" /></Button></div>
          </li>; })}
        </ul></div></>}
      </>}

      <form className="settings-add-source" onSubmit={event => void addSource(event)}>
        <h4>Add a source</h4>
        <Field label="Paste a careers URL" hint="Greenhouse, Lever, Ashby, SmartRecruiters, Workable and Recruitee URLs are read on this device. Shortlist does not open the page."><input type="text" inputMode="url" value={pasted} onChange={event => paste(event.target.value)} /></Field>
        {pasted && <p className="settings-provider-note" role="status">{detected ? `Detected ${providerLabel(detected.provider)} board “${detected.slug}”${detected.provider === "lever" && detected.region === "eu" ? " in the EU region" : ""}. Review and add below.` : `${unsupportedUrl} Other sites can be saved as applications instead.`}</p>}
        <LabeledSelect label="Provider" value={provider} onValueChange={value => { setPasted(""); setProvider(value as Provider); }} options={providers} />
        {boardField && <Field label={boardField.field} hint={boardField.hint}><input required maxLength={120} value={slug} onChange={event => setSlug(event.target.value)} /></Field>}
        {provider === "lever" && <LabeledSelect label="Lever region" value={region} onValueChange={value => setRegion(value as "global" | "eu")} options={[{ value: "global", label: "Global" }, { value: "eu", label: "Europe" }]} />}
        {provider === "adzuna" && <><Field label="Country code" hint="Two lowercase letters, such as us or gb."><input required pattern="[a-z]{2}" maxLength={2} value={country} onChange={event => setCountry(event.target.value.toLowerCase())} /></Field><Field label="Search query"><input required maxLength={240} value={query} onChange={event => setQuery(event.target.value)} /></Field>
          <p className="settings-muted settings-provider-note">{keySetup.adzuna} Adzuna gathers listings from many national job sites, including Indian ones.</p></>}
        {provider === "remotive" && <p className="settings-muted settings-provider-note">Remotive is a shared feed. It is limited to one fetch every six hours and its listings are delayed by 24 hours.</p>}
        {provider === "remoteok" && <p className="settings-muted settings-provider-note">Remote OK is a shared remote-jobs feed, fetched at most once every six hours. Each listing links back to Remote OK as its source.</p>}
        {provider === "usajobs" && <><Field label="Search query"><input required maxLength={240} value={query} onChange={event => setQuery(event.target.value)} /></Field>
          <Field label="Location" hint="Optional, such as Denver, Colorado."><input maxLength={240} value={place} onChange={event => setPlace(event.target.value)} /></Field>
          <p className="settings-muted settings-provider-note">{keySetup.usajobs} Listings come from USAJOBS; Shortlist is not endorsed by OPM.</p></>}
        {provider === "email-alerts" && <><Field label="Mailbox label" hint="The folder or Gmail label your job alert emails are filtered into."><input required maxLength={240} value={mailbox} onChange={event => setMailbox(event.target.value)} /></Field>
          <p className="settings-muted settings-provider-note">Experimental and off by default. Set ALERT_IMPORT_ENABLED=true in .env and restart. Shortlist signs in over IMAP with SMTP_USER and SMTP_PASS, reads this label without marking mail as read, and keeps only links to known job sites. It never opens the links.</p></>}
        {provider === "arbeitnow" && <p className="settings-muted settings-provider-note">Arbeitnow’s public job feed is paginated and shared across profiles.</p>}
        <Button type="submit" disabled={working !== null}><Plus aria-hidden="true" /> Add source</Button>
      </form>

      <div className="settings-bulk">
        <h4>Add many boards</h4>
        <Field label="Boards, one per line" hint={`Paste careers URLs, provider:name pairs such as lever:palantir or smartrecruiters:Freshworks, or board names. Up to ${bulkLimit} at a time.`}>
          <textarea rows={6} value={bulk} spellCheck={false} onChange={event => editBulk(event.target.value)} />
        </Field>
        <div className="settings-bulk-options">
          <LabeledSelect label="Provider for board names" value={bulkProvider} onValueChange={value => editBulkOption(() => setBulkProvider(value as BoardProvider))} options={bulkProviders} />
          {bulkProvider === "lever" && <LabeledSelect label="Lever region for board names" value={bulkRegion} onValueChange={value => editBulkOption(() => setBulkRegion(value as "global" | "eu"))} options={[{ value: "global", label: "Global" }, { value: "eu", label: "Europe" }]} />}
        </div>
        <div className="settings-inline-actions">
          <Button variant="secondary" disabled={!bulk.trim() || working !== null} onClick={showPreview}><Eye aria-hidden="true" /> Preview</Button>
          {preview && <Button disabled={!toAdd.length || working !== null} onClick={() => void addBulk()}><Plus aria-hidden="true" /> {working === "bulk" ? "Adding…" : `Add ${toAdd.length} ${toAdd.length === 1 ? "board" : "boards"}`}</Button>}
        </div>
        {preview && <table className="settings-bulk-preview" aria-label="Board preview">
          <thead><tr><th scope="col">Line</th><th scope="col">Board</th><th scope="col">Status</th></tr></thead>
          <tbody>{preview.map(row => <tr key={row.line} data-status={row.status}>
            <td>{row.line}</td>
            <td>{row.config ? sourceLabel({ config: row.config }) : row.input}</td>
            <td>{bulkResults[row.line] ?? (row.status === "invalid" ? row.message : rowText[row.status])}</td>
          </tr>)}</tbody>
        </table>}
      </div>

      <div className="settings-starters">
        <h4>Starter boards</h4>
        <p className="settings-muted">Public company boards checked on 12 December 2026. Add them all at once, or pick boards to add to the list above.</p>
        <div className="settings-bulk-options">
          <LabeledSelect label="Opportunity type" value={starterType} onValueChange={setStarterType}
            options={[{ value: "profile", label: "This profile’s types" }, { value: "all", label: "All types" }, ...Opportunity.options.map(value => ({ value, label: typeLabels[value] }))]} />
          <LabeledSelect label="Region" value={starterRegion} onValueChange={setStarterRegion}
            options={[{ value: "profile", label: "This profile’s countries" }, { value: "all", label: "All regions" }, ...starterRegions]} />
        </div>
        {shown.length ? <>
          <ul className="settings-starter-list" aria-label="Starter boards">
            {shown.map(starter => { const key = boardKey(starter.board), done = configured.has(key), queued = listed.has(key);
              return <li key={key}><Button size="sm" variant="secondary" disabled={done || queued} onClick={() => addStarters([starter.board])}>
                {done || queued ? <Check aria-hidden="true" /> : <Plus aria-hidden="true" />}{starter.name}<span className="settings-muted"> · {providerLabel(starter.board.provider)}{done ? " · Added" : queued ? " · Listed" : ""}</span>
              </Button></li>; })}
          </ul>
          <Button size="sm" variant="primary" disabled={working !== null || shown.every(starter => configured.has(boardKey(starter.board)))}
            onClick={() => void addAll(shown.map(starter => starter.board))}><Plus aria-hidden="true" />{working === "starters" ? "Adding…" : `Add all ${shown.length} shown`}</Button>
        </> : <p className="settings-muted">No starter boards match. Choose All types or All regions.</p>}
      </div>
    </div>
  </section>;

  function editBulkOption(change: () => void) { change(); setPreview(null); setBulkResults({}); }
}

function buildConfig(provider: Provider, slug: string, region: "global" | "eu", country: string, query: string, place: string, mailbox: string): SourceConfigData | null {
  if (provider === "greenhouse" || provider === "ashby" || provider === "smartrecruiters" || provider === "workable" || provider === "recruitee") {
    return slug.trim() ? { provider, slug: slug.trim() } : null;
  }
  if (provider === "lever") return slug.trim() ? { provider, slug: slug.trim(), region } : null;
  if (provider === "adzuna") return /^[a-z]{2}$/.test(country) && query.trim() ? { provider, country, query: query.trim() } : null;
  if (provider === "usajobs") return query.trim() ? { provider, query: query.trim(), location: place.trim() || null } : null;
  if (provider === "email-alerts") return mailbox.trim() ? { provider, mailbox: mailbox.trim() } : null;
  // Research programs are added in their own panel, with a name and an institute.
  if (provider === "program") return null;
  return { provider };
}
