import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_CATEGORIES } from '../shared/constants';

let db: DatabaseSync | null = null;

export function initDb(file: string): DatabaseSync {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    PRAGMA synchronous = NORMAL;
  `);
  migrate(db);
  return db;
}

export function getDb(): DatabaseSync {
  if (!db) throw new Error('Database not initialised');
  return db;
}

export function closeDb() {
  db?.close();
  db = null;
}

/** Run fn inside a write transaction; rolls back on any thrown error. */
export function tx<T>(fn: () => T): T {
  const d = getDb();
  d.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    d.exec('COMMIT');
    return result;
  } catch (err) {
    d.exec('ROLLBACK');
    throw err;
  }
}

export function nowIso() {
  return new Date().toISOString();
}

const MIGRATIONS: ((d: DatabaseSync) => void)[] = [
  // v1 — initial schema
  (d) => {
    d.exec(`
      CREATE TABLE meta (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE users (
        id            INTEGER PRIMARY KEY,
        slot          INTEGER NOT NULL UNIQUE CHECK (slot IN (1, 2)),
        name          TEXT    NOT NULL,
        email         TEXT    NOT NULL UNIQUE COLLATE NOCASE,
        password_hash TEXT    NOT NULL,
        phone         TEXT,
        title         TEXT,
        color         TEXT    NOT NULL,
        created_at    TEXT    NOT NULL,
        updated_at    TEXT    NOT NULL
      );

      CREATE TABLE sessions (
        id          TEXT PRIMARY KEY,            -- sha256(token)
        user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        user_agent  TEXT,
        created_at  TEXT NOT NULL,
        last_seen   TEXT NOT NULL,
        expires_at  TEXT NOT NULL
      );
      CREATE INDEX idx_sessions_user ON sessions(user_id);

      CREATE TABLE categories (
        id          INTEGER PRIMARY KEY,
        name        TEXT NOT NULL UNIQUE COLLATE NOCASE,
        color       TEXT NOT NULL,
        cost_group  TEXT NOT NULL CHECK (cost_group IN ('production','marketing','operations','other')),
        is_default  INTEGER NOT NULL DEFAULT 0,
        archived    INTEGER NOT NULL DEFAULT 0,
        sort_order  INTEGER NOT NULL DEFAULT 1000,
        created_by  INTEGER REFERENCES users(id),
        created_at  TEXT NOT NULL
      );

      -- Brand expenses: money spent on the brand, paid by exactly one partner.
      CREATE TABLE expenses (
        id            INTEGER PRIMARY KEY,
        title         TEXT    NOT NULL,
        description   TEXT,
        amount_cents  INTEGER NOT NULL CHECK (amount_cents > 0),
        payment_date  TEXT    NOT NULL,          -- YYYY-MM-DD
        category_id   INTEGER NOT NULL REFERENCES categories(id),
        paid_by       INTEGER NOT NULL REFERENCES users(id),
        notes         TEXT,
        version       INTEGER NOT NULL DEFAULT 1,
        created_by    INTEGER NOT NULL REFERENCES users(id),
        updated_by    INTEGER NOT NULL REFERENCES users(id),
        created_at    TEXT    NOT NULL,
        updated_at    TEXT    NOT NULL,
        deleted_at    TEXT,                      -- soft delete keeps history auditable
        deleted_by    INTEGER REFERENCES users(id)
      );
      CREATE INDEX idx_expenses_date ON expenses(payment_date) WHERE deleted_at IS NULL;
      CREATE INDEX idx_expenses_paid_by ON expenses(paid_by) WHERE deleted_at IS NULL;
      CREATE INDEX idx_expenses_category ON expenses(category_id) WHERE deleted_at IS NULL;

      CREATE TABLE attachments (
        id            INTEGER PRIMARY KEY,
        expense_id    INTEGER NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
        original_name TEXT NOT NULL,
        stored_name   TEXT NOT NULL UNIQUE,
        mime_type     TEXT NOT NULL,
        size_bytes    INTEGER NOT NULL,
        uploaded_by   INTEGER NOT NULL REFERENCES users(id),
        created_at    TEXT NOT NULL
      );
      CREATE INDEX idx_attachments_expense ON attachments(expense_id);

      -- Partner-to-partner reimbursements. NEVER counted as brand expenses.
      CREATE TABLE settlements (
        id               INTEGER PRIMARY KEY,
        from_user_id     INTEGER NOT NULL REFERENCES users(id),
        to_user_id       INTEGER NOT NULL REFERENCES users(id),
        amount_cents     INTEGER NOT NULL CHECK (amount_cents > 0),
        settlement_date  TEXT NOT NULL,
        method           TEXT,
        notes            TEXT,
        created_by       INTEGER NOT NULL REFERENCES users(id),
        created_at       TEXT NOT NULL,
        deleted_at       TEXT,
        deleted_by       INTEGER REFERENCES users(id),
        CHECK (from_user_id <> to_user_id)
      );

      -- Immutable audit trail of every change.
      CREATE TABLE activity_log (
        id          INTEGER PRIMARY KEY,
        user_id     INTEGER REFERENCES users(id),
        action      TEXT NOT NULL,     -- create | update | delete | restore | login ...
        entity      TEXT NOT NULL,     -- expense | settlement | category | user | system
        entity_id   INTEGER,
        summary     TEXT NOT NULL,
        before_json TEXT,
        after_json  TEXT,
        created_at  TEXT NOT NULL
      );
      CREATE INDEX idx_activity_created ON activity_log(created_at);
    `);

    const insert = d.prepare(
      `INSERT INTO categories (name, color, cost_group, is_default, sort_order, created_at) VALUES (?, ?, ?, 1, ?, ?)`,
    );
    DEFAULT_CATEGORIES.forEach((c, i) => insert.run(c.name, c.color, c.group, i + 1, nowIso()));
    d.prepare(`INSERT INTO meta (key, value) VALUES ('brand_name', 'Our Clothing Brand')`).run();
  },
];

function migrate(d: DatabaseSync) {
  const { user_version: current } = d.prepare('PRAGMA user_version').get() as { user_version: number };
  for (let v = current; v < MIGRATIONS.length; v++) {
    d.exec('BEGIN');
    try {
      MIGRATIONS[v](d);
      d.exec(`PRAGMA user_version = ${v + 1}`);
      d.exec('COMMIT');
    } catch (err) {
      d.exec('ROLLBACK');
      throw err;
    }
  }
}

export function getMeta(key: string): string | null {
  const row = getDb().prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value ?? null;
}

export function setMeta(key: string, value: string) {
  getDb().prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}
