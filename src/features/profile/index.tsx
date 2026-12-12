"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { FileText, Trash2, Upload } from "lucide-react";
import type { z } from "zod";
import { api } from "@/client/api";
import { Opportunity, type ProfileData, type ProfileInput, type Season } from "@/contracts/types";
import { ProfileEditor } from "@/features/onboarding";
import { MailSettings } from "@/features/settings/mail";
import { Button, Field } from "@/ui/primitives";
import { CountryPicker } from "@/features/onboarding/countries";
import { seasonOptions, typeLabels } from "./options";
import "./profile.css";

type Input = z.input<typeof ProfileInput>;
type SeasonData = z.infer<typeof Season>;
const message = (error: unknown) => error instanceof Error ? error.message : "The request could not be completed.";
const formatDate = (value: string) => new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(value));

/** Profile input without the server-managed fields. The resume is left out so a save never replaces it. */
function toInput(profile: ProfileData): Input {
  const { id: _id, createdAt: _created, resume: _resume, ...input } = profile;
  void _id; void _created; void _resume;
  return input;
}

export function ProfilePage({ profile: initial }: { profile: ProfileData }) {
  const router = useRouter();
  const [profile, setProfile] = useState(initial);
  // Bumped when the full editor saves, so the short forms above pick up its values.
  const [revision, setRevision] = useState(0);
  const saved = (next: ProfileData) => { setProfile(next); router.refresh(); };
  return <div className="pf-page">
    <ResumeCard profile={profile} onSaved={saved}/>
    <SearchCard key={"search" + revision} profile={profile} onSaved={saved}/>
    <AlertsCard key={"alerts" + revision} profile={profile} onSaved={saved}/>
    <details className="pf-more">
      <summary>All matching preferences</summary>
      <p>Keywords, companies, experience level, pay, reminders and quiet hours.</p>
      <ProfileEditor profile={profile} onSaved={next => { saved(next); setRevision(value => value + 1); }}/>
    </details>
  </div>;
}

function ResumeCard({ profile, onSaved }: { profile: ProfileData; onSaved: (profile: ProfileData) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const resume = profile.resume;
  async function upload(file: File) {
    setBusy(true); setStatus("");
    const form = new FormData(); form.append("file", file);
    try {
      const next = await api<ProfileData>(`/api/profiles/${profile.id}/resume`, { method: "POST", body: form });
      onSaved(next);
      setStatus(next.resume?.skills.length ? `Found ${next.resume.skills.length} skills. Job matches now use them.` : "Uploaded, but no skills we recognize were found. Add skills under All matching preferences.");
    } catch (error) { setStatus(message(error)); }
    finally { setBusy(false); if (input.current) input.current.value = ""; }
  }
  async function remove() {
    if (!window.confirm("Remove your resume? Matches will stop using its skills.")) return;
    setBusy(true); setStatus("");
    try { onSaved(await api<ProfileData>(`/api/profiles/${profile.id}/resume`, { method: "DELETE" })); setStatus("Resume removed."); }
    catch (error) { setStatus(message(error)); }
    finally { setBusy(false); }
  }
  return <section className="pf-card" aria-labelledby="pf-resume">
    <header><h2 id="pf-resume">Your resume</h2><p>Jobs are ranked by how well they fit the skills on your resume.</p></header>
    <input ref={input} className="ui-sr-only" type="file" accept=".pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
      aria-label="Resume file" onChange={event => { const file = event.currentTarget.files?.[0]; if (file) void upload(file); }}/>
    {resume ? <>
      <div className="pf-file"><FileText aria-hidden="true"/><div><strong>{resume.fileName}</strong><span>Uploaded {formatDate(resume.uploadedAt)} · {resume.skills.length} skills found</span></div></div>
      {resume.skills.length > 0 && <ul className="pf-chips" aria-label="Skills from your resume">{resume.skills.map(skill => <li key={skill}>{skill}</li>)}</ul>}
      <div className="pf-actions">
        <Button variant="secondary" disabled={busy} onClick={() => input.current?.click()}><Upload aria-hidden="true"/>{busy ? "Reading…" : "Replace"}</Button>
        <Button variant="quiet" disabled={busy} onClick={() => void remove()}><Trash2 aria-hidden="true"/>Remove</Button>
      </div>
    </> : <button type="button" className="pf-drop" disabled={busy} onClick={() => input.current?.click()}
      onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); const file = event.dataTransfer.files[0]; if (file) void upload(file); }}>
      <Upload aria-hidden="true"/><strong>{busy ? "Reading your resume…" : "Upload your resume"}</strong><span>PDF, Word (.docx) or text, up to 5 MB. Drop it here or click to choose.</span>
    </button>}
    <p className="pf-note">Shortlist keeps only the file name and the skills it finds. The file itself is read and discarded.</p>
    {status && <p className="pf-status" role="status">{status}</p>}
  </section>;
}

