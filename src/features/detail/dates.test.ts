import { describe, expect, it } from "vitest";
import { utcInstant, wallTime } from "./dates";

describe("event inputs in the profile time zone", () => {
  it("converts a deadline with a half-hour offset", () => {
    expect(utcInstant("2026-12-12", "17:00", "Asia/Kolkata")).toBe("2026-12-12T11:30:00.000Z");
  });
  it("rejects a skipped hour and chooses the earlier occurrence of a repeated hour", () => {
    expect(() => utcInstant("2026-03-08", "02:30", "America/New_York")).toThrow("does not occur");
    const instant = utcInstant("2026-11-01", "01:30", "America/New_York");
    expect(instant).toBe("2026-11-01T05:30:00.000Z");
    expect(wallTime(instant, "America/New_York")).toBe("2026-11-01T01:30:00");
  });
});
