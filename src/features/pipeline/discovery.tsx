"use client";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { Bookmark, Check, ChevronDown, ExternalLink, Search, SlidersHorizontal, X } from "lucide-react";
import { api, apiPage } from "@/client/api";
import type { ApplicationData } from "../../contracts/types";
import { Button, EmptyState, ErrorState, LoadingState } from "../../ui/primitives";
import { errorMessage, readLocal, writeLocal, type MatchRow, type Row } from "./model";
import { DiscoverySources } from "./sync";
import { activeFilterCount, emptyJobFilters, filterQuery, isNewListing, JobFilters, matchLabel, newSinceLabel, plainReason, postedLabel, skillsLabel, skillsUnset, startVisit,
  type JobFilterValues } from "./job-filters";

export type DiscoveryOptions = { setup: boolean; adzunaConfigured: boolean; season: string | null };

const typeOptions = [["", "Any type"], ["internship", "Internship"], ["full-time", "Full-time"], ["co-op", "Co-op"],
  ["part-time", "Part-time"], ["research", "Research"], ["freelance", "Freelance"]] as const;
const postedOptions = [["", "Any time"], ["1", "Last 24 hours"], ["7", "Last 7 days"], ["30", "Last 30 days"]] as const;
const matchOptions = [["", "Any match"], ["70", "Good match (70+)"], ["85", "Great match (85+)"]] as const;
const placeOptions = [["", "Remote or on-site"], ["remote", "Remote only"], ["onsite", "On-site only"]] as const;
type CountryCount = { code: string; name: string; count: number };
const skillOptions = [["", "Any skills"], ["most", "Most of my skills"], ["all", "All of my skills"]] as const;

