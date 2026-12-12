"use client";

import * as React from "react";
import { detectBoard, starterBoards } from "./boards";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDownToLine, CalendarDays, Check, Copy, KeyRound, Mail, Plus, RefreshCw, Upload } from "lucide-react";
import { ProfileData, SourceConfig, SourceStatus, TestEmailResult as TestEmailResultSchema, ImportPreview as ImportPreviewSchema } from "../../contracts/types";
import { Button, Field, LabeledSelect } from "../../ui/primitives";
import { api } from "@/client/api";
import { ProfileEditor } from "@/features/onboarding";
import "./settings.module.css";

type SourceStatusData = typeof SourceStatus._output;
type SourceConfigData = typeof SourceConfig._output;
type Provider = SourceConfigData["provider"];
type SourceCollection = SourceStatusData[];
type RotateResult = { url: string };
type TestEmailResult = typeof TestEmailResultSchema._output;
type ImportPreviewData = typeof ImportPreviewSchema._output;

const providers: Array<{ value: Provider; label: string }> = [
  { value: "greenhouse", label: "Greenhouse" },
  { value: "lever", label: "Lever" },
  { value: "ashby", label: "Ashby" },
  { value: "remotive", label: "Remotive" },
  { value: "adzuna", label: "Adzuna" },
  { value: "arbeitnow", label: "Arbeitnow" },
];

function sourceLabel(source: SourceStatusData): string {
  const config = source.config;
  if (config.provider === "adzuna") return `Adzuna · ${config.country.toUpperCase()} · ${config.query}`;
  if (config.provider === "remotive" || config.provider === "arbeitnow") return config.provider === "remotive" ? "Remotive remote jobs" : "Arbeitnow";
  return `${config.provider[0]?.toUpperCase()}${config.provider.slice(1)} · ${config.slug}${config.provider === "lever" ? ` · ${config.region.toUpperCase()}` : ""}`;
}

