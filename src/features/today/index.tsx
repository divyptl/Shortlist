"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { z } from "zod";
import { ArrowUpRight, BellRing, Bookmark, CalendarClock, CircleSlash, PartyPopper, Send, Sparkles, Target, X } from "lucide-react";
import { api } from "@/client/api";
import { ApplicationDetail, Today } from "@/contracts/types";
import { MessageTemplates } from "@/features/detail/messages";
import { Button, Dialog, EmptyState, ErrorState, LoadingState } from "@/ui/primitives";
import styles from "./today.module.css";

type Data = z.infer<typeof Today>;
type FollowUp = Data["followUps"][number];
const message = (error: unknown) => error instanceof Error ? error.message : "Try again.";

export function TodayView({ profileId, timeZone }: { profileId: string; timeZone: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(new Set<string>());
  const [done, setDone] = useState(new Set<string>());
  const [revision, setRevision] = useState(0);
  const [composing, setComposing] = useState<{ item: FollowUp; detail: z.infer<typeof ApplicationDetail> } | null>(null);
  const refresh = useCallback(() => setRevision(r => r + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    api<unknown>("/api/today?" + new URLSearchParams({ profileId }), { signal: controller.signal })
      .then(value => { if (!controller.signal.aborted) { setData(Today.parse(value)); setError(""); } })
      .catch(e => { if (!controller.signal.aborted) setError(message(e)); });
    return () => controller.abort();
  }, [profileId, revision]);

  /** Runs one action for one row, hides the row on success and keeps the rest of the list in place. */
  async function act(key: string, run: () => Promise<unknown>, success: string) {
    if (busy.has(key)) return;
    setBusy(prev => new Set(prev).add(key)); setStatus("");
    // Reload after each action: one change can clear several rows (an applied deadline, its closed posting) and moves the goal.
    try { await run(); setDone(prev => new Set(prev).add(key)); setStatus(success); refresh(); }
    catch (e) { setStatus(message(e)); refresh(); }
    finally { setBusy(prev => { const next = new Set(prev); next.delete(key); return next; }); }
  }
  const move = (applicationId: string, version: number, stage: string) =>
    api(`/api/applications/${applicationId}/stage`, { method: "POST", body: JSON.stringify({ stage, expectedVersion: version }) });
  const followedUp = (applicationId: string) => api(`/api/applications/${applicationId}/follow-up`, { method: "POST" });
  async function compose(item: FollowUp) {
    try { setComposing({ item, detail: ApplicationDetail.parse(await api(`/api/applications/${item.applicationId}`)) }); }
    catch (e) { setStatus(message(e)); }
  }

  if (error) return <ErrorState title="Couldn’t load Today" description={error} onRetry={refresh} />;
  if (!data) return <div className={styles.grid}><LoadingState label="Loading this week" rows={4} /><LoadingState label="Loading follow-ups" rows={3} /></div>;

  const when = (iso: string) => new Intl.DateTimeFormat(undefined, { timeZone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
  const events = data.events.filter(e => !done.has("event:" + e.eventId));
  const followUps = data.followUps.filter(f => !done.has("follow:" + f.applicationId));
  const closed = data.closed.filter(c => !done.has("closed:" + c.applicationId));
  const matches = data.matches.filter(m => !done.has("match:" + m.listingId));
  const clear = !events.length && !followUps.length && !closed.length && !matches.length;
  const { target, done: applied } = data.goal;

  return <section className={styles.today} aria-label="Today">
    <div className={styles.summary}>
      <p>{clear ? "Nothing needs you right now." : [events.length && `${events.length} coming up`, followUps.length && `${followUps.length} to follow up`,
        matches.length && `${matches.length} new ${matches.length === 1 ? "match" : "matches"}`].filter(Boolean).join(" · ")}</p>
      {target !== null ? <Link href="/dashboard" className={styles.goal} aria-label={`Weekly goal: ${applied} of ${target} applications`}>
        <Target aria-hidden="true" />{applied}/{target} this week
        <span className={styles.goalTrack} aria-hidden="true"><span style={{ width: `${Math.min(100, 100 * applied / target)}%` }} /></span></Link>
        : <Link href="/dashboard" className={styles.goal}><Target aria-hidden="true" />Set a weekly goal</Link>}
    </div>
    <p role="status" className={styles.status}>{status}</p>
    {clear && <EmptyState icon={<PartyPopper />} title="You’re all caught up" description="Deadlines, interviews, follow-ups and strong new matches will show up here."
      action={<Link className="ui-button ui-button-secondary ui-button-md" href="/discovery">Browse discovery</Link>} />}
    <div className={styles.grid}>
      {events.length > 0 && <Panel icon={<CalendarClock />} title="Next 7 days" hint="Deadlines, interviews and assessments.">
        {events.map(e => { const key = "event:" + e.eventId; return <Item key={key} title={e.eventTitle}
          meta={<><span className={styles.kind} data-kind={e.kind}>{e.kind}</span> {when(e.startsAt)} · {e.title} at {e.company}</>}
          href={`/applications/${e.applicationId}`}
          action={e.kind === "deadline" && e.stage === "Saved"
            ? <Button size="sm" variant="primary" disabled={busy.has(key)} onClick={() => void act(key, () => move(e.applicationId, e.version, "Applied"), `${e.title} marked Applied.`)}><Send aria-hidden="true" />Mark applied</Button>
            : <Link className="ui-button ui-button-secondary ui-button-sm" href={`/applications/${e.applicationId}`}>Prepare</Link>} />; })}
      </Panel>}
      {followUps.length > 0 && <Panel icon={<BellRing />} title="Follow up" hint="Quiet since you applied or last checked in.">
        {followUps.map(f => { const key = "follow:" + f.applicationId; return <Item key={key} title={f.title} href={`/applications/${f.applicationId}`}
          meta={<>{f.company} · {f.stage} · {f.days} days quiet</>}
          action={<><Button size="sm" variant="primary" disabled={busy.has(key)} onClick={() => void compose(f)}>Write follow-up</Button>
            <Button size="sm" variant="quiet" disabled={busy.has(key)} onClick={() => void act(key, () => followedUp(f.applicationId), `Follow-up recorded for ${f.title}.`)}>Done</Button></>} />; })}
      </Panel>}
      {matches.length > 0 && <Panel icon={<Sparkles />} title="New strong matches" hint="70% or better, found in the last 7 days.">
        {matches.map(m => { const key = "match:" + m.listingId; return <Item key={key} title={m.title} href={m.url ?? undefined} external
          meta={<><span className={styles.score}>{m.score}%</span> {m.company}{m.location ? " · " + m.location : ""}
            {m.trackedIn.length > 0 && <span className={styles.tracked}> · Already in {m.trackedIn.join(", ")}</span>}</>}
          action={<Button size="sm" variant="primary" disabled={busy.has(key)} onClick={() => void act(key, () => api("/api/applications",
            { method: "POST", body: JSON.stringify({ profileId, listing: m.listingId }) }), `${m.title} saved to your pipeline.`)}><Bookmark aria-hidden="true" />Save</Button>} />; })}
      </Panel>}
      {closed.length > 0 && <Panel icon={<CircleSlash />} title="Postings closed" hint="Saved roles no longer listed on their job board.">
        {closed.map(c => { const key = "closed:" + c.applicationId; return <Item key={key} title={c.title} href={`/applications/${c.applicationId}`}
          meta={<>{c.company} · closed {when(c.closedAt)}</>}
          action={<Button size="sm" disabled={busy.has(key)} onClick={() => void act(key, () => move(c.applicationId, c.version, "Withdrawn"), `${c.title} moved to Withdrawn.`)}><X aria-hidden="true" />Archive</Button>} />; })}
      </Panel>}
    </div>
    <Dialog.Root open={!!composing} onOpenChange={open => { if (!open) setComposing(null); }}>
      {composing && <Dialog.Portal><Dialog.Overlay /><Dialog.Content className={styles.dialog}>
        <Dialog.Title>Follow up: {composing.item.title}</Dialog.Title>
        <Dialog.Description>{composing.item.company} · {composing.item.days} days quiet. Copying marks it followed up.</Dialog.Description>
        <MessageTemplates initialKind="follow-up" source={{ title: composing.detail.listing.title, company: composing.detail.listing.company,
          stage: composing.detail.application.stage, contacts: composing.detail.application.details.contacts,
          history: composing.detail.history, events: composing.detail.events }}
          onCopied={() => { const id = composing.item.applicationId; void act("follow:" + id, () => followedUp(id), `Follow-up recorded for ${composing.item.title}.`); }} />
        <div className={styles.dialogFooter}><Dialog.Close asChild><Button>Close</Button></Dialog.Close></div>
      </Dialog.Content></Dialog.Portal>}
    </Dialog.Root>
  </section>;
}

function Panel({ icon, title, hint, children }: { icon: React.ReactNode; title: string; hint: string; children: React.ReactNode }) {
  return <section className={styles.panel}><header><span aria-hidden="true">{icon}</span><div><h2>{title}</h2><p>{hint}</p></div></header>
    <ul>{children}</ul></section>;
}

function Item({ title, meta, href, external, action }: { title: string; meta: React.ReactNode; href?: string; external?: boolean; action: React.ReactNode }) {
  return <li className={styles.item}><div className={styles.itemText}>
    {href ? external ? <a href={href} target="_blank" rel="noopener noreferrer">{title}<ArrowUpRight aria-hidden="true" /></a> : <Link href={href}>{title}</Link> : <strong>{title}</strong>}
    <p>{meta}</p></div><div className={styles.itemActions}>{action}</div></li>;
}
