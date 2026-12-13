"use client";

import * as React from "react";
import { Play } from "lucide-react";
import type { ProfileData } from "../../contracts/types";
import type { AutomationStatus } from "../../server/integration/discovery";
import { Button } from "../../ui/primitives";
import { api } from "@/client/api";

type RunResult = { ran: boolean; added: number; skipped: { provider: string; reason: string }[] };

export function AutomationSettings({ profile, notify, onSourcesAdded }: { profile: ProfileData; notify: (message: string) => void; onSourcesAdded: () => void }) {
  const [status, setStatus] = React.useState<AutomationStatus | null>(null);
  const [error, setError] = React.useState("");
  const [working, setWorking] = React.useState(false);

  const refresh = React.useCallback(async () => {
    try { setStatus(await api<AutomationStatus>("/api/automation")); setError(""); }
    catch (cause) { setError(message(cause)); }
  }, []);
  React.useEffect(() => { void refresh(); }, [refresh]);

  async function toggle(autoSources: boolean) {
    setWorking(true);
    try {
      await api<unknown>("/api/workspace", { method: "PATCH", body: JSON.stringify({ autoSources }) });
      notify(autoSources ? "Recommended sources will be kept up to date." : "Recommended sources are no longer added automatically.");
      if (autoSources) onSourcesAdded();
      await refresh();
    } catch (cause) { setError(message(cause)); }
    finally { setWorking(false); }
  }

  async function runNow() {
    setWorking(true);
    try {
      const { ran, added } = await api<RunResult>("/api/automation", { method: "POST" });
      notify(!ran ? "Turn on automation to add recommended sources." : added ? `${added} recommended ${added === 1 ? "source" : "sources"} added.` : "Recommended sources are already up to date.");
      if (added) onSourcesAdded();
      await refresh();
    } catch (cause) { setError(message(cause)); }
    finally { setWorking(false); }
  }

  const ghost = profile.preferences.ghostAfterDays;
  return <section className="settings-section" aria-labelledby="automation-settings-title">
    <div className="settings-section-heading"><div><h3 id="automation-settings-title">Automation</h3><p>What Shortlist does on its own while it runs.</p></div></div>
    {error && <p className="settings-error" role="alert">{error}</p>}
    <div className="settings-panel settings-mail">
      <div className="settings-action-row">
        <div className="settings-action-copy">
          <label><input type="checkbox" checked={status?.autoSources ?? false} disabled={!status || working} onChange={event => void toggle(event.target.checked)} /> <strong>Keep recommended sources up to date</strong></label>
          <span>Every hour, and when you save a profile, adds the feeds, searches and starter boards recommended for your profiles. Sources you remove stay removed and paused ones stay paused.</span>
        </div>
        <Button onClick={() => void runNow()} disabled={!status?.autoSources || working}><Play aria-hidden="true" /> {working ? "Running…" : "Run now"}</Button>
      </div>
      <ul className="settings-muted">
        <li>Company boards sync every hour; searches and feeds every 6 hours.</li>
        <li>Email alerts are sent for strong new matches, as set in Resume &amp; alerts.</li>
        <li>{ghost ? `Applications with no update for ${ghost} days are marked Ghosted.` : "Stale applications are not marked Ghosted (turn it on in Resume & alerts)."}</li>
        <li>Saved postings that close are flagged.</li>
      </ul>
      {status && <dl className="settings-mail-status">
        <Line label="Adzuna (broad search, including India)" ready={status.adzuna.ready} setup={status.adzuna.setup} />
        <Line label="USAJOBS (US government roles)" ready={status.usajobs.ready} setup={status.usajobs.setup} />
        <Line label="Email alert import (experimental)" ready={status.emailAlerts.ready} setup={status.emailAlerts.setup}
          detail={`Reads the “${status.emailAlerts.mailbox}” label.`} />
        <div><dt>Last automatic check</dt><dd>{status.lastRunAt ? new Date(status.lastRunAt).toLocaleString() : "Not yet since Shortlist started"}</dd></div>
      </dl>}
    </div>
  </section>;
}

function Line({ label, ready, setup, detail }: { label: string; ready: boolean; setup: string; detail?: string }) {
  return <div><dt>{label}</dt><dd>{ready ? <>Configured.{detail && ` ${detail}`}</> : <span className="settings-warning-text">Off. {setup}</span>}</dd></div>;
}

function message(error: unknown): string { return error instanceof Error ? error.message : "The request could not be completed."; }
