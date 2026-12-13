import { describe, expect, it } from "vitest";
import { builtinSource, characters, joinSkills, LINKEDIN_NOTE_LIMIT, placeholderValues, renderCustom, relativeDay, renderTemplate,
  sampleValues, suggestedKind, templateKinds } from "./templates";

const now = Date.parse("2026-12-12T12:00:00.000Z");
const base = { title: "Data Analyst Intern", company: "Acme", now };

describe("message templates", () => {
  it("writes a short casual follow-up with the contact's first name and when you applied", () => {
    const { subject, body } = renderTemplate("follow-up", "casual", { ...base, contactName: "Priya Sharma", appliedAt: "2026-12-03T09:00:00.000Z" });
    expect(subject).toBe("Following up: Data Analyst Intern");
    expect(body).toBe("Hi Priya,\n\nJust checking in on my application for the Data Analyst Intern role at Acme (I applied 9 days ago). "
      + "I'm still really keen on it, and happy to send anything else that helps.\n\nThanks!");
    expect(body.split(/\s+/).length).toBeLessThan(60);
  });

  it("falls back to a neutral greeting and adds a signature when given", () => {
    const { body } = renderTemplate("referral", "casual", { ...base, signature: "Divy" });
    expect(body.startsWith("Hi there,")).toBe(true);
    expect(body.endsWith("Thanks!\nDivy")).toBe(true);
    expect(body).toContain("would love a referral");
  });

  it("offers a longer formal tone and mentions a recent interview in the thank-you", () => {
    const formal = renderTemplate("thank-you", "formal", { ...base, contactName: "Sam", interviewAt: "2026-12-11T10:00:00.000Z" });
    expect(formal.subject).toBe("Thank you: Data Analyst Intern interview");
    expect(formal.body).toMatch(/^Dear Sam,\n\nThank you for taking the time to speak with me yesterday about the Data Analyst Intern position at Acme\./);
    expect(formal.body.endsWith("Best regards,")).toBe(true);
  });

  it("picks the template that fits the stage", () => {
    expect(suggestedKind("Saved")).toBe("referral");
    expect(suggestedKind("Applied", null, now)).toBe("follow-up");
    expect(suggestedKind("Interviewing", "2026-12-11T10:00:00.000Z", now)).toBe("thank-you");
    expect(suggestedKind("Interviewing", "2026-12-20T10:00:00.000Z", now)).toBe("follow-up");
  });

  it("describes dates relative to now and ignores future or missing ones", () => {
    expect(relativeDay("2026-12-12T01:00:00.000Z", now)).toBe("today");
    expect(relativeDay("2026-11-01T01:00:00.000Z", now)).toBe("on Nov 1");
    expect(relativeDay("2026-12-20T01:00:00.000Z", now)).toBe("");
    expect(relativeDay(null, now)).toBe("");
  });

  it("writes a cold email that names matched skills and the posting, and leaves them out when unknown", () => {
    const full = renderTemplate("cold-email", "casual", { ...base, contactName: "Lee", skills: ["SQL", "Python", "Excel", "R"], jobUrl: "https://acme.example/jobs/1" });
    expect(full.subject).toBe("Interested in the Data Analyst Intern role");
    expect(full.body).toBe("Hi Lee,\n\nI'm reaching out about the Data Analyst Intern role at Acme, which lines up well with my experience in SQL, Python and Excel. "
      + "I'd love to chat about whether I could be a good fit, and I'm happy to send my resume.\n\nJob posting: https://acme.example/jobs/1\n\nThanks!");
    const bare = renderTemplate("cold-email", "formal", base);
    expect(bare.body).toBe("Hello,\n\nI am writing to express my interest in the Data Analyst Intern position at Acme.\n\n"
      + "I would welcome the opportunity to discuss my background and would be glad to share my resume. Thank you for your time and consideration.\n\nBest regards,");
  });

  it("keeps LinkedIn messages without a subject, and the connection note within LinkedIn's limit", () => {
    expect(LINKEDIN_NOTE_LIMIT).toBe(200);
    for (const tone of ["casual", "formal"] as const) {
      const note = renderTemplate("linkedin-note", tone, { ...base, title: "Senior Business Intelligence Analyst Intern",
        company: "Consolidated Logistics Holdings Inc.", contactName: "Bartholomew Smith", signature: "Someone With A Long Name" });
      expect(note.subject).toBe("");
      expect(note.body).not.toContain("\n");
      expect(note.body).not.toContain("Someone");
      expect(characters(note.body)).toBeLessThanOrEqual(LINKEDIN_NOTE_LIMIT);
    }
    expect(renderTemplate("linkedin-note", "casual", { ...base, contactName: "Priya Sharma" }).body)
      .toBe("Hi Priya, I'm applying for the Data Analyst Intern role at Acme and would love to connect. Thanks!");
    const referral = renderTemplate("linkedin-referral", "casual", { ...base, contactName: "Priya", jobUrl: "https://acme.example/j" });
    expect(referral.subject).toBe("");
    expect(referral.body).toContain("Data Analyst Intern role at Acme (https://acme.example/j) and wondered");
    expect(renderTemplate("linkedin-referral", "formal", base).body).toContain("position at Acme and wanted");
  });

  it("counts characters the way LinkedIn does", () => {
    expect(characters("héllo 👋")).toBe(7);
  });

  it("lists every built-in with its channel", () => {
    expect(templateKinds.map(t => `${t.kind}:${t.channel}`)).toEqual(["follow-up:email", "referral:email", "thank-you:email",
      "cold-email:email", "linkedin-note:linkedin", "linkedin-referral:linkedin"]);
  });

  it("joins up to three skills naturally", () => {
    expect(joinSkills([])).toBe("");
    expect(joinSkills(null)).toBe("");
    expect(joinSkills(["SQL"])).toBe("SQL");
    expect(joinSkills(["SQL", " Python ", "SQL"])).toBe("SQL and Python");
    expect(joinSkills(["A", "B", "C", "D"])).toBe("A, B and C");
  });
});

