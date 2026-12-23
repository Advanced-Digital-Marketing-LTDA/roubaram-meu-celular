import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { dataDir } from './settings.js';

const SCHEMA_VERSION = 5;
const SCHEMA = `
  CREATE TABLE owners (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    phone TEXT NOT NULL UNIQUE,
    whatsapp TEXT,
    email TEXT NOT NULL,
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE contacts (
    owner_id TEXT PRIMARY KEY REFERENCES owners (id),
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    whatsapp TEXT,
    email TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE pairing_codes (
    code_hash TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL REFERENCES owners (id),
    expires_at INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE phones (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL REFERENCES owners (id),
    public_key TEXT NOT NULL UNIQUE,
    paired_at INTEGER NOT NULL,
    highest_number INTEGER NOT NULL DEFAULT 0
  ) STRICT;
  CREATE TABLE request_numbers (
    phone_id TEXT NOT NULL REFERENCES phones (id),
    number INTEGER NOT NULL,
    PRIMARY KEY (phone_id, number)
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE timeline (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    phone_id TEXT NOT NULL REFERENCES phones (id),
    kind TEXT NOT NULL,
    received_at INTEGER NOT NULL,
    phone_time INTEGER NOT NULL,
    details TEXT NOT NULL
  ) STRICT;
  CREATE TABLE media (
    entry_id INTEGER PRIMARY KEY REFERENCES timeline (id),
    content BLOB NOT NULL
  ) STRICT;
  CREATE TABLE owner_passwords (
    owner_id TEXT PRIMARY KEY REFERENCES owners (id),
    hash TEXT NOT NULL
  ) STRICT;
  CREATE TABLE password_tries (
    id TEXT PRIMARY KEY,
    phone TEXT NOT NULL,
    network TEXT NOT NULL,
    tried_at INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE sign_in_codes (
    id TEXT PRIMARY KEY,
    phone TEXT NOT NULL,
    network TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    sent_at INTEGER NOT NULL,
    tries_left INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    owner_id TEXT REFERENCES owners (id),
    contact_phone TEXT,
    expires_at INTEGER NOT NULL,
    CHECK ((owner_id IS NULL) <> (contact_phone IS NULL))
  ) STRICT;
  CREATE TABLE commands (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    phone_id TEXT NOT NULL REFERENCES phones (id),
    command TEXT NOT NULL CHECK (command IN ('stolen', 'stop')),
    role TEXT NOT NULL,
    name TEXT NOT NULL,
    given_at INTEGER NOT NULL,
    received_at INTEGER
  ) STRICT;
  PRAGMA user_version = ${SCHEMA_VERSION};
`;

/** Runs the work as one change: all of it is kept, or none if it throws. */
export function inTransaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    // On some errors, such as a full disk, SQLite has undone the transaction itself, and a second rollback would hide the error.
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}

/** Creates the tables in a new database, and refuses one another version of the relay wrote. */
export function prepareSchema(db: DatabaseSync): void {
  inTransaction(db, () => {
    const { user_version: version } = db.prepare('PRAGMA user_version').get() as { user_version: number };
    if (version === 0) db.exec(SCHEMA);
    else if (version !== SCHEMA_VERSION) throw new Error(`The database is version ${version}; this relay reads version ${SCHEMA_VERSION}`);
  });
}

export function openDatabase(dir: string): DatabaseSync {
  const db = new DatabaseSync(join(dir, 'relay.db'), { timeout: 5000 });
  try {
    prepareSchema(db);
  } catch (error) {
    db.close();
    throw error;
  }
  return db;
}

let opened: DatabaseSync | undefined;

/** The relay's one database handle, opened on first use. */
export function database(): DatabaseSync {
  opened ??= openDatabase(dataDir());
  return opened;
}
