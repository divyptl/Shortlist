import { describe, expect, it } from "vitest";
import { ListingInput, Profile } from "../contracts/types";
import { defaultPreferences } from "../shared/preferences";
import { titleMatches } from "../shared/titles";
import { alertTitleAllowed } from "../notifications/alerts";
import { skillsLabel, skillsUnset } from "../features/pipeline/job-filters";
import { experience, opportunity, scoreListing, titledOpportunity } from "./index";
import { extractRequirements } from "./skill-taxonomy";
import { seasonMatch } from "./season";

const profile = (overrides: Partial<typeof Profile._input> = {}) => Profile.parse({ id: "00000000-0000-4000-8000-000000000009", createdAt: "2026-01-01T00:00:00.000Z",
  name: "Internship search", opportunities: ["internship"], roles: [], keywords: [], locations: [], countries: [], remoteOnly: true,
  experience: ["student"], companies: [], minimumPay: null, preferences: defaultPreferences("UTC"), ...overrides });
const listing = (overrides: Partial<typeof ListingInput._input> = {}) => {
  const input = { title: "Software Engineer Intern", company: "Acme", location: "Remote", remote: true, description: "", opportunity: null, experience: null,
    pay: null, url: "https://example.com/job", postedAt: null, ...overrides };
  return ListingInput.parse({ ...input, opportunity: input.opportunity ?? opportunity(input.title), experience: input.experience ?? experience(input.title) });
};
const twenty = "Java, Python, Go, Kotlin, Scala, AWS, GCP, Azure, Docker, Kubernetes, Terraform, PostgreSQL, MySQL, Redis, Kafka, React, TypeScript, GraphQL, Spark, Linux";

describe("opportunity types by whole words", () => {
  it.each([
    ["Principal Software Engineer, International Integrations", null],
    ["Internal Tools Engineer", null],
    ["International Sales Representative", null],
    ["Internet Platform Engineer", null],
    ["Software Engineer Intern", "internship"],
    ["Software Engineering Internship (Summer 2027)", "internship"],
    ["Intern - Data Science", "internship"],
    ["SWE Interns 2027", "internship"],
    ["Internships: Product", "internship"],
    ["Senior Manager, University & Intern Programs", null],
    ["Staff Software Engineer, Intern Platform", null],
    ["Lead Generation Intern", "internship"],
    ["Software Engineer Intern, Leads Platform", "internship"],
    ["Leads Generation Intern", "internship"],
    ["Co-op Software Developer", "co-op"],
    ["Software Engineer Co op (Winter)", "co-op"],
    ["Coop Student, Data", "co-op"],
    ["Cooperative Education Student", "co-op"],
    ["Co-operative Education Placement", "co-op"],
    ["Operative Education Officer", null],
    ["Cooperation Manager", null],
    ["Agricultural Cooperative Analyst", null],
    ["Research Engineer", "research"],
    ["PhD Machine Learning Researcher", "research"],
    ["Ph.D. Fellow", "research"],
    // A PhD is a degree requirement, not a research position, unless the title names one.
    ["Software Engineer, PhD, Google Compute Engine Node", "full-time"],
    ["Software Engineer, Ph.D., Machine Learning", "full-time"],
    ["Software Engineering PhD Intern, Summer 2027", "internship"],
    ["Staff Software Engineer, PhD", "full-time"],
    ["PhD Position in Robotics", "research"],
    ["PhD Student, Computer Vision", "research"],
    ["Research Fellowship 2027", "research"],
    ["Graduate Studentship in Physics", "research"],
    ["Postdoctoral Fellow", "research"],
    ["Freelance Writer", "freelance"],
    ["Independent Contractor, QA", "freelance"],
    ["Contracts Manager", null],
    ["Contract Administrator", null],
    ["Part-time Designer", "part-time"],
    ["Full Time Accountant", "full-time"],
    ["Permanent Software Engineer", "full-time"],
    ["Regular Expressions Engineer", null],
  ])("%s -> %s", (title, kind) => { expect(opportunity(title)).toBe(kind); });
  it.each([
    ["Intern", "internship"], ["Internship", "internship"], ["Regular", "full-time"], ["Regular Employee", "full-time"], ["Contract", "freelance"],
    ["Contractor", "freelance"], ["Contract to hire", "freelance"], ["part_time", "part-time"], ["fulltime permanent", "full-time"], ["Full-time", "full-time"],
    ["self-employed", "freelance"], ["Temporary", null], ["", null],
  ])("employment type %s -> %s", (value, kind) => { expect(opportunity(value)).toBe(kind); });
  it.each([
    ["Software Development Intern", "full-time", "internship"], ["Software Engineering Intern, iOS (Summer 2027)", "part-time", "internship"],
    ["Intern, Business Development", "freelance", "internship"], ["Intern / Co-Op Technical", "full-time", "internship"], ["Engineering Co-op", "full-time", "co-op"],
    ["Product Management Intern", "full-time", "internship"], ["Talent Acquisition Intern", "full-time", "internship"], ["Internship Programme 2027: Software Engineer (iOS)", "part-time", "internship"],
    ["ML Research Intern", null, "internship"], ["Engineering Co-op", "internship", "internship"],
    ["Internship Program Manager", "full-time", "full-time"], ["Coordinator, University Intern Programs", "full-time", "full-time"], ["Intern Recruiter", "full-time", "full-time"],
    ["Senior Manager, Intern Programs", "full-time", "full-time"], ["Software Engineer, Cooperative AI", "full-time", "full-time"],
    ["Auditeur Interne", "full-time", "full-time"], ["Software Engineer, International", "full-time", "full-time"], ["Research Associate", "full-time", "full-time"],
  ] as const)("title %s with board type %s -> %s", (title, kind, result) => { expect(titledOpportunity(title, kind)).toBe(result); });
  it("ignores values that are not text", () => { expect(opportunity(undefined)).toBeNull(); expect(opportunity(42)).toBeNull(); });
});

