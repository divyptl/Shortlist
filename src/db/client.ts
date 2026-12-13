import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { companyKey } from "../shared/company-key";
import * as schema from "./schema";

export function openDb(file: string) {
  const db = new Database(file);
  try {
    db.pragma("busy_timeout = 5000");
    db.pragma("foreign_keys = ON");
    db.pragma("journal_mode = WAL");
    migrate(drizzle(db), { migrationsFolder: resolve("drizzle") });
    rekeyCompanies(db);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

/**
 * Brings stored company keys in line with companyKey after its rules change (such as a new legal suffix), so hidden
 * companies and contacts keep matching listings. A row whose new key another row already has is the same company or
 * person twice, and the out-of-date copy is dropped.
 */
export function rekeyCompanies(db: Database.Database) {
  const tables = [
    { select: "SELECT id AS ref, company, company_key AS key FROM contacts", update: "UPDATE OR IGNORE contacts SET company_key=? WHERE id=?",
      drop: "DELETE FROM contacts WHERE id=? AND company_key<>?" },
    { select: "SELECT profile_id||char(31)||company_key AS ref, company, company_key AS key FROM hidden_companies",
      update: "UPDATE OR IGNORE hidden_companies SET company_key=? WHERE profile_id||char(31)||company_key=?",
      drop: "DELETE FROM hidden_companies WHERE profile_id||char(31)||company_key=? AND company_key<>?" },
  ];
  db.transaction(() => {
    for (const table of tables) {
      const update = db.prepare(table.update), drop = db.prepare(table.drop);
      for (const row of db.prepare(table.select).all() as { ref: string; company: string; key: string }[]) {
        const key = companyKey(row.company);
        if (key === row.key) continue;
        if (!update.run(key, row.ref).changes) drop.run(row.ref, key);
      }
    }
  }).immediate();
}

const processState = globalThis as typeof globalThis & { shortlistDatabase?: Database.Database };

export function getDb() {
  if (!processState.shortlistDatabase) {
    const dir = resolve(process.env.DATA_DIR || "./data");
    mkdirSync(dir, { recursive: true });
    processState.shortlistDatabase = openDb(join(dir, "shortlist.sqlite"));
  }
  return processState.shortlistDatabase;
}

let cachedOrm: ReturnType<typeof connectOrm> | undefined;
const connectOrm = () => drizzle(getDb(), { schema });
export function orm() {
  if (cachedOrm?.$client !== getDb()) cachedOrm = connectOrm();
  return cachedOrm!;
}
