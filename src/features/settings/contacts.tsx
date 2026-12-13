"use client";

import * as React from "react";
import type { z } from "zod";
import { Trash2, Upload, UserPlus } from "lucide-react";
import { api, apiPage, ApiFailure } from "../../client/api";
import type { Contact, ContactImportResult } from "../../contracts/types";
import { MAX_CSV_BYTES } from "../../shared/linkedin-csv";
import { Button, Field } from "../../ui/primitives";
import styles from "./outreach.module.css";

type ContactData = z.infer<typeof Contact>;
type ImportResult = z.infer<typeof ContactImportResult>;
type Page = { contacts: ContactData[]; total: number; linkedin: number };
const message = (error: unknown) => error instanceof Error ? error.message : "The request could not be completed.";
const DOWNLOAD_URL = "https://www.linkedin.com/mypreferences/d/download-my-data";
const SHOWN = 100;
const blank = { name: "", company: "", position: "", url: "", email: "" };
const plural = (n: number, word: string) => `${n.toLocaleString("en")} ${word}${n === 1 ? "" : "s"}`;

function Summary({ result, applied }: { result: ImportResult; applied: boolean }) {
  const verb = applied ? ["added", "updated"] : ["to add", "to update"];
  return <div className="settings-preview" role="status">
    <p><strong>{plural(result.added, "new contact")}</strong> {verb[0]}, {result.updated.toLocaleString("en")} {verb[1]}, {result.skipped.toLocaleString("en")} skipped (unchanged or missing a company).</p>
    {result.issues.length > 0 && <>
      <ul className={styles.issues}>{result.issues.slice(0, 5).map((issue, i) => <li key={i}>Row {issue.row}: {issue.message}</li>)}</ul>
      {result.issues.length > 5 && <p>and {result.issues.length - 5}{result.issues.length === 100 ? "+" : ""} more.</p>}
    </>}
  </div>;
}

