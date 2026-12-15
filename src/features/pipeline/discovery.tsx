"use client";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Bookmark, Check, ChevronDown, EyeOff, ExternalLink, Search, Send, SlidersHorizontal, Star, Users, X } from "lucide-react";
import type { z } from "zod";
import { api, apiPage } from "@/client/api";
import type { ApplicationData, ApplyResult, HiddenCompany, ProfileData } from "../../contracts/types";
import { companyKey } from "../../shared/company-key";
import { ResumeCheck } from "../detail/resume-check";
import { Button, EmptyState, ErrorState, LoadingState } from "../../ui/primitives";
import { errorMessage, readLocal, writeLocal, type MatchRow, type Row } from "./model";
import { DiscoverySources } from "./sync";
import { companySiteLink } from "./company-site";
import { activeFilterCount, applyOutcome, emptyJobFilters, filterQuery, isNewListing, isWatched, JobFilters, matchLabel, newSinceLabel, peopleLabel, plainReason, postedLabel,
  profileSkills, skillsLabel, skillsUnset, startVisit, type JobFilterValues } from "./job-filters";

export type DiscoveryOptions = { setup: boolean; adzunaConfigured: boolean; season: string | null };

const typeOptions = [["", "Any type"], ["internship", "Internship"], ["full-time", "Full-time"], ["co-op", "Co-op"],
  ["part-time", "Part-time"], ["research", "Research"], ["freelance", "Freelance"]] as const;
const postedOptions = [["", "Any time"], ["1", "Last 24 hours"], ["7", "Last 7 days"], ["30", "Last 30 days"]] as const;
const matchOptions = [["", "Any match"], ["70", "Good match (70+)"], ["85", "Great match (85+)"]] as const;
const placeOptions = [["", "Remote or on-site"], ["remote", "Remote only"], ["onsite", "On-site only"]] as const;
type CountryCount = { code: string; name: string; count: number };

