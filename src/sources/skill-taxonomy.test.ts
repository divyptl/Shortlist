import { describe, expect, it } from "vitest";
import { canonicalSkill, extractRequirements } from "./skill-taxonomy";

describe("skill taxonomy", () => {
  it("extracts deterministic canonical requirements from plain job text", () => {
    expect(extractRequirements("We need React, Node.js, and PostgreSQL experience. Ignore JavaScript in the footer.")).toEqual([
      "JavaScript", "Node.js", "PostgreSQL", "React",
    ]);
  });

  it("uses aliases and keeps C, C++ and C# distinct", () => {
    const found = extractRequirements("Use C++, C#, and ReactJS. Familiarity with JavaScript is helpful.");
    expect(found).toContain("C++");
    expect(found).toContain("C#");
    expect(found).toContain("React");
    expect(found).toContain("JavaScript");
    expect(found).not.toContain("C");
    expect(canonicalSkill("JS")).toBe("JavaScript");
    expect(canonicalSkill("ReactJS")).toBe("React");
  });
});
