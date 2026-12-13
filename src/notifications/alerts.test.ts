import { describe, expect, it } from "vitest";
import { alertAllowed, alertSettings, alertTitleAllowed, topFloor } from "./alerts";

const allowed = (prefs: Parameters<typeof alertAllowed>[0], title: string, score = 80) => alertAllowed(prefs, { title }, score);

describe("alertAllowed", () => {
  it("defaults to any title at 70% or more, for settings saved before the filters existed", () => {
    expect(alertSettings({})).toEqual({ titles: [], exclude: [], minScore: 70, maxItems: 25 });
    expect(allowed({}, "Accountant", 70)).toBe(true);
    expect(allowed({}, "Accountant", 69)).toBe(false);
    expect(allowed({ alertTitles: [], alertExclude: [], alertMinScore: 70, alertMaxItems: 25 }, "Accountant", 100)).toBe(true);
  });

  it("reads SDE as software engineering roles and not lookalikes", () => {
    const sde = { alertTitles: ["SDE"] };
    for (const title of ["SDE Intern", "SDE-1", "SDE II", "Software Development Engineer Intern", "Software Engineer, Backend", "SWE Intern",
      "Software Engineers - New Grad", "software developer"]) expect(allowed(sde, title), title).toBe(true);
    for (const title of ["SDET", "Sales Development Executive", "Software Development Engineer in Test", "Developer Advocate",
      "Data Scientist", "Hardware Engineer"]) expect(allowed(sde, title), title).toBe(false);
  });

  it("matches any of several wanted titles, ignoring case and punctuation", () => {
    const prefs = { alertTitles: ["sde", "Data Scientist", "ML Engineer"] };
    expect(allowed(prefs, "DATA SCIENTIST (Intern)")).toBe(true);
    expect(allowed(prefs, "Machine Learning Engineer")).toBe(true);
    expect(allowed(prefs, "Data Analyst")).toBe(false);
  });

  it("lets an exclusion win over a wanted title, by whole words", () => {
    const prefs = { alertTitles: ["Software Engineer"], alertExclude: ["Senior", "Staff", "Engineering Manager"] };
    expect(allowed(prefs, "Senior Software Engineer")).toBe(false);
    expect(allowed(prefs, "Staff Software Engineer")).toBe(false);
    expect(allowed(prefs, "SENIOR-SOFTWARE-ENGINEER")).toBe(false);
    expect(allowed(prefs, "Software Engineering Manager")).toBe(false);
    expect(allowed(prefs, "Software Engineer, Staffing Tools")).toBe(true);
    expect(allowed(prefs, "Software Engineer, Seniority Platform")).toBe(true);
    expect(alertTitleAllowed({ alertExclude: ["Manager"] }, "Product Managers")).toBe(false);
    expect(alertTitleAllowed({ alertExclude: ["Manager"] }, "Management Trainee")).toBe(true);
    expect(alertTitleAllowed({ alertExclude: ["!!!"] }, "Anything")).toBe(true);
  });

  it("uses the chosen minimum score", () => {
    expect(allowed({ alertMinScore: 90 }, "Engineer", 89)).toBe(false);
    expect(allowed({ alertMinScore: 90 }, "Engineer", 90)).toBe(true);
    expect(allowed({ alertMinScore: 50 }, "Engineer", 50)).toBe(true);
    expect(allowed({ alertTitles: ["SDE"], alertMinScore: 50 }, "Accountant", 100)).toBe(false);
  });

  it("raises the top matches floor only above the default minimum", () => {
    expect([{}, { alertMinScore: 50 }, { alertMinScore: 70 }, { alertMinScore: 71 }, { alertMinScore: 95 }].map(topFloor)).toEqual([50, 50, 50, 71, 95]);
  });
});