type Notice = { text: string; undo?: () => Promise<void> };
type Busy = { id: string; action: "save" | "apply" };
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
  const [saving, setSaving] = useState<Busy | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [undoing, setUndoing] = useState(false);
  const [profile, setProfile] = useState<ProfileData | null>(null);
  // Which load the profile came from, so a pending or failed load is never mistaken for a profile without skills.
  const [profileAttempt, setProfileAttempt] = useState(0);
  const profileKey = `${profileId}#${profileAttempt}`;
  const [profileLoaded, setProfileLoaded] = useState<{ key: string; ok: boolean } | null>(null);
  const [watching, setWatching] = useState(false);
  // Bumped after hiding, so the country and new-since counts are fetched again without reloading the list.
  const [counts, setCounts] = useState(0);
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
    const controller = new AbortController();
    api<ProfileData>(`/api/profiles/${encodeURIComponent(profileId)}`, { signal: controller.signal })
      .then(loaded => { setProfile(loaded); setProfileLoaded({ key: profileKey, ok: true }); })
      .catch(() => { if (!controller.signal.aborted) { setProfile(null); setProfileLoaded({ key: profileKey, ok: false }); } });
    return () => controller.abort();
  }, [profileId, profileKey]);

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

  // Watched-only filters loaded rows in the browser, so toggling it must not refetch.
  const serverKey = JSON.stringify({ ...filters, watchedOnly: false });
  const server = useMemo(() => JSON.parse(serverKey) as JobFilterValues, [serverKey]);
  const load = useCallback(async (after: string | null, signal?: AbortSignal) => {
    setLoading(true); loadingPage.current = true; setError("");
    try {
      const params = filterQuery(server, profileId, options.season !== null, onlyNew ? baseline : null);
      if (after) params.set("cursor", after);
      const result = await apiPage<MatchRow[]>("/api/listings?" + params, { signal });
      if (!signal?.aborted) {
        setItems(previous => after ? [...previous, ...result.data] : result.data);
        setCursor(result.nextCursor);
        setTotal(result.total ?? null);
      }
    } catch (e) { if (!signal?.aborted) setError(errorMessage(e)); }
    finally { if (!signal?.aborted) { setLoading(false); loadingPage.current = false; } }
  }, [profileId, server, options.season, onlyNew, baseline]);
  useEffect(() => { const controller = new AbortController(); void load(null, controller.signal); return () => controller.abort(); }, [load, reload]);
  // Counted by the server under the current filters, since new listings that score low are rarely on the first page.
  useEffect(() => {
    if (!baseline) { setNewTotal(0); return; }
    const controller = new AbortController();
    const params = filterQuery(server, profileId, options.season !== null, baseline); params.set("limit", "1");
    apiPage<MatchRow[]>("/api/listings?" + params, { signal: controller.signal })
      .then(result => setNewTotal(result.total ?? 0)).catch(() => { if (!controller.signal.aborted) setNewTotal(0); });
    return () => controller.abort();
  }, [profileId, server, options.season, baseline, reload, counts]);

  // Counted under the other filters, so choosing "India (3)" shows three jobs.
  useEffect(() => {
    const controller = new AbortController();
    const params = filterQuery({ ...server, country: "" }, profileId, options.season !== null, onlyNew ? baseline : null);
    params.set("facet", "countries");
    api<CountryCount[]>("/api/listings?" + params, { signal: controller.signal }).then(setCountries).catch(() => { if (!controller.signal.aborted) setCountries([]); });
    return () => controller.abort();
  }, [profileId, server, options.season, onlyNew, baseline, reload, counts]);

  const added = new Map(tracked.map(row => [row.listing.id, row]));
  const say = (text: string, undo?: () => Promise<void>) => setNotice({ text, undo });
  const reloadListings = useCallback(() => setReload(i => i + 1), []);
  async function save(row: MatchRow) {
    setSaving({ id: row.listing.id, action: "save" }); setNotice(null);
    try {
      await api<ApplicationData>("/api/applications", { method: "POST", body: JSON.stringify({ profileId, listing: row.listing.id, stage: "Saved" }) });
      say(`Saved “${row.listing.title}” to your applications.`); onSave();
    } catch (e) { say(errorMessage(e)); onSave(); } finally { setSaving(null); }
  }
  async function apply(row: MatchRow) {
    const { listing } = row;
    // Opened before any await, while the click still counts as a user gesture, so popup blockers allow it.
    if (listing.url) window.open(listing.url, "_blank", "noopener,noreferrer");
    setSaving({ id: listing.id, action: "apply" }); setNotice(null);
    try {
      const result = await api<z.infer<typeof ApplyResult>>(`/api/listings/${listing.id}/apply`, { method: "POST", body: JSON.stringify({ profileId }) });
      const { application, previousStage } = result;
      const outcome = applyOutcome(result, listing.company);
      say(outcome.message, outcome.undo === "delete" ? async () => {
        await api(`/api/applications/${application.id}?expectedVersion=${application.version}`, { method: "DELETE" });
        say(`Removed “${listing.title}” from your applications.`);
      } : outcome.undo === "move" && previousStage ? async () => {
        // A real revert, not a stage move: the apply leaves no trace in history, reports or the dashboard.
        await api<ApplicationData>(`/api/listings/${listing.id}/apply?${new URLSearchParams({ applicationId: application.id, expectedVersion: String(application.version) })}`, { method: "DELETE" });
        say(`Moved “${listing.title}” back to ${previousStage}.`);
      } : undefined);
    } catch (e) { say(errorMessage(e)); } finally { setSaving(null); onSave(); }
  }
  /** Updates the total and the counts after rows were hidden, keeping the loaded list in place. */
  function recount() {
    setCounts(i => i + 1);
    const params = filterQuery(server, profileId, options.season !== null, onlyNew ? baseline : null); params.set("limit", "1");
    apiPage<MatchRow[]>("/api/listings?" + params).then(result => setTotal(result.total ?? null)).catch(() => { /* The next load corrects it. */ });
  }
  async function hide(row: MatchRow) {
    const { listing } = row;
    setItems(previous => previous.filter(item => item.listing.id !== listing.id)); setNotice(null);
    try {
      await api(`/api/listings/${listing.id}/hide`, { method: "POST", body: JSON.stringify({ profileId }) });
      recount();
      say(`Hid “${listing.title}”. It won’t appear in Jobs or job emails.`, async () => {
        await api(`/api/listings/${listing.id}/hide?${new URLSearchParams({ profileId })}`, { method: "DELETE" });
        say(`“${listing.title}” is back in Jobs.`); reloadListings();
      });
    } catch (e) { say(errorMessage(e)); reloadListings(); }
  }
  async function hideCompany(row: MatchRow) {
    const key = companyKey(row.listing.company);
    setItems(previous => previous.filter(item => companyKey(item.listing.company) !== key)); setNotice(null);
    try {
      const hidden = await api<z.infer<typeof HiddenCompany>>("/api/companies/hidden", { method: "POST", body: JSON.stringify({ profileId, company: row.listing.company }) });
      recount();
      say(`Hid all jobs from ${hidden.company}.`, async () => {
        await api(`/api/companies/hidden?${new URLSearchParams({ profileId, company: hidden.companyKey })}`, { method: "DELETE" });
        say(`Jobs from ${hidden.company} are back.`); reloadListings();
      });
    } catch (e) { say(errorMessage(e)); reloadListings(); }
  }
  // The server changes only the watch list, atomically, so other profile fields are kept and matches are not rebuilt.
  async function watch(company: string, on: boolean) {
    if (watching) return;
    setWatching(true); setNotice(null);
    const before = profile?.preferences.watchCompanies ?? [];
    try {
      const saved = await api<ProfileData>(`/api/profiles/${encodeURIComponent(profileId)}/watch`, { method: "PUT", body: JSON.stringify({ company, watch: on }) });
      setProfile(saved); setProfileLoaded({ key: profileKey, ok: true });
      const after = saved.preferences.watchCompanies, removed = before.filter(name => !after.includes(name));
      say(on ? `Watching ${company}. You’ll be emailed when it posts a matching job.` : `Stopped watching ${removed.length ? removed.join(", ") : company}.`);
    } catch (e) { say(errorMessage(e)); } finally { setWatching(false); }
  }
  async function undo(action: () => Promise<void>) {
    setUndoing(true);
    try { await action(); } catch (e) { say(errorMessage(e)); } finally { setUndoing(false); onSave(); }
  }
  const watchList = profile?.preferences.watchCompanies ?? [];
  const skillsReady = profileLoaded?.key === profileKey && profileLoaded.ok;
  const skillState: SkillState = skillsReady ? "ready" : profileLoaded?.key === profileKey ? "error" : "loading";
  const skills = useMemo(() => profile ? profileSkills(profile) : [], [profile]);
  const retryProfile = useCallback(() => setProfileAttempt(i => i + 1), []);
  const shown = items.filter(row => (!onlyNew || isNewListing(row.listing.firstSeenAt, baseline)) && (!filters.watchedOnly || isWatched(row.listing.company, watchList)));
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
        {total === null ? "Loading jobs…" : filters.watchedOnly
          ? <><strong>{shown.length.toLocaleString()}</strong> of {items.length.toLocaleString()} loaded {items.length === 1 ? "job is" : "jobs are"} from companies you watch</>
          : <><strong>{total.toLocaleString()}</strong> open {total === 1 ? "job" : "jobs"}{filtered ? " match your filters" : ""}</>}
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
        {(watchList.length > 0 || filters.watchedOnly) && <label className="jb-check"><input type="checkbox" checked={filters.watchedOnly}
          onChange={event => update({ watchedOnly: event.currentTarget.checked })}/>Watched companies only</label>}
        {(filtered || query) && <Button type="button" size="sm" variant="quiet" onClick={clear}>Clear filters</Button>}
      </div>
    </form>

    <DiscoverySources profileId={profileId} setup={options.setup} adzunaConfigured={options.adzunaConfigured} empty={setupView} onSynced={reloadListings}/>
    <div className="pl-notice jb-notice" role="status" aria-live="polite">{notice && <>{notice.text}
      {notice.undo && <Button size="sm" variant="quiet" disabled={undoing} onClick={() => void undo(notice.undo!)}>Undo</Button>}</>}</div>

    {loading && !shown.length ? <LoadingState label="Loading jobs"/> :
      error && !shown.length ? <ErrorState title="Couldn’t load jobs" description={error} onRetry={reloadListings}/> :
      nothingYet ? null :
      !shown.length ? (narrowed || !options.season ? <EmptyState icon={<Search/>} title="No jobs match these filters" description="Try a broader type, season or match level."
        action={<Button onClick={clear}>Clear filters</Button>}/> :
        <EmptyState icon={<Search/>} title={`No ${options.season} jobs yet`} description="Shortlist keeps checking your sources and emails you when one is posted."
          action={<Button onClick={() => update({ season: "" })}>Show every season</Button>}/>) :
      <ul className="jb-list" aria-label="Jobs">{shown.map(row => <JobRow key={row.listing.id} row={row} tracked={added.get(row.listing.id)}
        isNew={isNewListing(row.listing.firstSeenAt, baseline)} saving={saving} watched={isWatched(row.listing.company, watchList)} watching={watching}
        skills={skills} skillState={skillState} actions={{ retrySkills: retryProfile, save: () => void save(row), apply: () => void apply(row), hide: () => void hide(row),
          hideCompany: () => void hideCompany(row), watch: () => void watch(row.listing.company, !isWatched(row.listing.company, watchList)) }}/>)}</ul>}
    {error && shown.length > 0 && <p role="alert" className="pl-error">{error}</p>}
    {cursor && <div className="jb-more"><Button variant="secondary" disabled={loading} onClick={() => { if (!loadingPage.current) void load(cursor); }}>{loading ? "Loading…" : "Show more jobs"}</Button></div>}
  </div>;
}

