"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { FileText, Plus, Trash2, Upload, X } from "lucide-react";
import type { z } from "zod";
import { api } from "@/client/api";
import { type AlertPreview, Opportunity, type ProfileData, type ProfileInput, type Season } from "@/contracts/types";
import { ProfileEditor } from "@/features/onboarding";
import { MailSettings } from "@/features/settings/mail";
import { Button, Field } from "@/ui/primitives";
import { CountryPicker } from "@/features/onboarding/countries";
import { companyList, companyProblem, reportLabels, seasonOptions, typeLabels } from "./options";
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
  // Bumped when a short form saves, so the full editor never sends back values from before that save.
  const [editorRevision, setEditorRevision] = useState(0);
  const saved = (next: ProfileData) => { setProfile(next); router.refresh(); };
  const savedShort = (next: ProfileData) => { saved(next); setEditorRevision(value => value + 1); };
  return <div className="pf-page">
    <ResumeCard profile={profile} onSaved={saved} onSkillsSaved={savedShort}/>
    <SearchCard key={"search" + revision} profile={profile} onSaved={savedShort}/>
    <AlertsCard key={"alerts" + revision} profile={profile} onSaved={savedShort}/>
    <details className="pf-more">
      <summary>All matching preferences</summary>
      <p>Keywords, companies, experience level, pay, reminders and quiet hours.</p>
      <ProfileEditor key={"editor" + editorRevision} profile={profile} onSaved={next => { saved(next); setRevision(value => value + 1); }}/>
    </details>
  </div>;
}

function ResumeCard({ profile, onSaved, onSkillsSaved }: { profile: ProfileData; onSaved: (profile: ProfileData) => void; onSkillsSaved: (profile: ProfileData) => void }) {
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
      setStatus(next.resume?.skills.length ? `Found ${next.resume.skills.length} skills. Job matches now use them.` : "Uploaded, but no skills we recognize were found. Add yours below.");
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
    <SkillAdder profile={profile} onSaved={onSkillsSaved}/>
    <p className="pf-note">Shortlist keeps only the file name and the skills it finds. The file itself is read and discarded.</p>
    {status && <p className="pf-status" role="status">{status}</p>}
  </section>;
}

