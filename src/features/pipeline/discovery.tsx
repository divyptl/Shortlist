"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bookmark, Check, ExternalLink, MapPin, Search } from "lucide-react";
import { api, apiPage } from "@/client/api";
import type { ApplicationData } from "../../contracts/types";
import { Button, EmptyState, ErrorState, LoadingState } from "../../ui/primitives";
import { errorMessage, type MatchRow, type Row } from "./model";

export function Discovery({ profileId, tracked, onSave, text, reset }: {
  profileId: string; tracked: Row[]; onSave: () => void; text: string; reset: () => void;
}) {
  const [items, setItems] = useState<MatchRow[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [saving, setSaving] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [fullyMeetsRequirements, setFullyMeetsRequirements] = useState(false);
  const loadingPage = useRef(false);
  const load = useCallback(async (after: string | null, signal?: AbortSignal) => {
    setLoading(true); loadingPage.current = true; setError("");
    try {
      const query = new URLSearchParams({ profileId, limit: "50", fullyMeetsRequirements: String(fullyMeetsRequirements) });
      if (after) query.set("cursor", after);
      const result = await apiPage<MatchRow[]>("/api/listings?" + query, { signal });
      if (!signal?.aborted) {
        setItems(previous => after ? [...previous, ...result.data] : result.data); setCursor(result.nextCursor);
      }
    } catch (e) { if (!signal?.aborted) setError(errorMessage(e)); }
    finally { if (!signal?.aborted) { setLoading(false); loadingPage.current = false; } }
  }, [profileId, fullyMeetsRequirements]);
  useEffect(() => { const controller = new AbortController(); void load(null, controller.signal); return () => controller.abort(); }, [load, reload]);
  const visible = items.filter(({ listing }) => [listing.company, listing.title, listing.location].some(v => v?.toLowerCase().includes(text.trim().toLowerCase())));
  const added = new Map(tracked.map(row => [row.listing.id, row.application.id]));
  async function save(row: MatchRow) {
    setSaving(row.listing.id); setNotice("");
    try {
      await api<ApplicationData>("/api/applications", { method: "POST", body: JSON.stringify({ profileId, listing: row.listing.id, stage: "Saved" }) });
      setNotice("Saved " + row.listing.title + " to the pipeline."); onSave();
    } catch (e) { setNotice(errorMessage(e)); onSave(); } finally { setSaving(null); }
  }
  if (loading && !items.length) return <LoadingState label="Loading matches"/>;
  if (error && !items.length) return <ErrorState title="Couldn’t load discovery" description={error} onRetry={() => setReload(i => i + 1)}/>;
  return <><span className="ui-sr-only" role="status">{notice}</span>
    {notice && <p className="pl-notice">{notice}</p>}
    <label className="pl-fit-filter"><input type="checkbox" checked={fullyMeetsRequirements} onChange={event => { setItems([]); setCursor(null); setFullyMeetsRequirements(event.currentTarget.checked); }} />Fully meets requirements</label>
    {visible.length ? <div className="pl-discovery">{visible.map(({ listing, match, origins }) => {
      const app = added.get(listing.id), days = Math.max(0, Math.floor((Date.now() - Date.parse(listing.postedAt ?? listing.firstSeenAt)) / 86_400_000));
      return <article key={listing.id}><div className="pl-discovery-main"><span className="pl-initial" aria-hidden="true">{listing.company[0]}</span>
        <div><span className="pl-company">{listing.company}</span><h2>{listing.url ? <a href={listing.url} target="_blank" rel="noreferrer">{listing.title}<ExternalLink/></a> : listing.title}</h2>
        <p className="pl-meta">{listing.location && <><MapPin/>{listing.location} · </>}{days === 0 ? "Today" : `${days}d ago`}</p>
        <div className="pl-origins">{origins.length ? origins.map(origin => <a key={origin.sourceId + origin.externalId} href={origin.url} target="_blank" rel="noreferrer">{origin.provider}</a>) : "Manual listing"}</div></div></div>
        <details className="pl-score"><summary>Fits your preferences · {match.score}%</summary>{match.reasons.length ? <ul>{match.reasons.map((reason, i) => <li key={i}>{reason}</li>)}</ul> : <p>No matching preferences.</p>}
          <section className="pl-skills-fit" aria-label="Skills fit"><strong>You meet {match.fit.met.length} of {match.fit.total} requirements</strong>
            {match.fit.met.length > 0 && <p>Requirements met by your profile: {match.fit.met.join(", ")}</p>}
            {match.fit.missing.length > 0 && <p>Requirements missing from your profile: {match.fit.missing.join(", ")}</p>}
            {match.fit.total === 0 && <p>This listing has no recognized skill requirements.</p>}
          </section>
        </details>
        {app ? <Link className="pl-tracked" href={`/applications/${app}`}><Check/>In pipeline</Link> :
          <Button size="sm" disabled={!!saving} onClick={() => void save({ listing, match, origins })}><Bookmark/>{saving === listing.id ? "Saving…" : "Save"}</Button>}
      </article>;
    })}</div> : <EmptyState icon={<Search/>} title={fullyMeetsRequirements ? "No fully matching skill sets" : text ? "No matching listings on this page" : "No listings yet"}
      description={fullyMeetsRequirements ? "No listings with recognized requirements match every required skill in your profile yet." : text ? "Try another role, company or location." : "Configure a source in Settings to start discovering opportunities."}
      action={fullyMeetsRequirements ? <Button onClick={() => setFullyMeetsRequirements(false)}>Show all listings</Button> : text ? <Button onClick={reset}>Reset search</Button> : <Link href="/settings#source-settings-title">Open Job sources</Link>}/>}
    {error && <p role="alert" className="pl-error">{error}</p>}
    {cursor && <Button disabled={loading} onClick={() => { if (!loadingPage.current) void load(cursor); }}>{loading ? "Loading…" : "Load more listings"}</Button>}
  </>;
}