describe("experience levels by whole words", () => {
  it.each([
    ["Principal Software Engineer, International Integrations", "lead"],
    ["International Relations Analyst", null],
    ["Lead Software Engineer", "lead"],
    ["Engineering Team Lead", "lead"],
    ["Tech Lead, Payments", "lead"],
    ["Head of Security", "lead"],
    ["Director of Engineering", "lead"],
    ["Leadership Development Program Associate", null],
    ["Lead Generation Specialist", null],
    ["Sales Leads Specialist", null],
    ["Software Engineer, Leads Platform", null],
    ["Team Lead, Leads Platform", "lead"],
    ["Misleading Claims Investigator", null],
    ["Senior Software Engineer", "senior"],
    ["Sr. Data Engineer", "senior"],
    ["Senior Software Engineer, Intern Tools", "senior"],
    ["Lead Recruiter, Early Careers", "lead"],
    ["Staff Engineer", "senior"],
    ["Staff Software Engineer, Backend", "senior"],
    ["Staff Machine Learning Engineer", "senior"],
    ["Staff Accountant", null],
    ["Staffing Coordinator", null],
    ["Medical Staff Coordinator", null],
    ["Subject Matter Expert", "senior"],
    ["Software Engineer Intern", "student"],
    ["Student Researcher", "student"],
    ["Graduate Software Engineer", "student"],
    ["New Grad Software Engineer", "student"],
    ["Undergraduate Research Assistant", "student"],
    ["Postgraduate Researcher", "student"],
    ["Junior Developer", "student"],
    ["Jr. Developer", "student"],
    ["Entry-Level Analyst", "student"],
    ["Data Entry Clerk", null],
    ["Early Career Software Engineer", "student"],
    ["Mid-Level Backend Engineer", "mid"],
    ["Intermediate Developer", "mid"],
    ["Customer Experience Manager", null],
    ["Professional Services Engineer", null],
  ])("%s -> %s", (title, level) => { expect(experience(title)).toBe(level); });
  it.each([
    ["Mid-Senior level", "senior"], ["Entry level", "student"], ["Internship", "student"], ["Experienced", "entry"], ["Experienced Professional", "entry"],
    ["Professional", "entry"], ["Director", "lead"], ["Associate", null], ["Not Applicable", null],
  ])("level field %s -> %s", (value, level) => { expect(experience(value)).toBe(level); });
});

