# RMC-11 Position, event and media intake: design

Approved by Andrew on Dec 22, 2026.

**Why:** the alerts, the relay page and the police pack are built from what a phone reports. The times have to hold up even if a thief changes the phone's clock, so the relay stamps everything with its own.

## How it works

A paired phone sends signed requests (RMC-10) to three routes. Each answers `201 {"entryId": 12, "receivedAt": 1766400000000}`.

- `POST /api/v1/positions` with JSON: `time`, `latitude`, `longitude`, `accuracy` in metres and `battery` in percent. The phone sends `null` for an accuracy or battery it cannot read, so the position still counts.
- `POST /api/v1/events` with JSON: `time`, `name` such as `sim-removed`, and an optional `detail` of up to 200 characters. The relay checks the form of the name and accepts names it does not know, so a newer app never loses evidence. For the same reason it stores fields it does not know, in every kind of report.
- `POST /api/v1/media?kind=photo&time=...` with the file as the body. `kind` is `photo` (JPEG), `video` or `audio` (both MP4). They are in the query because the signature covers it, and it does not cover the `Content-Type` header. The relay checks the first bytes of the file, and refuses a query that repeats a field.

`time` is the phone's clock in milliseconds since 1970. The relay keeps it as sent, however wrong it is.

## Timeline

One table, `timeline`: entry id, phone, kind, `received_at` from the relay's clock, `phone_time`, and the details as JSON. `received_at` is read once the whole request has arrived and its signature is checked. Entry ids only rise, so the order holds even if the relay's clock is set back.

Files are in the table `media`, in the same database. The request number, the timeline entry and the file are saved together or not at all.

## Approaches

- **Files:** in SQLite (picked), or in a folder (a smaller database, but a crash can leave a file without its entry, or an entry without its file).
- **Timeline:** one table (picked), or one per kind (each reader would have to merge three).
- **Event names:** any well-formed name (picked), or a fixed list (an app newer than the relay would lose events).

## Limits

A request may have up to 2 MB: a photo is about 150 KB and a 10-second video about 0.6 MB. The adapter's own limit, 512 KB, would refuse the videos. The limit is `BODY_SIZE_LIMIT`, set in the Dockerfile.

The database moves to version 2. The relay refuses a version 1 database; none is deployed.

## Errors

No fallbacks. A request that is not valid gets a logged `400` and leaves its number free. One over the limit gets a logged `413`. SvelteKit and Node refuse some requests before the relay's logging runs, such as one with no content type (`403`).

## Not here

Showing the timeline (RMC-12), alerts (RMC-32), encryption at rest and auto-delete (RMC-54), sending from the phone (RMC-16, RMC-30).
