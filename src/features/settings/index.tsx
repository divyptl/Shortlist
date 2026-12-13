"use client";

import * as React from "react";
import { SourceSettings } from "./sources";
import { CaptureSettings } from "./capture";
import { AutomationSettings } from "./automation";
import { ResearchPrograms } from "./research-programs";
import { HiddenPanel } from "./hidden";
import { ContactsPanel } from "./contacts";
import { TemplatesPanel } from "./templates";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDownToLine, CalendarDays, Check, Copy, KeyRound, Plus, Upload } from "lucide-react";
import { ProfileData, ImportPreview as ImportPreviewSchema } from "../../contracts/types";
import { Button, Field, LabeledSelect } from "../../ui/primitives";
import { api } from "@/client/api";
import "./settings.module.css";

type RotateResult = { url: string };
type ImportPreviewData = typeof ImportPreviewSchema._output;

export function Settings({ profile }: { profile: ProfileData }) {
  const router = useRouter();
  const currentProfile = profile;
  const [notice, setNotice] = React.useState("");
  const [feedUrl, setFeedUrl] = React.useState("");
  const [feedPending, setFeedPending] = React.useState(false);
  const [importFile, setImportFile] = React.useState<File | null>(null);
  const [importFormat, setImportFormat] = React.useState<"csv" | "json">("json");
  const [preview, setPreview] = React.useState<ImportPreviewData | null>(null);
  const [importPending, setImportPending] = React.useState(false);
  const [importMessage, setImportMessage] = React.useState("");
  const [logoutPending, setLogoutPending] = React.useState(false);
  // Remounts the source list after automation adds sources.
  const [sourcesVersion, setSourcesVersion] = React.useState(0);

  async function rotateCalendar() {
    setFeedPending(true); setFeedUrl(""); setNotice("");
    try {
      const result = await api<RotateResult>("/api/calendar/rotate", { method: "POST", body: JSON.stringify({ profileId: currentProfile.id }) });
      setFeedUrl(new URL(result.url, window.location.origin).href); setNotice("Calendar feed URL created. Copy it now; it is shown only once.");
    } catch (error) { setNotice(message(error)); }
    finally { setFeedPending(false); }
  }

  async function copyFeedUrl() {
    try { await navigator.clipboard.writeText(feedUrl); setNotice("Calendar feed URL copied."); }
    catch { setNotice("Copy was blocked. Select and copy the feed URL manually."); }
  }

  async function submitImport(mode: "preview" | "apply") {
    if (!importFile) { setImportMessage("Choose a backup or CSV file first."); return; }
    setImportPending(true); setImportMessage("");
    const form = new FormData(); form.append("file", importFile); form.append("format", importFormat); form.append("mode", mode);
    try {
      const result = await api<ImportPreviewData>("/api/import", { method: "POST", body: form });
      setPreview(result);
      setImportMessage(mode === "preview" ? "Preview ready. Review the counts and diagnostics before applying." : "Import applied successfully.");
      if (mode === "apply") router.refresh();
    } catch (error) { setImportMessage(message(error)); }
    finally { setImportPending(false); }
  }

  async function logout() {
    setLogoutPending(true); setNotice("");
    try { await api<unknown>("/api/session", { method: "DELETE" }); window.location.assign("/login"); }
    catch (error) { setNotice(message(error)); setLogoutPending(false); }
  }

  return (
    <div className="settings-page">
      <header className="settings-heading">
        <div><p>Where Shortlist looks for jobs, hidden companies, your contacts and message templates, plus tools and your data. Your resume, search and email alerts are in <Link href="/profile">Resume &amp; alerts</Link>.</p></div>
        <Link className="settings-link" href="/onboarding"><Plus aria-hidden="true" /> New search profile</Link>
      </header>

      <SourceSettings key={sourcesVersion} profile={currentProfile} notify={setNotice} />

      <ResearchPrograms profile={currentProfile} notify={setNotice} onChange={() => setSourcesVersion(version => version + 1)} />

      <AutomationSettings profile={currentProfile} notify={setNotice} onSourcesAdded={() => setSourcesVersion(version => version + 1)} />

      <HiddenPanel profileId={currentProfile.id} />

      <ContactsPanel />

      <TemplatesPanel />

      <details className="settings-more">
        <summary>Browser extension, calendar, import and export, sign out</summary>
      <CaptureSettings notify={setNotice} />

      <section className="settings-section" aria-labelledby="calendar-settings-title">
        <div className="settings-section-heading"><div><h3 id="calendar-settings-title">Calendar feed</h3><p>Connect application deadlines, interviews, and assessments to your calendar app.</p></div></div>
        <div className="settings-panel settings-action-row"><div className="settings-action-icon"><CalendarDays aria-hidden="true" /></div><div className="settings-action-copy"><strong>Private calendar URL</strong><span>Rotating the URL revokes any previous feed link.</span>{feedUrl && <code className="settings-feed-url">{feedUrl}</code>}</div><Button onClick={() => void (feedUrl ? copyFeedUrl() : rotateCalendar())} disabled={feedPending}>{feedPending ? "Creating…" : feedUrl ? <><Copy aria-hidden="true" /> Copy URL</> : "Create feed URL"}</Button>{feedUrl && <Button variant="quiet" onClick={() => void rotateCalendar()} disabled={feedPending}>Rotate</Button>}</div>
      </section>

      <section className="settings-section" aria-labelledby="data-settings-title">
        <div className="settings-section-heading"><div><h3 id="data-settings-title">Import and export</h3><p>Back up profiles, source settings, listings, applications, and history.</p></div></div>
        <div className="settings-panel settings-data-grid">
          <div className="settings-data-card"><h4><ArrowDownToLine aria-hidden="true" /> Export data</h4><p>Download a portable JSON backup or application CSV.</p><div className="settings-inline-actions"><a className="settings-button-link" href="/api/export?format=json"><ArrowDownToLine aria-hidden="true" /> JSON backup</a><a className="settings-button-link" href="/api/export?format=csv"><ArrowDownToLine aria-hidden="true" /> CSV applications</a></div></div>
          <div className="settings-data-card"><h4><Upload aria-hidden="true" /> Import data</h4><p>Preview proposed changes and diagnostics before applying.</p><div className="settings-import-controls"><Field label="Backup file"><input type="file" accept=".json,.csv,application/json,text/csv" onChange={(event) => { setImportFile(event.target.files?.[0] ?? null); setPreview(null); }} /></Field><LabeledSelect label="Format" value={importFormat} onValueChange={(value) => setImportFormat(value as "csv" | "json")} options={[{value:"json",label:"JSON backup"},{value:"csv",label:"CSV applications"}]} /></div><div className="settings-inline-actions"><Button variant="secondary" onClick={() => void submitImport("preview")} disabled={!importFile || importPending}>{importPending ? "Working…" : "Preview import"}</Button><Button onClick={() => void submitImport("apply")} disabled={!importFile || !preview || preview.issueCount > 0 || importPending}>Apply import</Button></div>
            {preview && <div className="settings-preview" aria-live="polite"><strong>{preview.toInsert} to add · {preview.unchanged} unchanged · {preview.issueCount} issues</strong>{preview.issues.slice(0, 8).map((issue, index) => <p key={`${issue.collection}-${issue.row}-${index}`}>{issue.row ? `Row ${issue.row}: ` : ""}{issue.collection}: {issue.message}</p>)}</div>}{importMessage && <p className="settings-feedback" role="status">{importMessage}</p>}
          </div>
        </div>
      </section>

      <section className="settings-section" aria-labelledby="security-settings-title">
        <div className="settings-section-heading"><div><h3 id="security-settings-title">Access</h3><p>End this local session on the current device.</p></div></div>
        <div className="settings-panel settings-action-row"><div className="settings-action-icon"><KeyRound aria-hidden="true" /></div><div className="settings-action-copy"><strong>Sign out</strong><span>You’ll need the workspace password to sign back in.</span></div><Button variant="danger" onClick={() => void logout()} disabled={logoutPending}>{logoutPending ? "Signing out…" : "Sign out"}</Button></div>
      </section>
      </details>
      {notice && <p className="settings-toast" role="status"><Check aria-hidden="true" />{notice}</p>}
    </div>
  );
}

function message(error: unknown): string { return error instanceof Error ? error.message : "The request could not be completed."; }
