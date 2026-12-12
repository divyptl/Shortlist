import { describe, expect, it } from "vitest";
import { relativeDay, renderTemplate, suggestedKind } from "./templates";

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
});
