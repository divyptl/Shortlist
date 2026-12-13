import { createHash } from "node:crypto";
import nodemailer from "nodemailer";
import type { z } from "zod";
import type { MailFailureReason } from "../contracts/types";

/** heading: a section title, such as the profile a combined email's following items belong to. */
export type Item = { label: string; url?: string | null; heading?: boolean };
export type Notice = { subject: string; items: Item[] };
export type Reason = z.infer<typeof MailFailureReason>;
type Env = Readonly<Record<string, string | undefined>>;
type Transport = "smtp" | "resend";

const entities: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escape = (s: string) => s.replace(/[&<>"']/g, c => entities[c] ?? c);

function source(url?: string | null) {
  if (!url) return;
  try {
    const parsed = new URL(url);
    if (["https:", "http:"].includes(parsed.protocol)) return parsed.href;
  } catch { /* An invalid source link is omitted. */ }
}

export function renderMail({ subject, items }: Notice) {
  const paragraphs = items.map(({ label, url, heading }) => {
    if (heading) return { text: label + "\n" + "-".repeat(Math.min(label.length, 60)), html: '<h2 style="font-size:18px;margin:28px 0 8px">' + escape(label) + "</h2>" };
    const link = source(url);
    return { text: link ? label + "\n" + link : label,
      html: "<p>" + escape(label) + (link ? '<br><a href="' + escape(link) + '">View listing</a>' : "") + "</p>" };
  });
  return { subject, text: [subject, ...paragraphs.map(p => p.text)].join("\n\n"),
    html: '<div style="max-width:560px;font:16px/1.5 Arial,sans-serif"><h1 style="font-size:22px">' +
      escape(subject) + "</h1>" + paragraphs.map(p => p.html).join("") + "</div>" };
}

const filled = (value: string | undefined) => !!value?.trim();

/** Mail readiness from environment variable presence. Only variable names leave this function. */
export function mailReadiness(env: Env = process.env) {
  const raw = env.MAIL_TRANSPORT?.trim() || "smtp";
  const transport: Transport | null = raw === "smtp" || raw === "resend" ? raw : null;
  const missing: string[] = [];
  if (!transport) missing.push("MAIL_TRANSPORT");
  if (!filled(env.MAIL_FROM)) missing.push("MAIL_FROM");
  let provider: string | null = null;
  if (transport === "resend") {
    provider = "Resend";
    if (!filled(env.RESEND_API_KEY)) missing.push("RESEND_API_KEY");
  } else if (transport === "smtp") {
    const host = env.SMTP_HOST?.trim().toLowerCase() ?? "";
    if (!host) missing.push("SMTP_HOST");
    else provider = /(^|\.)(gmail|googlemail)\.com$/.test(host) ? "Gmail"
      : /(^|\.)(office365|outlook)\.com$/.test(host) ? "Outlook" : host;
    // Gmail and Outlook always require sign-in; other relays may accept anonymous mail.
    const needsAuth = provider === "Gmail" || provider === "Outlook" || filled(env.SMTP_USER) || filled(env.SMTP_PASS);
    if (needsAuth && !filled(env.SMTP_USER)) missing.push("SMTP_USER");
    if (needsAuth && !filled(env.SMTP_PASS)) missing.push("SMTP_PASS");
  }
  return { transport, provider, configured: missing.length === 0, missing };
}

/** One startup log line. It names variables and never prints their values. */
export function mailReadinessLine(env: Env = process.env) {
  const status = mailReadiness(env);
  return status.configured
    ? `Shortlist mail: ready to send through ${status.provider} (${status.transport}). Use Settings → Send test to confirm delivery.`
    : `Shortlist mail: not configured. Missing ${status.missing.join(", ")}. Reminders stay queued until mail is configured and the server restarts.`;
}

export class MailError extends Error {
  readonly name = "MailError";
  constructor(readonly reason: Reason, message: string) { super(message); }
}

export function mailFailureMessage(reason: Reason, transport: Transport | null, missing: string[] = []) {
  const resend = transport === "resend";
  switch (reason) {
    case "no_recipient": return "Add a recipient email to this profile, save it, then send the test again.";
    case "not_configured": return `Mail is not configured. Set ${missing.join(", ") || "the mail settings"} in .env, then restart Shortlist.`;
    case "auth_rejected": return resend ? "Resend rejected the API key. Create a new key, update RESEND_API_KEY in .env and restart Shortlist."
      : "The mail server rejected the sign-in. Check SMTP_USER and SMTP_PASS. Gmail needs a 16-character app password, not your account password.";
    case "unreachable": return resend ? "Could not reach Resend. Check this server's internet connection and try again."
      : "Could not reach the mail server. Check SMTP_HOST and SMTP_PORT. Some networks and providers block outgoing ports 587 and 465.";
    case "tls_mismatch": return "The TLS setting does not match the mail server. Use SMTP_PORT=587 with SMTP_SECURE=false, or SMTP_PORT=465 with SMTP_SECURE=true.";
    case "provider_rejected": return resend ? "Resend did not accept the message. Check that MAIL_FROM uses a domain verified in Resend. The server log has the error code."
      : "The mail server did not accept the message. Check that MAIL_FROM is an address SMTP_USER may send from. The server log has the error code.";
  }
}

type Failure = { code?: unknown; originalCode?: unknown; responseCode?: unknown; command?: unknown; timeoutType?: unknown; message?: unknown };
const has = (list: string[], value: unknown) => typeof value === "string" && list.includes(value);
const unreachableCodes = ["ECONNECTION", "ETIMEDOUT", "ESOCKET", "EDNS", "EPROXY", "ECONNREFUSED", "ENOTFOUND", "EHOSTUNREACH", "ENETUNREACH", "ECONNRESET", "EAI_AGAIN"];

/** Maps nodemailer and HTTP failures to a reason. Network failures that look like TLS are reported as a mismatch. */
export function classifyMailError(error: unknown): Reason {
  const e = (error && typeof error === "object" ? error : {}) as Failure;
  const text = [e.originalCode, typeof e.message === "string" ? e.message : ""].join(" ");
  if (has(["EAUTH", "ENOAUTH"], e.code) || has(["530", "534", "535"], String(e.responseCode))) return "auth_rejected";
  if (e.code === "ETLS" || e.timeoutType === "GREETING_TIMEOUT" || /wrong version number|ERR_SSL|EPROTO|certificate|ssl3?_|\btls\b/i.test(text)) return "tls_mismatch";
  if (has(unreachableCodes, e.code) || has(unreachableCodes, e.originalCode)) return "unreachable";
  return "provider_rejected";
}

function logFailure(reason: Reason, error: unknown) {
  const e = (error && typeof error === "object" ? error : {}) as Failure;
  const field = (value: unknown) => typeof value === "string" || typeof value === "number" ? String(value).slice(0, 40) : "-";
  // Codes only: provider messages can contain addresses.
  console.error(`Shortlist mail failed: reason=${reason} code=${field(e.code)} original=${field(e.originalCode)} response=${field(e.responseCode)} command=${field(e.command)}`);
}

class HttpFailure extends Error {
  constructor(readonly responseCode: number) { super("HTTP " + responseCode); }
  get code() { return "HTTP_" + this.responseCode; }
}

export async function sendMail(to: string, key: string, notice: Notice, env: Env = process.env) {
  const status = mailReadiness(env);
  if (!status.configured || !status.transport) {
    throw new MailError("not_configured", mailFailureMessage("not_configured", status.transport, status.missing));
  }
  const from = env.MAIL_FROM!.trim();
  const transport = status.transport;
  const hash = createHash("sha256").update(key).digest("hex");
  const messageId = "<" + hash + "@shortlist.local>";
  const body = renderMail(notice);
  try {
    if (transport === "resend") {
      const result = await fetch("https://api.resend.com/emails", {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(30_000),
        headers: { Authorization: "Bearer " + env.RESEND_API_KEY, "Content-Type": "application/json", "Idempotency-Key": createHash("sha256").update(JSON.stringify([hash, to, body])).digest("hex") },
        body: JSON.stringify({ from, to: [to], ...body, headers: { "Message-ID": messageId } }),
      });
      if (!result.ok) throw new HttpFailure(result.status);
      if (!(await result.json() as { id?: unknown }).id) throw new HttpFailure(502);
    } else {
      const port = Number(env.SMTP_PORT || (env.SMTP_SECURE === "true" ? 465 : 587));
      const secure = env.SMTP_SECURE === "true" || port === 465;
      const client = nodemailer.createTransport({ host: env.SMTP_HOST, port, secure, requireTLS: !secure,
        connectionTimeout: 20_000, greetingTimeout: 20_000, socketTimeout: 30_000,
        auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined });
      const result = await client.sendMail({ from, to, ...body, messageId, disableFileAccess: true, disableUrlAccess: true });
      if (!result.accepted.length) throw Object.assign(new Error("Recipient not accepted"), { code: "EENVELOPE" });
    }
  } catch (error) {
    const reason = error instanceof HttpFailure
      ? error.responseCode === 401 || error.responseCode === 403 ? "auth_rejected" : "provider_rejected"
      : transport === "resend" && error instanceof Error && ["TimeoutError", "AbortError", "TypeError"].includes(error.name) ? "unreachable"
      : classifyMailError(error);
    logFailure(reason, error);
    throw new MailError(reason, mailFailureMessage(reason, transport));
  }
  return { status: "accepted" as const, transport, provider: status.provider ?? transport, recipient: to, messageId, acceptedAt: new Date().toISOString() };
}
