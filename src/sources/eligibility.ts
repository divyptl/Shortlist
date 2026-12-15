/**
 * Minimum requirements a posting states: who may apply by graduation year, by degree and by years of experience. Each is
 * read only from wording that clearly states it, so a posting that does not say is never ruled out.
 */
export type Degree = "bachelor" | "master" | "phd";
export const degreeLabels: Record<Degree, string> = { bachelor: "Bachelor’s", master: "Master’s", phd: "PhD" };
export type Eligibility = {
  /** Graduation years the posting accepts, inclusive; Infinity or -Infinity for an open end. */
  graduation: { from: number; to: number } | null;
  /** Degrees the posting accepts a candidate to be pursuing or to hold. */
  degrees: Degree[] | null;
  /** The fewest years of experience the posting asks for. */
  years: number | null;
  /** The posting only takes people already allowed to work where the job is, or says it won't sponsor a visa. */
  authorization: boolean;
};

/** Description HTML, possibly entity-encoded, as lines of plain text. */
function lines(html: string): string[] {
  const decode = (value: string) => value.replace(/&nbsp;/gi, " ").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;|&rsquo;|&lsquo;/gi, "'").replace(/&amp;/gi, "&");
  const strip = (value: string) => value.replace(/<br\s*\/?>|<\/(?:p|li|div|h\d|ul|ol|tr)\s*>|<(?:li|p|ul|ol|h\d)\b[^>]*>/gi, "\n").replace(/<[^>]*>/g, " ");
  const textValue = strip(decode(strip(html))).replace(/[’‘`]/g, "'").replace(/[–—]/g, "-");
  // Sentences end at a line, bullet or semicolon, or at a full stop before a capital ("Ph.D. in" and "B.S. Computer" stay whole).
  return textValue.split(/\n|•|;|(?<=[a-z0-9)])\.\s+(?=[A-Z])/).map(line => line.replace(/\s+/g, " ").trim()).filter(Boolean);
}

const YEAR = /\b(20[1-4]\d)\b/g;
// "Graduate" alone is too loose ("our graduate program began in 2024"); it counts only before a date word.
const GRAD_CUE = /\b(?:graduating|graduation|graduated|graduate (?:in|by|between|before|after|from|date)|grad date|class of|degree expected|expected (?:to )?(?:complete|finish))\b/i;
const BATCH = /\b((?:20[1-4]\d\s*(?:,|\/|&|and|or)?\s*)+)(?:batch|pass ?outs?|graduates)\b/i;
const OPEN_END = /\b(?:or later|and later|or after|and after|onwards?|and beyond|or beyond)\b/i;
const UPPER_ONLY = /\b(?:by|before|no later than|prior to)\s+(?:(?:the\s+)?(?:end of\s+)?[a-z]{3,9}\.?\s+)?(20[1-4]\d)\b/i;

/** Graduation years from a sentence such as "Graduation date in Fall 2027, Spring 2028 or Summer 2028". */
function graduation(sentences: string[], title: string, now: number): Eligibility["graduation"] {
  // Years far from now are history ("graduated in 2010"), not a requirement.
  const plausible = (year: number) => year >= now - 3 && year <= now + 6;
  const found: Array<{ from: number; to: number }> = [];
  for (const sentence of [title, ...sentences]) {
    const batch = BATCH.exec(sentence);
    if (batch) {
      const years = [...batch[1]!.matchAll(YEAR)].map(match => Number(match[1])).filter(plausible);
      if (years.length) { found.push({ from: Math.min(...years), to: Math.max(...years) }); continue; }
    }
    if (sentence === title) continue;
    const cue = GRAD_CUE.exec(sentence);
    if (!cue) continue;
    const after = sentence.slice(cue.index);
    const years = [...after.matchAll(YEAR)].map(match => Number(match[1])).filter(plausible);
    if (!years.length) continue;
    const upper = UPPER_ONLY.exec(after);
    if (years.length === 1 && upper) found.push({ from: -Infinity, to: years[0]! });
    else found.push({ from: Math.min(...years), to: OPEN_END.test(after) ? Infinity : Math.max(...years) });
  }
  if (!found.length) return null;
  // Several statements: accept the widest reading, so the posting is never stricter than it says.
  return { from: Math.min(...found.map(range => range.from)), to: Math.max(...found.map(range => range.to)) };
}

const STUDY_CUE = /\b(?:pursuing|enrolled|currently (?:a|an|in|studying|working)|in the process of|working toward|candidates?|students?|program(?:me)?)\b/i;
const DEGREE_WORDS: Array<[Degree[], RegExp]> = [
  [["bachelor", "master"], /\bdual degree\b/i],
  [["bachelor"], /\b(?:bachelor'?s?|undergrad\w*|b\.?\s?tech|b\.\s?e\.|b\.?\s?sc|b\.?s\.?(?=\W)|bs(?=\W))/i],
  [["master"], /\b(?:master'?s?|m\.?\s?tech|m\.?\s?sc|m\.?s\.?(?=\W)|ms(?=[\s,/)]|$)|mba)/i],
  // "A graduate degree" or "graduate program" is a Master's or a PhD.
  [["master", "phd"], /\bgraduate (?:students?|candidates?|degrees?|programs?|programmes?)\b/i],
  [["phd"], /\b(?:ph\.?\s?d|doctoral|doctorate)/i],
];
const OR_HIGHER = /\b(?:or higher|or above|or advanced|or more advanced)\b/i;

const named = (value: string) => new Set(DEGREE_WORDS.filter(([, pattern]) => pattern.test(value)).flatMap(([kinds]) => kinds));
const ordered = (kinds: Set<Degree>) => (["bachelor", "master", "phd"] as const).filter(kind => kinds.has(kind));

/**
 * Degrees from "Currently pursuing a Bachelor's or Master's degree". Degrees named in the title ("MS/PhD", "PhD Data
 * Scientist, Intern", "Master's Data Science Internship") are the requirement on their own.
 */
function degrees(sentences: string[], title: string): Degree[] | null {
  const inTitle = named(title.replace(/[()[\],]/g, " "));
  if (inTitle.size) return ordered(inTitle);
  const accepted = new Set<Degree>();
  for (const sentence of sentences) {
    if (!STUDY_CUE.test(sentence)) continue;
    const kinds = named(sentence);
    if (!kinds.size) continue;
    for (const kind of kinds) accepted.add(kind);
    if (OR_HIGHER.test(sentence)) { if (accepted.has("bachelor")) accepted.add("master"); accepted.add("phd"); }
  }
  return accepted.size ? ordered(accepted) : null;
}

const YEARS = /(?<!\d)(\d{1,2})\s*(?:\+|\s*-\s*\d{1,2}|\s+to\s+\d{1,2})?\s*\+?\s*(?:years?|yrs?)'?(?:\s+of)?(?:\s+[a-z/-]+){0,4}?\s+(?:experience|exp)\b/gi;
const AT_MOST = /\b(?:no more than|not more than|up to|less than|fewer than|under|maximum(?: of)?|max\.?|at most)\s*$/i;

/** The fewest years of experience asked for, such as "3+ years of professional experience". "No more than 2 years" is a ceiling, not a minimum. */
function years(sentences: string[]): number | null {
  const asked: number[] = [];
  for (const sentence of sentences) {
    for (const match of sentence.matchAll(YEARS)) {
      // "05 Year experience" is "0-5 years" with the dash stripped by a job board: no minimum.
      const value = match[1]!.startsWith("0") ? 0 : Number(match[1]);
      // Fifteen years and up is company history ("30 years of investing experience"), not a requirement.
      if (value < 1 || value >= 15) continue;
      if (AT_MOST.test(sentence.slice(Math.max(0, match.index - 24), match.index))) continue;
      if (/\b(?:university|college|school|education|study|studies)\b/i.test(match[0])) continue;
      asked.push(value);
    }
  }
  return asked.length ? Math.min(...asked) : null;
}

/** Clear refusals only: "will you require sponsorship?" and "we sponsor visas" are not one. */
const AUTHORIZED = [
  /\b(?:ITAR|US citizen(?:s|ship)?|US persons?)\b/,
  /\b(?:must|need to|required to|applicants?|candidates?|you)\b[^.]{0,60}\b(?:be|are|is|have|hold)\b[^.]{0,40}\b(?:(?:legally |currently )?(?:authori[sz]ed|eligible|entitled)|(?:work )?authori[sz]ation|(?:the )?right) to work\b/i,
  /\b(?:must|need to|required to)\b[^.]{0,40}\bwork authori[sz]ation\b/i,
  /\b(?:not|n't|unable to|cannot|no|without)\b[^.]{0,60}\b(?:sponsor(?:ship|ing)?|support students on)\b/i,
  /\bsponsorship\b[^.]{0,40}\b(?:not (?:be )?(?:available|provided|offered|possible)|unavailable)\b/i,
];
const authorization = (sentences: string[]) => sentences.some(sentence => {
  // "U.S." would end the sentence early for the patterns above.
  const value = sentence.replace(/\bU\.\s?S\.?(?:\s?A\.?)?/g, "US");
  return !value.trim().endsWith("?") && AUTHORIZED.some(pattern => pattern.test(value));
});

export function eligibility(listing: { title: string; description: string }, now = new Date().getUTCFullYear()): Eligibility {
  const sentences = lines(listing.description);
  return { graduation: graduation(sentences, listing.title, now), degrees: degrees(sentences, listing.title), years: years(sentences), authorization: authorization(sentences) };
}

/** Years of experience at or beyond which a posting is out of reach for each level. */
export const YEARS_LIMIT = { student: 2, entry: 3, mid: 6 } as const;

const yearText = (value: number) => (Number.isFinite(value) ? String(value) : "");
/** "2027-2028", "2027 or later", "by 2028" or "2027". */
export function graduationLabel(range: { from: number; to: number }) {
  if (range.from === -Infinity) return `by ${yearText(range.to)}`;
  if (range.to === Infinity) return `${yearText(range.from)} or later`;
  return range.from === range.to ? String(range.from) : `${range.from}–${range.to}`;
}
