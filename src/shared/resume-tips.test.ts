import { describe, expect, it } from "vitest";
import { extractRequirements, softSkills } from "../sources/skill-taxonomy";
import { categoryList, categoryOf, families, gapTip, planResumeCheck, relatedSkills } from "./resume-tips";

const known = (skill: string) => skill === "C" || skill === "R" || extractRequirements(` ${skill} `).includes(skill);
const plan = (requirements: string[], profileSkills: string[], title = "Software engineer", fit = { met: [] as string[], missing: [] as string[], total: 0 }) =>
  planResumeCheck({ title, requirements, fit, profileSkills });

describe("resume tips vocabulary", () => {
  it("only names taxonomy skills, none of them soft, each in one family at most once", () => {
    for (const family of families) {
      expect(new Set(family).size).toBe(family.length);
      expect(family.length).toBeGreaterThan(1);
      for (const skill of family) { expect(known(skill), skill).toBe(true); expect(softSkills.has(skill)).toBe(false); }
    }
    for (const list of Object.values(categoryList)) for (const skill of list.split("|")) {
      expect(known(skill), skill).toBe(true); expect(softSkills.has(skill)).toBe(false);
    }
  });

  it("relates skills conservatively and symmetrically", () => {
    expect(relatedSkills("TensorFlow")).toContain("PyTorch");
    expect(relatedSkills("PyTorch")).toContain("TensorFlow");
    expect(relatedSkills("SQL")).toEqual(expect.arrayContaining(["PostgreSQL", "MySQL"]));
    expect(relatedSkills("postgres")).toContain("MySQL");
    expect(relatedSkills("Vue")).toContain("React");
    expect(relatedSkills("Kubernetes")).toEqual([]);
    expect(relatedSkills("Docker")).not.toContain("Kubernetes");
    expect(relatedSkills("Java")).not.toContain("JavaScript");
    expect(relatedSkills("Communication")).toEqual([]);
    expect(relatedSkills("TensorFlow")).not.toContain("TensorFlow");
  });

  it("categorizes skills and falls back to other", () => {
    expect(categoryOf("Rust")).toBe("language");
    expect(categoryOf("Django")).toBe("framework");
    expect(categoryOf("k8s")).toBe("cloud");
    expect(categoryOf("Snowflake")).toBe("data");
    expect(categoryOf("PyTorch")).toBe("ml");
    expect(categoryOf("Cypress")).toBe("testing");
    expect(categoryOf("Figma")).toBe("tooling");
    expect(categoryOf("Bookkeeping")).toBe("other");
  });
});

describe("gap tips", () => {
  it("prefers a related skill the profile has", () => {
    expect(gapTip("TensorFlow", new Set(["Python", "PyTorch"]))).toEqual({
      skill: "TensorFlow", kind: "related", related: "PyTorch", text: "Mention your PyTorch experience; TensorFlow is close.",
    });
    expect(gapTip("SQL", new Set(["MySQL", "PostgreSQL"]))).toMatchObject({ kind: "related", related: "PostgreSQL" });
  });

  it("otherwise offers a fill-in template for the skill's category", () => {
    expect(gapTip("Kubernetes", new Set(["Docker"]))).toEqual({
      skill: "Kubernetes", kind: "template", category: "cloud", text: "Deployed ____ with Kubernetes so that ____ (result: ____).",
    });
    const tip = gapTip("Accounting", new Set());
    expect(tip).toMatchObject({ kind: "template", category: "other" });
    expect(tip.text).toContain("Accounting");
    expect(tip.text).toContain("____");
  });
});

describe("planResumeCheck", () => {
  it("uses the stored fit, puts title skills first and keeps posting order otherwise", () => {
    const result = plan(["Docker", "Go", "Kubernetes", "PostgreSQL", "Python"], ["python", "MySQL"], "Kubernetes and Go engineer",
      { met: ["Python"], missing: ["Docker", "Go", "Kubernetes", "PostgreSQL"], total: 5 });
    expect(result.comparable).toBe(true);
    expect(result.total).toBe(5);
    expect(result.matched).toEqual(["Python"]);
    expect(result.missing).toEqual(["Go", "Kubernetes", "Docker", "PostgreSQL"]);
    expect(result.tips.map(t => t.kind)).toEqual(["template", "template", "template", "related"]);
    expect(result.tips[3]).toMatchObject({ skill: "PostgreSQL", related: "MySQL" });
    expect(result.keywords).toEqual(["Python"]);
  });

  it("compares directly when the fit is empty, deduplicating aliases and dropping soft skills", () => {
    const result = plan(["React", "ReactJS", "Node.js", "nodejs", "Communication", "Leadership", "TypeScript"], ["JS", "Communication"]);
    expect(result.requirements).toEqual(["React", "Node.js", "TypeScript"]);
    expect(result.total).toBe(3);
    expect(result.matched).toEqual([]);
    expect(result.missing).toEqual(["React", "Node.js", "TypeScript"]);
    expect(result.tips.find(t => t.skill === "TypeScript")).toMatchObject({ kind: "related", related: "JavaScript" });
    expect(result.missing.some(s => softSkills.has(s))).toBe(false);
  });

  it("recognizes title skills written as aliases", () => {
    expect(plan(["Docker", "React"], ["Go"], "ReactJS developer").missing).toEqual(["React", "Docker"]);
  });

  it("never lists a skill twice", () => {
    const result = plan(["Python", "Python"], ["Python"], "Python developer", { met: ["Python", "python"], missing: ["Python", "SQL", "SQL"], total: 2 });
    expect(result.matched).toEqual(["Python"]);
    expect(result.missing).toEqual(["SQL"]);
    expect(result.requirements).toEqual(["Python", "SQL"]);
    expect(new Set(result.tips.map(t => t.skill)).size).toBe(result.tips.length);
  });

  it("mirrors matched keywords as the posting names them", () => {
    const result = plan(["Postgres", "Kubernetes"], ["PostgreSQL"]);
    expect(result.matched).toEqual(["PostgreSQL"]);
    expect(result.keywords).toEqual(["Postgres"]);
    expect(result.requirements).toEqual(["Postgres", "Kubernetes"]);
  });

  it("lists the posting's requirements without tips when the profile has no skills", () => {
    const result = plan(["Python", "Kubernetes"], [], "Python and Kubernetes intern", { met: ["Python"], missing: ["Kubernetes"], total: 2 });
    expect(result.comparable).toBe(false);
    expect(result.matched).toEqual([]);
    expect(result.missing).toEqual(["Python", "Kubernetes"]);
    expect(result.requirements).toEqual(["Python", "Kubernetes"]);
    expect(result.tips).toEqual([]);
    expect(result.keywords).toEqual([]);
    expect(plan([], ["Communication"]).comparable).toBe(false);
  });

  it("handles a posting with no recognized requirements", () => {
    const result = plan([], ["Python"]);
    expect(result).toMatchObject({ comparable: true, total: 0, requirements: [], matched: [], missing: [], tips: [], keywords: [] });
  });

  it("falls back to fit skills when the requirements list is empty", () => {
    const result = plan([], ["Go"], "Engineer", { met: ["Go"], missing: ["Rust"], total: 2 });
    expect(result.requirements).toEqual(["Go", "Rust"]);
    expect(result.keywords).toEqual(["Go"]);
  });
});
