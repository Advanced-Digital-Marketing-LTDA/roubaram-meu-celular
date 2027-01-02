# Relay

The relay server for Roubaram Meu Celular: a SvelteKit app with adapter-node, started from App-Bootstrap-ADM. It runs on the Contabo VPS through Coolify at `rmc.advanceddigitalmarketingltda.com`.

Use Node 24.19.0 and npm 11.9.0. From this folder:

```sh
cp .env.example .env
npm ci --ignore-scripts
npm run check
npm test
npm run test:mutation
npm run dev
```

Private services live in `src/lib/server`, are imported as `#lib/server/...` and read keys from `process.env`. Run `SOURCE_COMMIT=local npm run build` and `npm start` to serve the production app at `http://localhost:3000`.

## Tests

Only functionality, property and mutation tests:

- `npm test` runs Vitest. Property tests use fast-check.
- `npm run test:mutation` runs Stryker on every source file and fails below an 80% mutation score or if any mutant crashes or is ignored, because Stryker leaves those out of the score.
- `node scripts/mutate-changed.mjs origin/main` runs Stryker on the source files changed since `origin/main`, and on the sources of changed tests. It fails if their combined mutation score is below 80%, if any mutant crashes or is ignored, or if a changed file is neither mutated nor covered by the E2E suite (`src/app.html` and `.svelte` files). Type declarations (`.d.ts`) and the gate's own entry scripts (`scripts/mutate-changed.mjs`, `scripts/scan-secrets.mjs`) are skipped. Run it from `relay/`. CI runs it on every pull request, from the base branch's copy of the script, `changed-files.mjs` and the Stryker configs, so a change to those files takes effect there once it is merged. `package.json`, the lockfile, the Vitest config and the full `npm run test:mutation` run come from the pull request itself.
- `npm run test:e2e` runs Playwright against a running relay, on a desktop and a phone viewport. Set `APP_URL` to the relay, `EXPECTED_COMMIT` to the commit it was built from and `SETUP_KEY` to the relay's setup key. CI runs it against the production image. `e2e/start-relay.sh` starts that image with a stand-in mail server beside it, so the tests send no real email.
- `npm run scan:secrets` runs secretlint on every tracked file in the repo, relay and android. CI runs it on every pull request.

No test may call 190.

## Pairing a phone

Open `/parear`, type the setup key, and fill in the owner, the owner's emails that do not open on the phone, a password for the owner and the trusted contact. A contact needs a different number and email from the owner's, because codes sent to the owner's main email would reach a thief. An owner without a contact leaves those fields empty, and then needs at least one other email, so that somebody can always stop. The page shows a QR code that pairs one phone and works for 10 minutes. A new code for the same owner replaces the earlier one. Sending the form again with the same owner phone number updates both people and the other emails, removes a contact left empty, sets the password again, signs the owner and the contact out everywhere, ends the codes sent before and gives a code for another phone. The trusted contact changes only here, never from a phone, so a thief holding the phone cannot take over the alerts.

The QR code holds `<ORIGIN>/parear#<code>`. The phone makes a P-256 key pair, keeps the private key, and sends:

```
POST /api/v1/pair
{"code": "...", "publicKey": "<base64 SPKI DER>", "signature": "<base64 DER>"}
```

The signature covers `RMC1-PAIR`, the code and the public key, joined by line feeds. The answer is `201 {"phoneId": "..."}`. A phone that never gets the answer makes a new key and scans a new QR code.

## Stolen and Parar

The home page works from any phone. Whoever signs in sees each phone, its last command and whether the phone has it.

| Who | Signs in with | Can press |
| --- | --- | --- |
| Owner | Their number, and the password from `/parear` or a code sent to their other emails | Foi roubado, and Parar with both the password and a new code |
| Trusted contact | Their number and a code sent to their email | Foi roubado, Parar |

Whoever holds the stolen phone can read the owner's main email, so no code goes there. They could also force the password out of the owner, so an owner stops only with the password and a code sent to an email that is not on the phone. An owner without such an email signs in by password, and only their contact can stop. A contact of several owners opens the phones of all of them, so `/parear` refuses an email for that contact that differs from the one another owner gave. To change it, first save every other owner without the contact, which needs another email of theirs, and then add the contact again.

- A code works only for what it was sent for: signing in as the contact, signing in as the owner, or stopping. It has 6 digits, works once within 10 minutes and allows 5 tries.
- Limits count by phone number and by the network the visitor comes from, so a stranger on one other network uses up their own tries, not the owner's or the contact's. A network is one IPv4 address, or the first 64 bits of an IPv6 one. People behind the same address share its tries; switching between Wi-Fi and mobile data changes it. Someone with 10 networks can use up the 100 for a number, and then nobody can sign in with it for 15 minutes; 4 networks can use up its codes for an hour. The log names the limit that was reached.

  | | From one network, for one number | For one number in all | From one network in all |
  | --- | --- | --- | --- |
  | Wrong passwords in 15 minutes | 10 | 100 | 30 |
  | Codes | 1 a minute of each kind, 5 an hour | 20 an hour | 30 an hour |

