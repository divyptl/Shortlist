import type { z } from "zod";
import type { Opportunity } from "@/contracts/types";

export const typeLabels: Record<z.infer<typeof Opportunity>, string> = {
  internship: "Internship", "full-time": "Full-time", "part-time": "Part-time", "co-op": "Co-op", research: "Research", freelance: "Freelance",
};

/** Seasons from this year through two years ahead, in calendar order. */
export function seasonOptions(now = new Date()) {
  const year = now.getFullYear();
  const options: Array<{ value: string; label: string }> = [];
  for (const y of [year, year + 1, year + 2]) for (const term of ["spring", "summer", "fall", "winter"] as const) {
    options.push({ value: `${term}-${y}`, label: `${term[0]!.toUpperCase()}${term.slice(1)} ${y}` });
  }
  return options;
}
