export function wallTime(instant: string, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, year: "numeric", month: "2-digit",
    day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(new Date(instant));
  const get = (part: string) => parts.find(p => p.type === part)?.value;
  return get("year") + "-" + get("month") + "-" + get("day") + "T" + get("hour") + ":" + get("minute") + ":" + get("second");
}

export function utcInstant(date: string, time: string, zone: string) {
  const wall = date + "T" + (time.length === 5 ? time + ":00" : time);
  const target = Date.parse(wall + "Z");
  if (!Number.isFinite(target)) throw new Error("Enter a valid date and time.");
  // Try the offsets on either side of a local clock change. Prefer the earlier instant in a repeated hour.
  const candidates = [-1, 0, 1].map(days => {
    const sample = target + days * 86_400_000;
    const offset = Date.parse(wallTime(new Date(sample).toISOString(), zone) + "Z") - sample;
    return new Date(target - offset).toISOString();
  });
  const result = candidates.sort().find(instant => wallTime(instant, zone) === wall);
  if (!result) throw new Error("That local time does not occur in " + zone + ". Choose another time.");
  return result;
}
