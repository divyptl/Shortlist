import { canonicalizeSkills, extractRequirements } from "../../sources/skill-taxonomy";

/** Merges skills found in pasted resume text into the list; the text itself is never stored or sent. */
export function mergeResumeSkills(current: readonly string[], resumeText: string): { skills: string[]; added: string[] } {
  const found = extractRequirements(resumeText);
  const known = new Set(canonicalizeSkills(current));
  const added = found.filter(skill => !known.has(skill));
  return { skills: [...current, ...added], added };
}
