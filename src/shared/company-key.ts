const legal = new Set(["inc", "incorporated", "llc", "ltd", "limited", "pvt", "private", "plc", "gmbh", "ag", "sa", "bv", "co", "corp", "corporation", "company",
  "llp", "lp", "nv", "spa", "pty", "se", "ab", "oy", "srl", "sas"]);
const word = "[\\p{L}\\p{M}\\p{N}]";
// Dotted initials such as S.A. or J.P. become one word, so "S.A." reads as the suffix "sa".
const initials = new RegExp(`(?<!${word})\\p{L}(?:\\.\\p{L})+\\.?(?!${word})`, "gu");
const apostrophes = /['’ʼ]/gu;
const separators = new RegExp(`(?:(?!${word}).)+`, "gsu");

/** The comparable form of a company name: "Swiggy Pvt. Ltd." and "swiggy" share the key "swiggy". Never empty for a non-blank name. */
export function companyKey(name: string): string {
  const lower = name.normalize("NFKC").toLowerCase();
  const words = lower.replace(initials, m => m.replace(/\./g, "")).replace(/&/g, " and ").replace(apostrophes, "")
    .replace(separators, " ").trim().split(" ").filter(Boolean);
  // "Chase & Co." loses the "and" that only joined the suffix.
  for (let trimmed = false; words.length > 1 && (legal.has(words.at(-1)!) || (trimmed && words.at(-1) === "and")); trimmed = true) words.pop();
  return words.join(" ") || lower.trim();
}

/** exact: the same company. prefix: one key is the other plus more words, as with "google" and "google cloud". */
export function companiesMatch(aKey: string, bKey: string): "exact" | "prefix" | "none" {
  if (!aKey || !bKey) return "none";
  if (aKey === bKey) return "exact";
  return aKey.startsWith(bKey + " ") || bKey.startsWith(aKey + " ") ? "prefix" : "none";
}
