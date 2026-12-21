import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { database, inTransaction, openDatabase } from './database';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'rmc-')); });
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true });
});

const addOwner = (db: DatabaseSync, id: string) =>
  db.prepare("INSERT INTO owners (id, name, phone, email, created_at) VALUES (?, 'A', ?, 'a@b.co', 1)").run(id, id);
const owners = (db: DatabaseSync) => db.prepare('SELECT id FROM owners ORDER BY id').all().map(row => row.id);

describe('openDatabase', () => {
  it('keeps records when it is closed and opened again', () => {
    const first = openDatabase(dir);
    addOwner(first, 'one');
    first.close();
    const second = openDatabase(dir);
    expect(owners(second)).toEqual(['one']);
    second.close();
  });

  it('waits up to 5 seconds for another process to finish writing', () => {
    const db = openDatabase(dir);
    expect(db.prepare('PRAGMA busy_timeout').get()).toEqual({ timeout: 5000 });
    db.close();
  });

  it('refuses a phone whose owner does not exist', () => {
    const db = openDatabase(dir);
    expect(() => db.exec("INSERT INTO phones (id, owner_id, public_key, paired_at) VALUES ('p', 'nobody', 'k', 1)")).toThrow('FOREIGN KEY');
    db.close();
  });

  it('refuses a database written by another version of the relay', () => {
    const db = openDatabase(dir);
    db.exec('PRAGMA user_version = 2');
    db.close();
    expect(() => openDatabase(dir)).toThrow('version 2');
  });

  it('fails when the folder does not exist', () => {
    expect(() => openDatabase(join(dir, 'missing'))).toThrow('unable to open');
  });
});

describe('inTransaction', () => {
  it('keeps the changes and gives the result', () => {
    const db = openDatabase(dir);
    expect(inTransaction(db, () => { addOwner(db, 'one'); return 7; })).toBe(7);
    expect(db.isTransaction).toBe(false);
    expect(owners(db)).toEqual(['one']);
    db.close();
  });

  it('undoes every change when the work throws, and passes the error on', () => {
    const db = openDatabase(dir);
    const problem = new Error('stop');
    expect(() => inTransaction(db, () => { addOwner(db, 'one'); throw problem; })).toThrow(problem);
    expect(db.isTransaction).toBe(false);
    expect(owners(db)).toEqual([]);
    db.close();
  });
});

describe('inTransaction, when SQLite ends the transaction itself', () => {
  it('passes on the error that ended it', () => {
    const db = openDatabase(dir);
    db.exec("CREATE TRIGGER stop BEFORE INSERT ON owners BEGIN SELECT RAISE(ROLLBACK, 'disk is full'); END");
    expect(() => inTransaction(db, () => addOwner(db, 'one'))).toThrow('disk is full');
    db.close();
  });
});

describe('database', () => {
  it('opens DATA_DIR once and gives the same handle after that', () => {
    vi.stubEnv('DATA_DIR', dir);
    const db = database();
    expect(db.location()).toBe(join(dir, 'relay.db'));
    expect(database()).toBe(db);
    db.close();
  });
});
