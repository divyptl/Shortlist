"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { z } from "zod";
import { Check, Copy, ExternalLink, Mail } from "lucide-react";
import { api } from "../../client/api";
import type { ContactMatch, MessageTemplate } from "../../contracts/types";
import { Button, Field } from "../../ui/primitives";
import { channelOf, characters, isTemplateKind, LINKEDIN_NOTE_LIMIT, LINKEDIN_PREMIUM_NOTE_LIMIT, placeholderValues, renderCustom, renderTemplate,
  suggestedKind, templateKinds, type Channel, type TemplateKind, type Tone } from "./templates";
import styles from "./detail.module.css";
import outreach from "./outreach.module.css";

type AppContact = { name: string; email: string | null; referral: boolean };
export type MessageSource = {
  title: string; company: string; stage: string; contacts: AppContact[];
  history: Array<{ to: string; at: string }>; events: Array<{ kind: string; startsAt: string }>;
  /** Your skills the job asks for, for {matchedSkills} and the cold email. */
  skills?: string[];
  jobUrl?: string | null;
};
/** Selects a template (a built-in kind or "custom:<id>") and, optionally, who it is for. Applied each time it changes. */
export type MessagePreset = { kind: string; contact?: { name: string; email: string | null; url?: string | null } };
type Person = { key: string; name: string; email: string | null; url: string | null; referral: boolean; note: string };
type Custom = z.infer<typeof MessageTemplate>;
type Known = z.infer<typeof ContactMatch>;
const SIGNATURE_KEY = "shortlist.v1.messages.signature";
const asksForHelp = (kind: TemplateKind | null, channel: Channel) => kind === "referral" || channel === "linkedin";
const nameKey = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

/** Application contacts first, then people you know at the company. Someone in both appears once, with their profile link. */
function mergePeople(contacts: AppContact[], known: Known[]): Person[] {
  const people: Person[] = contacts.map((c, i) => ({ key: `app:${i}`, name: c.name, email: c.email, url: null, referral: c.referral,
    note: c.referral ? " (referral)" : "" }));
  for (const k of known) {
    const same = k.match === "exact" ? people.find(p => p.key.startsWith("app:") && nameKey(p.name) === nameKey(k.name)) : undefined;
    if (same) { same.url ??= k.url; same.email ??= k.email; continue; }
    people.push({ key: `known:${k.id}`, name: k.name, email: k.email, url: k.url, referral: false,
      note: k.match === "exact" ? " (you know them)" : ` (possibly, at ${k.company})` });
  }
  return people;
}

function pickPerson(kind: TemplateKind | null, channel: Channel, people: Person[]) {
  const app = people.filter(p => p.key.startsWith("app:")), known = people.filter(p => p.key.startsWith("known:"));
  const linkedin = (list: Person[]) => channel === "linkedin" ? list.find(p => p.url) : undefined;
  if (asksForHelp(kind, channel)) return app.find(p => p.referral) ?? linkedin(known) ?? linkedin(app) ?? known[0] ?? app[0];
  return app.find(p => !p.referral) ?? app[0];
}

/** Copies through a hidden text area. Works on plain-http self-hosted addresses where the Clipboard API is unavailable. */
function legacyCopy(text: string) {
  const area = document.createElement("textarea");
  area.value = text; area.setAttribute("readonly", ""); area.style.position = "fixed"; area.style.opacity = "0";
  document.body.append(area); area.select();
  try { return document.execCommand("copy"); } catch { return false; } finally { area.remove(); }
}

/**
 * Messages filled from the application: the built-in emails and LinkedIn messages plus your own templates from Connections.
 * Edit, then copy, open in your mail app, or copy and open the person's LinkedIn profile.
 */
