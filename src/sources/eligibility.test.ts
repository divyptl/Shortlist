import { describe, expect, it } from "vitest";
import { ProfileInput, type ListingData, type ProfileData } from "../contracts/types";
import { defaultPreferences } from "../shared/preferences";
import { eligibility, graduationLabel } from "./eligibility";
import { scoreListing } from "./index";

const NOW = 2026;
const read = (description: string, title = "Software Engineer Intern") => eligibility({ title, description }, NOW);
const grad = (description: string, title?: string) => { const range = read(description, title).graduation; return range && graduationLabel(range); };

describe("graduation years a posting asks for", () => {
  it.each([
    ["<li>Graduation date in Fall 2027, Spring 2028, Summer 2028, Fall 2028, Spring 2029 or Summer 2029</li>", "2027–2029"],
    ["&lt;li&gt;A graduation date in Fall 2027 or Spring 2028 with a Bachelor's degree&lt;/li&gt;", "2027–2028"],
    ["Currently pursuing a BS or higher in Computer Science, graduating December 2027 or later", "2027 or later"],
    ["- Must graduate before Summer 2028", "by 2028"],
    ["Actively pursuing a Bachelor's degree and graduating by June 2028", "by 2028"],
    ["<li>Bachelor’s degree expected between Fall 2027 and Spring 2028</li>", "2027–2028"],
    ["Your anticipated undergrad graduation date is between December 2027 and July 2028", "2027–2028"],
    ["are graduating between Fall 2027 to Summer 2028", "2027–2028"],
  ])("%s", (description, label) => { expect(grad(description)).toBe(label); });
  it("reads a batch in the title", () => {
    expect(grad("", "Software Engineering Intern 2027 and 2028 Batch Only")).toBe("2027–2028");
  });
  it("ignores dates that are not about graduating", () => {
    expect(grad("Ability to work at our HQ during Summer 2027. Our graduate program began in 2024.")).toBeNull();
    expect(grad("This role is ideal for fresh graduates who enjoy problem solving")).toBeNull();
    expect(grad("She graduated in 2009 and founded the company")).toBeNull();
    expect(grad("", "Graduate Software Engineer (2027 Start)")).toBeNull();
  });
});

describe("degrees a posting accepts", () => {
  it.each([
    ["QUALIFICATIONS: - Pursuing a bachelor's or master’s degree in computer science", ["bachelor", "master"]],
    ["<li>Currently enrolled in a Bachelor’s, Master’s or PhD program in Computer Science</li>", ["bachelor", "master", "phd"]],
    ["Currently pursuing a <strong>PhD </strong>in Computer Science, Machine Learning", ["phd"]],
    ["Current students pursuing a Bachelors Masters or Dual Degree in Computer Science", ["bachelor", "master"]],
    ["Qualifications Required Pursuing a BS MS in Computer Science", ["bachelor", "master"]],
    ["Currently pursuing a B.Tech or M.Tech in CSE", ["bachelor", "master"]],
    ["You are pursuing a B.S. Degree in Computer Science or equivalent", ["bachelor"]],
    ["Currently pursuing a Bachelor's degree or higher in Computer Science", ["bachelor", "master", "phd"]],
    ["Undergraduate or graduate candidates in computer science or engineering", ["bachelor", "master", "phd"]],
    ["Currently pursuing a graduate degree in Computer Science, with an expected graduation date in Spring 2028 or later", ["master", "phd"]],
  ])("%s", (description, degrees) => { expect(read(description).degrees).toEqual(degrees); });
  it("takes a PhD in the title as the requirement", () => {
    expect(read("Pursuing a degree in Computer Science", "Software Engineering PhD Intern, Summer 2027").degrees).toEqual(["phd"]);
    expect(read("", "Software Engineer, Ph.D., Machine Learning").degrees).toEqual(["phd"]);
    expect(read("Currently pursuing a Bachelor's degree", "2027 Summer Intern, MS/PhD, Machine Learning Engineer").degrees).toEqual(["master", "phd"]);
    expect(read("", "2027 Summer Intern, BS/MS/PhD, Software Engineer").degrees).toEqual(["bachelor", "master", "phd"]);
    expect(read("", "Master's Data Science Internship 2027 (USA)").degrees).toEqual(["master"]);
    expect(read("", "Investment Analyst MBA Intern").degrees).toEqual(["master"]);
    expect(read("", "Software Engineering Intern 2027 (Dublin)").degrees).toBeNull();
  });
  it("needs study wording, so a degree mentioned in passing is not a requirement", () => {
    expect(read("Pay is $57/hr for Bachelors and $61/hr for Master’s").degrees).toBeNull();
    expect(read("Bachelor's degree in Computer Science or equivalent experience").degrees).toBeNull();
    expect(read("Currently pursuing a degree or program in Computer Science").degrees).toBeNull();
  });
});