export function Settings({ profile, mailConfigured }: { profile: ProfileData; mailConfigured:boolean }) {
  const router = useRouter();
  const [currentProfile, setCurrentProfile] = React.useState(profile);
  const [sources, setSources] = React.useState<SourceCollection>([]);
  const [sourceLoading, setSourceLoading] = React.useState(true);
  const [sourceError, setSourceError] = React.useState("");
  const [workingSource, setWorkingSource] = React.useState<string | null>(null);
  const [provider, setProvider] = React.useState<Provider>("greenhouse");
  const [boardUrl,setBoardUrl]=React.useState("");
  function selectBoard(url:string) {
    setBoardUrl(url);
    const board=detectBoard(url);
    if(board){setProvider(board.provider);setSlug(board.slug);setRegion(board.region);}
  }
  const [slug, setSlug] = React.useState("");
  const [region, setRegion] = React.useState<"global" | "eu">("global");
  const [countryOverride, setCountry] = React.useState<string | null>(null);
  const country = countryOverride ?? currentProfile.countries[0]?.toLowerCase() ?? "us";
  const [query, setQuery] = React.useState("");
  const [notice, setNotice] = React.useState("");
  const [testPending, setTestPending] = React.useState(false);
  const [feedUrl, setFeedUrl] = React.useState("");
  const [feedPending, setFeedPending] = React.useState(false);
  const [importFile, setImportFile] = React.useState<File | null>(null);
  const [importFormat, setImportFormat] = React.useState<"csv" | "json">("json");
  const [preview, setPreview] = React.useState<ImportPreviewData | null>(null);
  const [importPending, setImportPending] = React.useState(false);
  const [importMessage, setImportMessage] = React.useState("");
  const [logoutPending, setLogoutPending] = React.useState(false);

  const refreshSources = React.useCallback(async () => {
    setSourceLoading(true);
    setSourceError("");
    try { setSources(await api<SourceCollection>("/api/sources")); }
    catch (error) { setSourceError(message(error)); }
    finally { setSourceLoading(false); }
  }, []);

  React.useEffect(() => { void refreshSources(); }, [refreshSources]);
  React.useEffect(() => { setCurrentProfile(profile); }, [profile]);

  async function addSource(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (boardUrl && !detectBoard(boardUrl)) { setSourceError("Use a supported board URL or clear the field to configure a source manually."); return; }
    const config = buildConfig(provider, slug, region, country, query);
    if (!config) { setSourceError("Complete the required source details first."); return; }
    setWorkingSource("new"); setSourceError(""); setNotice("");
    try {
      await api<SourceStatusData>("/api/sources", { method: "POST", body: JSON.stringify(config) });
      setSlug(""); setBoardUrl(""); setQuery(""); setNotice("Source added. Scheduled sync is enabled.");
      await refreshSources();
    } catch (error) { setSourceError(message(error)); }
    finally { setWorkingSource(null); }
  }

  async function toggleSource(source: SourceStatusData) {
    setWorkingSource(source.id); setSourceError("");
    try {
      await api<SourceStatusData>(`/api/sources/${source.id}`, { method: "PATCH", body: JSON.stringify({ enabled: !source.enabled }) });
      await refreshSources();
    } catch (error) { setSourceError(message(error)); }
    finally { setWorkingSource(null); }
  }

  async function syncSource(source: SourceStatusData) {
    setWorkingSource(source.id); setSourceError(""); setNotice("");
    try {
      await api<unknown>(`/api/sources/${source.id}/sync`, { method: "POST" });
      setNotice(`${sourceLabel(source)} sync completed.`); await refreshSources();
    } catch (error) { setSourceError(message(error)); await refreshSources(); }
    finally { setWorkingSource(null); }
  }

  async function sendTestEmail() {
    setTestPending(true); setNotice("");
    try {
      const result = await api<TestEmailResult>("/api/notifications/test", { method: "POST", body: JSON.stringify({ profileId: currentProfile.id }) });
      setNotice(`Test message accepted by ${result.transport} for ${result.recipient}.`);
    } catch (error) { setNotice(message(error)); }
    finally { setTestPending(false); }
  }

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
        <div><p>Manage {currentProfile.name}, connected job feeds, notifications, and your data.</p></div>
        <Link className="settings-link" href="/onboarding"><Plus aria-hidden="true" /> Create profile</Link>
      </header>

      <section className="settings-section" aria-labelledby="profile-settings-title">
        <div className="settings-section-heading"><div><h3 id="profile-settings-title">Search profile</h3><p>Update the roles, locations, and preferences that shape matching and reminders.</p></div></div>
        <div className="settings-panel"><ProfileEditor profile={currentProfile} onSaved={(saved) => { setCurrentProfile(saved); router.refresh(); }} /></div>
      </section>

      <section className="settings-section" aria-labelledby="source-settings-title">
        <div className="settings-section-heading"><div><h3 id="source-settings-title">Job sources</h3><p>Adding a source enables scheduled sync for all profiles.</p></div><Button variant="quiet" size="sm" onClick={() => void refreshSources()} aria-label="Refresh source status"><RefreshCw aria-hidden="true" /></Button></div>
        {sourceError && <p className="settings-error" role="alert">{sourceError}</p>}
        <div className="settings-panel">
          {sourceLoading ? <p className="settings-muted" role="status">Loading configured sources…</p> : sources.length === 0 ? <p className="settings-muted">No sources configured. Add an ATS board or public feed below.</p> : (
            <ul className="settings-source-list">
              {sources.map((source) => <li key={source.id} className="settings-source-row">
                <div className="settings-source-copy"><strong>{sourceLabel(source)}</strong><span>{source.lastSuccessAt ? `Last successful sync ${formatDate(source.lastSuccessAt)}` : "Not synced yet"}{source.nextPollAt ? ` · Next poll ${formatDate(source.nextPollAt)}` : ""}</span>{source.lastError && <span className="settings-error-text">{source.lastError}</span>}</div>
                <div className="settings-source-actions"><span className={`settings-status${source.enabled ? " is-enabled" : ""}`}>{source.enabled ? "Enabled" : "Paused"}</span><Button size="sm" variant="quiet" disabled={!source.enabled || workingSource !== null} onClick={() => void syncSource(source)}><RefreshCw aria-hidden="true" /> Sync</Button><Button size="sm" variant="secondary" disabled={workingSource !== null} onClick={() => void toggleSource(source)}>{workingSource === source.id ? "Saving…" : source.enabled ? "Pause" : "Enable"}</Button></div>
              </li>)}
            </ul>
          )}
          <form className="settings-add-source" onSubmit={(event) => void addSource(event)}>
            <h4>Add a source</h4>
            <Field label="Paste a careers URL"><input type="url" value={boardUrl} onChange={e=>selectBoard(e.target.value)} /></Field>
            {boardUrl && <p role="status">{detectBoard(boardUrl) ? "Board detected. Review and add below." : "Enter a Greenhouse, Lever or Ashby board URL."}</p>}
            <div aria-label="Starter boards">{starterBoards.map(([name,url])=><Button size="sm" key={url} onClick={()=>selectBoard(url)}>{name}</Button>)}</div>
            <LabeledSelect label="Provider" value={provider} onValueChange={(value) => { setBoardUrl(""); setProvider(value as Provider); }} options={providers} />
            {(provider === "greenhouse" || provider === "lever" || provider === "ashby") && <Field label={provider === "lever" ? "Company site" : "Board name"} hint="Use the provider board name or site token."><input required maxLength={120} value={slug} onChange={(event) => setSlug(event.target.value)} /></Field>}
            {provider === "lever" && <LabeledSelect label="Lever region" value={region} onValueChange={(value) => setRegion(value as "global" | "eu")} options={[{value:"global",label:"Global"},{value:"eu",label:"Europe"}]} />}
            {provider === "adzuna" && <><Field label="Country code" hint="Two lowercase letters, such as us or gb."><input required pattern="[a-z]{2}" maxLength={2} value={country} onChange={(event) => setCountry(event.target.value.toLowerCase())} /></Field><Field label="Search query"><input required maxLength={240} value={query} onChange={(event) => setQuery(event.target.value)} /></Field></>}
            {provider === "remotive" && <p className="settings-muted settings-provider-note">Remotive is a shared feed. It is limited to one fetch every six hours and its listings are delayed by 24 hours.</p>}
            {provider === "arbeitnow" && <p className="settings-muted settings-provider-note">Arbeitnow’s public job feed is paginated and shared across profiles.</p>}
            <Button type="submit" disabled={workingSource !== null}><Plus aria-hidden="true" /> Add paused source</Button>
          </form>
        </div>
      </section>

      <section className="settings-section" aria-labelledby="notification-settings-title">
        <div className="settings-section-heading"><div><h3 id="notification-settings-title">Notifications</h3><p>Set a recipient and delivery preferences in the profile editor above.</p></div></div>
        <div className="settings-panel settings-action-row"><div className="settings-action-icon"><Mail aria-hidden="true" /></div><div className="settings-action-copy">{!mailConfigured && <p><strong>Email not configured</strong> <a href="https://github.com/divyptl/shortlist-tracker/blob/main/README.md#set-up-gmail">Set up Gmail</a></p>}<strong>Send a test email</strong><span>{currentProfile.preferences.email ?? "Add an email address to this profile before testing."}</span></div><Button onClick={() => void sendTestEmail()} disabled={testPending || !mailConfigured || !currentProfile.preferences.email}>{testPending ? "Sending…" : "Send test"}</Button></div>
      </section>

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
      {notice && <p className="settings-toast" role="status"><Check aria-hidden="true" />{notice}</p>}
    </div>
  );
}

function buildConfig(provider: Provider, slug: string, region: "global" | "eu", country: string, query: string): SourceConfigData | null {
  if (provider === "greenhouse" || provider === "ashby") return slug.trim() ? { provider, slug: slug.trim() } : null;
  if (provider === "lever") return slug.trim() ? { provider, slug: slug.trim(), region } : null;
  if (provider === "adzuna") return /^[a-z]{2}$/.test(country) && query.trim() ? { provider, country, query: query.trim() } : null;
  return { provider };
}

function message(error: unknown): string { return error instanceof Error ? error.message : "The request could not be completed."; }
function formatDate(value: string): string { return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value)); }
