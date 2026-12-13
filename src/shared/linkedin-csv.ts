import { ContactInput } from "../contracts/types";

/** LinkedIn caps a member at 30,000 connections, so a real export never has more rows than this. */
export const MAX_CONNECTION_ROWS = 30_000;
export const MAX_CSV_BYTES = 5 * 1024 * 1024;
const HEADER_SEARCH_ROWS = 50;
const MAX_ISSUES = 100;

export type ImportIssue = { row: number; message: string };
export type ConnectionRow = { row: number; input: ReturnType<typeof ContactInput.parse> };
export type ParsedConnections = { rows: ConnectionRow[]; skipped: number; issues: ImportIssue[] };
export class CsvRejected extends Error {}

/** RFC 4180 records: quoted fields may hold commas, newlines and doubled quotes. CRLF, LF and CR all end a record. */
export function parseCsv(text: string): string[][] {
  const records: string[][] = [];
  let record: string[] = [], field = "", quoted = false, i = 0;
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const endField = () => { record.push(field); field = ""; };
  const endRecord = () => { endField(); records.push(record); record = []; };
  while (i < source.length) {
    const char = source[i]!;
    if (quoted) {
      if (char === '"') {
        if (source[i + 1] === '"') { field += '"'; i += 2; continue; }
        quoted = false;
      } else field += char;
      i++; continue;
    }
    if (char === '"' && field === "") quoted = true;
    else if (char === ",") endField();
    else if (char === "\r" || char === "\n") {
      endRecord();
      if (char === "\r" && source[i + 1] === "\n") i++;
    } else field += char;
    i++;
  }
  if (quoted) throw new CsvRejected("A quoted value is never closed, so the file looks cut off. Download the export again.");
  if (field !== "" || record.length) endRecord();
  return records;
}

const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
function isoDate(year: number, month: number, day: number) {
  if (year < 1900 || year > 2999 || month < 1 || month > 12 || day < 1) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1) return null;
  return date.toISOString().slice(0, 10);
}
const monthIndex = (name: string) => months.indexOf(name.slice(0, 3).toLowerCase()) + 1;

/** "15 Mar 2024" (LinkedIn's format), "Mar 15, 2024", "2024-03-15" or "03/15/2024" as YYYY-MM-DD; null when unreadable. */
export function connectedOnDate(value: string): string | null {
  const text = value.trim();
  let m = /^(\d{1,2})[\s-]+([A-Za-z]{3,9})\.?[\s-]+(\d{4})$/.exec(text);
  if (m && monthIndex(m[2]!) > 0) return isoDate(+m[3]!, monthIndex(m[2]!), +m[1]!);
  m = /^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/.exec(text);
  if (m && monthIndex(m[1]!) > 0) return isoDate(+m[3]!, monthIndex(m[1]!), +m[2]!);
  m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (m) return isoDate(+m[1]!, +m[2]!, +m[3]!);
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  // US order, unless the first number can only be a day.
  if (m) return +m[1]! > 12 ? isoDate(+m[3]!, +m[2]!, +m[1]!) : isoDate(+m[3]!, +m[1]!, +m[2]!);
  return null;
}

const columns = {
  first: ["first name"], last: ["last name"], url: ["url", "profile url"], email: ["email address", "email"],
  company: ["company"], position: ["position"], connectedOn: ["connected on"],
} as const;
const clean = (value: string | undefined) => (value ?? "").replace(/\s+/g, " ").trim();

/**
 * Reads LinkedIn's Connections.csv (Settings & Privacy > Data privacy > Get a copy of your data). The file starts with a
 * few "Notes:" lines before the header. Row numbers count every line a spreadsheet would show, so issues point at the
 * row the person sees. Rows without a name or company are skipped with an issue: contacts are matched to jobs by company.
 */
export function parseConnections(text: string): ParsedConnections {
  if (text.length > MAX_CSV_BYTES || new TextEncoder().encode(text).length > MAX_CSV_BYTES) throw new CsvRejected("The file is larger than 5 MB. Upload LinkedIn's Connections.csv on its own.");
  const records = parseCsv(text);
  const headerAt = records.slice(0, HEADER_SEARCH_ROWS).findIndex(cells => {
    const names = cells.map(cell => clean(cell).toLowerCase());
    return names.includes("first name") && names.includes("last name");
  });
  if (headerAt < 0) throw new CsvRejected("This doesn't look like LinkedIn's Connections.csv: no row has First Name and Last Name columns.");
  const header = records[headerAt]!.map(cell => clean(cell).toLowerCase());
  const at = Object.fromEntries(Object.entries(columns).map(([key, names]) =>
    [key, header.findIndex(name => (names as readonly string[]).includes(name))])) as Record<keyof typeof columns, number>;
  const issues: ImportIssue[] = [];
  const issue = (row: number, message: string) => { if (issues.length < MAX_ISSUES) issues.push({ row, message: message.slice(0, 500) }); };
  if (at.company < 0) issue(headerAt + 1, "This export has no Company column, so no one can be matched to a company. LinkedIn exports requested from December 20, 2026 are reported to leave out companies; an older export, or adding people by hand, still works.");

  const rows: ConnectionRow[] = [];
  let skipped = 0, dataRows = 0;
  records.slice(headerAt + 1).forEach((cells, index) => {
    const row = headerAt + index + 2;
    if (cells.every(cell => !cell.trim())) return;
    if (++dataRows > MAX_CONNECTION_ROWS) throw new CsvRejected(`The file has more than ${MAX_CONNECTION_ROWS.toLocaleString("en")} connections, which is more than LinkedIn allows. Check that it is Connections.csv.`);
    const get = (key: keyof typeof columns) => at[key] < 0 ? "" : clean(cells[at[key]]);
    const name = [get("first"), get("last")].filter(Boolean).join(" ");
    const company = get("company");
    if (!name) { skipped++; issue(row, "Skipped: no name."); return; }
    if (!company) { skipped++; issue(row, `Skipped ${name}: no company listed, so they can't be matched to jobs.`); return; }
    const url = get("url"), email = get("email");
    const parsed = ContactInput.safeParse({
      name, company, position: get("position").slice(0, 240).trim() || null,
      url: url && ContactInput.shape.url.safeParse(url).success ? url : null,
      email: email && ContactInput.shape.email.safeParse(email).success ? email : null,
      connectedOn: connectedOnDate(get("connectedOn")),
    });
    if (!parsed.success) {
      skipped++;
      const field = parsed.error.issues[0]?.path[0];
      issue(row, `Skipped ${name.slice(0, 80)}: the ${field === "company" ? "company name" : field === "name" ? "name" : "row"} is too long.`);
      return;
    }
    rows.push({ row, input: parsed.data });
  });
  return { rows, skipped, issues };
}
