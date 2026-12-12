import { ImapFlow, type MessageStructureObject } from "imapflow";
import type { AlertMessage } from "../contracts/types";

type Env = Readonly<Record<string, string | undefined>>;
const DAY = 86_400_000;
/** Only recent alerts are read, newest first, and only this many per sync. */
export const ALERT_WINDOW_DAYS = 14;
export const MAX_ALERT_MESSAGES = 200;
const MAX_PART_BYTES = 1024 * 1024;

/** The IMAP host for the configured mail account: IMAP_HOST, or the provider's host derived from SMTP_HOST. */
export function imapHost(env: Env = process.env): string | null {
  const explicit = env.IMAP_HOST?.trim();
  if (explicit) return explicit;
  const smtp = env.SMTP_HOST?.trim().toLowerCase();
  if (!smtp) return null;
  if (/(^|\.)(gmail|googlemail)\.com$/.test(smtp)) return "imap.gmail.com";
  if (/(^|\.)(office365|outlook)\.com$/.test(smtp)) return "outlook.office365.com";
  return smtp.startsWith("smtp.") ? `imap.${smtp.slice(5)}` : null;
}

/** Email alert import is experimental: off unless ALERT_IMPORT_ENABLED=true and the mail account is complete. Only variable names leave this function. */
export function alertImportStatus(env: Env = process.env) {
  const enabled = env.ALERT_IMPORT_ENABLED?.trim().toLowerCase() === "true";
  const missing: string[] = [];
  if (!imapHost(env)) missing.push("IMAP_HOST");
  if (!env.SMTP_USER?.trim()) missing.push("SMTP_USER");
  if (!env.SMTP_PASS?.trim()) missing.push("SMTP_PASS");
  return { enabled, ready: enabled && missing.length === 0, missing };
}

function parts(node: MessageStructureObject, found: { html?: MessageStructureObject; text?: MessageStructureObject } = {}) {
  const type = node.type.toLowerCase();
  if (node.disposition?.toLowerCase() !== "attachment") {
    if (type === "text/html" && !found.html) found.html = node;
    if (type === "text/plain" && !found.text) found.text = node;
  }
  for (const child of node.childNodes ?? []) parts(child, found);
  return found;
}

async function readPart(client: ImapFlow, uid: number, node: MessageStructureObject | undefined): Promise<string> {
  if (!node || (node.size ?? 0) > MAX_PART_BYTES) return "";
  // download() decodes the transfer encoding and charset of a single body part.
  const { content } = await client.download(String(uid), node.part ?? "1", { uid: true, maxBytes: MAX_PART_BYTES });
  const chunks: Buffer[] = [];
  for await (const chunk of content) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string));
  return Buffer.concat(chunks).toString("utf8").slice(0, MAX_PART_BYTES);
}

/** Reads recent messages from one mailbox, read-only, using the existing SMTP app password. Links are never requested. */
export function mailboxReader(env: Env = process.env, now: () => number = Date.now) {
  return async function* read(mailbox: string, signal: AbortSignal): AsyncIterable<AlertMessage> {
    const host = imapHost(env);
    if (!host || !env.SMTP_USER || !env.SMTP_PASS) throw new Error("Email alert import needs IMAP_HOST (or SMTP_HOST), SMTP_USER and SMTP_PASS.");
    const client = new ImapFlow({ host, port: Number(env.IMAP_PORT ?? 993), secure: true, logger: false,
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASS } });
    const abort = () => { client.close(); };
    signal.addEventListener("abort", abort, { once: true });
    try {
      await client.connect();
      const lock = await client.getMailboxLock(mailbox, { readOnly: true });
      try {
        const found = await client.search({ since: new Date(now() - ALERT_WINDOW_DAYS * DAY) }, { uid: true });
        const uids = (found || []).slice(-MAX_ALERT_MESSAGES).reverse();
        if (!uids.length) return;
        const headers: Array<{ uid: number; from: string; subject: string; receivedAt: string | null; structure?: MessageStructureObject }> = [];
        for await (const message of client.fetch(uids.join(","), { uid: true, envelope: true, bodyStructure: true, internalDate: true }, { uid: true })) {
          const sender = message.envelope?.from?.[0];
          const date = message.internalDate ? new Date(message.internalDate) : null;
          headers.push({ uid: message.uid, from: sender?.address ?? sender?.name ?? "", subject: message.envelope?.subject ?? "",
            receivedAt: date && Number.isFinite(date.getTime()) ? date.toISOString() : null, structure: message.bodyStructure });
        }
        headers.sort((a, b) => b.uid - a.uid);
        for (const header of headers) {
          if (signal.aborted) return;
          const { html, text } = header.structure ? parts(header.structure) : {};
          yield { from: header.from, subject: header.subject, receivedAt: header.receivedAt,
            html: await readPart(client, header.uid, html), text: html ? "" : await readPart(client, header.uid, text) };
        }
      } finally { lock.release(); }
    } finally {
      signal.removeEventListener("abort", abort);
      if (client.usable) await client.logout().catch(() => client.close());
    }
  };
}
