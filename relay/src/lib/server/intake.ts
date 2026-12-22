import type { DatabaseSync } from 'node:sqlite';
import { refuse } from './refusals.js';
import { carryOut, readJson } from './requests.js';

/** What a phone reports, before the relay stamps it. */
export interface Report {
  kind: 'position' | 'event' | MediaKind;
  /** The phone's clock in milliseconds since 1970, kept as sent: a thief can change it. */
  phoneTime: number;
  /** Everything else the phone sent, also fields this relay does not know, so a newer app never loses evidence. */
  details: Record<string, unknown>;
  content?: Uint8Array;
}

type MediaKind = 'photo' | 'video' | 'audio';

export interface Receipt {
  entryId: number;
  receivedAt: number;
}

const MP4 = { offset: 4, bytes: Buffer.from('ftyp') };
/** The bytes that mark each kind of file, and where they start. */
const FILE_MARKS = new Map<string | undefined, { offset: number; bytes: Buffer }>([
  ['photo', { offset: 0, bytes: Buffer.from([0xff, 0xd8, 0xff]) }],
  ['video', MP4],
  ['audio', MP4]
]);

const isWithin = (value: unknown, low: number, high: number) => typeof value === 'number' && value >= low && value <= high;

function readFields(body: Uint8Array): Record<string, unknown> {
  const value = readJson(body);
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return refuse(400, 'Body is not a JSON object');
  return value as Record<string, unknown>;
}

export function readPosition(body: Uint8Array): Report {
  const { time, ...details } = readFields(body);
  const { latitude, longitude, accuracy, battery } = details;
  if (!Number.isSafeInteger(time)) return refuse(400, 'Position time is not valid');
  if (!isWithin(latitude, -90, 90)) return refuse(400, 'Position latitude is not valid');
  if (!isWithin(longitude, -180, 180)) return refuse(400, 'Position longitude is not valid');
  if (accuracy !== null && !isWithin(accuracy, 0, Number.MAX_VALUE)) return refuse(400, 'Position accuracy is not valid');
  if (battery !== null && !(Number.isInteger(battery) && isWithin(battery, 0, 100))) return refuse(400, 'Position battery is not valid');
  return { kind: 'position', phoneTime: time as number, details };
}

/** Reads an event. A name this relay does not know is kept. */
export function readEvent(body: Uint8Array): Report {
  const { time, name, detail = null, ...others } = readFields(body);
  if (!Number.isSafeInteger(time)) return refuse(400, 'Event time is not valid');
  if (typeof name !== 'string' || name.length > 50 || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) return refuse(400, 'Event name is not valid');
  if (detail !== null && !(typeof detail === 'string' && isWithin(detail.length, 1, 200))) return refuse(400, 'Event detail is not valid');
  return { kind: 'event', phoneTime: time as number, details: { ...others, name, detail } };
}

/** Reads a file. Its kind and time are in the query, because the signature covers the query and not the content type. */
export function readMedia(query: URLSearchParams, content: Uint8Array): Report {
  const { kind, time, ...details }: Partial<Record<string, string>> = Object.fromEntries(query);
  if (new Set(query.keys()).size !== query.size) return refuse(400, 'Media query repeats a field');
  const mark = FILE_MARKS.get(kind);
  if (mark === undefined) return refuse(400, 'Media kind is not valid');
  if (!/^(0|-?[1-9]\d*)$/.test(String(time)) || !Number.isSafeInteger(Number(time))) return refuse(400, 'Media time is not valid');
  if (!mark.bytes.equals(content.subarray(mark.offset, mark.offset + mark.bytes.length))) return refuse(400, `Media is not a ${kind} file`);
  return { kind: kind as MediaKind, phoneTime: Number(time), details, content };
}

/** Adds a report to the timeline, stamped with the relay's clock. Call it inside a transaction. */
export function record(db: DatabaseSync, phoneId: string, { kind, phoneTime, details, content }: Report, now: number): Receipt {
  const { lastInsertRowid } = db
    .prepare('INSERT INTO timeline (phone_id, kind, received_at, phone_time, details) VALUES (?, ?, ?, ?, ?)')
    .run(phoneId, kind, now, phoneTime, JSON.stringify(details));
  if (content !== undefined) db.prepare('INSERT INTO media (entry_id, content) VALUES (?, ?)').run(lastInsertRowid, content);
  return { entryId: Number(lastInsertRowid), receivedAt: now };
}

/** Takes in a report from a signed request. The relay's clock is read once the whole request has arrived. */
export const takeIn = (db: DatabaseSync, request: Request, read: (body: Uint8Array) => Report): Promise<Receipt> =>
  carryOut(db, request, ({ phoneId, body }) => record(db, phoneId, read(body), Date.now()));
