"use client";

import * as React from "react";
import type { z } from "zod";
import { Copy, Pencil, Plus, Trash2 } from "lucide-react";
import { api, ApiFailure } from "../../client/api";
import type { MessageTemplate } from "../../contracts/types";
import { builtinSource, characters, LINKEDIN_NOTE_LIMIT, LINKEDIN_PREMIUM_NOTE_LIMIT, placeholders, renderCustom, sampleValues,
  templateKinds, type Channel, type TemplateKind, type Tone } from "../detail/templates";
import { Button, Field } from "../../ui/primitives";
import styles from "./outreach.module.css";

type Template = z.infer<typeof MessageTemplate>;
type Draft = { id: string | null; name: string; channel: Channel; subject: string; body: string };
const message = (error: unknown) => error instanceof Error ? error.message : "The request could not be completed.";
const BODY_LIMIT = 5000;

function Editor({ draft, onCancel, onSaved }: { draft: Draft; onCancel: () => void; onSaved: (saved: Template) => void }) {
  const [value, setValue] = React.useState(draft);
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState("");
  const [fields, setFields] = React.useState<Record<string, string>>({});
  const body = React.useRef<HTMLTextAreaElement>(null);
  const subject = React.useRef<HTMLInputElement>(null);
  const lastFocused = React.useRef<"body" | "subject">("body");
  const preview = renderCustom({ subject: value.channel === "email" ? value.subject : null, body: value.body }, sampleValues);
  const length = characters(preview.body);

  // Inserts at the cursor of the field last used, keeping the cursor after the placeholder.
  function insert(name: string) {
    const token = `{${name}}`;
    const target = value.channel === "email" && lastFocused.current === "subject" ? subject.current : body.current;
    const key = target === subject.current ? "subject" : "body";
    const current = value[key];
    const start = target?.selectionStart ?? current.length, end = target?.selectionEnd ?? current.length;
    setValue(v => ({ ...v, [key]: current.slice(0, start) + token + current.slice(end) }));
    requestAnimationFrame(() => { target?.focus(); target?.setSelectionRange(start + token.length, start + token.length); });
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setPending(true); setError(""); setFields({});
    const payload = { name: value.name, channel: value.channel, subject: value.channel === "email" ? value.subject || null : null, body: value.body };
    try {
      const saved = await api<Template>(value.id ? "/api/templates/" + value.id : "/api/templates",
        { method: value.id ? "PATCH" : "POST", body: JSON.stringify(payload) });
      onSaved(saved);
    } catch (e) {
      if (e instanceof ApiFailure && e.fields) setFields(e.fields);
      setError(message(e));
    } finally { setPending(false); }
  }

  return <form className={styles.stack} onSubmit={e => void save(e)} aria-labelledby="template-editor-title">
    <strong id="template-editor-title">{value.id ? "Edit template" : "New template"}</strong>
    <div className={styles.grid}>
      <Field label="Name" error={fields.name}><input value={value.name} maxLength={240} required onChange={e => setValue(v => ({ ...v, name: e.target.value }))} /></Field>
      <Field label="Sent by" error={fields.channel}>
        <select value={value.channel} onChange={e => setValue(v => ({ ...v, channel: e.target.value as Channel }))}>
          <option value="email">Email</option><option value="linkedin">LinkedIn</option>
        </select></Field>
    </div>
    {value.channel === "email" && <Field label="Subject" error={fields.subject}>
      <input ref={subject} value={value.subject} maxLength={240} onFocus={() => { lastFocused.current = "subject"; }}
        onChange={e => setValue(v => ({ ...v, subject: e.target.value }))} /></Field>}
    <div className={styles.stack}>
      <div className={styles.chips} role="group" aria-label="Insert a placeholder">
        {placeholders.map(p => <button key={p.name} type="button" className={styles.chip} title={p.hint} onClick={() => insert(p.name)}>{`{${p.name}}`}</button>)}
      </div>
      <Field label="Message" error={fields.body} hint="A missing value drops its parenthetical or trailing clause. Add a fallback after a bar: {firstName|there}.">
        <textarea ref={body} rows={9} value={value.body} maxLength={BODY_LIMIT} required onFocus={() => { lastFocused.current = "body"; }}
          onChange={e => setValue(v => ({ ...v, body: e.target.value }))} /></Field>
      <span className={styles.counter}>{value.channel === "linkedin"
        ? <span className={length > LINKEDIN_NOTE_LIMIT ? styles.over : undefined}>{length} / {LINKEDIN_NOTE_LIMIT} with the sample below.{" "}
          {length > LINKEDIN_NOTE_LIMIT ? `Too long for a connection note (${LINKEDIN_NOTE_LIMIT} characters, ${LINKEDIN_PREMIUM_NOTE_LIMIT} with some Premium accounts); fine for a message to an existing connection.` : "Fits a connection note."}</span>
        : `${characters(value.body)} / ${BODY_LIMIT}`}</span>
    </div>
    <div className={styles.stack}>
      <strong>Preview with sample details</strong>
      <pre className={styles.preview}>{value.channel === "email" && preview.subject ? `Subject: ${preview.subject}\n\n` : ""}{preview.body || " "}</pre>
    </div>
    {error && <p className="settings-error" role="alert">{error}</p>}
    <div className={styles.row}>
      <Button type="submit" variant="primary" disabled={pending}>{pending ? "Saving…" : "Save template"}</Button>
      <Button variant="quiet" onClick={onCancel} disabled={pending}>Cancel</Button>
    </div>
  </form>;
}

