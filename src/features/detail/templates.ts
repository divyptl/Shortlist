export type TemplateKind = "follow-up" | "referral" | "thank-you" | "cold-email" | "linkedin-note" | "linkedin-referral";
export type Tone = "casual" | "formal";
export type Channel = "email" | "linkedin";
export type TemplateInput = {
  title: string; company: string; contactName?: string | null; signature?: string | null;
  /** When you applied, for "I applied 9 days ago". */
  appliedAt?: string | null;
  /** The most recent interview, for "thanks for chatting yesterday". */
  interviewAt?: string | null;
  /** Your skills the job asks for, for "my experience with SQL and Python". */
  skills?: string[] | null;
  jobUrl?: string | null;
  now?: number;
};

export const templateKinds: Array<{ kind: TemplateKind; label: string; channel: Channel }> = [
  { kind: "follow-up", label: "Follow-up", channel: "email" }, { kind: "referral", label: "Referral ask", channel: "email" },
  { kind: "thank-you", label: "Thank-you", channel: "email" }, { kind: "cold-email", label: "Cold email to recruiter", channel: "email" },
  { kind: "linkedin-note", label: "LinkedIn connection note", channel: "linkedin" },
  { kind: "linkedin-referral", label: "LinkedIn referral message", channel: "linkedin" },
];
export const isTemplateKind = (value: string): value is TemplateKind => templateKinds.some(t => t.kind === value);
export const channelOf = (kind: TemplateKind): Channel => templateKinds.find(t => t.kind === kind)!.channel;

/**
 * LinkedIn's limit for the note on a connection request. Its Help Center gives 200 characters for most accounts and
 * 300 for some Premium ones (checked December 2026). Messages to people you are already connected with can be longer.
 */
export const LINKEDIN_NOTE_LIMIT = 200;
export const LINKEDIN_PREMIUM_NOTE_LIMIT = 300;
/** Characters as LinkedIn counts them: an emoji is one, not two UTF-16 units. */
export const characters = (text: string) => [...text].length;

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

/** "SQL", "SQL and Python", "SQL, Python and Excel": the first three, so a message stays short. */
export function joinSkills(skills: readonly string[] | null | undefined) {
  const list = [...new Set((skills ?? []).map(s => s.trim()).filter(Boolean))].slice(0, 3);
  return list.length < 2 ? list.join("") : list.slice(0, -1).join(", ") + " and " + list.at(-1);
}

/** The words that differ between messages. Empty strings mean unknown; in placeholder form they hold {placeholders}. */
type Parts = { greeting: string; closing: string; role: string; company: string; applied: string; chatted: string; skills: string; jobUrl: string };

function compose(kind: TemplateKind, tone: Tone, p: Parts) {
  const casual = tone === "casual";
  const { role, company, applied, chatted, skills, jobUrl } = p;
  const posting = jobUrl ? `Job posting: ${jobUrl}` : "";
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
    "cold-email": casual ? {
      subject: `Interested in the ${role} role`,
      lines: [`I'm reaching out about the ${role} role at ${company}${skills ? `, which lines up well with my experience in ${skills}` : ""}. I'd love to chat about whether I could be a good fit, and I'm happy to send my resume.`, posting],
    } : {
      subject: `Inquiry about the ${role} position at ${company}`,
      lines: [`I am writing to express my interest in the ${role} position at ${company}${skills ? `, as my experience with ${skills} aligns closely with the role` : ""}.`,
        `I would welcome the opportunity to discuss my background and would be glad to share my resume. Thank you for your time and consideration.`, posting],
    },
    // No subject or signature: LinkedIn shows your name, and the note must stay within LINKEDIN_NOTE_LIMIT.
    "linkedin-note": casual ? {
      subject: "", lines: [`I'm applying for the ${role} role at ${company} and would love to connect. Thanks!`],
    } : {
      subject: "", lines: [`I am applying for the ${role} position at ${company} and would value connecting. Thank you!`],
    },
    "linkedin-referral": casual ? {
      subject: "",
      lines: [`Hope you're doing well! I'm applying for the ${role} role at ${company}${jobUrl ? ` (${jobUrl})` : ""} and wondered if you'd be open to referring me. Happy to send my resume and a short blurb to make it easy.`,
        `No worries at all if not!`],
    } : {
      subject: "",
      lines: [`I hope you are well. I am applying for the ${role} position at ${company}${jobUrl ? ` (${jobUrl})` : ""} and wanted to ask whether you would be comfortable referring me.`,
        `I would be glad to share my resume and a brief summary of my background. Thank you for considering it.`],
    },
  };
  const { subject, lines } = messages[kind];
  const text = lines.filter(Boolean).join(casual ? " " : "\n\n");
  if (kind === "linkedin-note") return { subject, body: `${p.greeting} ${text}` };
  // A posting link reads better on its own line.
  const paragraphs = posting && lines.includes(posting) ? [lines.filter(l => l && l !== posting).join(casual ? " " : "\n\n"), posting] : [text];
  return { subject, body: [p.greeting, "", paragraphs.join("\n\n"), "", p.closing].join("\n") };
}