type RowActions = { save: () => void; apply: () => void; hide: () => void; hideCompany: () => void; watch: () => void; retrySkills: () => void };
type SkillState = "loading" | "ready" | "error";

function JobRow({ row, tracked, isNew, saving, watched, watching, skills, skillState, actions }: {
  row: MatchRow; tracked?: Row; isNew: boolean; saving: Busy | null; watched: boolean; watching: boolean; skills: string[]; skillState: SkillState; actions: RowActions;
}) {
  const { listing, match, origins, contactCount = 0 } = row;
  const sources = [...new Set(origins.map(origin => origin.provider))];
  const companySite = companySiteLink(listing);
  const why = match.reasons.map(plainReason).filter((reason): reason is string => !!reason);
  const level = match.score >= 85 ? "great" : match.score >= 70 ? "good" : "low";
  const [checkOpen, setCheckOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const hideCompanyButton = useRef<HTMLButtonElement>(null);
  const stage = tracked?.application.stage;
  const busy = saving?.id === listing.id ? saving.action : null;
  const cancel = () => { setConfirming(false); requestAnimationFrame(() => hideCompanyButton.current?.focus()); };
  return <li className="jb-row">
    <div className="jb-main">
      <h2>{listing.url ? <a href={listing.url} target="_blank" rel="noreferrer">{listing.title}<ExternalLink aria-label="(opens in a new tab)"/></a> : listing.title}
        {isNew && <span className="jb-new"><span className="ui-sr-only">, </span>New<span className="ui-sr-only"> since your last visit</span></span>}</h2>
      <p className="jb-meta"><strong className="jb-company" title={listing.company}>{listing.company}</strong>{listing.location && <> · {listing.location}</>}{listing.remote && <> · Remote</>}
        {" · "}{postedLabel(listing.postedAt ?? listing.firstSeenAt)}</p>
      {(watched || contactCount > 0) && <p className="jb-tags">
        {watched && <span className="jb-tag" data-tone="accent"><Star aria-hidden="true"/>Watching</span>}
        {contactCount > 0 && <span className="jb-tag"><Users aria-hidden="true"/>{peopleLabel(contactCount)}</span>}</p>}
      <details className="jb-why"><summary>Why this match</summary>
        <ul>{why.map(reason => <li key={reason}>{reason}</li>)}</ul>
        {match.fit.missing.length > 0 && <p>{skillsUnset(match.reasons) ? "Skills this job lists" : "Skills you may be missing"}: {match.fit.missing.slice(0, 8).join(", ")}{match.fit.missing.length > 8 ? "…" : ""}</p>}
        {sources.length > 0 && <p>Found on {sources.join(", ")}</p>}
      </details>
      <details className="jb-why" onToggle={event => setCheckOpen(event.currentTarget.open)}><summary>Resume check</summary>
        {checkOpen && (skillState === "ready" ? <ResumeCheck compact title={listing.title} requirements={listing.requirements} fit={match.fit} profileSkills={skills}/>
          : skillState === "loading" ? <p role="status">Loading your skills…</p>
          : <p role="alert">Couldn’t load your profile skills to compare.{" "}
            <Button size="sm" variant="quiet" onClick={actions.retrySkills}>Try again</Button></p>)}
      </details>
      {confirming ? <div className="jb-confirm" role="group" aria-label={`Hide ${listing.company}`}>
        <span>Hide every job from {listing.company}?</span>
        <Button size="sm" variant="danger" autoFocus onClick={() => { setConfirming(false); actions.hideCompany(); }}>Hide company</Button>
        <Button size="sm" variant="quiet" onClick={cancel}>Cancel</Button>
      </div> : <div className="jb-actions">
        <Button size="sm" variant="quiet" onClick={actions.hide} aria-label={`Not interested in ${listing.title} at ${listing.company}`}><EyeOff aria-hidden="true"/>Not interested</Button>
        <Button size="sm" variant="quiet" ref={hideCompanyButton} onClick={() => setConfirming(true)}><X aria-hidden="true"/>Hide {listing.company}</Button>
        <Button size="sm" variant="quiet" aria-pressed={watched} disabled={watching} onClick={actions.watch} className="jb-watch"
          aria-label={`Watch ${listing.company}`}><Star aria-hidden="true"/>Watch</Button>
      </div>}
    </div>
    <div className="jb-side">
      <span className="jb-score" data-level={level}>{matchLabel(match.score)}</span>
      {match.fit.total > 0 && <span className="jb-skills">{skillsLabel(match)}</span>}
      {tracked && <Link className="jb-saved" href={`/applications/${tracked.application.id}`}><Check aria-hidden="true"/>{stage}</Link>}
      {listing.url && (!stage || stage === "Saved") && <Button size="sm" variant="primary" disabled={!!saving} onClick={actions.apply}
        aria-label={`Apply to ${listing.title} at ${listing.company} (opens in a new tab and marks it Applied)`}><Send aria-hidden="true"/>{busy === "apply" ? "Marking…" : "Apply"}</Button>}
      {companySite && <a className="jb-company-site" href={companySite.href} target="_blank" rel="noreferrer"
        aria-label={`${companySite.label}: look for ${listing.title} on ${listing.company}'s own site (opens in a new tab)`}>{companySite.label}<ExternalLink aria-hidden="true"/></a>}
      {!tracked && <Button size="sm" variant="secondary" disabled={!!saving} onClick={actions.save}><Bookmark aria-hidden="true"/>{busy === "save" ? "Saving…" : "Save"}</Button>}
    </div>
  </li>;
}
