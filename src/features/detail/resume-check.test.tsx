import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ResumeCheck } from "./resume-check";

const text = (html: string) => html.replace(/<[^>]+>/g, "|").replace(/&#x27;/g, "'").replace(/&amp;/g, "&");
const cells = (html: string) => text(html).split("|").map(s => s.trim()).filter(Boolean);
const fit = { met: ["Python"], missing: ["Kubernetes"], total: 2 };

describe("ResumeCheck", () => {
  it("shows matches, gaps, tips and keywords, naming each gap skill once on its own", () => {
    const html = renderToStaticMarkup(<ResumeCheck title="Python and Kubernetes intern" requirements={["Kubernetes", "Python"]} fit={fit} profileSkills={["Python", "Docker"]} />);
    const parts = cells(html);
    expect(parts).toContain("You meet 1 of 2 requirements");
    expect(parts.filter(p => p === "Kubernetes")).toHaveLength(1);
    expect(parts).toContain("Keywords to mirror");
    expect(parts).toContain("Template to fill in");
    expect(parts).toContain("Deployed ____ with Kubernetes so that ____ (result: ____).");
    expect(parts).toContain("Only add skills you can talk about in an interview.");
  });

  it("asks for skills and still lists the posting's requirements when the profile has none", () => {
    const html = renderToStaticMarkup(<ResumeCheck title="Intern" requirements={["Kubernetes", "Python"]} fit={{ met: [], missing: ["Kubernetes", "Python"], total: 2 }} profileSkills={[]} />);
    expect(html).toContain('href="/profile"');
    expect(text(html)).toContain("Add skills or upload a resume in |your profile| to compare.");
    expect(cells(html)).toEqual(expect.arrayContaining(["Add skills to compare (2 listed)", "Kubernetes", "Python"]));
    expect(html).not.toContain("How to close the gap");
  });

  it("explains when no requirements were recognized", () => {
    const html = renderToStaticMarkup(<ResumeCheck title="Intern" requirements={[]} fit={{ met: [], missing: [], total: 0 }} profileSkills={["Go"]} />);
    expect(cells(html)).toContain("No recognized requirements");
    expect(renderToStaticMarkup(<ResumeCheck compact title="Intern" requirements={[]} fit={{ met: [], missing: [], total: 0 }} profileSkills={["Go"]} />)).toBe("");
  });

  it("collapses to counts and the top three gaps in compact mode", () => {
    const html = renderToStaticMarkup(<ResumeCheck compact title="Go engineer" requirements={["AWS", "Docker", "Go", "Kubernetes", "PostgreSQL", "Python"]}
      fit={{ met: ["Python"], missing: ["AWS", "Docker", "Go", "Kubernetes", "PostgreSQL"], total: 6 }} profileSkills={["Python", "MySQL"]} />);
    expect(html).toContain("<details");
    expect(text(html)).toContain("Resume check · 1 of 6 matched · 5 to close · Top gaps: Go, AWS, Docker");
    expect(html).not.toContain("PostgreSQL");
  });
});