/** The address book: LinkedIn connections imported from LinkedIn's own data export, plus people added by hand. */
export function ContactsPanel() {
  const [page, setPage] = React.useState<Page | null>(null);
  const [query, setQuery] = React.useState("");
  const [version, setVersion] = React.useState(0);
  const [csv, setCsv] = React.useState<{ name: string; text: string } | null>(null);
  const [result, setResult] = React.useState<{ value: ImportResult; applied: boolean } | null>(null);
  const [pending, setPending] = React.useState("");
  const [notice, setNotice] = React.useState("");
  const [form, setForm] = React.useState(blank);
  const [fields, setFields] = React.useState<Record<string, string>>({});
  const file = React.useRef<HTMLInputElement>(null);
  const scroller = React.useRef<HTMLDivElement>(null);
  const sentinel = React.useRef<HTMLLIElement>(null);
  const [loadingMore, setLoadingMore] = React.useState(false);
  /** The search and list version the shown page belongs to, so a late "load more" for an old search is dropped. */
  const pageKey = React.useRef("");

  React.useEffect(() => {
    const controller = new AbortController();
    const key = query.trim() + "|" + version;
    const timer = setTimeout(() => {
      apiPage<ContactData[]>("/api/contacts?" + new URLSearchParams({ q: query.trim(), limit: String(SHOWN) }), { signal: controller.signal })
        .then(body => {
          if (controller.signal.aborted) return;
          pageKey.current = key; setLoadingMore(false);
          setPage({ contacts: body.data, total: body.total ?? body.data.length, linkedin: (body as { linkedin?: number }).linkedin ?? 0 });
          scroller.current?.scrollTo({ top: 0 });
        }, error => { if (!controller.signal.aborted) setNotice(message(error)); });
    }, query ? 200 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, version]);

  const more = !!page && page.contacts.length < page.total;
  const loadMore = React.useCallback(async () => {
    if (!page || loadingMore || page.contacts.length >= page.total) return;
    const key = pageKey.current;
    setLoadingMore(true);
    try {
      const body = await apiPage<ContactData[]>("/api/contacts?" + new URLSearchParams({ q: query.trim(), limit: String(SHOWN), offset: String(page.contacts.length) }));
      if (pageKey.current !== key) return;
      setPage(current => {
        if (!current) return current;
        const seen = new Set(current.contacts.map(contact => contact.id));
        return { ...current, contacts: [...current.contacts, ...body.data.filter(contact => !seen.has(contact.id))], total: body.total ?? current.total };
      });
    } catch (error) { if (pageKey.current === key) setNotice(message(error)); }
    finally { if (pageKey.current === key) setLoadingMore(false); }
  }, [page, loadingMore, query]);

  // Loads the next page when the end of the list scrolls into view inside its window.
  React.useEffect(() => {
    const target = sentinel.current, root = scroller.current;
    if (!target || !root || !more || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) void loadMore(); }, { root, rootMargin: "240px" });
    observer.observe(target);
    return () => observer.disconnect();
  }, [more, loadMore]);

  async function upload(mode: "preview" | "apply", source = csv) {
    if (!source) return;
    setPending(mode); setNotice("");
    try {
      const value = await api<ImportResult>("/api/contacts/import" + (mode === "preview" ? "?preview=1" : ""), { method: "POST", body: JSON.stringify({ csv: source.text }) });
      setResult({ value, applied: mode === "apply" });
      if (mode === "apply") { setCsv(null); if (file.current) file.current.value = ""; setVersion(v => v + 1); }
    } catch (error) { setResult(null); setNotice(message(error)); }
    finally { setPending(""); }
  }

  async function choose(chosen: File | undefined) {
    setResult(null); setNotice(""); setCsv(null);
    if (!chosen) return;
    if (chosen.size > MAX_CSV_BYTES) { setNotice("The file is larger than 5 MB. Choose Connections.csv from the export, not the whole archive."); return; }
    let text: string;
    try { text = await chosen.text(); } catch { setNotice("The file could not be read."); return; }
    const source = { name: chosen.name, text };
    setCsv(source);
    await upload("preview", source);
  }

  async function add(event: React.FormEvent) {
    event.preventDefault();
    setPending("add"); setNotice(""); setFields({});
    const body = { name: form.name, company: form.company, position: form.position || null, url: form.url.trim() || null, email: form.email.trim() || null };
    try {
      const contact = await api<ContactData>("/api/contacts", { method: "POST", body: JSON.stringify(body) });
      setForm(blank); setNotice(`${contact.name} added.`); setVersion(v => v + 1);
    } catch (error) {
      if (error instanceof ApiFailure && error.fields) setFields(error.fields);
      setNotice(message(error));
    } finally { setPending(""); }
  }

  async function remove(contact: ContactData) {
    setPending("delete:" + contact.id); setNotice("");
    try { await api<unknown>("/api/contacts/" + contact.id, { method: "DELETE" }); setNotice(`${contact.name} removed.`); setVersion(v => v + 1); }
    catch (error) { setNotice(message(error)); }
    finally { setPending(""); }
  }

  async function removeImported() {
    if (!page || !window.confirm(`Remove all ${plural(page.linkedin, "imported LinkedIn contact")}? People you added by hand stay. This can't be undone, but you can import the file again.`)) return;
    setPending("clear"); setNotice("");
    try { await api<unknown>("/api/contacts?source=linkedin", { method: "DELETE" }); setResult(null); setNotice("Imported LinkedIn contacts removed."); setVersion(v => v + 1); }
    catch (error) { setNotice(message(error)); }
    finally { setPending(""); }
  }

  const set = (key: keyof typeof blank) => (e: React.ChangeEvent<HTMLInputElement>) => setForm(f => ({ ...f, [key]: e.target.value }));

  return <section className="settings-section" id="contacts" aria-labelledby="contacts-title">
    <div className="settings-section-heading"><div><h3 id="contacts-title">People you know</h3>
      <p>Import your LinkedIn connections to see who you know at each company and ask them for a referral. LinkedIn has no way for personal apps to read your connections, so Shortlist uses the file LinkedIn lets you download. It stays on your server.</p></div></div>
    <div className="settings-panel">
      <div className={styles.stack}>
        <div className={styles.split}>
          <div className={styles.stack}>
            <strong>Import from LinkedIn</strong>
            <ol className={styles.steps}>
              <li>Open LinkedIn’s <a href={DOWNLOAD_URL} target="_blank" rel="noopener noreferrer">Get a copy of your data</a> page (Settings &amp; Privacy › Data privacy).</li>
              <li>Choose <em>Want something in particular?</em>, tick <em>Connections</em> only, and select <em>Request archive</em>.</li>
              <li>LinkedIn emails you when it is ready, usually within an hour. Download and unzip it.</li>
              <li>Choose <em>Connections.csv</em> below, check the preview, then import. Import again any time to refresh; nobody is duplicated.</li>
            </ol>
            <p className={styles.note}>LinkedIn exports requested from December 20, 2026 are reported to leave out companies, positions and emails, so request yours before then if you can. Shortlist needs the company to match people to jobs, so an export without it imports no one; add those people by hand instead.</p>
          </div>
          <div className={styles.stack}>
            <Field label="Connections.csv" hint="Up to 5 MB. Emails appear only for connections who allow it.">
              <input ref={file} type="file" accept=".csv,text/csv" disabled={!!pending} onChange={e => void choose(e.target.files?.[0])} />
            </Field>
            {pending === "preview" && <p className={styles.note} role="status">Reading {csv?.name}…</p>}
            {result && <Summary result={result.value} applied={result.applied} />}
            {csv && result && !result.applied && <div className={styles.row}>
              <Button variant="primary" onClick={() => void upload("apply")} disabled={!!pending || (!result.value.added && !result.value.updated)}>
                <Upload aria-hidden="true" />{pending === "apply" ? "Importing…" : "Import"}</Button>
              <Button variant="quiet" onClick={() => { setCsv(null); setResult(null); if (file.current) file.current.value = ""; }} disabled={!!pending}>Cancel</Button>
            </div>}
          </div>
        </div>

        <form className={styles.stack} onSubmit={e => void add(e)} aria-labelledby="contact-add-title">
          <strong id="contact-add-title">Add someone by hand</strong>
          <div className={styles.grid}>
            <Field label="Name" error={fields.name}><input value={form.name} onChange={set("name")} maxLength={240} required /></Field>
            <Field label="Company" error={fields.company}><input value={form.company} onChange={set("company")} maxLength={240} required /></Field>
            <Field label="Position (optional)" error={fields.position}><input value={form.position} onChange={set("position")} maxLength={240} /></Field>
            <Field label="LinkedIn profile URL (optional)" error={fields.url}><input type="url" value={form.url} onChange={set("url")} placeholder="https://www.linkedin.com/in/…" /></Field>
            <Field label="Email (optional)" error={fields.email}><input type="email" value={form.email} onChange={set("email")} maxLength={320} /></Field>
          </div>
          <div className={styles.row}><Button type="submit" disabled={!!pending}><UserPlus aria-hidden="true" />{pending === "add" ? "Adding…" : "Add contact"}</Button></div>
        </form>

        <div className={styles.stack}>
          <div className={`${styles.row} ${styles.between}`}>
            <strong>{!page ? "Loading contacts…" : query.trim() ? `${page.total.toLocaleString("en")} ${page.total === 1 ? "match" : "matches"}`
              : plural(page.total, "contact") + (page.linkedin > 0 ? `, ${page.linkedin.toLocaleString("en")} from LinkedIn` : "")}</strong>
            {page && page.linkedin > 0 && <Button size="sm" variant="danger" onClick={() => void removeImported()} disabled={!!pending}>Remove imported LinkedIn contacts</Button>}
          </div>
          <input type="search" aria-label="Search contacts" placeholder="Search by name, company or position" value={query} onChange={e => setQuery(e.target.value)} maxLength={240} />
          {page && page.contacts.length > 0 && <div ref={scroller} className={styles.contactScroll} role="region" aria-label="Contacts list" tabIndex={0}>
          <ul className={`${styles.list} ${styles.unbounded}`} aria-label="Contacts">{page.contacts.map(contact => <li key={contact.id}>
            <div className={styles.who}><strong>{contact.name}</strong>
              <span>{[contact.position, contact.company, contact.source === "linkedin" ? "LinkedIn" : "Added by hand"].filter(Boolean).join(" · ")}</span>
              {(contact.url || contact.email) && <span>
                {contact.url && <a href={contact.url} target="_blank" rel="noopener noreferrer">LinkedIn profile</a>}
                {contact.url && contact.email && " · "}{contact.email}</span>}</div>
            <Button size="sm" variant="quiet" aria-label={`Remove ${contact.name}`} onClick={() => void remove(contact)} disabled={!!pending}><Trash2 aria-hidden="true" /></Button>
          </li>)}
            {more && <li ref={sentinel} className={styles.loadMore}><Button size="sm" variant="quiet" disabled={loadingMore} onClick={() => void loadMore()}>
              {loadingMore ? "Loading…" : `Load more (${(page.total - page.contacts.length).toLocaleString("en")} left)`}</Button></li>}
          </ul></div>}
          {page && page.contacts.length > 0 && <p className={styles.note} aria-live="polite">Showing {page.contacts.length.toLocaleString("en")} of {page.total.toLocaleString("en")}.</p>}
          {page && !page.total && <p className={styles.note}>{query.trim() ? "No one matches that search." : "No contacts yet."}</p>}
        </div>
        {notice && <p className="settings-feedback" role="status">{notice}</p>}
      </div>
    </div>
  </section>;
}
