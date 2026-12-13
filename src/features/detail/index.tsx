"use client";

import {foundOn} from "@/features/pipeline/platforms";
import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { ArrowUpRight, CalendarDays, CircleSlash, Clock3, Copy as CopyIcon, MapPin, MessageSquareReply, Pencil, Plus, Trash2, TriangleAlert } from "lucide-react";
import { ApplicationDetail, Duplicate, Stage } from "@/contracts/types";
import { api } from "@/client/api";
import { StageIcon } from "@/client/stage-icon";
import { Button, Dialog, ErrorState, LabeledSelect, LoadingState } from "@/ui/primitives";
import { DetailsForm } from "./details-form";
import { EventForm } from "./event-form";
import { MessageTemplates } from "./messages";
import { People } from "./people";
import { ResumeCheck } from "./resume-check";
import styles from "./detail.module.css";

type RecordDetail = z.infer<typeof ApplicationDetail>;
type Event = RecordDetail["events"][number];
type Panel = { kind: "remove" } | { kind: "details" } | { kind: "event"; event?: Event } | { kind: "delete"; event: Event };
type Preset = { kind: string; contact?: { name: string; email: string | null; url?: string | null } };
const ProfileSkills = z.object({ skills: z.array(z.string()).default([]), resume: z.object({ skills: z.array(z.string()) }).nullish() })
  .transform(p => [...new Set([...p.skills, ...(p.resume?.skills ?? [])])]);
const noFit = { met: [], missing: [], total: 0 };
const actors = { user: "You", scheduler: "Scheduler", import: "Import" };
const message = (error: unknown) => error instanceof Error ? error.message : "Please try again.";

export function ApplicationDetailView({ id, timeZone }: { id: string; timeZone: string }) {
  return <DetailRecord key={id} id={id} timeZone={timeZone} />;
}