function greetingFor(tone: Tone, name: string) {
  return tone === "casual" ? (name ? `Hi ${name},` : "Hi there,") : (name ? `Dear ${name},` : "Hello,");
}
function closingFor(tone: Tone, signature: string) {
  const sign = tone === "casual" ? "Thanks!" : "Best regards,";
  return signature ? `${sign}\n${signature}` : sign;
}

/** A short message filled from the application. Casual is the default; formal is a little longer and more polished. */
export function renderTemplate(kind: TemplateKind, tone: Tone, input: TemplateInput) {
  const now = input.now ?? Date.now();
  return compose(kind, tone, {
    greeting: greetingFor(tone, firstName(input.contactName)), closing: closingFor(tone, input.signature?.trim() ?? ""),
    role: input.title.trim(), company: input.company.trim(), applied: relativeDay(input.appliedAt, now),
    chatted: relativeDay(input.interviewAt, now), skills: joinSkills(input.skills), jobUrl: input.jobUrl?.trim() ?? "",
  });
}

/** A built-in message written with placeholders, as the starting point for your own template. */
export function builtinSource(kind: TemplateKind, tone: Tone) {
  const { subject, body } = compose(kind, tone, {
    greeting: tone === "casual" ? "Hi {firstName|there}," : "Dear {firstName|Hiring Manager},", closing: closingFor(tone, "{signature}"),
    role: "{role}", company: "{company}", applied: "{appliedAgo}", chatted: "", skills: "{matchedSkills}", jobUrl: "{jobUrl}",
  });
  const label = templateKinds.find(t => t.kind === kind)!.label;
  return { name: `${label} (${tone})`, channel: channelOf(kind), subject: subject || null, body };
}

/** The template that fits the stage: a referral before applying, a thank-you after a past interview, otherwise a follow-up. */
export function suggestedKind(stage: string, interviewAt?: string | null, now = Date.now()): TemplateKind {
  if (stage === "Saved") return "referral";
  if (interviewAt && Date.parse(interviewAt) <= now && now - Date.parse(interviewAt) < 7 * DAY) return "thank-you";
  return "follow-up";
}

export const placeholders = [
  { name: "firstName", hint: "Their first name" }, { name: "fullName", hint: "Their full name" },
  { name: "company", hint: "The company" }, { name: "role", hint: "The job title" },
  { name: "appliedAgo", hint: "When you applied, such as “9 days ago”" }, { name: "matchedSkills", hint: "Your skills the job asks for" },
  { name: "jobUrl", hint: "Link to the job posting" }, { name: "myName", hint: "Your name" }, { name: "signature", hint: "Your sign-off name" },
] as const;
export type Placeholder = (typeof placeholders)[number]["name"];
export type PlaceholderValues = Partial<Record<Placeholder, string | null>>;
const known = new Set<string>(placeholders.map(p => p.name));

