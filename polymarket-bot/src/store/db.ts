import Database from "better-sqlite3";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const SCHEMA_PATH = resolve(here, "schema.sql");
const DEFAULT_DB_PATH = resolve(here, "../../data/bot.db");

let db: Database.Database | null = null;

export function getDb(path: string = DEFAULT_DB_PATH): Database.Database {
  if (db) return db;
  db = new Database(path);
  db.pragma("journal_mode = WAL");
  db.pragma("synchronous = NORMAL");
  const schema = readFileSync(SCHEMA_PATH, "utf-8");
  db.exec(schema);
  return db;
}

export function closeDb(): void {
  if (db) {
    db.close();
    db = null;
  }
}