- The page shows the same answer for a number it does not know. Only a number that gets a code waits for the mail server, so the time an answer takes, or a failure of that server, can tell them apart.
- When the mail server refuses an email or cannot be reached, a new code can be asked for at once. When it does not confirm within 10 seconds, the code stays valid and counts, because the email may still arrive. When it refuses only some of the owner's other emails, the code goes to the rest and each refusal is logged. The relay does not follow an email after the server takes it.
- While a phone has not received its command, the page asks `/phones.json` every 5 seconds. A lost connection leaves the buttons in place.
- A sign-in lasts 12 hours. A contact replaced on `/parear` is out at once.

A paired phone asks for its commands with a signed request, one after the other:

```
GET /api/v1/command?after=<id of the last command it has, or 0>
```

The relay answers as soon as there is a newer command: `200 {"commandId": 7, "command": "stolen", "givenAt": 1766400000000}`, where `command` is `stolen` or `stop`. It gives only the newest. If none comes within 25 seconds it answers `204`, and the phone asks again. `after` tells the relay which commands the phone has, so one whose answer was lost comes again.

## Signed requests

A paired phone signs every request with ECDSA P-256 and SHA-256, in three headers: `x-rmc-phone` (phone id), `x-rmc-number` (request number) and `x-rmc-signature` (base64 DER). The signature covers these lines, joined by line feeds:

```
RMC1
<method>
<path and query>
<phone id>
<request number>
<SHA-256 of the body, lowercase hex>
```

Requests with JSON, pairing included, send `Content-Type: application/json`. Files send their own type: `image/jpeg`, `video/mp4` or `audio/mp4`. SvelteKit refuses a `POST` or `PUT` with no content type, or with one a web form can send, as a cross-site form.

Request numbers are whole numbers from 1 that the phone never uses twice. They may arrive out of order, and the relay refuses one it has seen or one 1,000 or more below the highest it has seen. The phone's clock takes no part, because a thief can change it.

| Answer | Meaning |
| --- | --- |
| `400` | The request number, JSON, data, file or last command id is not valid |
| `401` | Not signed, phone not paired, or the signature does not match |
| `403` | The pairing code was used, replaced or has expired. With no error id: the content type was missing or wrong. SvelteKit answers that itself, and the relay logs it |
| `408` | The whole request did not arrive within 5 minutes. Node answers that itself, with no error id, and the relay logs it as a `408` |
| `409` | The request was carried out before, or is too old; or the phone is paired already. Sending it again gives the same answer |
| `413` | The request is over `BODY_SIZE_LIMIT` |

A signed route does its work inside `carryOut` from `#lib/server/requests.js`. It keeps the request number and the work's changes together: after a `500` the phone can send the same request again.

## Positions, events and files

A paired phone reports through three signed routes. Each answers `201 {"entryId": 12, "receivedAt": 1766400000000}`.

```
POST /api/v1/positions
{"time": 1766400000000, "latitude": -23.55, "longitude": -46.63, "accuracy": 15, "battery": 62}

POST /api/v1/events
{"time": 1766400000000, "name": "sim-removed", "detail": "Chip 1"}

POST /api/v1/media?kind=photo&time=1766400000000
<the file>
```

- `time` is the phone's clock in milliseconds since 1970. The relay keeps it as sent and never refuses a wrong one.
- `accuracy` is in metres and `battery` in percent. Send `null` for one the phone cannot read.
- An event `name` is lowercase words joined by hyphens, up to 50 characters. The relay keeps names it does not know, so a newer app never loses evidence. `detail` is optional, up to 200 characters, counted as Kotlin's `String.length` counts them.
- `kind` is `photo` (JPEG), `video` or `audio` (both MP4). The relay checks the first bytes of the file, and refuses a query that repeats a field. `kind` and `time` are in the query because the signature covers it, and it does not cover the content type.

Fields the relay does not know, also in the media query, are stored with the report. Everything goes to one timeline, stamped with the relay's own clock (`receivedAt`) once the whole request has arrived. Entry ids only rise, so they give the order of arrival even if the relay's clock is set back.

## Database

Owners, their other emails and passwords (hashed), trusted contacts, pairing and sign-in codes (hashed), sessions (hashed), sign-in tries, phones, commands, request numbers, the timeline and its files are in SQLite, built into Node, in `relay.db` inside `DATA_DIR`. A request fails with a logged error if the folder is missing or the database comes from another version of the relay. A database of version 5 gets what version 6 adds when it is first opened; an earlier relay can then no longer open it. Tries and sign-in codes hold the phone number and the network they came from. Those past their limit's time are deleted when the next one comes.

