import { generateKeyPairSync, sign } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import * as fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prepareSchema } from './database';
import { readEvent, readMedia, readPosition, record, takeIn } from './intake';
import { requestText } from './signatures';

let db: DatabaseSync;
beforeEach(() => {
  db = new DatabaseSync(':memory:');
  prepareSchema(db);
  db.exec(`
    INSERT INTO owners (id, name, phone, email, created_at) VALUES ('o1', 'A', '+1', 'a@b.co', 1);
    INSERT INTO phones (id, owner_id, public_key, paired_at) VALUES ('p1', 'o1', 'k1', 1), ('p2', 'o1', 'k2', 1);
  `);
});
// Node crashes when a test worker stops with a database open.
afterEach(() => db.close());

const refusal = (status: number, message: string) => expect.objectContaining({ status, body: expect.objectContaining({ message }) });
const json = (value: unknown) => Buffer.from(JSON.stringify(value));
const jpeg = (rest = 'photo') => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.from(rest)]);
const mp4 = (rest = 'isom') => Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftyp' + rest)]);

const time = fc.maxSafeInteger();
/** Fields a newer app may send that this relay does not know. */
const unknownFields = fc.dictionary(fc.string({ minLength: 1 }).map(key => `new ${key}`), fc.jsonValue()).map(fields => JSON.parse(JSON.stringify(fields)));
const within = (limit: number) => fc.double({ min: -limit, max: limit, noNaN: true }).map(value => value + 0);

describe('readPosition', () => {
  const position = { time: 5, latitude: -23.5, longitude: -46.6, accuracy: 15, battery: 62 };

  it('keeps every valid position as it was sent', async () => {
    await fc.assert(fc.property(fc.record({
      time,
      latitude: within(90),
      longitude: within(180),
      accuracy: fc.option(fc.double({ min: 0, noNaN: true, noDefaultInfinity: true })),
      battery: fc.option(fc.integer({ min: 0, max: 100 }))
    }), unknownFields, (known, unknown) => {
      const sent = { ...unknown, ...known };
      const { time: phoneTime, ...details } = JSON.parse(JSON.stringify(sent));
      expect(readPosition(json(sent))).toEqual({ kind: 'position', phoneTime, details });
    }));
  });

  it.each([
    ['time', [undefined, null, '5', 1.5, 2 ** 53]],
    ['latitude', [undefined, null, '1', -90.01, 90.01]],
    ['longitude', [undefined, null, '1', -180.01, 180.01]],
    ['accuracy', [undefined, '1', -0.1]],
    ['battery', [undefined, '1', -1, 101, 50.5]]
  ])('refuses a position whose %s is missing or not valid', (field, values) => {
    for (const value of values) expect(() => readPosition(json({ ...position, [field]: value }))).toThrow(refusal(400, `Position ${field} is not valid`));
  });

  it.each([null, 1, 'x', []])('refuses %j in place of a report', value => {
    expect(() => readPosition(json(value))).toThrow(refusal(400, 'Body is not a JSON object'));
    expect(() => readEvent(json(value))).toThrow(refusal(400, 'Body is not a JSON object'));
  });

  it('refuses an accuracy too large to be a number', () => {
    const body = JSON.stringify({ ...position, accuracy: 7 }).replace('"accuracy":7', '"accuracy":1e999');
    expect(() => readPosition(Buffer.from(body))).toThrow(refusal(400, 'Position accuracy is not valid'));
  });

  it('refuses a body that is not JSON', () => {
    expect(() => readPosition(Buffer.from('{'))).toThrow(refusal(400, 'Body is not JSON'));
  });
});

