import { createHash } from "node:crypto";
import nodemailer from "nodemailer";

export type Item = { label: string; url?: string | null };
export type Notice = { subject: string; items: Item[] };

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
  const paragraphs = items.map(({ label, url }) => {
    const link = source(url);
    return { text: link ? label + "\n" + link : label,
      html: "<p>" + escape(label) + (link ? '<br><a href="' + escape(link) + '">View listing</a>' : "") + "</p>" };
  });
  return { subject, text: [subject, ...paragraphs.map(p => p.text)].join("\n\n"),
    html: '<div style="max-width:560px;font:16px/1.5 Arial,sans-serif"><h1 style="font-size:22px">' +
      escape(subject) + "</h1>" + paragraphs.map(p => p.html).join("") + "</div>" };
}

export async function sendMail(to: string, key: string, notice: Notice) {
  const env = process.env;
  const from = env.MAIL_FROM;
  const transport = env.MAIL_TRANSPORT || "smtp";
  const hash = createHash("sha256").update(key).digest("hex");
  const messageId = "<" + hash + "@shortlist.local>";
  const body = renderMail(notice);
  if (!from) throw new Error("Configure an email sender.");
  try {
    if (transport === "resend" && env.RESEND_API_KEY) {
      const result = await fetch("https://api.resend.com/emails", {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(30_000),
        headers: { Authorization: "Bearer " + env.RESEND_API_KEY, "Content-Type": "application/json", "Idempotency-Key": createHash("sha256").update(JSON.stringify([hash, to, body])).digest("hex") },
        body: JSON.stringify({ from, to: [to], ...body, headers: { "Message-ID": messageId } }),
      });
      if (!result.ok || !(await result.json()).id) throw new Error();
    } else if (transport === "smtp" && env.SMTP_HOST) {
      const port = Number(env.SMTP_PORT || (env.SMTP_SECURE === "true" ? 465 : 587));
      const secure = env.SMTP_SECURE === "true" || port === 465;
      const client = nodemailer.createTransport({ host: env.SMTP_HOST, port, secure, requireTLS: !secure,
        connectionTimeout: 20_000, greetingTimeout: 20_000, socketTimeout: 30_000,
        auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined });
      const result = await client.sendMail({ from, to, ...body, messageId, disableFileAccess: true, disableUrlAccess: true });
      if (!result.accepted.length) throw new Error();
    } else throw new Error();
  } catch { throw new Error("The mail provider did not confirm acceptance. Check mail settings and retry."); }
  return { status: "accepted" as const, transport: transport as "smtp" | "resend", recipient: to, messageId, acceptedAt: new Date().toISOString() };
}