/** `busy`: a template is open in the editor, so duplicating would replace it and lose unsaved changes. */
function Builtin({ kind, label, channel, busy, onDuplicate }: { kind: TemplateKind; label: string; channel: Channel; busy: boolean; onDuplicate: (tone: Tone) => void }) {
  const [open, setOpen] = React.useState(false);
  return <li>
    <div className={`${styles.who} ${styles.grow}`}><strong>{label}</strong><span>{channel === "email" ? "Email" : "LinkedIn"} · built in</span>
      {open && <div className={styles.split}>{(["casual", "formal"] as const).map(tone => {
        const source = builtinSource(kind, tone);
        return <div key={tone} className={styles.stack}>
          <pre className={styles.preview}>{source.subject ? `Subject: ${source.subject}\n\n` : ""}{source.body}</pre>
          <div className={styles.row}><Button size="sm" disabled={busy} onClick={() => onDuplicate(tone)}><Copy aria-hidden="true" />Duplicate {tone === "casual" ? "short & casual" : "formal"} to edit</Button></div>
        </div>;
      })}</div>}
    </div>
    <div className={styles.row}>
      <Button size="sm" variant="quiet" aria-expanded={open} onClick={() => setOpen(o => !o)}>{open ? "Hide" : "View"}</Button>
      {!open && <Button size="sm" disabled={busy} onClick={() => onDuplicate("casual")}><Copy aria-hidden="true" />Duplicate to edit</Button>}
    </div>
  </li>;
}

/** Built-in message templates to view and copy, and your own templates with placeholders, used in each job's messages. */
export function TemplatesPanel() {
  const [templates, setTemplates] = React.useState<Template[] | null>(null);
  const [editing, setEditing] = React.useState<Draft | null>(null);
  const [opened, setOpened] = React.useState(0);
  const [notice, setNotice] = React.useState("");
  const [pending, setPending] = React.useState("");
  const editor = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const controller = new AbortController();
    api<Template[]>("/api/templates", { signal: controller.signal })
      .then(list => { if (!controller.signal.aborted) setTemplates(list); }, error => { if (!controller.signal.aborted) setNotice(message(error)); });
    return () => controller.abort();
  }, []);

  function open(draft: Draft) {
    setEditing(draft); setOpened(n => n + 1); setNotice("");
    requestAnimationFrame(() => editor.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
  }
  function duplicate(kind: TemplateKind, tone: Tone) {
    const source = builtinSource(kind, tone);
    open({ id: null, name: source.name, channel: source.channel, subject: source.subject ?? "", body: source.body });
  }
  function saved(template: Template) {
    setTemplates(list => {
      const rest = (list ?? []).filter(t => t.id !== template.id);
      return [...rest, template].sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
    });
    setNotice(`${template.name} saved. Pick it under Template in any job's messages.`); setEditing(null);
  }
  async function remove(template: Template) {
    if (!window.confirm(`Delete the template “${template.name}”? This can't be undone.`)) return;
    setPending(template.id); setNotice("");
    try {
      await api<unknown>("/api/templates/" + template.id, { method: "DELETE" });
      setTemplates(list => (list ?? []).filter(t => t.id !== template.id));
      if (editing?.id === template.id) setEditing(null);
      setNotice(`${template.name} deleted.`);
    } catch (error) { setNotice(message(error)); }
    finally { setPending(""); }
  }

  return <section className="settings-section" id="templates" aria-labelledby="templates-title">
    <div className="settings-section-heading"><div><h3 id="templates-title">Message templates</h3>
      <p>Follow-ups, referral asks and LinkedIn notes, filled in from each job. Write your own with placeholders such as {"{firstName}"} and {"{company}"}, or start from a built-in.</p></div>
      <Button onClick={() => open({ id: null, name: "", channel: "email", subject: "", body: "" })} disabled={!!editing}><Plus aria-hidden="true" />New template</Button></div>
    <div className="settings-panel">
      <div className={styles.stack}>
        {editing && <p className={styles.note}>Save or cancel this template to edit or duplicate another.</p>}
        {editing && <div ref={editor}><Editor key={opened} draft={editing} onCancel={() => setEditing(null)} onSaved={saved} /></div>}
        <div className={styles.stack}>
          <strong>Your templates</strong>
          {templates === null ? <p className={styles.note}>Loading…</p>
            : !templates.length ? <p className={styles.note}>None yet. Duplicate a built-in below or create a new one.</p>
            : <ul className={styles.list} aria-label="Your templates">{templates.map(t => <li key={t.id}>
              <div className={styles.who}><strong>{t.name}</strong><span>{t.channel === "email" ? `Email${t.subject ? " · " + t.subject : ""}` : "LinkedIn"}</span></div>
              <div className={styles.row}>
                <Button size="sm" variant="quiet" disabled={!!editing} onClick={() => open({ id: t.id, name: t.name, channel: t.channel, subject: t.subject ?? "", body: t.body })}
                  aria-label={`Edit ${t.name}`}><Pencil aria-hidden="true" /></Button>
                <Button size="sm" variant="quiet" onClick={() => void remove(t)} disabled={pending === t.id} aria-label={`Delete ${t.name}`}><Trash2 aria-hidden="true" /></Button>
              </div></li>)}</ul>}
        </div>
        <div className={styles.stack}>
          <strong>Built in</strong>
          <ul className={`${styles.list} ${styles.unbounded}`} aria-label="Built-in templates">{templateKinds.map(t =>
            <Builtin key={t.kind} kind={t.kind} label={t.label} channel={t.channel} busy={!!editing} onDuplicate={tone => duplicate(t.kind, tone)} />)}</ul>
        </div>
        {notice && <p className="settings-feedback" role="status">{notice}</p>}
      </div>
    </div>
  </section>;
}