function DetailRecord({ id, timeZone }: { id: string; timeZone: string }) {
  const route = "/api/applications/" + encodeURIComponent(id);
  const [detail, setDetail] = useState<RecordDetail>();
  const [attempt, setAttempt] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [panel, setPanel] = useState<Panel | null>(null);
  const [busy, setBusy] = useState(false);
  const [duplicates, setDuplicates] = useState<z.infer<typeof Duplicate>[]>([]);
  const [skills, setSkills] = useState<string[] | null>();
  const [skillsAttempt, setSkillsAttempt] = useState(0);
  const [preset, setPreset] = useState<Preset>();
  const messagesHeading = useRef<HTMLHeadingElement>(null);
  const locked = useRef(false);
  const opener = useRef<HTMLElement | null>(null);
  const eventHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    api<unknown>(route, { signal: controller.signal }).then(value => {
      if (!controller.signal.aborted) setDetail(ApplicationDetail.parse(value));
    }).catch(e => { if (!controller.signal.aborted) setLoadError(message(e)); });
    return () => controller.abort();
  }, [route, attempt]);
  const company = detail?.listing.company, title = detail?.listing.title, profileId = detail?.application.profileId;
  useEffect(() => {
    if (!company || !title || !profileId) return;
    const controller = new AbortController();
    api<unknown>("/api/applications/duplicates?" + new URLSearchParams({ company, title, exclude: id, profileId }), { signal: controller.signal })
      .then(value => { if (!controller.signal.aborted) setDuplicates(Duplicate.array().parse(value)); }).catch(() => { /* The warning is optional. */ });
    return () => controller.abort();
  }, [company, title, profileId, id]);
  useEffect(() => {
    if (!profileId) return;
    const controller = new AbortController();
    api<unknown>("/api/profiles/" + encodeURIComponent(profileId), { signal: controller.signal })
      .then(value => { if (!controller.signal.aborted) setSkills(ProfileSkills.parse(value)); })
      .catch(() => { if (!controller.signal.aborted) setSkills(null); });
    return () => controller.abort();
  }, [profileId, skillsAttempt]);
  const format = (iso: string) => new Intl.DateTimeFormat(undefined, { timeZone, dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
  function open(next: Panel, trigger: HTMLElement) {
    opener.current = trigger; setError(""); setPanel(next);
  }
  async function remove() {
    if (locked.current || !detail) return;
    locked.current = true; setBusy(true); setError("");
    try {
      await api(route + "?expectedVersion=" + detail.application.version, { method: "DELETE" });
      window.location.assign("/pipeline");
    } catch (e) {
      setError(e && typeof e === "object" && "status" in e && e.status === 409 ? "This application changed elsewhere. Reload the page and try again." : message(e));
      locked.current = false; setBusy(false);
    }
  }
  async function mutate(path: string, method: string, body: unknown, success: string) {
    if (locked.current) return;
    locked.current = true; setBusy(true); setError(""); setStatus("");
    try {
      try {
        await api(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }) });
        setStatus(success);
      } catch (e) {
        if (!(e && typeof e === "object" && "status" in e && e.status === 409)) {
          setError(message(e)); return;
        }
        setError("This application changed elsewhere. Review the latest version before editing again.");
      }
      setPanel(null);
      try { setDetail(ApplicationDetail.parse(await api(route))); }
      catch (e) { setDetail(undefined); setLoadError("Could not refresh the application. " + message(e)); }
    } finally { locked.current = false; setBusy(false); }
  }

  if (!detail) return loadError ? <ErrorState title="Could not load application" description={loadError}
    onRetry={() => { setLoadError(""); setAttempt(a => a + 1); }} /> :
    <div className={styles.columns}><LoadingState label="Loading application details" rows={7}/><LoadingState label="Loading timeline" rows={4}/></div>;
  const { application, listing, events, history } = detail, { details } = application;
  const fit = detail.match?.fit ?? noFit;
  function ask(contact: NonNullable<Preset["contact"]>) {
    setPreset({ kind: "referral", contact: { name: contact.name, email: contact.email, url: contact.url ?? null } });
    messagesHeading.current?.scrollIntoView({ behavior: "smooth", block: "start" }); messagesHeading.current?.focus({ preventScroll: true });
  }
  const sortedEvents = [...events].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  return <article className={styles.view}>
    <header className={styles.header}><div className={styles.title}>
      <p className={styles.company}>{listing.company}</p><h1>{listing.title}</h1>{foundOn(listing.url) && <p>Found on {foundOn(listing.url)}</p>}
      {listing.closedAt && <p className={styles.closed}><CircleSlash aria-hidden="true" />Posting closed · no longer listed since {format(listing.closedAt)}</p>}
      {duplicates.length > 0 && <p className={styles.duplicate}><TriangleAlert aria-hidden="true" />Also tracked: {duplicates.map(d =>
        d.sameProfile ? `${d.stage} in this profile` : `${d.stage} in ${d.profileName}`).join(" · ")}</p>}
      <div className={styles.meta}>
        {listing.location && <span><MapPin aria-hidden="true" />{listing.location}</span>}
        {listing.remote && <span>Remote</span>}{listing.opportunity && <span>{listing.opportunity}</span>}
        {listing.url && <a href={listing.url} target="_blank" rel="noreferrer">View listing <ArrowUpRight aria-hidden="true" /></a>}
      </div>
    </div><div className={styles.stage}><StageIcon stage={application.stage} />
      <LabeledSelect label="Application stage" disabled={busy} value={application.stage} options={Stage.options.map(value => ({ value, label: value }))}
        onValueChange={stage => { if (stage !== application.stage) void mutate(route + "/stage", "POST", { stage, expectedVersion: application.version }, "Moved to " + stage + "."); }} />
      <Button size="sm" variant="quiet" disabled={busy} onClick={e => open({ kind: "remove" }, e.currentTarget)}><Trash2 aria-hidden="true" />Remove</Button>
    </div></header>
    <div role="status" className={styles.status}>{status}</div>
    {!panel && error && <p className={styles.error} role="alert">{error}</p>}
    <div className={styles.columns}><div className={styles.sections}>
      <section className={styles.card}><header><h2>Application details</h2>
        <Button size="sm" disabled={busy} onClick={e => open({ kind: "details" }, e.currentTarget)}><Pencil aria-hidden="true" />Edit details</Button></header>
        <div className={styles.facts}>
          <div><h3>Resume version</h3><p>{details.resumeVersion ?? "No version recorded"}</p></div>
          <div><h3>Compensation</h3><p>{details.pay ? details.pay.currency + " " + details.pay.amount.toLocaleString() + (details.pay.period === "total" ? " total" : " / " + details.pay.period) : "No amount recorded"}</p></div>
        </div>
        <div className={styles.block}><h3>Notes</h3><p className={styles.notes}>{details.notes || "No notes yet."}</p></div>
        <div className={styles.block}><h3>Contacts</h3>{details.contacts.length ? <ul>{details.contacts.map((c,i) =>
          <li key={i}><strong>{c.name}</strong>{c.referral && " · Referral"}{c.email && <> · <a href={"mailto:" + c.email}>{c.email}</a></>}</li>)}</ul> : <p>No contacts added.</p>}</div>
        <div className={styles.block}><h3>Additional links</h3>{details.links.length ? <ul>{details.links.map((link,i) =>
          <li key={i}><a href={link} target="_blank" rel="noreferrer">{link} <ArrowUpRight aria-hidden="true" /></a></li>)}</ul> : <p>No links added.</p>}</div>
      </section>
      <People company={listing.company} title={listing.title} jobUrl={listing.url} onAsk={ask} />
      <section className={styles.card} aria-labelledby="messages-title"><header><h2 id="messages-title" ref={messagesHeading} tabIndex={-1}><CopyIcon aria-hidden="true" />Message templates</h2>
        {["Applied", "Online Assessment", "Interviewing"].includes(application.stage) && <Button size="sm" disabled={busy}
          onClick={() => void mutate(route + "/follow-up", "POST", undefined, "Follow-up recorded. The reminder restarts from today.")}>
          <MessageSquareReply aria-hidden="true" />Mark followed up</Button>}</header>
        {application.followedUpAt && <p className={styles.followed}>Last followed up {format(application.followedUpAt)}</p>}
        <MessageTemplates source={{ title: listing.title, company: listing.company, stage: application.stage, contacts: details.contacts, history, events,
          skills: fit.met, jobUrl: listing.url }} preset={preset} />
      </section>
      <section className={styles.card} aria-labelledby="skills-fit-title"><header><h2 id="skills-fit-title">{detail.match ? `Fits your preferences · ${detail.match.score}%` : "Preference score unavailable"}</h2>
        </header>
        {skills === undefined ? <LoadingState label="Loading your skills" rows={3}/>
          : skills === null ? <ErrorState title="Could not load your profile skills" description="The resume check needs your profile to compare skills."
            onRetry={() => { setSkills(undefined); setSkillsAttempt(a => a + 1); }} />
          : <ResumeCheck title={listing.title} requirements={listing.requirements} fit={fit} profileSkills={skills} />}
      </section>
      <section className={styles.card}><header><h2 tabIndex={-1} ref={eventHeading}>Scheduled events</h2>
        <Button size="sm" disabled={busy} onClick={e => open({ kind: "event" }, e.currentTarget)}><Plus aria-hidden="true" />Add event</Button></header>
        {sortedEvents.length === 0 ? <p>No events scheduled.</p> : <ul className={styles.events}>{sortedEvents.map(ev =>
          <li key={ev.id}><CalendarDays aria-hidden="true" /><div><strong>{ev.title}</strong><p className={styles.eventKind}>{ev.kind}</p>
            <time dateTime={ev.startsAt}>{format(ev.startsAt)}</time>{ev.endsAt && <> – <time dateTime={ev.endsAt}>{format(ev.endsAt)}</time></>} · {timeZone}</div>
            <div className={styles.actions}><Button size="sm" variant="quiet" disabled={busy} aria-label={"Edit " + ev.title}
              onClick={e => open({ kind: "event", event: ev }, e.currentTarget)}><Pencil aria-hidden="true" /></Button>
            <Button size="sm" variant="quiet" disabled={busy} aria-label={"Delete " + ev.title}
              onClick={e => open({ kind: "delete", event: ev }, e.currentTarget)}><Trash2 aria-hidden="true" /></Button></div></li>)}</ul>}
      </section>
      {listing.description && <details className={styles.card}><summary>Listing description</summary><p className={styles.notes}>{listing.description}</p></details>}
    </div>
    <section className={styles.card}><header><h2><Clock3 aria-hidden="true" />Timeline</h2></header>
      <ol className={styles.timeline}>{[...history].sort((a,b) => a.at.localeCompare(b.at)).map(t =>
        <li key={t.id}><span className={styles.marker}><StageIcon stage={t.to} /></span><div>
          <strong>{t.from ? t.from + " → " + t.to : "Created in " + t.to}</strong><p>{actors[t.actor]} · <time dateTime={t.at} title={t.at}>{format(t.at)} · {timeZone}</time></p>
        </div></li>)}</ol>
    </section></div>
    <Dialog.Root open={!!panel} onOpenChange={value => { if (!value && !busy) { setPanel(null); setError(""); } }}>
      {panel && <Dialog.Portal><Dialog.Overlay /><Dialog.Content className={styles.dialog}
        onCloseAutoFocus={e => { e.preventDefault(); const target = opener.current; if (target?.isConnected) target.focus(); else eventHeading.current?.focus(); }}>
        <Dialog.Title>{panel.kind === "details" ? "Edit application details" : panel.kind === "remove" ? "Remove application?" : panel.kind === "delete" ? "Delete event?" : panel.event ? "Edit event" : "Add event"}</Dialog.Title>
        <Dialog.Description>{panel.kind === "remove" ? "Remove " + listing.title + " at " + listing.company + " from your applications, with its notes, events and timeline? This can’t be undone. The job stays in Jobs, so you can save it again." : panel.kind === "delete" ? "Remove “" + panel.event.title + "” from this application and its calendar feed?" : listing.title + " · " + listing.company}</Dialog.Description>
        {error && <p role="alert" className={styles.error}>{error}</p>}
        {panel.kind === "details" && <DetailsForm initial={details} busy={busy} onCancel={() => setPanel(null)}
          onSave={value => void mutate(route, "PATCH", { details: value, expectedVersion: application.version }, "Application details saved.")} />}
        {panel.kind === "event" && <EventForm event={panel.event} timeZone={timeZone} busy={busy} onCancel={() => setPanel(null)}
          onSave={value => void mutate(panel.event ? "/api/events/" + panel.event.id : route + "/events", panel.event ? "PUT" : "POST", value, "Event saved.")} />}
        {panel.kind === "remove" && <div className={styles.footer}><Button disabled={busy} onClick={() => setPanel(null)}>Cancel</Button>
          <Button variant="danger" disabled={busy} onClick={() => void remove()}>Remove application</Button></div>}
        {panel.kind === "delete" && <div className={styles.footer}><Button disabled={busy} onClick={() => setPanel(null)}>Cancel</Button>
          <Button variant="danger" disabled={busy} onClick={() => void mutate("/api/events/" + panel.event.id, "DELETE", undefined, "Event deleted.")}>Delete event</Button></div>}
      </Dialog.Content></Dialog.Portal>}
    </Dialog.Root>
  </article>;
}
