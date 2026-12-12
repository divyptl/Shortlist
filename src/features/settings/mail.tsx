"use client";

import * as React from "react";
import { Mail } from "lucide-react";
import type { z } from "zod";
import type { MailStatus, ProfileData, TestEmailResult } from "../../contracts/types";
import { Button } from "../../ui/primitives";
import { api } from "@/client/api";

type Status = z.infer<typeof MailStatus>;
const formatDate = (value: string) => new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
const message = (error: unknown) => error instanceof Error ? error.message : "The request could not be completed.";

/** Mail readiness from the server (variable names only), the recipient and the last test outcome. */
export function MailSettings({ profile }: { profile: ProfileData }) {
  const [status, setStatus] = React.useState<Status | null>(null);
  const [loadError, setLoadError] = React.useState("");
  const [pending, setPending] = React.useState(false);
  const [result, setResult] = React.useState("");
  const recipient = profile.preferences.email;

  const load = React.useCallback(async () => {
    try { setStatus(await api<Status>(`/api/notifications/status?profileId=${encodeURIComponent(profile.id)}`)); setLoadError(""); }
    catch (error) { setLoadError(message(error)); }
  }, [profile.id]);
  React.useEffect(() => { void load(); }, [load, recipient]);

  async function sendTest() {
    setPending(true); setResult("");
    try {
      const sent = await api<z.infer<typeof TestEmailResult>>("/api/notifications/test", { method: "POST", body: JSON.stringify({ profileId: profile.id }) });
      setResult(`Accepted by ${sent.provider} for ${sent.recipient}. Check inbox and spam.`);
    } catch (error) { setResult(message(error)); }
    finally { setPending(false); await load(); }
  }

  const transport = status ? status.transport ? `${status.provider ?? "Not set"} (${status.transport.toUpperCase()})` : "Unrecognized MAIL_TRANSPORT" : "Checking…";
  return <section className="settings-section" aria-labelledby="notification-settings-title">
    <div className="settings-section-heading"><div><h3 id="notification-settings-title">Notifications</h3><p>Set the recipient, frequency and quiet hours in the profile editor above. Mail settings come from .env.</p></div></div>
    <div className="settings-panel settings-mail">
      {loadError && <p className="settings-error" role="alert">{loadError}</p>}
      <dl className="settings-mail-status" aria-label="Mail status">
        <div><dt>Transport</dt><dd>{transport}</dd></div>
        <div><dt>Configuration</dt><dd>{!status ? "Checking…" : status.configured ? "Ready" : <span className="settings-warning-text">Missing {status.missing.join(", ")}</span>}</dd></div>
        <div><dt>Recipient</dt><dd>{recipient ?? <span className="settings-warning-text">Not set. Add one in the profile editor.</span>}</dd></div>
        <div><dt>Last test</dt><dd>{status?.lastTest ? <>{status.lastTest.status === "accepted" ? "Accepted" : <span className="settings-error-text">Failed</span>} · {formatDate(status.lastTest.at)} · {status.lastTest.message}</> : "No test sent yet"}</dd></div>
      </dl>
      {status && !status.configured && <p className="settings-muted">Email is not configured. Add the missing variables to .env, then restart Shortlist (Docker: <code>docker compose up -d --force-recreate</code>). <a href="https://github.com/divyptl/shortlist-tracker/blob/main/README.md#set-up-gmail">Set up Gmail</a></p>}
      <div className="settings-action-row">
        <div className="settings-action-icon"><Mail aria-hidden="true" /></div>
        <div className="settings-action-copy"><strong>Send a test email</strong><span>{recipient ? `Sends to ${recipient}. Reminders wait in the queue while mail is not configured.` : "Add an email address to this profile before testing."}</span></div>
        <Button onClick={() => void sendTest()} disabled={pending || !status?.configured || !recipient}>{pending ? "Sending…" : "Send test"}</Button>
      </div>
      {result && <p className="settings-feedback" role="status">{result}</p>}
    </div>
  </section>;
}
