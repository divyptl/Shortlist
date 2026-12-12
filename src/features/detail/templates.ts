export type TemplateKind = "follow-up" | "referral" | "thank-you";
export type Tone = "casual" | "formal";
export type TemplateInput = {
  title: string; company: string; contactName?: string | null; signature?: string | null;
  /** When you applied, for "I applied 9 days ago". */
  appliedAt?: string | null;
  /** The most recent interview, for "thanks for chatting yesterday". */
  interviewAt?: string | null;
  now?: number;
};

export const templateKinds: Array<{ kind: TemplateKind; label: string }> = [
  { kind: "follow-up", label: "Follow-up" }, { kind: "referral", label: "Referral ask" }, { kind: "thank-you", label: "Thank-you" },
];

const DAY = 86_400_000;
const firstName = (name?: string | null) => name?.trim().split(/\s+/)[0] ?? "";

/** "today", "yesterday", "5 days ago", "on Dec 3". Empty when unknown or in the future. */
export function relativeDay(iso: string | null | undefined, now: number) {
  if (!iso) return "";
  const days = Math.floor((now - Date.parse(iso)) / DAY);
  if (!Number.isFinite(days) || days < 0) return "";
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  return "on " + new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(iso));
}

/** A short message filled from the application. Casual is the default; formal is a little longer and more polished. */
export function renderTemplate(kind: TemplateKind, tone: Tone, input: TemplateInput) {
  const now = input.now ?? Date.now();
  const name = firstName(input.contactName);
  const role = input.title.trim(), company = input.company.trim();
  const applied = relativeDay(input.appliedAt, now);
  const chatted = relativeDay(input.interviewAt, now);
  const signature = input.signature?.trim();
  const casual = tone === "casual";
  const greeting = casual ? (name ? `Hi ${name},` : "Hi there,") : (name ? `Dear ${name},` : "Hello,");
  const closing = casual ? (signature ? `Thanks!\n${signature}` : "Thanks!") : (signature ? `Best regards,\n${signature}` : "Best regards,");

  const messages: Record<TemplateKind, { subject: string; lines: string[] }> = {
    "follow-up": casual ? {
      subject: `Following up: ${role}`,
      lines: [`Just checking in on my application for the ${role} role at ${company}${applied ? ` (I applied ${applied})` : ""}. I'm still really keen on it, and happy to send anything else that helps.`],
    } : {
      subject: `Following up on my application for ${role}`,
      lines: [`I'm writing to follow up on my application for the ${role} position at ${company}${applied ? `, which I submitted ${applied}` : ""}.`,
        `I remain very interested in the role and would welcome the chance to discuss how I could contribute. Please let me know if I can provide any further information.`],
    },
    referral: casual ? {
      subject: `Quick ask: ${role} at ${company}`,
      lines: [`Hope you're doing well! I'm applying for the ${role} role at ${company} and would love a referral if you're comfortable with it. I can send my resume and a short blurb to make it easy.`,
        `No worries at all if not!`],
    } : {
      subject: `Referral request: ${role} at ${company}`,
      lines: [`I hope you are well. I am applying for the ${role} position at ${company} and wanted to ask whether you would be comfortable referring me.`,
        `I would be glad to share my resume and a brief summary of my background. I completely understand if it is not possible, and I appreciate you considering it.`],
    },
    "thank-you": casual ? {
      subject: `Thanks for the chat`,
      lines: [`Thanks for taking the time to talk${chatted ? ` ${chatted}` : ""} about the ${role} role. I really enjoyed it and I'm even more excited about ${company} now. Let me know if you need anything else from me.`],
    } : {
      subject: `Thank you: ${role} interview`,
      lines: [`Thank you for taking the time to speak with me${chatted ? ` ${chatted}` : ""} about the ${role} position at ${company}.`,
        `I enjoyed learning more about the team, and our conversation strengthened my interest in the role. Please let me know if I can provide anything further.`],
    },
  };
  const { subject, lines } = messages[kind];
  return { subject, body: [greeting, "", lines.join(casual ? " " : "\n\n"), "", closing].join("\n") };
}

/** The template that fits the stage: a referral before applying, a thank-you after a past interview, otherwise a follow-up. */
export function suggestedKind(stage: string, interviewAt?: string | null, now = Date.now()): TemplateKind {
  if (stage === "Saved") return "referral";
  if (interviewAt && Date.parse(interviewAt) <= now && now - Date.parse(interviewAt) < 7 * DAY) return "thank-you";
  return "follow-up";
}
