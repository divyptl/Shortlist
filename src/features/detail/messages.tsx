"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, Mail } from "lucide-react";
import { Button, Field } from "@/ui/primitives";
import { renderTemplate, suggestedKind, templateKinds, type TemplateKind, type Tone } from "./templates";
import styles from "./detail.module.css";

type Contact = { name: string; email: string | null; referral: boolean };
export type MessageSource = {
  title: string; company: string; stage: string; contacts: Contact[];
  history: Array<{ to: string; at: string }>; events: Array<{ kind: string; startsAt: string }>;
};
const SIGNATURE_KEY = "shortlist.v1.messages.signature";

function pickContact(kind: TemplateKind, contacts: Contact[]) {
  if (kind === "referral") return contacts.findIndex(c => c.referral) >= 0 ? contacts.findIndex(c => c.referral) : 0;
  const recruiter = contacts.findIndex(c => !c.referral);
  return recruiter >= 0 ? recruiter : 0;
}

/** Copies through a hidden text area. Works on plain-http self-hosted addresses where the Clipboard API is unavailable. */
function legacyCopy(text: string) {
  const area = document.createElement("textarea");
  area.value = text; area.setAttribute("readonly", ""); area.style.position = "fixed"; area.style.opacity = "0";
  document.body.append(area); area.select();
  try { return document.execCommand("copy"); } catch { return false; } finally { area.remove(); }
}

/** Follow-up, referral and thank-you messages filled from the application. Edit, then copy or open in your mail app. */
export function MessageTemplates({ source, initialKind, onCopied }: { source: MessageSource; initialKind?: TemplateKind; onCopied?: () => void }) {
  const now = useMemo(() => Date.now(), []);
  const appliedAt = source.history.find(t => t.to === "Applied")?.at ?? null;
  const interviewAt = [...source.events].filter(e => e.kind === "interview" && Date.parse(e.startsAt) <= now)
    .sort((a, b) => b.startsAt.localeCompare(a.startsAt))[0]?.startsAt ?? null;
  const [kind, setKind] = useState<TemplateKind>(initialKind ?? suggestedKind(source.stage, interviewAt, now));
  const [tone, setTone] = useState<Tone>("casual");
  const [contact, setContact] = useState(() => pickContact(kind, source.contacts));
  const [signature, setSignature] = useState("");
  const [draft, setDraft] = useState<{ subject: string; body: string } | null>(null);
  const [copied, setCopied] = useState("");
  const body = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { try { setSignature(localStorage.getItem(SIGNATURE_KEY) ?? ""); } catch { /* Signing is optional. */ } }, []);

  const person = source.contacts[contact];
  const generated = renderTemplate(kind, tone, { title: source.title, company: source.company, contactName: person?.name,
    signature, appliedAt, interviewAt, now });
  const message = draft ?? generated;
  const reset = () => { setDraft(null); setCopied(""); };

  async function copy(text: string, what: string) {
    try { await navigator.clipboard.writeText(text); setCopied(what + " copied."); onCopied?.(); return; }
    catch { /* The Clipboard API needs https or localhost; try the older copy command below. */ }
    if (legacyCopy(text)) { setCopied(what + " copied."); onCopied?.(); return; }
    body.current?.select(); setCopied("Copy was blocked. The message is selected: press Ctrl+C or ⌘C.");
  }
  const mailto = person?.email ? `mailto:${encodeURIComponent(person.email)}?subject=${encodeURIComponent(message.subject)}&body=${encodeURIComponent(message.body)}` : null;

  return <div className={styles.messages}>
    <div className={styles.segmented} role="group" aria-label="Message type">
      {templateKinds.map(t => <Button key={t.kind} size="sm" variant="quiet" aria-pressed={kind === t.kind}
        onClick={() => { setKind(t.kind); setContact(pickContact(t.kind, source.contacts)); reset(); }}>{t.label}</Button>)}
    </div>
    <div className={styles.messageOptions}>
      <div className={styles.segmented} role="group" aria-label="Tone">
        {(["casual", "formal"] as const).map(value => <Button key={value} size="sm" variant="quiet" aria-pressed={tone === value}
          onClick={() => { setTone(value); reset(); }}>{value === "casual" ? "Short & casual" : "Formal"}</Button>)}
      </div>
      {source.contacts.length > 1 && <label className={styles.inline}>To
        <select value={contact} onChange={e => { setContact(Number(e.target.value)); reset(); }}>
          {source.contacts.map((c, i) => <option key={i} value={i}>{c.name}{c.referral ? " (referral)" : ""}</option>)}
        </select></label>}
      <label className={styles.inline}>Sign as
        <input value={signature} maxLength={80} placeholder="Your name" onChange={e => {
          setSignature(e.target.value); reset();
          try { localStorage.setItem(SIGNATURE_KEY, e.target.value); } catch { /* Kept for this visit only. */ }
        }}/></label>
    </div>
    <Field label="Subject"><input value={message.subject} maxLength={200} onChange={e => setDraft({ ...message, subject: e.target.value })}/></Field>
    <Field label="Message" hint={source.contacts.length ? undefined : "Add a contact in Edit details to greet them by name."}>
      <textarea ref={body} rows={8} value={message.body} onChange={e => setDraft({ ...message, body: e.target.value })}/></Field>
    <div className={styles.messageActions}>
      <Button variant="primary" size="sm" onClick={() => void copy(message.body, "Message")}><Copy aria-hidden="true"/>Copy message</Button>
      <Button size="sm" onClick={() => void copy(message.subject, "Subject")}>Copy subject</Button>
      {mailto && <a className="ui-button ui-button-quiet ui-button-sm" href={mailto}><Mail aria-hidden="true"/>Open in email</a>}
      {draft && <Button size="sm" variant="quiet" onClick={reset}>Reset text</Button>}
      <span role="status" className={styles.copied}>{copied && <><Check aria-hidden="true"/>{copied}</>}</span>
    </div>
  </div>;
}
