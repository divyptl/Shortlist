import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getDb, orm } from "../../db/client";
import { contacts } from "../../db/schema";
import { Contact, ContactImportResult, ContactMatch } from "../../contracts/types";
import { addContact, contactsAt, deleteContact, importConnections, removeImported, searchContacts } from "./contacts";
import { contactDelete, contactsDelete, contactsGet, contactsImport, contactsPost } from "./contact-handlers";

const dir = mkdtempSync(join(tmpdir(), "shortlist-contacts-"));
beforeAll(() => vi.stubEnv("DATA_DIR", dir));
afterAll(() => {
  getDb().close();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => { orm().delete(contacts).run(); });

const header = "Notes:\n\"Some email addresses are missing.\"\n\nFirst Name,Last Name,URL,Email Address,Company,Position,Connected On\n";
const manual = (name: string, company: string, extra = {}) => addContact({ name, company, position: null, url: null, email: null, connectedOn: null, ...extra });
const all = () => orm().select().from(contacts).all();

describe("contacts at a company", () => {
  it("lists exact matches first, then companies that extend or are extended by whole words", () => {
    manual("Zoe Exact", "Google LLC");
    manual("Amy Exact", "google");
    manual("Cloud Person", "Google Cloud");
    manual("Parent Person", "Alphabet");
    manual("Gogo Person", "Googlers Inc");
    const result = contactsAt("Google, Inc.");
    expect(result.map(c => [c.name, c.match])).toEqual([["Amy Exact", "exact"], ["Zoe Exact", "exact"], ["Cloud Person", "prefix"]]);
    for (const contact of result) ContactMatch.parse(contact);
    expect(contactsAt("Google Cloud Platform").map(c => [c.name, c.match])).toEqual([["Amy Exact", "prefix"], ["Cloud Person", "prefix"], ["Zoe Exact", "prefix"]]);
    expect(contactsAt("Nobody Corp")).toEqual([]);
  });

  it("matches across punctuation, ampersands and legal suffixes", () => {
    manual("Ana", "Procter & Gamble Co.");
    manual("Raj", "Swiggy Pvt. Ltd.");
    expect(contactsAt("Procter and Gamble").map(c => c.match)).toEqual(["exact"]);
    expect(contactsAt("SWIGGY").map(c => c.name)).toEqual(["Raj"]);
  });

  it("returns contacts without internal fields", () => {
    manual("Ana", "Acme", { email: "ana@example.com", url: "https://www.linkedin.com/in/ana" });
    const [ana] = contactsAt("Acme");
    expect(Object.keys(ana!).sort()).toEqual(["company", "connectedOn", "email", "id", "match", "name", "position", "source", "url"]);
  });
});

describe("manual contacts", () => {
  it("adds, refuses a duplicate person at the same company, searches and deletes", () => {
    const ana = manual("Ana Ruiz", "Acme Inc.", { position: "Recruiter" });
    expect(Contact.parse(ana).source).toBe("manual");
    expect(() => manual("Ana Ruiz", "ACME")).toThrow(/already in your contacts/);
    manual("Ana Ruiz", "Globex");
    expect(searchContacts("recruit", 10)).toMatchObject({ total: 1, linkedin: 0 });
    expect(searchContacts("GLOB", 10).contacts.map(c => c.company)).toEqual(["Globex"]);
    expect(searchContacts("", 1)).toMatchObject({ total: 2 });
    expect(searchContacts("", 1).contacts).toHaveLength(1);
    deleteContact(ana.id);
    expect(() => deleteContact(ana.id)).toThrow(/not found/);
    expect(all()).toHaveLength(1);
  });
});

describe("LinkedIn import", () => {
  const csv = header
    + "Priya,Sharma,https://www.linkedin.com/in/priya,,Acme Inc.,Data Analyst,15 Mar 2024\n"
    + "Sam,Lee,,sam@example.com,Globex,Engineer,02 Jan 2019\n"
    + "No,Company,,,,Engineer,02 Jan 2019\n";

  it("previews without writing, then adds, then reports unchanged rows as skipped", () => {
    const preview = importConnections(csv, true);
    expect(ContactImportResult.parse(preview)).toEqual({ added: 2, updated: 0, skipped: 1, issues: [{ row: 7, message: expect.stringMatching(/no company/) }] });
    expect(all()).toEqual([]);
    expect(importConnections(csv, false)).toEqual(preview);
    expect(all().map(c => [c.name, c.companyKey, c.source, c.connectedOn])).toEqual(expect.arrayContaining([
      ["Priya Sharma", "acme", "linkedin", "2024-03-15"], ["Sam Lee", "globex", "linkedin", "2019-01-02"]]));
    expect(importConnections(csv, false)).toMatchObject({ added: 0, updated: 0, skipped: 3 });
  });

  it("updates changed details without blanking ones the export leaves out, and keeps hand-added people manual", () => {
    manual("Sam Lee", "Globex LLC", { email: "sam@globex.example", position: "Old title" });
    importConnections(csv, false);
    const next = header + "Priya,Sharma,https://www.linkedin.com/in/priya-2,,ACME,Senior Analyst,15 Mar 2024\nSam,Lee,,,Globex,Engineer,\n";
    const preview = importConnections(next, true);
    expect(preview).toEqual({ added: 0, updated: 1, skipped: 1, issues: [] });
    expect(all().find(c => c.name === "Priya Sharma")?.position).toBe("Data Analyst");
    importConnections(next, false);
    const priya = all().find(c => c.name === "Priya Sharma")!;
    expect(priya).toMatchObject({ position: "Senior Analyst", url: "https://www.linkedin.com/in/priya-2", connectedOn: "2024-03-15", company: "Acme Inc." });
    const sam = all().find(c => c.name === "Sam Lee")!;
    expect(sam).toMatchObject({ source: "manual", email: "sam@example.com", position: "Engineer", company: "Globex LLC", connectedOn: "2019-01-02" });
    expect(removeImported()).toBe(1);
    expect(all().map(c => c.name)).toEqual(["Sam Lee"]);
  });

  it("moves someone who changed jobs to the new company, matched by profile link, in preview and import alike", () => {
    importConnections(header + "Ada,Lovelace,https://www.linkedin.com/in/ada,,Google,Engineer,01 Jan 2020\n", false);
    const next = header + "Ada,Lovelace,https://www.linkedin.com/in/ada,,Meta,Staff Engineer,01 Jan 2020\n";
    expect(importConnections(next, true)).toEqual({ added: 0, updated: 1, skipped: 0, issues: [] });
    expect(all().map(c => c.company)).toEqual(["Google"]);
    expect(importConnections(next, false)).toEqual({ added: 0, updated: 1, skipped: 0, issues: [] });
    expect(all().map(c => [c.name, c.company, c.companyKey, c.position, c.source])).toEqual([["Ada Lovelace", "Meta", "meta", "Staff Engineer", "linkedin"]]);
    expect(contactsAt("Google")).toEqual([]);
    expect(contactsAt("Meta").map(c => c.name)).toEqual(["Ada Lovelace"]);
    expect(importConnections(next, false)).toMatchObject({ added: 0, updated: 0, skipped: 1 });
    // A changed name at the same company is the same person too.
    expect(importConnections(header + "Ada,King,https://www.linkedin.com/in/ada,,Meta,Staff Engineer,\n", false)).toMatchObject({ added: 0, updated: 1 });
    expect(all().map(c => [c.name, c.company])).toEqual([["Ada King", "Meta"]]);
  });

  it("keeps a hand-added person manual when they move, and drops an imported copy left at the old company", () => {
    manual("Ada Lovelace", "Google", { url: "https://www.linkedin.com/in/ada" });
    importConnections(header + "Ada,Lovelace,https://www.linkedin.com/in/ada,,Meta,Engineer,\n", false);
    expect(all().map(c => [c.company, c.source])).toEqual([["Meta", "manual"]]);
    expect(removeImported()).toBe(0);

    orm().delete(contacts).run();
    importConnections(header + "Grace,Hopper,https://www.linkedin.com/in/grace,,Navy,Admiral,\n", false);
    manual("Grace Hopper", "Univac", { url: "https://www.linkedin.com/in/grace" });
    // Known at Univac already: the imported Navy row is out of date and goes; the hand-added row is refreshed.
    const file = header + "Grace,Hopper,https://www.linkedin.com/in/grace,,Univac,Programmer,\n";
    expect(importConnections(file, true)).toEqual({ added: 0, updated: 1, skipped: 0, issues: [] });
    expect(all()).toHaveLength(2);
    expect(importConnections(file, false)).toEqual({ added: 0, updated: 1, skipped: 0, issues: [] });
    expect(all().map(c => [c.company, c.position, c.source])).toEqual([["Univac", "Programmer", "manual"]]);
  });

  it("uses the last row when one profile link is listed twice", () => {
    const result = importConnections(header + "Ada,Lovelace,https://www.linkedin.com/in/ada,,Google,One,\nAda,Lovelace,https://www.linkedin.com/in/ada,,Meta,Two,\n", false);
    expect(result).toEqual({ added: 1, updated: 0, skipped: 1, issues: [{ row: 5, message: "Ada Lovelace at Google is listed again on row 6; that row was used." }] });
    expect(all().map(c => [c.company, c.position])).toEqual([["Meta", "Two"]]);
    // Two different people with the same name at one company are still one contact, as before.
    orm().delete(contacts).run();
    expect(importConnections(header + "Sam,Lee,https://www.linkedin.com/in/sam-1,,Acme,One,\nSam,Lee,https://www.linkedin.com/in/sam-2,,Acme,Two,\n", false))
      .toMatchObject({ added: 1, skipped: 1 });
  });

  it("uses the last of repeated rows and reports the repeat", () => {
    const result = importConnections(header + "Ana,Ruiz,,,Acme,One,\nAna,Ruiz,,,Acme Inc,Two,\n", false);
    expect(result).toEqual({ added: 1, updated: 0, skipped: 1, issues: [{ row: 5, message: "Ana Ruiz at Acme is listed again on row 6; that row was used." }] });
    expect(all().map(c => [c.position, c.company])).toEqual([["Two", "Acme Inc"]]);
  });

  it("rejects a file that is not a connections export and writes nothing", () => {
    expect(() => importConnections("a,b\n1,2\n", false)).toThrow(/First Name and Last Name/);
    expect(all()).toEqual([]);
  });
});

describe("contact routes", () => {
  const context = (params: Record<string, string> = {}) => ({ params: Promise.resolve(params) });
  const request = (url: string, init?: RequestInit) => new Request("http://127.0.0.1:3000" + url, init);
  const json = async (response: Response) => ({ status: response.status, body: response.status === 204 ? null : await response.json() });

  it("imports JSON or text bodies, previews, lists and clears imported contacts", async () => {
    const text = header + "Priya,Sharma,,,Acme,Analyst,15 Mar 2024\n";
    let result = await json(await contactsImport(request("/api/contacts/import?preview=1", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ csv: text }) }), context()));
    expect(result).toEqual({ status: 200, body: { data: { added: 1, updated: 0, skipped: 0, issues: [] } } });
    expect(all()).toEqual([]);
    result = await json(await contactsImport(request("/api/contacts/import", { method: "POST", headers: { "content-type": "text/csv" }, body: text }), context()));
    expect(result.body.data.added).toBe(1);
    result = await json(await contactsGet(request("/api/contacts?company=" + encodeURIComponent("Acme, Inc.")), context()));
    expect(result.body.data.map((c: { name: string; match: string }) => [c.name, c.match])).toEqual([["Priya Sharma", "exact"]]);
    result = await json(await contactsGet(request("/api/contacts?q=pri"), context()));
    expect(result.body).toMatchObject({ total: 1, linkedin: 1, nextCursor: null });
    expect((await contactsDelete(request("/api/contacts", { method: "DELETE" }), context())).status).toBe(400);
    expect((await contactsDelete(request("/api/contacts?source=linkedin", { method: "DELETE" }), context())).status).toBe(204);
    expect(all()).toEqual([]);
  });

  it("validates input and reports conflicts and missing contacts", async () => {
    const post = (body: unknown) => contactsPost(request("/api/contacts", { method: "POST", body: JSON.stringify(body) }), context());
    expect((await post({ name: "Ana", company: "Acme", url: "ftp://x" })).status).toBe(400);
    const created = await json(await post({ name: "Ana", company: "Acme", position: "  " }));
    expect(created).toMatchObject({ status: 201, body: { data: { name: "Ana", position: null, source: "manual" } } });
    expect((await post({ name: "Ana", company: "acme" })).status).toBe(409);
    expect((await contactDelete(request("/api/contacts/x", { method: "DELETE" }), context({ id: created.body.data.id }))).status).toBe(204);
    expect((await contactDelete(request("/api/contacts/x", { method: "DELETE" }), context({ id: created.body.data.id }))).status).toBe(404);
    expect((await contactsGet(request("/api/contacts?company=%20"), context())).status).toBe(400);
    expect((await contactsImport(request("/api/contacts/import", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }), context())).status).toBe(400);
    expect((await contactsImport(request("/api/contacts/import", { method: "POST", body: "  " }), context())).status).toBe(400);
    const huge = await contactsImport(request("/api/contacts/import", { method: "POST", body: "x".repeat(11 * 1024 * 1024) }), context());
    expect(huge.status).toBe(413);
  });
});

