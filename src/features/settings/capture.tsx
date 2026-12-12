"use client";

import * as React from "react";
import { Copy, Puzzle } from "lucide-react";
import { api } from "@/client/api";
import { Button } from "../../ui/primitives";

const message = (error: unknown) => error instanceof Error ? error.message : "The request could not be completed.";

/** Capture token for the "Save to Shortlist" browser extension. The token is shown once and only its hash is stored. */
export function CaptureSettings({ notify }: { notify: (text: string) => void }) {
  const [configured, setConfigured] = React.useState<boolean | null>(null);
  const [token, setToken] = React.useState("");
  const [pending, setPending] = React.useState(false);

  React.useEffect(() => {
    api<{ configured: boolean }>("/api/capture/token").then(result => setConfigured(result.configured), () => setConfigured(false));
  }, []);

  async function rotate() {
    setPending(true);
    try {
      const result = await api<{ token: string }>("/api/capture/token", { method: "POST" });
      setToken(result.token); setConfigured(true);
      notify("Capture token created. Copy it into the extension options now; it is shown only once.");
    } catch (error) { notify(message(error)); }
    finally { setPending(false); }
  }

  async function revoke() {
    setPending(true);
    try {
      await api<unknown>("/api/capture/token", { method: "DELETE" });
      setToken(""); setConfigured(false); notify("Capture token revoked. The extension can no longer save pages.");
    } catch (error) { notify(message(error)); }
    finally { setPending(false); }
  }

  async function copy() {
    try { await navigator.clipboard.writeText(token); notify("Capture token copied."); }
    catch { notify("Copy failed. Select the token and copy it manually."); }
  }

  return <section className="settings-section" aria-labelledby="capture-settings-title">
    <div className="settings-section-heading"><div><h3 id="capture-settings-title">Save from any page</h3>
      <p>The Shortlist browser extension saves the open job page to the active profile. Load it from the extension folder of this project, then paste this instance’s address and the token into its options.</p></div></div>
    <div className="settings-panel settings-action-row">
      <div className="settings-action-icon"><Puzzle aria-hidden="true" /></div>
      <div className="settings-action-copy"><strong>Capture token</strong>
        <span>{configured === null ? "Checking…" : configured ? "A token is active. Creating a new one revokes it." : "No token. The extension cannot save pages until you create one."}</span>
        {token && <code className="settings-feed-url">{token}</code>}</div>
      <Button onClick={() => void (token ? copy() : rotate())} disabled={pending || configured === null}>
        {pending ? "Working…" : token ? <><Copy aria-hidden="true" /> Copy token</> : configured ? "Replace token" : "Create token"}</Button>
      {configured && <Button variant="quiet" onClick={() => void revoke()} disabled={pending}>Revoke</Button>}
    </div>
  </section>;
}