describe("custom templates", () => {
  const values = placeholderValues({ ...base, contactName: "  Priya   Sharma ", signature: "Alex", appliedAt: "2026-12-03T09:00:00.000Z",
    skills: ["SQL", "Python"], jobUrl: "https://acme.example/jobs/9" });

  it("fills every placeholder", () => {
    expect(values).toEqual({ firstName: "Priya", fullName: "Priya Sharma", company: "Acme", role: "Data Analyst Intern", appliedAgo: "9 days ago",
      matchedSkills: "SQL and Python", jobUrl: "https://acme.example/jobs/9", myName: "Alex", signature: "Alex" });
    const out = renderCustom({ subject: "{role} at {company}", body: "Hi {firstName} ({fullName}), I applied {appliedAgo} with {matchedSkills}. {jobUrl}\n{myName} / {signature}" }, values);
    expect(out).toEqual({ subject: "Data Analyst Intern at Acme",
      body: "Hi Priya (Priya Sharma), I applied 9 days ago with SQL and Python. https://acme.example/jobs/9\nAlex / Alex" });
  });

  it("leaves unknown placeholders visible and does not refill inserted values", () => {
    expect(renderCustom({ subject: null, body: "Hi {firstname}, {notAThing} {role}" }, values).body).toBe("Hi {firstname}, {notAThing} Data Analyst Intern");
    expect(renderCustom({ subject: null, body: "{fullName}" }, { fullName: "{role}" }).body).toBe("{role}");
    expect(renderCustom({ subject: "", body: "x" }, values).subject).toBe("");
  });

  it("collapses missing values cleanly", () => {
    const render = (body: string, v = {}) => renderCustom({ subject: null, body }, v).body;
    expect(render("Hi {firstName}, I'm applying.")).toBe("Hi, I'm applying.");
    expect(render("I applied to {role}  ({appliedAgo}) and   waited.", { role: "Analyst" })).toBe("I applied to Analyst and waited.");
    expect(render("I applied (on {appliedAgo}) [{jobUrl}] today.")).toBe("I applied today.");
    expect(render("I applied at {company}, which I found {jobUrl}.", { company: "Acme" })).toBe("I applied at Acme.");
    expect(render("Thanks, {myName}")).toBe("Thanks");
    expect(render("Job posting: {jobUrl}\n\nBye")).toBe("Bye");
    expect(render("Hello\n\n{signature}\n\nBye")).toBe("Hello\n\nBye");
    expect(render("Thanks!\n{signature}")).toBe("Thanks!");
    expect(render("{firstName} {fullName}")).toBe("");
    expect(render("Hi {firstName|there},")).toBe("Hi there,");
    expect(render("Hi {firstName|there},", { firstName: "Sam" })).toBe("Hi Sam,");
    expect(render("I like {matchedSkills} and {company}.", { company: "Acme" })).toBe("I like and Acme.");
  });

  it("keeps formatting on lines without a missing value", () => {
    expect(renderCustom({ subject: null, body: "  - item  one\r\n\r\n\r\n\r\nend   " }, {}).body).toBe("  - item  one\n\nend");
  });

  it("turns every built-in into an editable template that renders like the built-in", () => {
    for (const { kind, channel } of templateKinds) for (const tone of ["casual", "formal"] as const) {
      const source = builtinSource(kind, tone);
      expect(source.channel).toBe(channel);
      expect(source.subject === null).toBe(channel === "linkedin");
      expect(renderCustom(source, sampleValues).body).not.toMatch(/[{}]|\u0000| {2}|\(\)/);
      expect(renderCustom(source, {}).body).not.toMatch(/[{}]|\u0000| {2}|\(\)| ,| \./);
    }
    const followUp = builtinSource("follow-up", "casual");
    const input = { ...base, contactName: "Priya Sharma", appliedAt: "2026-12-03T09:00:00.000Z", signature: "Alex" };
    expect(renderCustom(followUp, placeholderValues(input))).toEqual(renderTemplate("follow-up", "casual", input));
    expect(renderCustom(builtinSource("follow-up", "formal"), placeholderValues({ ...base, contactName: "Sam" })))
      .toEqual(renderTemplate("follow-up", "formal", { ...base, contactName: "Sam" }));
    expect(renderCustom(builtinSource("cold-email", "casual"), placeholderValues({ ...base, skills: ["SQL"] })).body)
      .toBe(renderTemplate("cold-email", "casual", { ...base, skills: ["SQL"] }).body);
  });

  it("keeps the built-in connection note within the limit with sample values", () => {
    for (const tone of ["casual", "formal"] as const)
      expect(characters(renderCustom(builtinSource("linkedin-note", tone), sampleValues).body)).toBeLessThanOrEqual(LINKEDIN_NOTE_LIMIT);
  });
});

