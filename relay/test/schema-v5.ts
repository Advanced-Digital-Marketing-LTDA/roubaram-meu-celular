/** The tables as the relay wrote them in version 5. Real databases hold them, so this never changes. */
export const SCHEMA_V5 = `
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
  PRAGMA user_version = 5;
`;
