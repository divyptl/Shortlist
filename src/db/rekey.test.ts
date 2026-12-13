import { afterEach, describe, expect, it } from "vitest";
import { openDb, rekeyCompanies } from "./client";

const dbs: ReturnType<typeof openDb>[] = [];
afterEach(() => { for (const db of dbs.splice(0)) db.close(); });
const at = "2026-12-01T00:00:00.000Z";

describe("company key refresh", () => {
  it("rewrites keys stored under older rules and drops the copy that now repeats another row", () => {
    const db = openDb(":memory:");
    dbs.push(db);
    db.prepare("INSERT INTO profiles(id,settings,created_at) VALUES('p','{}',?)").run(at);
    const contact = db.prepare("INSERT INTO contacts(id,name,company,company_key,source,created_at) VALUES(?,?,?,?,?,?)");
    contact.run("c1", "Ada", "Deloitte & Touche LLP", "deloitte and touche llp", "linkedin", at);
    contact.run("c2", "Grace", "SAP SE", "sap se", "manual", at);
    contact.run("c3", "Grace", "SAP", "sap", "manual", at);
    contact.run("c4", "Linus", "Acme", "acme", "manual", at);
    const hide = db.prepare("INSERT INTO hidden_companies(profile_id,company_key,company,hidden_at) VALUES('p',?,?,?)");
    hide.run("deloitte and touche llp", "Deloitte & Touche LLP", at);
    hide.run("ericsson ab", "Ericsson AB", at);
    hide.run("ericsson", "Ericsson", at);
    rekeyCompanies(db);
    expect(db.prepare("SELECT id, company_key AS key FROM contacts ORDER BY id").all()).toEqual([
      { id: "c1", key: "deloitte and touche" }, { id: "c3", key: "sap" }, { id: "c4", key: "acme" }]);
    expect(db.prepare("SELECT company_key AS key, company FROM hidden_companies ORDER BY company_key").all()).toEqual([
      { key: "deloitte and touche", company: "Deloitte & Touche LLP" }, { key: "ericsson", company: "Ericsson" }]);
    // Nothing left to change: a second pass is a no-op.
    rekeyCompanies(db);
    expect(db.prepare("SELECT count(*) AS n FROM contacts").get()).toEqual({ n: 3 });
  });
});