describe("address book paging", () => {
  it("pages through every contact in one stable order with offset, and rejects a bad offset", async () => {
    for (let i = 0; i < 25; i++) manual(`Person ${String(i).padStart(2, "0")}`, i % 2 ? "Acme" : "Globex");
    const seen: string[] = [];
    for (let offset = 0; offset < 25; offset += 10) {
      const page = searchContacts("", 10, offset);
      expect(page.total).toBe(25);
      seen.push(...page.contacts.map(contact => contact.name));
    }
    expect(seen).toEqual(Array.from({ length: 25 }, (_, i) => `Person ${String(i).padStart(2, "0")}`));
    expect(searchContacts("acme", 5, 10).contacts.map(contact => contact.company)).toEqual(["Acme", "Acme"]);
    expect(searchContacts("", 10, 30).contacts).toEqual([]);
    const context = () => ({ params: Promise.resolve({}) });
    const request = (url: string) => new Request("http://127.0.0.1:3000" + url);
    const body = await (await contactsGet(request("/api/contacts?limit=10&offset=20"), context())).json();
    expect(body.data.map((contact: { name: string }) => contact.name)).toEqual(["Person 20", "Person 21", "Person 22", "Person 23", "Person 24"]);
    expect((await contactsGet(request("/api/contacts?offset=-1"), context())).status).toBe(400);
  });
});
