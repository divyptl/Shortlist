import { describe, expect, it } from "vitest";
import { seasonMatch } from "./season";

const summer = { term: "summer" as const, year: 2027 };
describe("season matching", () => {
  it("accepts postings that name the target season and year", () => {
    expect(seasonMatch(summer, "Software Engineer Intern (Summer 2027)", "")).toBe(true);
    expect(seasonMatch(summer, "2027 Software Engineering Internship", "")).toBe(true);
    expect(seasonMatch(summer, "Software Engineering Intern", "Join us for summer 2027 in Seattle.")).toBe(true);
    expect(seasonMatch(summer, "Summer Intern", "Start date: June 2027.")).toBe(true);
  });
  it("rejects postings for another year or season", () => {
    expect(seasonMatch(summer, "Software Engineer Intern - Summer 2026", "")).toBe(false);
    expect(seasonMatch(summer, "Software Engineer Intern, Fall 2027", "")).toBe(false);
    expect(seasonMatch(summer, "Winter Co-op", "")).toBe(false);
    expect(seasonMatch(summer, "Summer Intern", "Program runs June to August 2026.")).toBe(false);
  });
  it("is unknown when the posting does not say", () => {
    expect(seasonMatch(summer, "Software Engineer Intern", "A great team.")).toBeNull();
    expect(seasonMatch({ term: "fall", year: 2027 }, "Intern", "Autumn 2027 cohort.")).toBe(true);
  });
});
