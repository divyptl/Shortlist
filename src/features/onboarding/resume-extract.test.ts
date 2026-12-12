import { describe, expect, it } from "vitest";
import { mergeResumeSkills } from "./resume-extract";

describe("resume skill extraction", () => {
  it("adds only new taxonomy skills and keeps existing entries", () => {
    const text = "Jane Doe, jane@example.com. Built APIs in NodeJS and Postgres; shipped React apps with TypeScript.";
    const result = mergeResumeSkills(["react", "Figma"], text);
    expect(result.added).toEqual(["Node.js", "PostgreSQL", "TypeScript"]);
    expect(result.skills).toEqual(["react", "Figma", "Node.js", "PostgreSQL", "TypeScript"]);
    expect(result.skills.join(" ")).not.toContain("jane");
  });

  it("returns nothing new for text without recognized skills", () => {
    expect(mergeResumeSkills(["SQL"], "Enjoys hiking and photography.")).toEqual({ skills: ["SQL"], added: [] });
  });
});