describe("years of experience a posting asks for", () => {
  it.each([
    ["3+ years of professional software engineering experience", 3],
    ["At least 5 years of experience building distributed systems; 2+ years experience with Go preferred", 2],
    ["Minimum 4-6 years of relevant experience", 4],
  ])("%s", (description, years) => { expect(read(description).years).toBe(years); });
  it("ignores ceilings, schooling and company history", () => {
    expect(read("have no more than 2 years of full-time work experience").years).toBeNull();
    expect(read("At least 1 year of university education, or equivalent work experience").years).toBeNull();
    expect(read("Building on more than 30 years of investing experience, Point72 seeks").years).toBeNull();
    expect(read("For 10 years, Scale has provided data").years).toBeNull();
    expect(read("for Masters Bachelors degree candidates with 05 Year experience in Bengaluru").years).toBeNull();
    expect(read("0-2 years of experience").years).toBeNull();
  });
});

const profile = (overrides: Partial<ProfileData> = {}): ProfileData => ({ ...ProfileInput.parse({
  name: "Student", opportunities: ["internship"], roles: ["Software Engineer Intern"], keywords: [], locations: [], remoteOnly: true,
  experience: ["student"], companies: [], minimumPay: null, preferences: defaultPreferences("UTC"), graduationYear: 2028, degree: "bachelor",
}), id: "p", createdAt: "2026-01-01T00:00:00.000Z", ...overrides });
const job = (description: string, title = "Software Engineer Intern"): ListingData => ({ id: "l", title, company: "Acme", location: "Remote", remote: true,
  country: null, opportunity: "internship", experience: "student", description, requirements: [], url: null, pay: null, postedAt: null,
  firstSeenAt: "2026-01-01T00:00:00.000Z", lastSeenAt: "2026-01-01T00:00:00.000Z", closedAt: null } as ListingData);

describe("minimum requirements in the score", () => {
  it("rules out a posting for other graduation years, another degree or more experience", () => {
    const year = scoreListing(profile(), job("Graduation date in Fall 2026 or Spring 2027"));
    expect(year.reasons).toContain("graduation: asks for 2026–2027; you graduate 2028; score capped at 49");
    expect(year.score).toBe(49);
    const phd = scoreListing(profile(), job("Currently pursuing a PhD in Computer Science"));
    expect(phd.reasons).toContain("degree: asks for PhD; yours is Bachelor’s; score capped at 49");
    expect(phd.score).toBe(49);
    expect(scoreListing(profile(), job("3+ years of professional experience")).score).toBe(49);
  });
  it("keeps the score when the requirements are met or not stated", () => {
    const fits = scoreListing(profile(), job("Pursuing a bachelor's or master's degree. Graduation date in Fall 2027 or Spring 2028. 1+ years of experience with Python"));
    expect(fits.reasons).toEqual(expect.arrayContaining(["graduation: matched 2027–2028", "degree: matched Bachelor’s"]));
    expect(fits.score).toBe(100);
    expect(scoreListing(profile(), job("Build things with us")).score).toBe(100);
  });
  it("only notes a requirement the profile can't be checked against", () => {
    const unset = scoreListing(profile({ graduationYear: null, degree: null }), job("Pursuing a PhD. Graduation date in Fall 2026"));
    expect(unset.reasons).toEqual(expect.arrayContaining(["graduation: asks for 2026; add your graduation year to check", "degree: asks for PhD; add your degree to check"]));
    expect(unset.score).toBe(100);
    expect(scoreListing(profile({ experience: [] }), job("5+ years of experience")).score).toBe(100);
  });
});
