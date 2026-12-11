import type Database from "better-sqlite3";

const stamp = (iso: string) => iso.replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
const escapeText = (s: string) => s.replace(/\\/g, "\\\\").replace(/\r\n|\r|\n/g, "\\n").replace(/[,;]/g, c => "\\" + c);

function fold(line: string) {
  let result = "", bytes = 0;
  for (const character of line) {
    const width = Buffer.byteLength(character);
    if (bytes + width > 75) { result += "\r\n "; bytes = 1; }
    result += character;
    bytes += width;
  }
  return result;
}

export function renderCalendar(db: Database.Database, now = new Date()) {
  const events = db.prepare(`SELECT e.id,e.kind,e.starts_at,e.ends_at,l.title,l.company FROM events e
    JOIN applications a ON a.id=e.application_id JOIN listings l ON l.id=a.listing_id ORDER BY e.starts_at,e.id`).all() as
    { id: string; kind: string; starts_at: string; ends_at: string | null; title: string; company: string }[];
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Shortlist//Calendar//EN", "CALSCALE:GREGORIAN"];
  for (const e of events) {
    lines.push("BEGIN:VEVENT", "UID:" + escapeText(e.id) + "@shortlist.local", "DTSTAMP:" + stamp(now.toISOString()),
      "DTSTART:" + stamp(e.starts_at));
    if (e.ends_at) lines.push("DTEND:" + stamp(e.ends_at));
    lines.push("SUMMARY:" + escapeText(e.kind.charAt(0).toUpperCase() + e.kind.slice(1) + " · " + e.title + " at " + e.company), "END:VEVENT");
  }
  return [...lines, "END:VCALENDAR"].map(fold).join("\r\n") + "\r\n";
}
