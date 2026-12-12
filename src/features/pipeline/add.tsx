"use client";
import {foundOn} from "@/features/pipeline/platforms";
import { useRef, useState } from "react";
import { Link2, X } from "lucide-react";
import { api } from "@/client/api";
import { WebUrl, type ApplicationData, type ListingData } from "../../contracts/types";
import { Button, Dialog, Field, LabeledSelect } from "../../ui/primitives";
import { errorMessage, stageOptions, type StageName } from "./model";

export function AddDialog({ profileId, initialStage, close, added, returnFocus }: {
  profileId: string; initialStage: StageName; close: () => void; added: (app: ApplicationData) => void; returnFocus: HTMLElement | null;
}) {
  const [url, setUrl] = useState("");
  const [company, setCompany] = useState("");
  const [title, setTitle] = useState("");
  const [location, setLocation] = useState("");
  const [stage, setStage] = useState(initialStage);
  const [match, setMatch] = useState<ListingData | null>(null);
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const sequence = useRef(0);
  const cache = useRef<{url: string; match: ListingData | null} | null>(null);
  async function lookup(raw: string) {
    const link = raw.trim();
    if (!link) return null;
    if (cache.current?.url === link) return cache.current.match;
    const parsed = WebUrl.safeParse(link);
    if (!parsed.success) throw new Error("Enter a full http or https listing URL.");
    const requestId = ++sequence.current;
    setChecking(true);
    try {
      const found = await api<ListingData | null>("/api/listings?" + new URLSearchParams({ profileId, url: link }));
      if (requestId === sequence.current) { cache.current = { url: link, match: found }; setMatch(found); }
      return found;
    } finally { if (requestId === sequence.current) setChecking(false); }
  }
  function changeUrl(value: string) {
    sequence.current++;
    setChecking(false);
    setUrl(value);
    cache.current = null;
    setMatch(null);
    setError("");
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const found = await lookup(url);
      if (!found && (!title.trim() || !company.trim())) throw new Error("Enter the role and company to add this application.");
      const listing = found?.id ?? { title: title.trim(), company: company.trim(), location: location.trim() || null,
        url: url.trim() || null, pay: null, remote: null, opportunity: null, experience: null, description: "", postedAt: null };
      const app = await api<ApplicationData>("/api/applications", { method: "POST", body: JSON.stringify({ profileId, listing, stage }) });
      added(app);
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }
  return <Dialog.Root open onOpenChange={open => { if (!open && !busy) close(); }}><Dialog.Portal>
    <Dialog.Overlay/><Dialog.Content className="pl-dialog" onCloseAutoFocus={event => {
      event.preventDefault(); returnFocus?.focus();
    }}>
      <header><Dialog.Title>Add application</Dialog.Title><Dialog.Close asChild><Button variant="quiet" aria-label="Close"><X/></Button></Dialog.Close></header>
      <Dialog.Description>Paste a listing link or enter the role and company.</Dialog.Description>
      <form onSubmit={submit}>
        <Field label="Listing URL"><input type="url" value={url} placeholder="https://…" onChange={e => {
          changeUrl(e.target.value);
        }} onPaste={event => {
          const pasted = event.clipboardData.getData("text").trim();
          if (!WebUrl.safeParse(pasted).success) return;
          event.preventDefault(); changeUrl(pasted);
          void lookup(pasted).catch(e => setError(errorMessage(e)));
        }} onBlur={e => { void lookup(e.target.value).catch(e => setError(errorMessage(e))); }}/></Field>
        {foundOn(url) && <p>Found on {foundOn(url)}</p>}
        {checking && <span role="status">Looking up listing…</span>}
        {match ? <div className="pl-found"><Link2/><div><strong>{match.title}</strong><span>{match.company}</span></div></div> : <>
          <Field label="Role"><input value={title} maxLength={240} onChange={e => setTitle(e.target.value)}/></Field>
          <Field label="Company"><input value={company} maxLength={240} onChange={e => setCompany(e.target.value)}/></Field>
          <Field label="Location (optional)"><input value={location} maxLength={240} onChange={e => setLocation(e.target.value)}/></Field>
        </>}
        <LabeledSelect label="Stage" value={stage} options={stageOptions} onValueChange={v => setStage(v as StageName)}/>
        {error && <p className="pl-error" role="alert">{error}</p>}
        <footer><Button onClick={close} disabled={busy}>Cancel</Button><Button type="submit" variant="primary" disabled={busy}>{busy ? "Adding…" : "Add application"}</Button></footer>
      </form>
    </Dialog.Content></Dialog.Portal></Dialog.Root>;
}