describe('readEvent', () => {
  const word = fc.stringMatching(/^[a-z0-9]{1,8}$/);

  it('keeps every well-formed event, also one it does not know', async () => {
    await fc.assert(fc.property(time, fc.array(word, { minLength: 1, maxLength: 5 }).map(words => words.join('-')), fc.string({ unit: 'binary', minLength: 1, maxLength: 100 }), unknownFields, (phoneTime, name, detail, unknown) => {
      expect(readEvent(json({ ...unknown, time: phoneTime, name, detail }))).toEqual({ kind: 'event', phoneTime, details: { ...unknown, name, detail } });
    }));
  });

  it.each([undefined, null])('keeps an event whose detail is %s', detail => {
    expect(readEvent(json({ time: 5, name: 'unlocked', detail }))).toEqual({ kind: 'event', phoneTime: 5, details: { name: 'unlocked', detail: null } });
  });

  it('takes a detail of up to 200 characters', () => {
    expect(readEvent(json({ time: 5, name: 'unlocked', detail: 'é'.repeat(200) })).details).toMatchObject({ detail: 'é'.repeat(200) });
  });

  it('takes a name of up to 50 characters', () => {
    expect(readEvent(json({ time: 5, name: 'a'.repeat(50) })).details).toMatchObject({ name: 'a'.repeat(50) });
    expect(() => readEvent(json({ time: 5, name: 'a'.repeat(51) }))).toThrow(refusal(400, 'Event name is not valid'));
  });

  it.each([undefined, null, 7, '', '-a', 'a-', 'a--b', 'SIM', 'sim removed', 'sim\n', ['sim']])('refuses the name %j', name => {
    expect(() => readEvent(json({ time: 5, name }))).toThrow(refusal(400, 'Event name is not valid'));
  });

  it.each([['empty', ''], ['longer than 200 characters', 'x'.repeat(201)], ['not text', 7], ['a list', ['x']]])('refuses a detail that is %s', (_, detail) => {
    expect(() => readEvent(json({ time: 5, name: 'unlocked', detail }))).toThrow(refusal(400, 'Event detail is not valid'));
  });

  it('refuses an event without a time', () => {
    expect(() => readEvent(json({ name: 'unlocked' }))).toThrow(refusal(400, 'Event time is not valid'));
  });
});

describe('readMedia', () => {
  const query = (text: string) => new URLSearchParams(text);

  it.each([['photo', jpeg()], ['video', mp4()], ['audio', mp4('mp42')]])('keeps a %s with the time from the query', async (kind, content) => {
    await fc.assert(fc.property(time, phoneTime => {
      expect(readMedia(query(`kind=${kind}&time=${phoneTime}`), content)).toEqual({ kind, phoneTime, details: {}, content });
    }));
  });

  it('keeps query fields it does not know', () => {
    expect(readMedia(query('camera=front&kind=photo&time=5&zoom=2'), jpeg()).details).toEqual({ camera: 'front', zoom: '2' });
  });

  it.each(['kind=photo&time=5&time=6', 'kind=photo&kind=photo&time=5', 'kind=photo&time=5&camera=front&camera=back'])('refuses the query %s, which repeats a field', text => {
    expect(() => readMedia(query(text), jpeg())).toThrow(refusal(400, 'Media query repeats a field'));
  });

  it.each(['time=5', 'kind=&time=5', 'kind=position&time=5', 'kind=toString&time=5'])('refuses the query %s', text => {
    expect(() => readMedia(query(text), jpeg())).toThrow(refusal(400, 'Media kind is not valid'));
  });

  it.each(['', '&time=', '&time=x', '&time=5x', '&time=x5', '&time=1.5', '&time=1e3', '&time=05', '&time=-0', '&time=9007199254740992'])('refuses a photo sent with "%s"', text => {
    expect(() => readMedia(query(`kind=photo${text}`), jpeg())).toThrow(refusal(400, 'Media time is not valid'));
  });

  it.each([
    ['photo', mp4()],
    ['photo', Buffer.alloc(0)],
    ['photo', Buffer.from([0xff, 0xd8])],
    ['photo', Buffer.concat([Buffer.from('x'), jpeg()])],
    ['video', jpeg()],
    ['video', Buffer.from('ftypisom')],
    ['audio', jpeg()],
    ['audio', Buffer.alloc(0)]
  ])('refuses a %s whose content is another kind of file', (kind, content) => {
    expect(() => readMedia(query(`kind=${kind}&time=5`), content)).toThrow(refusal(400, `Media is not a ${kind} file`));
  });
});

