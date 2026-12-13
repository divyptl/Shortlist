"use client";

import * as React from "react";
import { Check, ExternalLink, Plus, RefreshCw, Trash2 } from "lucide-react";
import type { ProfileData, ProgramStatus, SourceConfig } from "../../contracts/types";
import { Button, Field } from "../../ui/primitives";
import { api } from "@/client/api";
import { programKey, starterPrograms, type StarterProgram } from "./programs";

type ProgramData = typeof ProgramStatus._output;
type ProgramConfig = Extract<typeof SourceConfig._output, { provider: "program" }>;
const blank = { url: "", name: "", institute: "", india: true };

/**
 * Research internships and fellowships at IITs, NITs and the science academies. Each program's official page is read
 * twice a day; new text about applications or dates moves it to the top of Jobs and sends an email.
 */
export function ResearchPrograms({ profile, notify, onChange }: { profile: ProfileData; notify: (message: string) => void; onChange: () => void }) {
  const [programs, setPrograms] = React.useState<ProgramData[] | null>(null);
  const [error, setError] = React.useState("");
  const [working, setWorking] = React.useState<string | null>(null);
  const [form, setForm] = React.useState(blank);

  const refresh = React.useCallback(async () => {
    try { setPrograms(await api<ProgramData[]>("/api/programs")); setError(""); }
    catch (cause) { setError(message(cause)); }
  }, []);
  React.useEffect(() => { void refresh(); }, [refresh]);

  const watched = new Set((programs ?? []).map(program => programKey((program.source.config as ProgramConfig).url)));
  const suggested = starterPrograms.filter(starter => !watched.has(programKey(starter.url)));
  const wants = profile.opportunities.includes("research") || profile.opportunities.includes("internship");

  async function run(key: string, task: () => Promise<void>) {
    setWorking(key); setError("");
    try { await task(); } catch (cause) { setError(message(cause)); }
    finally { setWorking(null); await refresh(); }
  }

  /**
   * Adds programs one by one, then reads each new page at once instead of waiting for the scheduler. One that is already
   * watched or can't be read does not stop the rest; a page that can't be read shows its reason in the list.
   */
  async function add(configs: ProgramConfig[]) {
    const created: string[] = []; let last = "";
    for (const config of configs) {
      try { created.push((await api<{ id: string }>("/api/sources", { method: "POST", body: JSON.stringify(config) })).id); }
      catch (cause) { last = message(cause); }
    }
    if (last) setError(last);
    if (created.length) { onChange(); await refresh(); }
    let read = 0;
    for (const id of created) {
      try { await api<unknown>(`/api/sources/${id}/sync`, { method: "POST" }); read++; } catch { /* the reason shows on the program */ }
    }
    return { added: created.length, read };
  }
  const outcome = ({ added, read }: { added: number; read: number }, what: string) =>
    `${what} added. ${read === added ? (added === 1 ? "Its page was read." : "All pages were read.") : read === 0 ? (added === 1 ? "Its page couldn’t be read yet; the reason is shown below." : "The pages couldn’t be read yet; the reasons are shown below.") : `${read} of ${added} pages were read; the others show why below.`}`;

  const addStarters = (list: StarterProgram[]) => run("starters", async () => {
    const result = await add(list);
    if (result.added) notify(outcome(result, `${result.added} research ${result.added === 1 ? "program" : "programs"}`));
  });

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const url = form.url.trim(), name = form.name.trim(), institute = form.institute.trim();
    if (!/^https?:\/\/\S+\.\S+/i.test(url)) { setError("Enter the program page’s full link, starting with https://."); return; }
    if (!name || !institute) { setError("Enter the program’s name and its institute."); return; }
    void run("custom", async () => {
      const result = await add([{ provider: "program", url, name, institute, country: form.india ? "IN" : null }]);
      if (result.added) { setForm(blank); notify(outcome(result, name)); }
    });
  }

  const readNow = (program: ProgramData) => run(program.source.id, async () => {
    await api<unknown>(`/api/sources/${program.source.id}/sync`, { method: "POST" });
    notify(`${(program.source.config as ProgramConfig).name} checked.`);
  });

  const remove = (program: ProgramData) => {
    const config = program.source.config as ProgramConfig;
    if (!window.confirm(`Stop watching ${config.name}? It also leaves Jobs unless you saved it as an application.`)) return;
    void run(program.source.id, async () => {
      await api<unknown>(`/api/sources/${program.source.id}`, { method: "DELETE" });
      onChange(); notify(`${config.name} removed.`);
    });
  };

  const setDeadline = (program: ProgramData, deadline: string) => run(program.source.id, async () => {
    await api<unknown>(`/api/programs/${program.source.id}`, { method: "PATCH", body: JSON.stringify({ deadline: deadline || null }) });
    notify(deadline ? `Deadline set. You'll get reminders 7 days and 1 day before.` : "Deadline cleared.");
  });

  return <section className="settings-section" aria-labelledby="programs-settings-title">
    <div className="settings-section-heading"><div><h3 id="programs-settings-title">Research programs</h3>
      <p>Summer research internships and fellowships at IITs, NITs and the science academies. These programs aren’t on job boards, so Shortlist reads each official page twice a day. When new text about applications or dates appears, the program moves to the top of Jobs and you get an email.</p></div></div>
    {error && <p className="settings-error" role="alert">{error}</p>}
    {!wants && <p className="settings-muted">Program emails go to profiles that look for Research or Internship. Add one of those to “{profile.name}” in Resume &amp; alerts to get them here.</p>}
    <div className="settings-panel">
      {programs === null ? <p className="settings-muted" role="status">Loading programs…</p> : programs.length === 0 ? <p className="settings-muted">No programs watched yet. Add the suggested ones below, or a page of your own.</p> :
        <div className="settings-source-scroll" role="region" aria-label="Watched programs" tabIndex={0}><ul className="settings-source-list" aria-label="Watched programs">
          {programs.map(program => { const config = program.source.config as ProgramConfig; const busy = working === program.source.id;
            return <li key={program.source.id} className="settings-source-row settings-program-row">
              <div className="settings-source-copy">
                <strong>{config.name}</strong>
                <span>{config.institute} · <a href={config.url} target="_blank" rel="noopener noreferrer">Official page <ExternalLink aria-hidden="true" className="settings-inline-icon" /></a></span>
                <span>{status(program)}</span>
                {program.source.lastError && <span className="settings-error-text">{program.source.lastError}</span>}
                {program.changes.length > 0 && program.changedAt && <span className="settings-program-changes">New on {formatDate(program.changedAt)}: {program.changes.slice(0, 3).map(line => `“${line}”`).join(" ")}{program.changes.length > 3 ? ` and ${program.changes.length - 3} more` : ""}</span>}
                <label className="settings-program-deadline">Application deadline
                  <input type="date" value={program.source.deadline ?? ""} disabled={working !== null}
                    onChange={event => void setDeadline(program, event.target.value)} aria-label={`Application deadline for ${config.name}`} />
                  {program.source.deadline && <Button size="sm" variant="quiet" disabled={working !== null} onClick={() => void setDeadline(program, "")}>Clear</Button>}
                </label>
              </div>
              <div className="settings-source-actions">
                <Button size="sm" variant="quiet" disabled={working !== null || !program.source.enabled} onClick={() => void readNow(program)}><RefreshCw aria-hidden="true" /> {busy ? "Reading…" : "Read now"}</Button>
                <Button size="sm" variant="quiet" disabled={working !== null} aria-label={`Remove ${config.name}`} onClick={() => remove(program)}><Trash2 aria-hidden="true" /></Button>
              </div>
            </li>; })}
        </ul></div>}

      <div className="settings-program-add">
        <h4>Suggested programs</h4>
        <p className="settings-muted">Official pages checked to load and describe the program. Dates and rules change every year, so always confirm on the page itself.</p>
        {suggested.length === 0 ? <p className="settings-muted"><Check aria-hidden="true" className="settings-inline-icon" /> All suggested programs are watched.</p> : <>
          <ul className="settings-starter-list" aria-label="Suggested programs">
            {suggested.map(starter => <li key={starter.url}><Button size="sm" variant="secondary" disabled={working !== null} onClick={() => void addStarters([starter])}>
              <Plus aria-hidden="true" />{starter.name}<span className="settings-muted"> · {starter.institute}</span></Button></li>)}
          </ul>
          <Button size="sm" variant="primary" disabled={working !== null} onClick={() => void addStarters(suggested)}><Plus aria-hidden="true" />{working === "starters" ? "Adding…" : `Add all ${suggested.length}`}</Button>
        </>}
      </div>

      <form className="settings-add-source" onSubmit={submit}>
        <h4>Watch another program page</h4>
        <Field label="Program page link" hint="The official web page, not a PDF. A professor’s lab page or an institute’s internships page works too.">
          <input type="url" required maxLength={2000} placeholder="https://" value={form.url} onChange={event => setForm(f => ({ ...f, url: event.target.value }))} /></Field>
        <Field label="Program name"><input required maxLength={160} placeholder="Summer Research Internship" value={form.name} onChange={event => setForm(f => ({ ...f, name: event.target.value }))} /></Field>
        <Field label="Institute"><input required maxLength={120} placeholder="IIT Bombay" value={form.institute} onChange={event => setForm(f => ({ ...f, institute: event.target.value }))} /></Field>
        <label className="settings-program-india"><input type="checkbox" checked={form.india} onChange={event => setForm(f => ({ ...f, india: event.target.checked }))} /> The program is in India</label>
        <Button type="submit" disabled={working !== null}><Plus aria-hidden="true" /> {working === "custom" ? "Adding…" : "Watch this page"}</Button>
      </form>
    </div>
  </section>;
}

function status(program: ProgramData) {
  const { source } = program;
  if (!source.enabled) return "Paused in Job sources.";
  if (!source.lastSuccessAt) return source.lastAttemptAt ? "Couldn’t read the page yet." : "Not read yet. Select Read now, or Shortlist reads it on its next round.";
  const checked = `Last read ${formatDate(source.lastSuccessAt)}`;
  return program.changes.length ? checked + "." : `${checked}. No new text about applications or dates since Shortlist started watching${program.changedAt ? ` on ${formatDate(program.changedAt)}` : ""}.`;
}
const formatDate = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
const message = (error: unknown) => error instanceof Error ? error.message : "The request could not be completed.";