/** Placeholder values for a job and contact. myName and signature are both the "Sign as" name. */
export function placeholderValues(input: TemplateInput): Record<Placeholder, string> {
  const now = input.now ?? Date.now();
  const signature = input.signature?.trim() ?? "";
  return {
    firstName: firstName(input.contactName), fullName: input.contactName?.trim().replace(/\s+/g, " ") ?? "",
    company: input.company.trim(), role: input.title.trim(), appliedAgo: relativeDay(input.appliedAt, now),
    matchedSkills: joinSkills(input.skills), jobUrl: input.jobUrl?.trim() ?? "", myName: signature, signature,
  };
}

/** Example values for previewing a template in Settings. */
export const sampleValues: Record<Placeholder, string> = {
  firstName: "Priya", fullName: "Priya Sharma", company: "Acme Analytics", role: "Data Analyst Intern", appliedAgo: "9 days ago",
  matchedSkills: "SQL, Python and Tableau", jobUrl: "https://example.com/jobs/123", myName: "Alex Kim", signature: "Alex Kim",
};

const EMPTY = "\u0000";
/** Lines holding an empty placeholder are tidied so a missing value leaves no trace. Other lines are kept exactly. */
function tidy(text: string) {
  const lines = text.split("\n").flatMap(line => {
    if (!line.includes(EMPTY)) return [line];
    let out = line
      // A parenthetical or bracket with a missing value goes: "(I applied {appliedAgo})".
      .replace(/[ \t]*\([^()\n]*\u0000[^()\n]*\)/g, "").replace(/[ \t]*\[[^[\]\n]*\u0000[^[\]\n]*\]/g, "")
      // So does a trailing clause: ", which I submitted {appliedAgo}."
      .replace(/,[^,.;:!?()[\]\n]*\u0000[^,.;:!?()[\]\n]*(?=[.;:!?]|$)/g, "");
    // A label left with nothing after it: "Job posting: {jobUrl}".
    if (/^[^:\u0000]{0,40}:[\s\u0000]*$/.test(out) && out.includes(EMPTY)) return [];
    out = out.replaceAll(EMPTY, "");
    if (!out.trim()) return [];
    out = out.replace(/(\S)[ \t]{2,}/g, "$1 ").replace(/[ \t]+([,.;:!?)\]])/g, "$1").replace(/([([])[ \t]+/g, "$1")
      .replace(/([,;:])(?:\s*[,;:])+/g, "$1").replace(/[,;:]([.!?])/g, "$1").replace(/^([ \t]*)[,;:][ \t]*/, "$1").trimEnd();
    return [out];
  });
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").replace(/^\n+|\s+$/g, "");
}

function fill(text: string, values: PlaceholderValues) {
  return text.replace(/\{([A-Za-z]+)(?:\|([^{}\n]*))?\}/g, (whole, name: string, fallback: string | undefined) => {
    if (!known.has(name)) return whole;
    const value = (values[name as Placeholder] ?? "").replaceAll(EMPTY, "").trim();
    return value || fallback?.trim() || EMPTY;
  });
}

/**
 * Fills a template you wrote. Known placeholders such as {firstName} are replaced; {firstName|there} falls back to "there"
 * when the value is missing. Unknown placeholders stay visible so a typo is easy to spot. A missing value takes its
 * parenthetical, trailing clause or whole line with it instead of leaving "()" or double spaces.
 */
export function renderCustom(template: { subject: string | null; body: string }, values: PlaceholderValues) {
  return {
    subject: template.subject ? tidy(fill(template.subject.replace(/\s+/g, " "), values)) : "",
    body: tidy(fill(template.body.replace(/\r\n?/g, "\n"), values)),
  };
}