describe("role synonyms", () => {
  it.each([
    "SDE Intern", "SDE-1", "SDE II", "Software Development Engineer Intern", "Software Engineer, Backend", "SWE Intern", "Senior Software Engineer",
    "Software Engineering Intern", "Software Developer", "software engineers", "Software Engineering Internship (Summer 2027)", "Software Engineering Co-op",
  ])("SDE matches %s", title => { expect(titleMatches(["SDE"], title)).toBe(true); });
  it.each(["SDET", "SDET Intern", "Sales Development Executive", "Software Development Engineer in Test", "Software Engineer in Test II", "Developer Advocate", "Hardware Engineer",
    "Software Engineering Manager", "Senior Software Engineering Manager", "Director of Software Engineering", "VP, Software Engineering",
    "Head of Software Engineering", "Software Engineering Recruiter", "Technical Recruiter, Software Engineers", "Software Engineer Manager",
    "Manager, Software Development Engineers", "Software Engineering Program Manager", "Professor of Software Engineering"])(
    "SDE does not match %s", title => { expect(titleMatches(["SDE"], title)).toBe(false); });
  it("expands the wanted phrase and keeps test roles for those who ask", () => {
    expect(titleMatches(["SDE Intern"], "Software Engineer Intern")).toBe(true);
    expect(titleMatches(["SDE Intern"], "Software Engineer")).toBe(false);
    expect(titleMatches(["Software Engineer"], "SWE Intern")).toBe(true);
    expect(titleMatches(["SDET"], "Software Development Engineer in Test")).toBe(true);
    expect(titleMatches(["SDET"], "QA Engineer")).toBe(true);
    expect(titleMatches(["Software Engineer in Test"], "SDET II")).toBe(true);
    expect(titleMatches(["ML Engineer"], "Machine Learning Engineer, Ranking")).toBe(true);
    expect(titleMatches(["Machine Learning Engineer"], "AI Engineer")).toBe(true);
    expect(titleMatches(["ML Engineer"], "Applied Scientist")).toBe(false);
    expect(titleMatches(["Front-end developer"], "Frontend Engineer")).toBe(true);
    expect(titleMatches(["Backend Engineer"], "Back End Developer")).toBe(true);
    expect(titleMatches(["Full stack"], "Full-Stack Engineer")).toBe(true);
    expect(titleMatches(["SRE"], "Site Reliability Engineer")).toBe(true);
    expect(titleMatches(["DevOps Engineer"], "SRE Intern")).toBe(true);
    expect(titleMatches(["Data Scientist"], "Data Analyst")).toBe(false);
    expect(titleMatches(["Product Manager"], "PM, Growth")).toBe(false);
  });
  it("keeps people roles out unless the wanted role names them", () => {
    expect(titleMatches(["Software Engineering Manager"], "Senior Software Engineering Manager")).toBe(true);
    expect(titleMatches(["Software Engineering Manager"], "Software Engineer")).toBe(false);
    expect(titleMatches(["Product Manager"], "Senior Product Manager")).toBe(true);
    expect(titleMatches(["Data Scientist"], "Data Scientist Manager")).toBe(false);
    expect(titleMatches(["Software Engineering"], "Software Engineer, Backend")).toBe(true);
    expect(titleMatches(["Software Engineering"], "Director of Software Engineering")).toBe(false);
  });
  it("matches the extra words of a wanted role in any order and form", () => {
    expect(titleMatches(["SDE Intern"], "Software Engineer Internship")).toBe(true);
    expect(titleMatches(["SDE Intern"], "Intern, Software Engineer")).toBe(true);
    expect(titleMatches(["SDE Intern"], "Software Engineering Internship")).toBe(true);
    expect(titleMatches(["SDE Intern"], "SWE Interns 2027")).toBe(true);
    expect(titleMatches(["SDE Intern"], "Senior Software Engineer")).toBe(false);
    expect(titleMatches(["SDE Intern"], "Software Engineer in Test Intern")).toBe(false);
    expect(titleMatches(["SDE Intern"], "Internal Tools Software Engineer")).toBe(false);
    expect(titleMatches(["Senior SDE"], "Sr. Software Engineer")).toBe(true);
    expect(titleMatches(["Software Engineering Intern"], "SWE Intern")).toBe(true);
    expect(titleMatches(["Software Engineering Intern"], "Software Engineer")).toBe(false);
  });
  it("keeps SRE to SRE and DevOps engineers", () => {
    expect(titleMatches(["SRE"], "Senior DevOps Manager")).toBe(false);
    expect(titleMatches(["SRE"], "DevOps Engineer")).toBe(true);
    expect(titleMatches(["SRE"], "SRE Manager")).toBe(false);
    expect(titleMatches(["DevOps"], "DevOps Specialist")).toBe(true);
    expect(titleMatches(["DevOps"], "Site Reliability Engineer")).toBe(true);
    expect(titleMatches(["DevOps"], "Senior DevOps Manager")).toBe(false);
  });
  it.each([["SDE"], ["Software Engineer"]])("the %s email filter skips people roles", wanted => {
    for (const title of ["Software Engineering Manager", "Software Engineering Recruiter", "Director of Software Engineering", "Head of Software Engineering"]) {
      expect(alertTitleAllowed({ alertTitles: [wanted] }, title)).toBe(false);
    }
    for (const title of ["Software Engineering Intern", "Software Engineer, Backend"]) expect(alertTitleAllowed({ alertTitles: [wanted] }, title)).toBe(true);
  });
  it("matches other phrases as plain whole words", () => {
    expect(titleMatches(["engineer"], "Senior Engineer")).toBe(true);
    expect(titleMatches(["engineer"], "Engineering Manager")).toBe(false);
    expect(titleMatches(["Designer"], "Product Designers")).toBe(true);
    expect(titleMatches(["  ", ""], "Anything")).toBe(false);
    expect(titleMatches([], "Anything")).toBe(false);
  });
});

