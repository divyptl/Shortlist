import { describe, expect, it } from "vitest";
import type { ProfileData } from "../../contracts/types";
import { defaultPreferences } from "../../shared/preferences";
import { addressPeers, companyList, companyProblem, listWords, seasonOptions } from "./options";

describe("season options", () => {
  it("drops seasons that are over, unless the profile still has one saved", () => {
    const december = new Date(2026, 11, 15);
    expect(seasonOptions(december).map(option => option.value).slice(0, 3)).toEqual(["winter-2026", "spring-2027", "summer-2027"]);
    expect(seasonOptions(december, "summer-2026")[0]).toEqual({ value: "summer-2026", label: "Summer 2026" });
    expect(seasonOptions(new Date(2026, 1, 1))[0]!.value).toBe("spring-2026");
  });
});

describe("watched company list", () => {
  it("reads one company per line, keeping commas and dropping repeats of the same company", () => {
    expect(companyList(" Acme, Inc.\r\n\nStripe\nstripe inc\n  \nGoogle Cloud\nGoogle")).toEqual(["Acme, Inc.", "Stripe", "Google Cloud", "Google"]);
    expect(companyList("")).toEqual([]);
  });

  it("enforces the saved limits", () => {
    expect(companyProblem(["Acme"])).toBe("");
    expect(companyProblem(Array.from({ length: 101 }, (_, i) => `Company ${i}`))).toMatch(/100/);
    expect(companyProblem(["x".repeat(241)])).toMatch(/240/);
  });
});

describe("profiles sharing an address", () => {
  const profile = (id: string, name: string, preferences: Partial<ProfileData["preferences"]>): ProfileData => ({
    id, name, createdAt: "2026-01-01T00:00:00.000Z", opportunities: ["internship"], roles: [], keywords: [], locations: [], countries: [], remoteOnly: false,
    experience: [], companies: [], skills: [], graduationYear: null, degree: null, minimumPay: null, season: null, resume: null,
    preferences: { ...defaultPreferences("UTC"), email: "me@example.com", ...preferences },
  });

  it("lists other profiles with the same address and what keeps them apart", () => {
    const mine = profile("a", "Interns", {});
    const peers = addressPeers(mine, [mine,
      profile("b", "Full-time", { email: " ME@example.com " }),
      profile("c", "Research", { timezone: "Asia/Kolkata", frequency: "daily", quietHours: { start: "22:00", end: "07:00" } }),
      profile("d", "Other", { email: "other@example.com" }),
      profile("e", "Off", { email: null })]);
    expect(peers).toEqual([{ id: "b", name: "Full-time", differs: [] }, { id: "c", name: "Research", differs: ["time zone", "frequency", "quiet hours"] }]);
  });

  it("matches nothing without an address and compares quiet hours by value", () => {
    expect(addressPeers(profile("a", "A", { email: null }), [profile("b", "B", { email: null })])).toEqual([]);
    const quiet = { start: "22:00", end: "07:00" };
    expect(addressPeers(profile("a", "A", { quietHours: quiet }), [profile("b", "B", { quietHours: { ...quiet } })])[0]!.differs).toEqual([]);
    expect(addressPeers(profile("a", "A", { quietHours: quiet }), [profile("b", "B", { quietHours: { ...quiet, end: "08:00" } })])[0]!.differs).toEqual(["quiet hours"]);
  });

  it("joins words for a sentence", () => {
    expect([listWords([]), listWords(["a"]), listWords(["a", "b"]), listWords(["a", "b", "c"])]).toEqual(["", "a", "a and b", "a, b and c"]);
  });
});
