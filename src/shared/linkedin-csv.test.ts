import { describe, expect, it } from "vitest";
import { connectedOnDate, CsvRejected, MAX_CONNECTION_ROWS, parseConnections, parseCsv } from "./linkedin-csv";

const preamble = 'Notes:\r\n"When exporting your connection data, you may notice that some of the email addresses are missing. You will only see email addresses for connections who have allowed their connections to see or download their email address using this setting https://www.linkedin.com/psettings/privacy/email. You can learn more here https://www.linkedin.com/help/linkedin/answer/261"\r\n\r\n';
const header = "First Name,Last Name,URL,Email Address,Company,Position,Connected On\r\n";

describe("CSV records", () => {
  it("reads quoted commas, newlines and doubled quotes with any line ending", () => {
    expect(parseCsv('a,"b, c","say ""hi"""\r\n"multi\r\nline",x\ny\rz,')).toEqual([["a", "b, c", 'say "hi"'], ["multi\r\nline", "x"], ["y"], ["z", ""]]);
  });
  it("drops a byte order mark and keeps empty lines as empty records", () => {
    expect(parseCsv("﻿a\n\nb\n")).toEqual([["a"], [""], ["b"]]);
    expect(parseCsv("")).toEqual([]);
  });
  it("rejects a quote that never closes", () => {
    expect(() => parseCsv('a,"b\nc')).toThrow(CsvRejected);
  });
});

describe("connection dates", () => {
  it("reads LinkedIn's format and common alternatives", () => {
    expect(connectedOnDate("15 Mar 2024")).toBe("2024-03-15");
    expect(connectedOnDate("01 Jan 2019")).toBe("2019-01-01");
    expect(connectedOnDate("3 September 2021")).toBe("2021-09-03");
    expect(connectedOnDate("Mar 5, 2024")).toBe("2024-03-05");
    expect(connectedOnDate("2024-02-29")).toBe("2024-02-29");
    expect(connectedOnDate("03/15/2024")).toBe("2024-03-15");
    expect(connectedOnDate("15/03/2024")).toBe("2024-03-15");
  });
  it("returns null for anything else", () => {
    for (const value of ["", "30 Feb 2024", "15 Foo 2024", "2023-02-29", "yesterday", "13/13/2024"]) expect(connectedOnDate(value)).toBeNull();
  });
});

describe("LinkedIn Connections.csv", () => {
  it("skips the notes, finds the header and reads each connection", () => {
    const csv = "﻿" + preamble + header
      + "Priya,Sharma,https://www.linkedin.com/in/priya,,\"Acme, Inc.\",\"Data Analyst, Growth\",15 Mar 2024\r\n"
      + "Sam,Lee,https://www.linkedin.com/in/sam,sam@example.com,Globex,\"Says \"\"hi\"\"\nthen leaves\",02 Jan 2019\r\n";
    const { rows, skipped, issues } = parseConnections(csv);
    expect(skipped).toBe(0);
    expect(issues).toEqual([]);
    expect(rows).toEqual([
      { row: 5, input: { name: "Priya Sharma", company: "Acme, Inc.", position: "Data Analyst, Growth", url: "https://www.linkedin.com/in/priya", email: null, connectedOn: "2024-03-15" } },
      { row: 6, input: { name: "Sam Lee", company: "Globex", position: 'Says "hi" then leaves', url: "https://www.linkedin.com/in/sam", email: "sam@example.com", connectedOn: "2019-01-02" } },
    ]);
  });

  it("reads columns by name in any order and without the notes", () => {
    const { rows } = parseConnections("Company,Connected On,Last Name,First Name\nAcme,bad date,Kim,Alex\n");
    expect(rows[0]?.input).toEqual({ name: "Alex Kim", company: "Acme", position: null, url: null, email: null, connectedOn: null });
  });

  it("skips rows without a name or company and reports them by spreadsheet row", () => {
    const csv = header + ",,,,Acme,,\n\nAna,,,,,,\n,Solo,,,Globex,Engineer,\n";
    const { rows, skipped, issues } = parseConnections(csv);
    expect(rows.map(r => [r.row, r.input.name])).toEqual([[5, "Solo"]]);
    expect(skipped).toBe(2);
    expect(issues).toEqual([{ row: 2, message: "Skipped: no name." },
      { row: 4, message: "Skipped Ana: no company listed, so they can't be matched to jobs." }]);
  });

  it("clears an invalid link or email but keeps the person, and trims a long position", () => {
    const csv = header + `Ana,Ruiz,javascript:alert(1),not-an-email,Acme,${"P".repeat(300)},15 Mar 2024\n`;
    const { rows } = parseConnections(csv);
    expect(rows[0]?.input).toMatchObject({ url: null, email: null, connectedOn: "2024-03-15" });
    expect(rows[0]?.input.position).toHaveLength(240);
  });

  it("skips a company name too long to store", () => {
    const { rows, issues } = parseConnections(header + `Ana,Ruiz,,,${"C".repeat(241)},,\n`);
    expect(rows).toEqual([]);
    expect(issues[0]).toEqual({ row: 2, message: "Skipped Ana Ruiz: the company name is too long." });
  });

  it("explains an export without a Company column", () => {
    const { rows, skipped, issues } = parseConnections("First Name,Last Name,URL,Connected On\nAna,Ruiz,https://www.linkedin.com/in/ana,15 Mar 2024\n");
    expect(rows).toEqual([]);
    expect(skipped).toBe(1);
    expect(issues[0]?.message).toMatch(/no Company column/);
  });

  it("keeps at most 100 issues", () => {
    const { skipped, issues } = parseConnections(header + "Ana,,,,,,\n".repeat(150));
    expect(skipped).toBe(150);
    expect(issues).toHaveLength(100);
  });

  it("rejects files that are not a connections export, too large or too long", () => {
    expect(() => parseConnections("Name,Company\nAna,Acme\n")).toThrow(/First Name and Last Name/);
    expect(() => parseConnections("x".repeat(5 * 1024 * 1024 + 1))).toThrow(/5 MB/);
    expect(() => parseConnections("é".repeat(3 * 1024 * 1024))).toThrow(/5 MB/);
    expect(() => parseConnections("First Name,Last Name,Company\n" + "A,B,C\n".repeat(MAX_CONNECTION_ROWS + 1))).toThrow(/more than 30,000/);
    expect(parseConnections("First Name,Last Name,Company\n" + "A,B,C\n".repeat(MAX_CONNECTION_ROWS)).rows).toHaveLength(MAX_CONNECTION_ROWS);
  });
});