describe("scoring honesty", () => {
  it("never scores the Toast principal role as a 100% internship match", () => {
    const toast = listing({ title: "Principal Software Engineer, International Integrations", company: "Toast", requirements: extractRequirements(twenty) });
    expect(toast.requirements).toHaveLength(20);
    expect([toast.opportunity, toast.experience]).toEqual([null, "lead"]);
    const result = scoreListing(profile(), toast);
    expect(result.reasons).not.toContain("opportunity type: matched");
    expect(result.reasons).toEqual(expect.arrayContaining(["opportunity type: unknown; half credit", "experience: lead level is above yours; score capped at 49",
      "resume skills: add skills or upload a resume to compare (20 listed)", "role: not set; add roles or skills for sharper matches; score capped at 89"]));
    expect(result.fit).toMatchObject({ met: [], total: 20 });
    // Type 10 of 20, place 15 of 15, level 0 of 10, skills 15 of 30 is 53, capped at 49 for a lead level on a student profile.
    expect(result.score).toBe(49);
  });
  it("caps senior and lead titles for a student-only profile below the email line, even with a role and every skill", () => {
    const sde = profile({ roles: ["SDE"], skills: ["Java", "Python", "AWS"] });
    const staff = scoreListing(sde, listing({ title: "Staff Software Engineer", requirements: ["Java"] }));
    expect(staff.reasons).toContain("experience: senior level is above yours; score capped at 49");
    expect(staff.score).toBe(49);
    const toast = scoreListing(sde, listing({ title: "Principal Software Engineer, International Integrations", requirements: ["Java", "Python", "AWS"] }));
    expect(toast.score).toBe(49);
    expect(scoreListing(sde, listing({ title: "Senior Software Engineering Manager", requirements: ["Java", "Python"] })).score).toBeLessThan(50);
    expect(scoreListing(sde, listing({ title: "Mid-Level Backend Engineer" })).score).toBeLessThanOrEqual(49);
  });
  it("treats one level up as a plain mismatch and overqualified listings as no cap", () => {
    const entry = profile({ roles: ["SDE"], experience: ["entry"] });
    const mid = scoreListing(entry, listing({ title: "Software Engineer", opportunity: "internship", experience: "mid" }));
    expect(mid.reasons).toContain("experience: no match");
    // Role 30, type 20, place 15, level 0 of 10.
    expect(mid.score).toBe(Math.round(65 / 75 * 100));
    expect(scoreListing(entry, listing({ experience: "senior" })).score).toBe(49);
    expect(scoreListing(profile({ roles: ["SDE"], experience: ["senior"] }), listing({ experience: "student" })).score).toBe(Math.round(65 / 75 * 100));
    expect(scoreListing(profile({ roles: ["SDE"], experience: ["student", "mid"] }), listing({ experience: "senior" })).score).toBe(Math.round(65 / 75 * 100));
    expect(scoreListing(profile({ roles: ["SDE"], experience: [] }), listing({ experience: "lead" })).score).toBe(100);
  });
  it("labels skills as unset when the profile has none", () => {
    const empty = scoreListing(profile(), listing({ requirements: ["Java", "Python"] }));
    expect(skillsUnset(empty.reasons)).toBe(true);
    expect(skillsLabel(empty)).toBe("Add skills to compare (2 listed)");
    const some = scoreListing(profile({ skills: ["Java"] }), listing({ requirements: ["Java", "Python"] }));
    expect(skillsUnset(some.reasons)).toBe(false);
    expect(skillsLabel(some)).toBe("1 of 2 skills");
  });
  it("keeps the old stored values from reaching 100 without roles or skills", () => {
    const stored = listing({ title: "Principal Software Engineer, International Integrations", opportunity: "internship", experience: "student", requirements: extractRequirements(twenty) });
    const result = scoreListing(profile(), stored);
    // Type 20, place 15, level 10, skills 15 of 30 is 80 of 100.
    expect(result.score).toBe(80);
  });
  it("caps a profile with no roles, keywords or skills at 89 even when every check matches", () => {
    const result = scoreListing(profile(), listing());
    expect(result.reasons).toEqual(["opportunity type: matched", "location or remote: matched", "experience: matched", "role: not set; add roles or skills for sharper matches; score capped at 89"]);
    expect(result.score).toBe(89);
    expect(scoreListing(profile({ keywords: ["backend"] }), listing({ description: "Backend work" })).score).toBe(100);
    expect(scoreListing(profile({ roles: ["SDE"] }), listing()).score).toBe(100);
  });
  it("gives proportional credit for skills", () => {
    const withSkills = profile({ roles: ["SDE"], skills: ["Python", "Go"] });
    const four = listing({ requirements: ["Python", "Go", "Rust", "Java"] });
    const half = scoreListing(withSkills, four);
    // Role 30, type 20, place 15, level 10, skills 15 of 30 is 86, capped at 50 + 50 × 2/4.
    expect(half.reasons).toContain("resume skills: 2 of 4 matched; score capped at 75");
    expect(half.score).toBe(75);
    const one = scoreListing(withSkills, listing({ requirements: ["Python", "Rust", "Java", "Scala"] }));
    expect(one.score).toBe(63);
    // Two of ten: the case where the old weights showed 80%.
    const ten = ["Python", "Go", "Rust", "Java", "Scala", "Kotlin", "Swift", "Ruby", "Elixir", "Haskell"];
    expect(scoreListing(withSkills, listing({ requirements: ten })).score).toBe(60);
    expect(scoreListing(withSkills, listing({ requirements: ["Python", "Go"] })).score).toBe(100);
  });
  it("caps a profile that matches none of three or more listed skills at 50, and leaves one or two listed skills uncapped", () => {
    const withSkills = profile({ roles: ["SDE"], skills: ["Python"] });
    const result = scoreListing(withSkills, listing({ requirements: ["Rust", "Java", "Scala"] }));
    expect(result.reasons).toContain("resume skills: 0 of 3 matched; score capped at 50");
    expect(result.score).toBe(50);
    expect(scoreListing(withSkills, listing({ requirements: ["Rust", "Java"] })).score).toBe(Math.round(75 / 105 * 100));
  });
  it("uses resume skills and leaves soft skills out", () => {
    const withResume = profile({ roles: ["SDE"], resume: { fileName: "cv.pdf", uploadedAt: "2026-01-01T00:00:00.000Z", skills: ["Go"] } });
    const result = scoreListing(withResume, listing({ requirements: ["Go", "Communication"] }));
    expect(result.reasons).toContain("resume skills: 1 of 1 matched");
    expect(result.score).toBe(100);
  });
  it("gives half credit when a profile has skills and the posting names none", () => {
    const result = scoreListing(profile({ roles: ["SDE"], skills: ["Go"] }), listing());
    expect(result.reasons).toContain("resume skills: unknown; half credit");
    expect(result.score).toBe(Math.round(90 / 105 * 100));
  });
  it("leaves skills out when neither side names any", () => {
    const result = scoreListing(profile({ roles: ["SDE"] }), listing());
    expect(result.reasons.some(reason => reason.startsWith("resume skills"))).toBe(false);
    expect(result.score).toBe(100);
  });
  it("only reaches 100 when every active check fully matches, even past rounding", () => {
    const skills = extractRequirements(twenty);
    const result = scoreListing(profile({ roles: ["SDE"], skills: skills.slice(1), companies: ["Acme"], minimumPay: { amount: 1, currency: "USD", period: "year" },
      season: { term: "summer", year: 2027 } }), listing({ title: "Software Engineer Intern, Summer 2027", requirements: skills, pay: { amount: 2, currency: "USD", period: "year" } }));
    expect(result.reasons).toContain("resume skills: 19 of 20 matched; score capped at 98");
    expect(result.score).toBe(98);
  });
  it("keeps the existing 49 caps", () => {
    expect(scoreListing(profile({ roles: ["SDE"] }), listing({ opportunity: "full-time" })).score).toBe(49);
    expect(scoreListing(profile({ roles: ["SDE"] }), listing({ remote: false })).score).toBe(49);
    expect(scoreListing(profile(), listing({ opportunity: "full-time" })).score).toBe(49);
  });
});

describe("season years by whole words", () => {
  it("does not read a year inside a longer number", () => {
    expect(seasonMatch({ term: "summer", year: 2027 }, "Summer Intern, Req 120271", "")).toBeNull();
    expect(seasonMatch({ term: "summer", year: 2027 }, "Summer Intern", "Office code 20270.")).toBeNull();
    expect(seasonMatch({ term: "summer", year: 2027 }, "Summer Intern", "Starts summer 2027.")).toBe(true);
  });
});