export function MessageTemplates({ source, initialKind, onCopied, preset }: {
  source: MessageSource; initialKind?: TemplateKind; onCopied?: () => void; preset?: MessagePreset;
}) {
  const now = useMemo(() => Date.now(), []);
  const appliedAt = source.history.find(t => t.to === "Applied")?.at ?? null;
  const interviewAt = [...source.events].filter(e => e.kind === "interview" && Date.parse(e.startsAt) <= now)
    .sort((a, b) => b.startsAt.localeCompare(a.startsAt))[0]?.startsAt ?? null;
  const [template, setTemplate] = useState<string>(initialKind ?? suggestedKind(source.stage, interviewAt, now));
  const [tone, setTone] = useState<Tone>("casual");
  // undefined: the best fit for the template; "": nobody in particular.
  const [contactKey, setContactKey] = useState<string | undefined>();
  const [presetPerson, setPresetPerson] = useState<Person | null>(null);
  const [known, setKnown] = useState<Known[]>([]);
  const [customs, setCustoms] = useState<Custom[]>([]);
  const [signature, setSignature] = useState("");
  const [draft, setDraft] = useState<{ subject: string; body: string } | null>(null);
  const [copied, setCopied] = useState("");
  const [appliedPreset, setAppliedPreset] = useState<MessagePreset | undefined>();
  const body = useRef<HTMLTextAreaElement>(null);
  const counterId = useId();
  // Whether the text has gone over the note limit yet: the status line is announced only when that changes.
  const [wentOver, setWentOver] = useState(false);
  useEffect(() => { try { setSignature(localStorage.getItem(SIGNATURE_KEY) ?? ""); } catch { /* Signing is optional. */ } }, []);
  useEffect(() => {
    const controller = new AbortController();
    api<Known[]>("/api/contacts?" + new URLSearchParams({ company: source.company }), { signal: controller.signal })
      .then(list => { if (!controller.signal.aborted) setKnown(list); }, () => { /* People you know are optional here. */ });
    return () => controller.abort();
  }, [source.company]);
  useEffect(() => {
    const controller = new AbortController();
    api<Custom[]>("/api/templates", { signal: controller.signal })
      .then(list => { if (!controller.signal.aborted) setCustoms(list); }, () => { /* Built-ins still work. */ });
    return () => controller.abort();
  }, []);

  // A new preset (such as "Ask for a referral" on a person) picks the template and the person.
  if (preset !== appliedPreset) {
    setAppliedPreset(preset);
    if (preset) {
      const contact = preset.contact;
      let next = preset.kind;
      if (next === "referral" && contact && !contact.email && contact.url) next = "linkedin-referral";
      if (isTemplateKind(next) || next.startsWith("custom:")) setTemplate(next);
      if (contact) {
        setPresetPerson({ key: "preset", name: contact.name, email: contact.email, url: contact.url ?? null, referral: true, note: "" });
        setContactKey("preset");
      }
      setDraft(null); setCopied("");
    }
  }

  const custom = template.startsWith("custom:") ? customs.find(t => "custom:" + t.id === template) : undefined;
  const kind: TemplateKind | null = custom ? null : isTemplateKind(template) ? template : suggestedKind(source.stage, interviewAt, now);
  const channel: Channel = custom?.channel ?? channelOf(kind!);
  const merged = mergePeople(source.contacts, known);
  const presetMatch = presetPerson && (merged.find(p => nameKey(p.name) === nameKey(presetPerson.name) && (!presetPerson.url || !p.url || p.url === presetPerson.url)));
  if (presetMatch && presetPerson) { presetMatch.email ??= presetPerson.email; presetMatch.url ??= presetPerson.url; }
  const people = presetPerson && !presetMatch ? [...merged, presetPerson] : merged;
  const person = contactKey === undefined ? pickPerson(kind, channel, people)
    : contactKey === "preset" ? presetMatch ?? presetPerson ?? undefined
    : people.find(p => p.key === contactKey);

  const input = { title: source.title, company: source.company, contactName: person?.name, signature, appliedAt, interviewAt,
    skills: source.skills, jobUrl: source.jobUrl, now };
  const generated = custom ? renderCustom(custom, placeholderValues(input)) : renderTemplate(kind!, tone, input);
  const message = draft ?? generated;
  const reset = () => { setDraft(null); setCopied(""); };
  const length = characters(message.body);
  const isNote = kind === "linkedin-note";
  const over = channel === "linkedin" && length > LINKEDIN_NOTE_LIMIT;
  if (over && !wentOver) setWentOver(true);

  function done(what: string) { setCopied(what + " copied."); onCopied?.(); }
  function blocked() { body.current?.select(); setCopied("Copy was blocked. The message is selected: press Ctrl+C or ⌘C."); }
  async function copy(text: string, what: string) {
    try { await navigator.clipboard.writeText(text); done(what); return; }
    catch { /* The Clipboard API needs https or localhost; try the older copy command below. */ }
    if (legacyCopy(text)) done(what); else blocked();
  }
  // Starts the copy inside the click, before the link opens the profile in a new tab and this page loses focus.
  function copyBeforeOpening() {
    if (!navigator.clipboard) { if (legacyCopy(message.body)) done("Message"); else blocked(); return; }
    navigator.clipboard.writeText(message.body).then(() => done("Message"), () => { if (legacyCopy(message.body)) done("Message"); else blocked(); });
  }
  const mailto = channel === "email" && person?.email
    ? `mailto:${encodeURIComponent(person.email)}?subject=${encodeURIComponent(message.subject)}&body=${encodeURIComponent(message.body)}` : null;
  const profile = channel === "linkedin" ? person?.url ?? null : null;
  const pickTemplate = (value: string) => { setTemplate(value); setContactKey(current => current === "preset" ? current : undefined); reset(); };

  return <div className={styles.messages}>
    <div className={styles.messageOptions}>
      <label className={styles.inline}>Template
        <select value={custom ? template : kind!} onChange={e => pickTemplate(e.target.value)}>
          <optgroup label="Email">{templateKinds.filter(t => t.channel === "email").map(t => <option key={t.kind} value={t.kind}>{t.label}</option>)}</optgroup>
          <optgroup label="LinkedIn">{templateKinds.filter(t => t.channel === "linkedin").map(t => <option key={t.kind} value={t.kind}>{t.label}</option>)}</optgroup>
          {customs.length > 0 && <optgroup label="Your templates">{customs.map(t =>
            <option key={t.id} value={"custom:" + t.id}>{t.name}{t.channel === "linkedin" ? " (LinkedIn)" : ""}</option>)}</optgroup>}
        </select></label>
      {!custom && <div className={styles.segmented} role="group" aria-label="Tone">
        {(["casual", "formal"] as const).map(value => <Button key={value} size="sm" variant="quiet" aria-pressed={tone === value}
          onClick={() => { setTone(value); reset(); }}>{value === "casual" ? "Short & casual" : "Formal"}</Button>)}
      </div>}
    </div>
    <div className={styles.messageOptions}>
      {people.length > 0 && <label className={styles.inline}>To
        <select value={person ? person.key === "preset" ? "preset" : person.key : ""} onChange={e => { setContactKey(e.target.value); reset(); }}>
          <option value="">Nobody in particular</option>
          {people.map(p => <option key={p.key} value={p.key}>{p.name}{p.note}</option>)}
        </select></label>}
      <label className={styles.inline}>Sign as
        <input value={signature} maxLength={80} placeholder="Your name" onChange={e => {
          setSignature(e.target.value); reset();
          try { localStorage.setItem(SIGNATURE_KEY, e.target.value); } catch { /* Kept for this visit only. */ }
        }}/></label>
    </div>
    {channel === "email" && <Field label="Subject"><input value={message.subject} maxLength={200} onChange={e => setDraft({ ...message, subject: e.target.value })}/></Field>}
    <Field label="Message" hint={people.length ? undefined : "Add a contact in Edit details, or import your LinkedIn connections in Connections, to greet someone by name."}>
      <textarea ref={body} rows={8} value={message.body} aria-describedby={channel === "linkedin" ? counterId : undefined}
        onChange={e => setDraft({ ...message, body: e.target.value })}/></Field>
    <span className="ui-sr-only" role="status">{over ? `Over the ${LINKEDIN_NOTE_LIMIT}-character connection note limit.`
      : wentOver && channel === "linkedin" ? `Back within the ${LINKEDIN_NOTE_LIMIT}-character connection note limit.` : ""}</span>
    {channel === "linkedin" && <p className={outreach.hint} id={counterId}>
      <span className={`${outreach.counter} ${length > LINKEDIN_NOTE_LIMIT ? isNote ? outreach.overNote : outreach.over : ""}`}>{length} / {LINKEDIN_NOTE_LIMIT}</span>{" "}
      {length <= LINKEDIN_NOTE_LIMIT ? "Short enough for a connection request note."
        : isNote ? `Too long for a connection note: LinkedIn allows ${LINKEDIN_NOTE_LIMIT} characters (${LINKEDIN_PREMIUM_NOTE_LIMIT} with some Premium accounts). Shorten it before sending.`
        : `Over the ${LINKEDIN_NOTE_LIMIT}-character connection note limit. Fine as a message to someone you're already connected with.`}
    </p>}
    <div className={styles.messageActions}>
      {profile ? <a className="ui-button ui-button-primary ui-button-sm" href={profile} target="_blank" rel="noopener noreferrer" onClick={copyBeforeOpening}>
        <ExternalLink aria-hidden="true"/>Copy and open LinkedIn profile</a>
        : <Button variant="primary" size="sm" onClick={() => void copy(message.body, "Message")}><Copy aria-hidden="true"/>Copy message</Button>}
      {profile && <Button size="sm" onClick={() => void copy(message.body, "Message")}><Copy aria-hidden="true"/>Copy message</Button>}
      {channel === "email" && <Button size="sm" onClick={() => void copy(message.subject, "Subject")}>Copy subject</Button>}
      {mailto && <a className="ui-button ui-button-quiet ui-button-sm" href={mailto}><Mail aria-hidden="true"/>Open in email</a>}
      {draft && <Button size="sm" variant="quiet" onClick={reset}>Reset text</Button>}
      <span role="status" className={styles.copied}>{copied && <><Check aria-hidden="true"/>{copied}</>}</span>
    </div>
    {channel === "linkedin" && person && !person.url && <p className={outreach.hint}>No LinkedIn profile saved for {person.name}. Copy the message and find them on LinkedIn.</p>}
  </div>;
}
