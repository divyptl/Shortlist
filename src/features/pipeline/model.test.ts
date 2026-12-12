import { describe, expect, it } from "vitest";
import { emptyFilters, sortedRows, visibleRows, type Row } from "./model";

const now = Date.parse("2026-12-11T12:00:00.000Z");
const stamp = new Date(now).toISOString();
function row(id: string, company: string, stage: Row["application"]["stage"]): Row {
  return {
    application: { id, profileId: "profile", listingId: id, stage, version: 0, movedAt: stamp, createdAt: stamp, followedUpAt: null,
      details: { notes: "", contacts: [], resumeVersion: null, pay: null, links: [] } },
    listing: { id, title: "Product engineer", company, description: "", location: "New York", country: "US", opportunity: null, experience: null, requirements: [],
      remote: null, pay: null, url: null, postedAt: null, firstSeenAt: stamp, lastSeenAt: stamp, closedAt: null },
    events: [], history: [],
  };
}
describe("pipeline filters and table ordering", () => {
  const first = row("a", "Juniper", "Saved");
  const second = row("b", "Acorn", "Applied");
  first.events = [
    { id: "past", applicationId: "a", kind: "deadline", title: "Past", startsAt: "2026-12-01T12:00:00.000Z", endsAt: null },
    { id: "future", applicationId: "a", kind: "deadline", title: "Next", startsAt: "2026-12-18T12:00:00.000Z", endsAt: null },
  ];
  second.events = [{ id: "interview", applicationId: "b", kind: "interview", title: "Call", startsAt: stamp, endsAt: null }];
  it("combines stage, text, company and upcoming deadline conditions", () => {
    const all = [first, second];
    expect(visibleRows(all, { text: "YORK", company: "jUni", stage: "Saved", deadline: "7" }, now)).toEqual([first]);
    expect(visibleRows(all, { ...emptyFilters, deadline: "7" }, now + 8 * 86_400_000)).toEqual([]);
    expect(visibleRows(all, { ...emptyFilters, deadline: "7", stage: "Applied" }, now)).toEqual([]);
  });
  it("sorts future events and keeps unscheduled applications last", () => {
    const third = row("c", "Fir", "Saved");
    const all = [first, third, second];
    expect(sortedRows(all, "event", true, now)).toEqual([second, first, third]);
    expect(sortedRows(all, "event", false, now)).toEqual([first, second, third]);
    expect(sortedRows(all, "company", true, now)).toEqual([second, third, first]);
  });
});
