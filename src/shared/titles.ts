/**
 * Job title synonyms for role matching. Each group lists phrases that name the same role, so a profile
 * asking for "SDE" matches "Software Engineer, Backend" and "SWE Intern". Groups stay small and strict:
 * a broad word such as "developer" or "PM" would match too much. `aliases` name the group in a wanted role
 * but are too broad to find it in a title ("Director of Software Engineering" is not an engineering job); `titled`
 * lists the narrower title forms of an alias ("Software Engineering Intern"). `except` names a related role whose title contains a phrase of this group ("Software Development Engineer
 * in Test" is a test role, not an SDE role).
 */
export const titleSynonyms: ReadonlyArray<{ phrases: readonly string[]; aliases?: readonly string[]; titled?: readonly string[]; except?: readonly string[] }> = [
  { phrases: ["sde", "swe", "software engineer", "software developer", "software development engineer"], aliases: ["software engineering"],
    titled: ["software engineering intern", "software engineering internship", "software engineering co op", "software engineering coop",
      "software engineering student", "software engineering new grad", "intern software engineering", "internship software engineering"], except: ["software development engineer in test", "software engineer in test", "software engineering in test"] },
  { phrases: ["hardware engineer", "hardware design engineer", "hardware development engineer", "hardware systems engineer"], aliases: ["hardware engineering", "hardware"],
    titled: ["hardware engineering intern", "hardware engineering internship", "hardware engineering co op", "hardware engineering coop", "hardware engineering student",
      "hardware engineering new grad", "intern hardware engineering", "internship hardware engineering", "hardware intern", "hardware design intern"] },
  { phrases: ["electrical engineer", "electronics engineer"], aliases: ["electrical engineering", "electronics engineering", "electronics"],
    titled: ["electrical engineering intern", "electrical engineering internship", "electrical engineering co op", "electrical engineering coop", "intern electrical engineering", "electronics intern"] },
  { phrases: ["embedded engineer", "embedded systems engineer", "embedded software engineer", "embedded software developer", "embedded firmware engineer", "firmware engineer", "firmware developer"],
    aliases: ["embedded systems", "embedded software", "embedded", "firmware"],
    titled: ["embedded software engineering intern", "embedded systems intern", "embedded software intern", "embedded intern", "firmware intern", "firmware engineering intern", "intern embedded software", "intern embedded systems", "intern firmware"] },
  { phrases: ["vlsi engineer", "asic engineer", "asic design engineer", "asic verification engineer", "rtl engineer", "rtl design engineer", "fpga engineer", "fpga design engineer", "design verification engineer",
      "silicon engineer", "silicon validation engineer", "silicon design engineer", "digital design engineer", "chip design engineer", "physical design engineer"],
    aliases: ["vlsi", "asic", "asic design", "fpga", "rtl", "rtl design", "chip design", "silicon"], titled: ["vlsi intern", "asic intern", "asic design intern", "fpga intern", "rtl design intern", "design verification intern", "silicon intern"] },
  { phrases: ["ml engineer", "machine learning engineer", "ai engineer"] },
  { phrases: ["data scientist"] },
  { phrases: ["data analyst"] },
  { phrases: ["frontend engineer", "front end engineer", "frontend developer", "front end developer", "frontend software engineer", "front end software engineer"] },
  { phrases: ["backend engineer", "back end engineer", "backend developer", "back end developer", "backend software engineer", "back end software engineer"] },
  { phrases: ["full stack engineer", "fullstack engineer", "full stack developer", "fullstack developer", "full stack software engineer", "fullstack software engineer"] },
  { phrases: ["devops engineer", "devops intern", "site reliability engineer", "sre"], aliases: ["devops"] },
  { phrases: ["qa engineer", "quality assurance engineer", "test engineer", "sdet", "software development engineer in test", "software engineer in test"] },
  { phrases: ["product manager"] },
];

/** Lower case words separated by single spaces and padded, so " sde " never matches inside "sdet". */
export const titleWords = (value: string) => ` ${value.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
const groups = titleSynonyms.map(group => ({ phrases: [...group.phrases, ...(group.titled ?? [])].map(titleWords), names: [...group.phrases, ...(group.aliases ?? [])].map(titleWords),
  except: (group.except ?? []).map(titleWords) }));
/**
 * Words that make a title a people, hiring or teaching role around the work: "Software Engineer Manager" and
 * "Recruiter, Software Engineers" are not SDE jobs. A wanted role that names one of them ("Product Manager") keeps it.
 */
const PEOPLE = ["manager", "director", "head of", "vp", "vice president", "recruiter", "sourcer", "talent acquisition", "supervisor", "professor",
  "lecturer", "instructor", "teacher"].map(titleWords);
/** Words a wanted role may add to its role, with the forms a title may use instead: "SDE Intern" finds "Software Engineer Internship". */
const FORMS: Record<string, string[]> = { intern: ["intern", "internship"], internship: ["intern", "internship"], senior: ["senior", "sr"], sr: ["senior", "sr"],
  junior: ["junior", "jr"], jr: ["junior", "jr"] };

/** A whole-word phrase in padded words, allowing a plural "s" on its last word. */
const contains = (words: string, phrase: string) => words.includes(phrase) || words.includes(phrase.slice(0, -1) + "s ");
const without = (words: string, phrases: string[]) => phrases.reduce((rest, phrase) => rest.split(phrase).join(" | "), words);

type Rule = { literal: string; phrases: string[]; extra: string[]; except: string[]; people: string[] };
/**
 * How a wanted role is matched. A wanted role naming a group (the longest group name inside it) matches a title with
 * any phrase of that group plus each of its other words anywhere, so "SDE Intern" finds "Intern, Software Engineer".
 * The wanted words as one phrase always match too. Phrases in no group stand alone as whole words.
 */
function rule(wanted: string): Rule | null {
  const words = titleWords(wanted);
  if (words.length <= 2) return null;
  let best: { group: (typeof groups)[number]; name: string } | null = null;
  for (const group of groups) for (const name of group.names) {
    if (words.includes(name) && (!best || name.length > best.name.length)) best = { group, name };
  }
  if (!best) return { literal: words, phrases: [], extra: [], except: [], people: [] };
  const { group, name } = best;
  return { literal: words, phrases: group.phrases, extra: words.split(name).join(" ").trim().split(" ").filter(Boolean),
    // A wanted role that names an excluded role ("software engineer in test") keeps that role.
    except: group.except.filter(excluded => !words.includes(excluded)), people: PEOPLE.filter(word => !contains(words, word)) };
}

/** Whether a title names one of the wanted roles, by whole words and with the synonyms above. Case and punctuation are ignored. */
export function titleMatches(wanted: string[], title: string): boolean {
  const words = titleWords(title);
  return wanted.some(value => {
    const found = rule(value);
    if (!found || found.people.some(word => contains(words, word))) return false;
    const rest = without(words, found.except);
    return contains(rest, found.literal) || (found.phrases.some(phrase => contains(rest, phrase))
      && found.extra.every(word => (FORMS[word] ?? [word]).some(form => contains(rest, ` ${form} `))));
  });
}
