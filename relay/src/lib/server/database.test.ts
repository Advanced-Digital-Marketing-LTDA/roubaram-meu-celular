import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { database, inTransaction, openDatabase } from './database';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'rmc-')); });
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true });
});

/** Closes the database when the test ends, passed or failed: Node crashes when a test worker stops with one open. */
function closedAfterwards(db: DatabaseSync) {
  onTestFinished(() => { if (db.isOpen) db.close(); });
  return db;
}
const open = () => closedAfterwards(openDatabase(dir));

const addOwner = (db: DatabaseSync, id: string) =>
  db.prepare("INSERT INTO owners (id, name, phone, email, created_at) VALUES (?, 'A', ?, 'a@b.co', 1)").run(id, id);
const owners = (db: DatabaseSync) => db.prepare('SELECT id FROM owners ORDER BY id').all().map(row => row.id);

describe('openDatabase', () => {
  it('keeps records when it is closed and opened again', () => {
    const first = open();
    addOwner(first, 'one');
    first.close();
    const second = open();
    expect(owners(second)).toEqual(['one']);
  });

  it('waits up to 5 seconds for another process to finish writing', () => {
    const db = open();
    expect(db.prepare('PRAGMA busy_timeout').get()).toEqual({ timeout: 5000 });
  });

  it('refuses a phone whose owner does not exist', () => {
    const db = open();
    expect(() => db.exec("INSERT INTO phones (id, owner_id, public_key, paired_at) VALUES ('p', 'nobody', 'k', 1)")).toThrow('FOREIGN KEY');
  });

  it('refuses a database written by another version of the relay, and closes it', () => {
    const db = open();
    db.exec('PRAGMA user_version = 2');
    db.close();
    const close = vi.spyOn(DatabaseSync.prototype, 'close');
    onTestFinished(() => close.mockRestore());
    expect(() => openDatabase(dir)).toThrow('version 2');
    expect(close).toHaveBeenCalledOnce();
  });

  it('fails when the folder does not exist', () => {
    expect(() => openDatabase(join(dir, 'missing'))).toThrow('unable to open');
  });
});

describe('inTransaction', () => {
  it('keeps the changes and gives the result', () => {
    const db = open();
    expect(inTransaction(db, () => { addOwner(db, 'one'); return 7; })).toBe(7);
    expect(db.isTransaction).toBe(false);
    expect(owners(db)).toEqual(['one']);
  });

  it('undoes every change when the work throws, and passes the error on', () => {
    const db = open();
    const problem = new Error('stop');
    expect(() => inTransaction(db, () => { addOwner(db, 'one'); throw problem; })).toThrow(problem);
    expect(db.isTransaction).toBe(false);
    expect(owners(db)).toEqual([]);
  });
});

describe('inTransaction, when SQLite ends the transaction itself', () => {
  it('passes on the error that ended it', () => {
    const db = open();
    db.exec("CREATE TRIGGER stop BEFORE INSERT ON owners BEGIN SELECT RAISE(ROLLBACK, 'disk is full'); END");
    expect(() => inTransaction(db, () => addOwner(db, 'one'))).toThrow('disk is full');
  });
});

describe('database', () => {
  it('opens DATA_DIR once and gives the same handle after that', () => {
    vi.stubEnv('DATA_DIR', dir);
    const db = closedAfterwards(database());
    expect(db.location()).toBe(join(dir, 'relay.db'));
    expect(closedAfterwards(database())).toBe(db);
  });
});
