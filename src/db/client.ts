import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import * as schema from "./schema";

export function openDb(file: string) {
  const db = new Database(file);
  try {
    db.pragma("busy_timeout = 5000");
    db.pragma("foreign_keys = ON");
    db.pragma("journal_mode = WAL");
    migrate(drizzle(db), { migrationsFolder: resolve("drizzle") });
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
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