## Error logging

Every error SvelteKit meets, and every refusal and redirect the relay answers, is one JSON line on stderr, with an id, time, kind (`app`, `framework`, `validation` or `unknown`), status, method, path without its query, phone id, name, message and stack. Unknown errors and status 500 and up log as `error`, the rest as `warn`. A refusal has the name `Refusal`, its reason as the message and no stack.

- `src/hooks.server.ts` logs the errors SvelteKit hands to the relay. The error page and JSON answers show the id, so a report can be matched to its log line in Coolify.
- `src/lib/server/answers.ts` logs what SvelteKit and its server answer before that: a wrong content type (`403`), a wrong method (`405`), a redirect (`308`), a reserved query field (`400`) and a missing file under `/_app` (`404`). It runs in the built relay, not in `npm run dev`. The message is SvelteKit's own reason or where the redirect leads; where the relay cannot see either, as with a `HEAD` request or a redirect from `/build.json/`, it is the name of the status. The content of a page, and any JSON but SvelteKit's own reason, is never logged, because it can hold what someone typed.
- `phoneId` is the id in the request's `x-rmc-phone` header, or `null` if there is none or it is not a well-formed id. Most refusals come before the signature is checked, so it says which phone the request names, not who sent it.

Traffic that is not a valid HTTP request, or whose headers never finish arriving, and `CONNECT` requests are handled by Node and have no log line.

## Environment variables

| Name | Used for |
| --- | --- |
| `HOST`, `PORT` | Bind address. Coolify: `0.0.0.0` and `3000` |
| `ORIGIN` | Public HTTPS origin, `https://rmc.advanceddigitalmarketingltda.com` |
| `BODY_SIZE_LIMIT` | Largest request the relay takes. The Dockerfile sets `2M`; a 10-second video is about 0.6 MB |
| `SOURCE_COMMIT` | Required build input: full commit SHA from Coolify, or `local`. The build fails without it. `/build.json` reports it |
| `DATA_DIR` | Existing folder for the database. Coolify: `/data`, on persistent storage |
| `ADDRESS_HEADER` | Header in which the proxy gives a visitor's address, for the limits on sign-in. Coolify: `x-forwarded-for`. SvelteKit reads the last address in it, so the proxy that visitors reach must be the only one in front. Without the variable or the header, `/parear` and every sign-in fail with a logged error |
| `SETUP_KEY` | Key Andrew types on `/parear`, 32 characters or more |
| `SMTP_HOST`, `SMTP_PORT` | Mail server that sends the codes. Any SMTP server works |
| `SMTP_TLS` | `implicit` for a connection encrypted from the start, often port 465, or `starttls`, often port 587. The relay never sends without encryption, and checks the server's certificate |
| `SMTP_USER`, `SMTP_PASSWORD` | Sign-in at the mail server |
| `SMTP_FROM` | Address the email comes from |

Andrew enters the provider values in Coolify as runtime variables. `.env.example` lists them with empty values.

## Docker and Coolify

Coolify builds only this folder. In the Coolify application, set Base Directory `/relay`, the Dockerfile build pack, Dockerfile location `/Dockerfile`, port `3000`, and runtime `HOST=0.0.0.0`, `PORT=3000`, `ORIGIN`, `ADDRESS_HEADER=x-forwarded-for`, `DATA_DIR=/data`, `SETUP_KEY` and the six `SMTP_` variables. `/parear` fails without them. Add persistent storage mounted at `/data`; without it, every deploy starts with an empty database. Turn on source commit availability in Advanced → Build. After the first deploy, try a wrong password on the home page and check that `network` in the table `password_tries` is your own public address.

```sh
docker build --build-arg SOURCE_COMMIT=local -t rmc-relay .
docker run --rm -p 127.0.0.1:3000:3000 -e ORIGIN=http://localhost:3000 -e ADDRESS_HEADER=x-forwarded-for -e DATA_DIR=/data -e SETUP_KEY -e SMTP_HOST -e SMTP_PORT -e SMTP_TLS -e SMTP_USER -e SMTP_PASSWORD -e SMTP_FROM -v rmc-data:/data rmc-relay
```

Without a proxy to send the header, this container shows its pages but refuses to pair phones and sign people in; `e2e/start-relay.sh` with the E2E suite tests those. Check the home page, a missing route returning 404, `/healthz` returning `ok`, and `/build.json` matching the deployed revision. The page blocks indexing.

## License

This folder starts from App-Bootstrap-ADM and keeps its [PolyForm Noncommercial License 1.0.0](LICENSE). See [commercial licensing](COMMERCIAL.md).