const MAX_SKILLS = 100;
const sameSkill = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Skills you add yourself. They count for matching alongside the resume's, and stay when the resume is replaced or removed. */
function SkillAdder({ profile, onSaved }: { profile: ProfileData; onSaved: (profile: ProfileData) => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const fromResume = profile.resume?.skills ?? [];
  async function save(skills: string[], done: string) {
    setBusy(true); setStatus("");
    try { onSaved(await api<ProfileData>(`/api/profiles/${profile.id}`, { method: "PUT", body: JSON.stringify({ ...toInput(profile), skills }) })); setStatus(done); return true; }
    catch (error) { setStatus(message(error)); return false; }
    finally { setBusy(false); }
  }
  async function add(event: FormEvent) {
    event.preventDefault();
    const typed = [...new Set(text.split(",").map(skill => skill.trim()).filter(Boolean))];
    if (!typed.length) { setStatus("Type a skill first."); return; }
    if (typed.some(skill => skill.length > 240)) { setStatus("Each skill can be up to 240 characters."); return; }
    const fresh = typed.filter(skill => !profile.skills.some(have => sameSkill(have, skill)) && !fromResume.some(have => sameSkill(have, skill)));
    if (!fresh.length) { setStatus(typed.length === 1 ? `${typed[0]} is already in your skills.` : "Those are already in your skills."); return; }
    if (profile.skills.length + fresh.length > MAX_SKILLS) { setStatus(`You can add up to ${MAX_SKILLS} skills. Remove some first.`); return; }
    if (await save([...profile.skills, ...fresh], `Added ${fresh.join(", ")}. Job matches are updated.`)) setText("");
  }
  return <div className="pf-skills">
    <h3 id="pf-own-skills">Skills you added</h3>
    {profile.skills.length > 0 ? <ul className="pf-chips" aria-labelledby="pf-own-skills">{profile.skills.map(skill => <li key={skill} className="pf-chip-removable">{skill}
      <button type="button" disabled={busy} aria-label={`Remove ${skill}`} onClick={() => void save(profile.skills.filter(have => have !== skill), `Removed ${skill}. Job matches are updated.`)}><X aria-hidden="true"/></button></li>)}</ul>
      : <p className="pf-note">{profile.resume ? "Missing something from your resume? Add it here." : "Add your skills here, or upload a resume to find them."}</p>}
    <form className="pf-skill-form" onSubmit={event => void add(event)}>
      <Field label="Add skills"><input value={text} maxLength={2000} disabled={busy} aria-describedby="pf-skill-hint" onChange={event => setText(event.target.value)}/></Field>
      <Button type="submit" variant="secondary" disabled={busy}><Plus aria-hidden="true"/>{busy ? "Saving…" : "Add"}</Button>
    </form>
    <p className="pf-note" id="pf-skill-hint">Separate several with commas, such as Docker, Figma, Public speaking.</p>
    {status && <p className="pf-status" role="status">{status}</p>}
  </div>;
}

function SearchCard({ profile, onSaved }: { profile: ProfileData; onSaved: (profile: ProfileData) => void }) {
  const [season, setSeason] = useState(profile.season ? `${profile.season.term}-${profile.season.year}` : "");
  const [types, setTypes] = useState(profile.opportunities);
  const [roles, setRoles] = useState(profile.roles.join(", "));
  const [countries, setCountries] = useState(profile.countries);
  const [remoteOnly, setRemoteOnly] = useState(profile.remoteOnly);
  const [graduation, setGraduation] = useState(profile.graduationYear === null ? "" : String(profile.graduationYear));
  const [degree, setDegree] = useState<string>(profile.degree ?? "");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!types.length) { setStatus("Choose at least one job type."); return; }
    if (graduation.trim() && !wholeNumber(graduation, 1900, 2200)) { setStatus("Enter your graduation year as four digits, such as 2028."); return; }
    const [term, year] = season.split("-");
    const target: SeasonData | null = term && year ? { term: term as SeasonData["term"], year: Number(year) } : null;
    setBusy(true); setStatus("");
    try {
      const next = await api<ProfileData>(`/api/profiles/${profile.id}`, { method: "PUT", body: JSON.stringify({
        ...toInput(profile), season: target, opportunities: types, countries, remoteOnly,
        graduationYear: graduation.trim() ? Number(graduation) : null, degree: degree || null,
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
        <option value="">Any season</option>{seasonOptions(new Date(), season).map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select></Field>
      <Field label="Roles" hint="Separate with commas, such as Software Engineer, Data Scientist."><input value={roles} onChange={event => setRoles(event.target.value)}/></Field>
      <Field label="Graduation year" hint="Jobs for students graduating in other years rank lower."><input inputMode="numeric" maxLength={4} placeholder="2028" value={graduation} onChange={event => setGraduation(event.target.value)}/></Field>
      <Field label="Degree" hint="Jobs that ask for a different degree, such as a PhD, rank lower."><select value={degree} onChange={event => setDegree(event.target.value)}>
        <option value="">Not set</option><option value="bachelor">Bachelor’s</option><option value="master">Master’s</option><option value="phd">PhD</option>
      </select></Field>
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

const splitList = (value: string) => [...new Set(value.split(/[,\n]/).map(item => item.trim()).filter(Boolean))];
const wholeNumber = (value: string, min: number, max: number) => /^\d+$/.test(value.trim()) && Number(value) >= min && Number(value) <= max;
type Preview = z.infer<typeof AlertPreview>;
/** The title list limits the server enforces, checked here so the preview and Save agree. */
function titleProblem(titles: string[], exclude: string[]) {
  if (titles.length > 20 || exclude.length > 20) return "Enter up to 20 titles in each list.";
  if ([...titles, ...exclude].some(title => title.length > 240)) return "Each title can be up to 240 characters.";
  return "";
}

function AlertsCard({ profile, onSaved }: { profile: ProfileData; onSaved: (profile: ProfileData) => void }) {
  const prefs = profile.preferences;
  const [email, setEmail] = useState(prefs.email ?? "");
  const [frequency, setFrequency] = useState(prefs.frequency);
  const [titles, setTitles] = useState(prefs.alertTitles.join(", "));
  const [exclude, setExclude] = useState(prefs.alertExclude.join(", "));
  const [minScore, setMinScore] = useState(String(prefs.alertMinScore));
  const [maxItems, setMaxItems] = useState(String(prefs.alertMaxItems));
  const [watch, setWatch] = useState(prefs.watchCompanies.join("\n"));
  const [report, setReport] = useState(prefs.reportFrequency);
  const [preview, setPreview] = useState<Preview | "error" | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const scoreValid = wholeNumber(minScore, 50, 100);
  const problem = titleProblem(splitList(titles), splitList(exclude));
  useEffect(() => {
    if (!scoreValid || problem) return;
    let current = true;
    const query = new URLSearchParams({ minScore: minScore.trim() });
    splitList(titles).forEach(title => query.append("titles", title));
    splitList(exclude).forEach(word => query.append("exclude", word));
    const timer = setTimeout(() => {
      api<Preview>(`/api/profiles/${profile.id}/alert-preview?${query}`).then(next => { if (current) setPreview(next); }, () => { if (current) setPreview("error"); });
    }, 300);
    return () => { current = false; clearTimeout(timer); };
  }, [profile.id, titles, exclude, minScore, scoreValid, problem]);
  async function submit(event: FormEvent) {
    event.preventDefault();
    const alertTitles = splitList(titles), alertExclude = splitList(exclude);
    const invalid = titleProblem(alertTitles, alertExclude);
    if (invalid) { setStatus(invalid); return; }
    if (!scoreValid) { setStatus("Enter a minimum match from 50 to 100."); return; }
    if (!wholeNumber(maxItems, 5, 100)) { setStatus("Enter 5 to 100 jobs per digest."); return; }
    const watchCompanies = companyList(watch), watchInvalid = companyProblem(watchCompanies);
    if (watchInvalid) { setStatus(watchInvalid); return; }
    setBusy(true); setStatus("");
    try {
      const input = toInput(profile);
      const next = await api<ProfileData>(`/api/profiles/${profile.id}`, { method: "PUT", body: JSON.stringify({
        ...input, preferences: { ...input.preferences, email: email.trim() || null, frequency,
          alertTitles, alertExclude, alertMinScore: Number(minScore), alertMaxItems: Number(maxItems),
          watchCompanies, reportFrequency: report },
      }) });
      onSaved(next); setWatch(next.preferences.watchCompanies.join("\n"));
      setStatus(email.trim() ? "Saved. New matching postings will be emailed to you." : "Saved. Email alerts are off.");
    } catch (error) { setStatus(message(error)); }
    finally { setBusy(false); }
  }
  return <section className="pf-card" aria-labelledby="pf-alerts">
    <header><h2 id="pf-alerts">Email alerts</h2><p>When a company opens a role that passes your email filters ({prefs.alertMinScore}% match or more), Shortlist emails you. Roles already open when a source is first added don’t trigger emails.</p></header>
    <form className="pf-grid" onSubmit={event => void submit(event)}>
      <Field label="Send alerts to" hint="Leave blank to turn email off."><input type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)}/></Field>
      <Field label="How often"><select value={frequency} onChange={event => setFrequency(event.target.value as typeof frequency)}>
        <option value="instant">As soon as a match is posted</option><option value="daily">Daily digest at 9:00</option><option value="weekly">Weekly digest, Mondays</option>
      </select></Field>
      <Field label="Watch companies" hint="Get an email as soon as one of these companies posts a job you match. One company per line.">
        <textarea rows={3} value={watch} onChange={event => setWatch(event.target.value)} placeholder="None"/></Field>
      <Field label="Activity report" hint={report === "monthly" ? "At the start of each month: last month’s applications, responses, interviews and best sources."
        : report === "weekly" ? "Every Monday: last week’s applications and responses, and the week’s interviews and deadlines." : "No activity report emails. The dashboard still shows the monthly report."}>
        <select value={report} onChange={event => setReport(event.target.value as typeof report)}>
          {(["monthly", "weekly", "off"] as const).map(value => <option key={value} value={value}>{reportLabels[value]}</option>)}
        </select></Field>
      <fieldset className="pf-filters"><legend>Email filters</legend>
        <p className="pf-note">These apply to job emails and the daily top matches. Your Jobs list and Today are not filtered.</p>
        <div className="pf-grid">
          <Field label="Only jobs titled" hint="Separate with commas, such as SDE, Data Scientist. SDE also covers Software Development Engineer, Software Engineer and SWE, not their managers or recruiters. Add words to narrow a role, such as SDE Intern. Leave blank for any title.">
            <input value={titles} onChange={event => setTitles(event.target.value)} placeholder="Any title"/></Field>
          <Field label="Never jobs titled" hint="Whole words, such as Senior, Principal, Staff, Manager. These win over the titles above.">
            <input value={exclude} onChange={event => setExclude(event.target.value)} placeholder="None"/></Field>
          <Field label="Minimum match" hint="From 50 to 100%. Daily top matches use it too when it is above 70%.">
            <input type="number" inputMode="numeric" min="50" max="100" step="1" value={minScore} onChange={event => setMinScore(event.target.value)}/></Field>
          <Field label="Most jobs per digest" hint="From 5 to 100. Best matches are listed first.">
            <input type="number" inputMode="numeric" min="5" max="100" step="1" value={maxItems} onChange={event => setMaxItems(event.target.value)}/></Field>
        </div>
        <p className="pf-preview" aria-live="polite">{problem ? problem : !scoreValid ? "Enter a minimum match from 50 to 100 to see a preview."
          : preview === "error" ? "Preview unavailable right now."
          : preview ? <>In the last {preview.days} days, <strong>{preview.emailed}</strong> of {preview.matching} jobs matching 50% or more would have been emailed.
            {preview.examples.length > 0 && <span> For example: {preview.examples.join(", ")}.</span>}</> : "Checking recent jobs…"}</p>
      </fieldset>
      <div className="pf-actions"><Button type="submit" variant="primary" disabled={busy}>{busy ? "Saving…" : "Save"}</Button>{status && <span className="pf-status" role="status">{status}</span>}</div>
    </form>
    <details className="pf-mail"><summary>Email setup and test</summary><MailSettings profile={profile}/></details>
  </section>;
}
