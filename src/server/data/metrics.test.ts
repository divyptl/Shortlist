import { describe, expect, it } from "vitest";
import { monthIn, reportMonths } from "./metrics";

describe("report months", () => {
  it("reads the month in the profile's time zone", () => {
    const at = new Date("2026-12-31T20:00:00.000Z");
    expect(monthIn(at, "UTC")).toBe("2026-12");
    expect(monthIn(at, "Asia/Kolkata")).toBe("2027-01");
    expect(monthIn(new Date("2027-01-01T03:00:00.000Z"), "America/Los_Angeles")).toBe("2026-12");
  });

  it("offers the current month and the 12 before it, across a year boundary", () => {
    const months = reportMonths("UTC", new Date("2027-02-10T12:00:00.000Z"));
    expect(months).toHaveLength(13);
    expect(months.slice(0, 4)).toEqual(["2027-02", "2027-01", "2026-12", "2026-11"]);
    expect(months.at(-1)).toBe("2026-02");
    expect(new Set(months).size).toBe(13);
    expect(reportMonths("Asia/Kolkata", new Date("2026-12-31T20:00:00.000Z"))[1]).toBe("2026-12");
    expect(reportMonths("UTC", new Date("2026-03-31T12:00:00.000Z")).slice(0, 2)).toEqual(["2026-03", "2026-02"]);
  });
});