describe('record', () => {
  it('stamps each entry with the relay time beside the phone time, in the order they arrived', () => {
    const position = { kind: 'position', phoneTime: 900, details: { latitude: 1 } } as const;
    expect(record(db, 'p1', position, 100)).toEqual({ entryId: 1, receivedAt: 100 });
    // The relay's clock was set back: the order of arrival still holds.
    expect(record(db, 'p2', { kind: 'event', phoneTime: -3, details: { name: 'unlocked' } }, 50)).toEqual({ entryId: 2, receivedAt: 50 });
    expect(db.prepare('SELECT * FROM timeline ORDER BY id').all().map(row => ({ ...row }))).toEqual([
      { id: 1, phone_id: 'p1', kind: 'position', received_at: 100, phone_time: 900, details: '{"latitude":1}' },
      { id: 2, phone_id: 'p2', kind: 'event', received_at: 50, phone_time: -3, details: '{"name":"unlocked"}' }
    ]);
    expect(db.prepare('SELECT * FROM media').all()).toEqual([]);
  });

  it('never gives a removed entry\'s id to a new one', () => {
    const event = { kind: 'event', phoneTime: 1, details: {} } as const;
    record(db, 'p1', event, 1);
    db.exec('DELETE FROM timeline');
    expect(record(db, 'p1', event, 2).entryId).toBe(2);
  });

  it('keeps a file byte for byte with its entry, and the phone time however wrong it is', async () => {
    await fc.assert(fc.property(fc.uint8Array({ minLength: 1 }), time, (content, phoneTime) => {
      const { entryId } = record(db, 'p1', { kind: 'photo', phoneTime, details: {}, content }, 2);
      const stored = db.prepare('SELECT kind, phone_time, details, content FROM timeline JOIN media ON entry_id = id WHERE id = ?').get(entryId);
      expect(stored).toMatchObject({ kind: 'photo', phone_time: phoneTime, details: '{}' });
      expect(Buffer.from(stored?.content as Uint8Array).equals(content)).toBe(true);
    }));
  });
});

describe('takeIn', () => {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const path = '/api/v1/media?kind=photo&time=7';
  const photo = jpeg();
  const read = (content: Uint8Array) => readMedia(new URLSearchParams('kind=photo&time=7'), content);
  beforeEach(() => db.prepare("UPDATE phones SET public_key = ? WHERE id = 'p2'").run(publicKey.export({ type: 'spki', format: 'der' }).toString('base64')));

  function send(signed: Buffer, sent: Buffer | ReadableStream = signed) {
    const signature = sign('sha256', Buffer.from(requestText({ method: 'POST', path, phoneId: 'p2', number: '1', body: signed })), privateKey).toString('base64');
    const init = { method: 'POST', headers: { 'x-rmc-phone': 'p2', 'x-rmc-number': '1', 'x-rmc-signature': signature }, body: sent instanceof ReadableStream ? sent : new Uint8Array(sent), duplex: 'half' };
    return takeIn(db, new Request(`http://localhost${path}`, init as RequestInit), read);
  }
  const entries = () => db.prepare('SELECT timeline.id, phone_id, content FROM timeline LEFT JOIN media ON entry_id = timeline.id').all().map(row => ({ ...row }));
  const stored = [{ id: 1, phone_id: 'p2', content: new Uint8Array(photo) }];

  it('stores a report under the phone that signed it, once', async () => {
    expect((await send(photo)).entryId).toBe(1);
    await expect(send(photo)).rejects.toEqual(refusal(409, 'Request number was repeated'));
    expect(entries()).toEqual(stored);
  });

  it('stamps a slow request when all of it has arrived', async () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1000);
    try {
      const slow = new ReadableStream({
        pull(controller) {
          clock.mockReturnValue(9000);
          controller.enqueue(new Uint8Array(photo));
          controller.close();
        }
      }, { highWaterMark: 0 });
      expect((await send(photo, slow)).receivedAt).toBe(9000);
    } finally {
      clock.mockRestore();
    }
  });

  it('stores nothing from a request changed on the way', async () => {
    await expect(send(photo, Buffer.concat([photo, Buffer.from(' ')]))).rejects.toEqual(refusal(401, 'Signature does not match'));
    expect(entries()).toEqual([]);
  });

  it('leaves the request number free when the content is not valid', async () => {
    await expect(send(Buffer.from('nonsense'))).rejects.toEqual(refusal(400, 'Media is not a photo file'));
    await send(photo);
    expect(entries()).toEqual(stored);
  });

  it('stores no timeline entry when its file cannot be saved, and takes the same request again', async () => {
    db.exec("CREATE TRIGGER full BEFORE INSERT ON media BEGIN SELECT RAISE(ABORT, 'disk is full'); END");
    await expect(send(photo)).rejects.toThrow('disk is full');
    expect(entries()).toEqual([]);
    db.exec('DROP TRIGGER full');
    await send(photo);
    expect(entries()).toMatchObject([{ content: new Uint8Array(photo) }]);
  });
});