export function Discovery({ profileId, tracked, onSave, options }: {
  profileId: string; tracked: Row[]; onSave: () => void; options: DiscoveryOptions;
}) {
  const storageKey = `shortlist.v1.discovery.filters.${profileId}`;
  const [filters, setFilters] = useState<JobFilterValues>(emptyJobFilters);
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<MatchRow[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [saving, setSaving] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const loadingPage = useRef(false);
  const search = useRef<HTMLInputElement>(null);
  const [countries, setCountries] = useState<CountryCount[]>([]);
  const [baseline, setBaseline] = useState<string | null>(null);
  const [onlyNew, setOnlyNew] = useState(false);
  const [newTotal, setNewTotal] = useState(0);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const panelId = useId();
  const visitKey = `shortlist.v1.jobs.lastVisit.${profileId}`;
  useEffect(() => {
    api<CountryCount[]>(`/api/listings?profileId=${encodeURIComponent(profileId)}&facet=countries`).then(setCountries).catch(() => setCountries([]));
  }, [profileId, reload]);

  useEffect(() => {
    try {
      const stored = JobFilters.safeParse(JSON.parse(readLocal(storageKey) ?? "null"));
      if (stored.success) { setFilters(stored.data); setQuery(stored.data.q); }
      else if (options.season) setFilters(previous => ({ ...previous, season: "profile" }));
    } catch { /* Start from the defaults. */ }
    const focus = () => search.current?.focus();
    window.addEventListener("shortlist:filter", focus);
    return () => window.removeEventListener("shortlist:filter", focus);
  }, [storageKey, options.season]);

  // The visit record is written on load and again whenever the page is hidden or left, refreshing only lastActive.
  // startVisit decides from that whether a reload continues this visit (same markers) or starts a new one.
  useEffect(() => {
    let stored: unknown = null;
    try { stored = JSON.parse(readLocal(visitKey) ?? "null"); } catch { /* Treated as a first visit. */ }
    const visit = startVisit(stored, new Date());
    setBaseline(visit.baseline);
    const remember = () => writeLocal(visitKey, JSON.stringify({ ...visit, lastActive: new Date().toISOString() }));
    const hidden = () => { if (document.visibilityState === "hidden") remember(); };
    remember();
    window.addEventListener("pagehide", remember);
    document.addEventListener("visibilitychange", hidden);
    return () => { remember(); window.removeEventListener("pagehide", remember); document.removeEventListener("visibilitychange", hidden); };
  }, [visitKey]);

  // Typing waits briefly before searching so each keystroke doesn't reload the list.
  useEffect(() => {
    const timer = setTimeout(() => setFilters(previous => previous.q === query ? previous : { ...previous, q: query }), 300);
    return () => clearTimeout(timer);
  }, [query]);

  const update = (patch: Partial<JobFilterValues>) => setFilters(previous => {
    const next = { ...previous, ...patch };
    writeLocal(storageKey, JSON.stringify(next));
    return next;
  });
  const clear = () => { setQuery(""); setOnlyNew(false); setFilters(emptyJobFilters); writeLocal(storageKey, JSON.stringify(emptyJobFilters)); };

  const load = useCallback(async (after: string | null, signal?: AbortSignal) => {
    setLoading(true); loadingPage.current = true; setError("");
    try {
      const params = filterQuery(filters, profileId, options.season !== null, onlyNew ? baseline : null);
      if (after) params.set("cursor", after);
      const result = await apiPage<MatchRow[]>("/api/listings?" + params, { signal });
      if (!signal?.aborted) {
        setItems(previous => after ? [...previous, ...result.data] : result.data);
        setCursor(result.nextCursor);
        setTotal(result.total ?? null);
      }
    } catch (e) { if (!signal?.aborted) setError(errorMessage(e)); }
    finally { if (!signal?.aborted) { setLoading(false); loadingPage.current = false; } }
  }, [profileId, filters, options.season, onlyNew, baseline]);
  useEffect(() => { const controller = new AbortController(); void load(null, controller.signal); return () => controller.abort(); }, [load, reload]);
  // Counted by the server under the current filters, since new listings that score low are rarely on the first page.
  useEffect(() => {
    if (!baseline) { setNewTotal(0); return; }
    const controller = new AbortController();
    const params = filterQuery(filters, profileId, options.season !== null, baseline); params.set("limit", "1");
    apiPage<MatchRow[]>("/api/listings?" + params, { signal: controller.signal })
      .then(result => setNewTotal(result.total ?? 0)).catch(() => { if (!controller.signal.aborted) setNewTotal(0); });
    return () => controller.abort();
  }, [profileId, filters, options.season, baseline, reload]);

  const added = new Map(tracked.map(row => [row.listing.id, row.application.id]));
  async function save(row: MatchRow) {
    setSaving(row.listing.id); setNotice("");
    try {
      await api<ApplicationData>("/api/applications", { method: "POST", body: JSON.stringify({ profileId, listing: row.listing.id, stage: "Saved" }) });
      setNotice(`Saved “${row.listing.title}” to your applications.`); onSave();
    } catch (e) { setNotice(errorMessage(e)); onSave(); } finally { setSaving(null); }
  }
  const reloadListings = useCallback(() => setReload(i => i + 1), []);
  const shown = onlyNew ? items.filter(row => isNewListing(row.listing.firstSeenAt, baseline)) : items;
  const filtered = activeFilterCount(filters) > 0 || onlyNew;
  // The season filter is on by default, so it alone doesn't count as the user narrowing the list.
  const narrowed = activeFilterCount({ ...filters, season: "" }) > 0 || onlyNew;
  const nothingYet = !loading && !error && !shown.length && !filtered;
  const setupView = !loading && !error && !shown.length && !narrowed;
  const panelActive = activeFilterCount({ ...filters, q: "" });

  const select = (label: string, value: string, choices: ReadonlyArray<readonly [string, string]>, onChange: (value: string) => void) =>
    <label className="jb-filter"><span>{label}</span>
      <span className="jb-select"><select aria-label={label} value={value} onChange={event => onChange(event.currentTarget.value)}>
        {choices.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select><ChevronDown aria-hidden="true"/></span></label>;

  return <div className="jb-page">
    <div className="jb-intro">
      <p className="jb-count" role="status" aria-live="polite">
        {total === null ? "Loading jobs…" : <><strong>{total.toLocaleString()}</strong> open {total === 1 ? "job" : "jobs"}{filtered ? " match your filters" : ""}</>}
      </p>
      {options.season ? <p className="jb-season">Looking for <strong>{options.season}</strong> · <Link href="/profile">Change</Link></p>
        : <p className="jb-season"><Link href="/profile">Set a target season</Link> to find roles like Summer 2027 internships.</p>}
      {(newTotal > 0 || onlyNew) && <p className="jb-new-summary"><span className="jb-new" aria-hidden="true">New</span><span>{newSinceLabel(newTotal)}</span>
        <label className="jb-check"><input type="checkbox" checked={onlyNew} onChange={event => setOnlyNew(event.currentTarget.checked)}/>Show only new</label></p>}
    </div>

    <form className="jb-filters" role="search" aria-label="Filter jobs" onSubmit={event => event.preventDefault()}>
      <label className="jb-filter jb-search"><span>Search</span>
        <span className="jb-search-box"><Search aria-hidden="true"/><input ref={search} value={query} placeholder="Role, company or city"
          onChange={event => setQuery(event.target.value)}/>{query && <button type="button" aria-label="Clear search" onClick={() => setQuery("")}><X/></button>}</span></label>
      {/* Only shown on narrow screens; on wide ones the panel is display: contents so the filters sit inline as before. */}
      <button type="button" className="jb-filters-toggle" aria-expanded={filtersOpen} aria-controls={panelId} onClick={() => setFiltersOpen(open => !open)}>
        <SlidersHorizontal aria-hidden="true"/>Filters{panelActive > 0 && ` (${panelActive} active)`}<ChevronDown aria-hidden="true"/></button>
      <div className="jb-filter-panel" id={panelId} data-open={filtersOpen || undefined}>
        {select("Type", filters.type, typeOptions, type => update({ type: type as JobFilterValues["type"] }))}
        {options.season && select("Season", filters.season, [["profile", options.season], ["", "Any season"]], season => update({ season: season as JobFilterValues["season"] }))}
        {select("Country", filters.country, [["", "Any country"], ...countries.map(c => [c.code, `${c.name} (${c.count})`] as const),
          ...(filters.country && !countries.some(c => c.code === filters.country) ? [[filters.country, filters.country] as const] : [])],
          country => update({ country }))}
        {select("Remote", filters.remote, placeOptions, remote => update({ remote: remote as JobFilterValues["remote"] }))}
        {select("Posted", filters.posted, postedOptions, posted => update({ posted: posted as JobFilterValues["posted"] }))}
        {select("Match", filters.minScore, matchOptions, minScore => update({ minScore: minScore as JobFilterValues["minScore"] }))}
        {select("Skills", filters.skills, skillOptions, skills => update({ skills: skills as JobFilterValues["skills"] }))}
        <label className="jb-check"><input type="checkbox" checked={filters.hideTracked} onChange={event => update({ hideTracked: event.currentTarget.checked })}/>Hide saved</label>
        {(filtered || query) && <Button type="button" size="sm" variant="quiet" onClick={clear}>Clear filters</Button>}
      </div>
    </form>

    <DiscoverySources profileId={profileId} setup={options.setup} adzunaConfigured={options.adzunaConfigured} empty={setupView} onSynced={reloadListings}/>
    {notice && <p className="pl-notice" role="status">{notice}</p>}

    {loading && !shown.length ? <LoadingState label="Loading jobs"/> :
      error && !shown.length ? <ErrorState title="Couldn’t load jobs" description={error} onRetry={reloadListings}/> :
      nothingYet ? null :
      !shown.length ? (narrowed || !options.season ? <EmptyState icon={<Search/>} title="No jobs match these filters" description="Try a broader type, season or match level."
        action={<Button onClick={clear}>Clear filters</Button>}/> :
        <EmptyState icon={<Search/>} title={`No ${options.season} jobs yet`} description="Shortlist keeps checking your sources and emails you when one is posted."
          action={<Button onClick={() => update({ season: "" })}>Show every season</Button>}/>) :
      <ul className="jb-list" aria-label="Jobs">{shown.map(row => <JobRow key={row.listing.id} row={row} application={added.get(row.listing.id)}
        isNew={isNewListing(row.listing.firstSeenAt, baseline)} saving={saving} save={() => void save(row)}/>)}</ul>}
    {error && shown.length > 0 && <p role="alert" className="pl-error">{error}</p>}
    {cursor && <div className="jb-more"><Button variant="secondary" disabled={loading} onClick={() => { if (!loadingPage.current) void load(cursor); }}>{loading ? "Loading…" : "Show more jobs"}</Button></div>}
  </div>;
}

function JobRow({ row, application, isNew, saving, save }: { row: MatchRow; application?: string; isNew: boolean; saving: string | null; save: () => void }) {
  const { listing, match, origins } = row;
  const sources = [...new Set(origins.map(origin => origin.provider))];
  const why = match.reasons.map(plainReason).filter((reason): reason is string => !!reason);
  const level = match.score >= 85 ? "great" : match.score >= 70 ? "good" : "low";
  return <li className="jb-row">
    <div className="jb-main">
      <h2>{listing.url ? <a href={listing.url} target="_blank" rel="noreferrer">{listing.title}<ExternalLink aria-label="(opens in a new tab)"/></a> : listing.title}
        {isNew && <span className="jb-new"><span className="ui-sr-only">, </span>New<span className="ui-sr-only"> since your last visit</span></span>}</h2>
      <p className="jb-meta"><strong className="jb-company" title={listing.company}>{listing.company}</strong>{listing.location && <> · {listing.location}</>}{listing.remote && <> · Remote</>}
        {" · "}{postedLabel(listing.postedAt ?? listing.firstSeenAt)}</p>
      <details className="jb-why"><summary>Why this match</summary>
        <ul>{why.map(reason => <li key={reason}>{reason}</li>)}</ul>
        {match.fit.missing.length > 0 && <p>{skillsUnset(match.reasons) ? "Skills this job lists" : "Skills you may be missing"}: {match.fit.missing.slice(0, 8).join(", ")}{match.fit.missing.length > 8 ? "…" : ""}</p>}
        {sources.length > 0 && <p>Found on {sources.join(", ")}</p>}
      </details>
    </div>
    <div className="jb-side">
      <span className="jb-score" data-level={level}>{matchLabel(match.score)}</span>
      {match.fit.total > 0 && <span className="jb-skills">{skillsLabel(match)}</span>}
      {application ? <Link className="jb-saved" href={`/applications/${application}`}><Check aria-hidden="true"/>Saved</Link> :
        <Button size="sm" variant="secondary" disabled={!!saving} onClick={save}><Bookmark aria-hidden="true"/>{saving === listing.id ? "Saving…" : "Save"}</Button>}
    </div>
  </li>;
}