function SearchCard({ profile, onSaved }: { profile: ProfileData; onSaved: (profile: ProfileData) => void }) {
  const [season, setSeason] = useState(profile.season ? `${profile.season.term}-${profile.season.year}` : "");
  const [types, setTypes] = useState(profile.opportunities);
  const [roles, setRoles] = useState(profile.roles.join(", "));
  const [countries, setCountries] = useState(profile.countries);
  const [remoteOnly, setRemoteOnly] = useState(profile.remoteOnly);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!types.length) { setStatus("Choose at least one job type."); return; }
    const [term, year] = season.split("-");
    const target: SeasonData | null = term && year ? { term: term as SeasonData["term"], year: Number(year) } : null;
    setBusy(true); setStatus("");
    try {
      const next = await api<ProfileData>(`/api/profiles/${profile.id}`, { method: "PUT", body: JSON.stringify({
        ...toInput(profile), season: target, opportunities: types, countries, remoteOnly,
        roles: roles.split(/[,\n]/).map(role => role.trim()).filter(Boolean).slice(0, 100),
      }) });
      onSaved(next); setStatus("Saved. Job matches are updated.");
    } catch (error) { setStatus(message(error)); }
    finally { setBusy(false); }
  }
  return <form className="pf-card" aria-labelledby="pf-search" onSubmit={event => void submit(event)}>
    <header><h2 id="pf-search">What you’re looking for</h2><p>These decide which jobs rank highest and which ones you get emails about.</p></header>
    <div className="pf-grid">
      <Field label="Season" hint="Postings for another season or year are ranked lower."><select value={season} onChange={event => setSeason(event.target.value)}>
        <option value="">Any season</option>{seasonOptions().map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select></Field>
      <Field label="Roles" hint="Separate with commas, such as Software Engineer, Data Scientist."><input value={roles} onChange={event => setRoles(event.target.value)}/></Field>
    </div>
    <fieldset className="pf-types"><legend>Job types</legend>
      {Opportunity.options.map(type => <label key={type}><input type="checkbox" checked={types.includes(type)}
        onChange={event => setTypes(event.currentTarget.checked ? [...types, type] : types.filter(value => value !== type))}/>{typeLabels[type]}</label>)}
    </fieldset>
    <details className="pf-where"><summary>Where: {countries.length ? `${countries.length} ${countries.length === 1 ? "country" : "countries"}` : "Anywhere"}{remoteOnly ? " · remote only" : ""}</summary>
      <CountryPicker values={countries} onChange={setCountries}/>
      <label className="pf-inline"><input type="checkbox" checked={remoteOnly} onChange={event => setRemoteOnly(event.currentTarget.checked)}/>Remote jobs only</label>
    </details>
    <div className="pf-actions"><Button type="submit" variant="primary" disabled={busy}>{busy ? "Saving…" : "Save"}</Button>{status && <span className="pf-status" role="status">{status}</span>}</div>
  </form>;
}

function AlertsCard({ profile, onSaved }: { profile: ProfileData; onSaved: (profile: ProfileData) => void }) {
  const [email, setEmail] = useState(profile.preferences.email ?? "");
  const [frequency, setFrequency] = useState(profile.preferences.frequency);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setStatus("");
    try {
      const input = toInput(profile);
      const next = await api<ProfileData>(`/api/profiles/${profile.id}`, { method: "PUT", body: JSON.stringify({
        ...input, preferences: { ...input.preferences, email: email.trim() || null, frequency },
      }) });
      onSaved(next); setStatus(email.trim() ? "Saved. New matching postings will be emailed to you." : "Saved. Email alerts are off.");
    } catch (error) { setStatus(message(error)); }
    finally { setBusy(false); }
  }
  return <section className="pf-card" aria-labelledby="pf-alerts">
    <header><h2 id="pf-alerts">Email alerts</h2><p>When a company opens a role that matches you well (70% or more), Shortlist emails you. Roles already open when a source is first added don’t trigger emails.</p></header>
    <form className="pf-grid" onSubmit={event => void submit(event)}>
      <Field label="Send alerts to" hint="Leave blank to turn email off."><input type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)}/></Field>
      <Field label="How often"><select value={frequency} onChange={event => setFrequency(event.target.value as typeof frequency)}>
        <option value="instant">As soon as a match is posted</option><option value="daily">Daily digest at 9:00</option><option value="weekly">Weekly digest, Mondays</option>
      </select></Field>
      <div className="pf-actions"><Button type="submit" variant="primary" disabled={busy}>{busy ? "Saving…" : "Save"}</Button>{status && <span className="pf-status" role="status">{status}</span>}</div>
    </form>
    <details className="pf-mail"><summary>Email setup and test</summary><MailSettings profile={profile}/></details>
  </section>;
}
