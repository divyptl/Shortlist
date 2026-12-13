"use client";

import * as React from "react";
import { EyeOff } from "lucide-react";
import type { z } from "zod";
import type { HiddenCompany } from "../../contracts/types";
import { Button, Field } from "../../ui/primitives";
import { api } from "@/client/api";

type Hidden = z.infer<typeof HiddenCompany>;
const message = (error: unknown) => error instanceof Error ? error.message : "The request could not be completed.";
const formatDate = (value: string) => new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(value));

/** Companies hidden for one profile. Their jobs stay out of Jobs, Today and job emails until unhidden. */
export function HiddenPanel({ profileId }: { profileId: string }) {
  const [companies, setCompanies] = React.useState<Hidden[] | null>(null);
  const [name, setName] = React.useState("");
  const [busy, setBusy] = React.useState<string | null>(null);
  const [error, setError] = React.useState("");
  const [status, setStatus] = React.useState("");
  const base = `/api/companies/hidden?profileId=${encodeURIComponent(profileId)}`;

  const load = React.useCallback(async () => {
    try { setCompanies(await api<Hidden[]>(base)); setError(""); }
    catch (cause) { setError(message(cause)); }
  }, [base]);
  React.useEffect(() => { void load(); }, [load]);

  async function hide(event: React.FormEvent) {
    event.preventDefault();
    const company = name.trim();
    if (!company) return;
    if (company.length > 240) { setError("Company names can be up to 240 characters."); return; }
    setBusy("add"); setError(""); setStatus("");
    try {
      const added = await api<Hidden>("/api/companies/hidden", { method: "POST", body: JSON.stringify({ profileId, company }) });
      setName(""); setStatus(`Jobs at ${added.company} are hidden.`);
      await load();
    } catch (cause) { setError(message(cause)); }
    finally { setBusy(null); }
  }

  async function unhide(company: Hidden) {
    setBusy(company.companyKey); setError(""); setStatus("");
    try {
      await api<unknown>(`${base}&company=${encodeURIComponent(company.companyKey)}`, { method: "DELETE" });
      setCompanies(list => list?.filter(item => item.companyKey !== company.companyKey) ?? null);
      setStatus(`Jobs at ${company.company} show again.`);
    } catch (cause) { setError(message(cause)); }
    finally { setBusy(null); }
  }

  return <section className="settings-section" aria-labelledby="hidden-settings-title">
    <div className="settings-section-heading"><div><h3 id="hidden-settings-title">Hidden jobs and companies</h3>
      <p>In Jobs, use Not interested to hide one job, or the Hide button with the company name to hide every job from that company. Hidden jobs stay out of Jobs, Today and job emails for this profile. Jobs you are tracking stay in your pipeline.</p></div></div>
    <div className="settings-panel settings-mail">
      {error && <p className="settings-error" role="alert">{error}</p>}
      {companies === null ? !error && <p className="settings-muted">Loading hidden companies…</p>
        : companies.length === 0 ? <p className="settings-muted">No companies are hidden.</p>
        : <ul className="settings-source-list" aria-label="Hidden companies">{companies.map(company => <li key={company.companyKey} className="settings-source-row">
          <div className="settings-source-copy"><strong>{company.company}</strong><span>Hidden {formatDate(company.hiddenAt)}. Also hides the same company under similar names, such as {company.company} Inc.</span></div>
          <div className="settings-source-actions"><Button variant="secondary" disabled={busy !== null} aria-label={`Unhide ${company.company}`} onClick={() => void unhide(company)}>
            {busy === company.companyKey ? "Unhiding…" : "Unhide"}</Button></div>
        </li>)}</ul>}
      <form className="settings-hide-company" onSubmit={event => void hide(event)}>
        <Field label="Hide a company" hint="Every job from this company is hidden for this profile.">
          <input value={name} maxLength={240} onChange={event => setName(event.target.value)} placeholder="Company name"/></Field>
        <Button type="submit" disabled={busy !== null || !name.trim()}><EyeOff aria-hidden="true"/>{busy === "add" ? "Hiding…" : "Hide"}</Button>
      </form>
      {status && <p className="settings-feedback" role="status">{status}</p>}
    </div>
  </section>;
}
