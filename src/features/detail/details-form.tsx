"use client";

import { useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Details, type ApplicationData } from "@/contracts/types";
import { Button, Field, LabeledSelect } from "@/ui/primitives";
import styles from "./detail.module.css";

type Values = ApplicationData["details"];
export function DetailsForm({ initial, busy, onCancel, onSave }:
  { initial: Values; busy: boolean; onCancel: () => void; onSave: (value: Values) => void }) {
  const [contacts, setContacts] = useState(() => initial.contacts.map((c, index) => ({ ...c, key: String(index) })));
  const [period, setPeriod] = useState(initial.pay?.period ?? "year");
  const [error, setError] = useState("");
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const value = (key: string) => String(form.get(key) ?? "").trim();
    const parsed = Details.safeParse({ notes: String(form.get("notes") ?? ""), resumeVersion: value("resume") || null,
      contacts: contacts.map(({ key }) => ({ name: value("name-" + key), email: value("email-" + key) || null, referral: form.has("referral-" + key) })),
      links: value("links").split(/\r?\n/).map(link => link.trim()).filter(Boolean),
      pay: value("amount") ? { amount: Number(value("amount")), currency: value("currency").toUpperCase(), period } : null });
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      setError(issue?.path[0] === "links" ? "Enter one complete http or https URL per line, up to 50 links." :
        (issue?.path.join(" · ") ?? "Application details") + " — " + (issue?.message ?? "Check this value."));
      return;
    }
    setError(""); onSave(parsed.data);
  }
  return <form onSubmit={submit} className={styles.form}>
    <Field label="Notes"><textarea name="notes" rows={4} defaultValue={initial.notes} maxLength={100000} /></Field>
    <Field label="Resume version"><input name="resume" maxLength={240} defaultValue={initial.resumeVersion ?? ""} /></Field>
    <fieldset><legend>Compensation</legend><div className={styles.inputs}>
      <Field label="Amount"><input name="amount" type="number" min={0} step="any" defaultValue={initial.pay?.amount} /></Field>
      <Field label="Currency"><input name="currency" maxLength={3} pattern="[a-zA-Z]{3}" title="Three-letter currency code" defaultValue={initial.pay?.currency ?? "USD"} /></Field>
      <LabeledSelect label="Period" value={period} onValueChange={v => setPeriod(v as typeof period)} options={["hour","month","year","total"].map(v => ({ value: v, label: v }))} />
    </div></fieldset>
    <fieldset><legend>Contacts</legend>
      {contacts.map((c, i) => <div key={c.key} className={styles.contactRow}>
        <div className={styles.inputs}><Field label={"Contact " + (i + 1) + " name"}><input name={"name-" + c.key} defaultValue={c.name} maxLength={240} required /></Field>
        <Field label="Email"><input name={"email-" + c.key} type="email" defaultValue={c.email ?? ""} /></Field></div>
        <div className={styles.actions}><label><input type="checkbox" name={"referral-" + c.key} defaultChecked={c.referral} /> Referral</label>
          <Button size="sm" variant="quiet" aria-label={"Remove contact " + (i + 1)} onClick={() => setContacts(contacts.filter(item => item.key !== c.key))}><Trash2 aria-hidden="true" /> Remove</Button></div>
      </div>)}
      <Button size="sm" disabled={contacts.length >= 100} onClick={() => setContacts([...contacts, { key: crypto.randomUUID(), name: "", email: null, referral: false }])}><Plus aria-hidden="true" /> Add contact</Button>
    </fieldset>
    <Field label="Additional links" hint="One URL per line."><textarea name="links" rows={3} defaultValue={initial.links.join("\n")} /></Field>
    {error && <p className={styles.error} role="alert">{error}</p>}
    <div className={styles.footer}><Button disabled={busy} onClick={onCancel}>Cancel</Button><Button variant="primary" type="submit" disabled={busy}>Save details</Button></div>
  </form>;
}
