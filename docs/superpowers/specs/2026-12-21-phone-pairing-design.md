# RMC-10 Phone pairing and signed requests: design

Approved by Andrew on Dec 21, 2026.

**Why:** the relay acts on what a phone reports, so only a phone the owner paired may report. The owner and trusted-contact records say who gets alerts and who may sign in to the relay page.

## How it works

1. Andrew opens `/parear`, enters `SETUP_KEY` and fills in the owner and the trusted contact: name, phone, WhatsApp if different, email.
2. The page shows a QR code holding `<origin>/parear#<code>`. The code works once, for 10 minutes by the relay's clock. The relay stores only its SHA-256. A new QR code for the same owner replaces the earlier one.
3. The phone makes a P-256 key in the Android Keystore and sends `POST /api/v1/pair` with the code, its public key and a signature that proves it holds the private key. It makes a new key for each scan, so a lost answer is solved by scanning a new QR code.
4. Every later request is signed. The first signed routes come with RMC-11.

## Signed requests

Headers: `x-rmc-phone` (phone id), `x-rmc-number` (request number), `x-rmc-signature` (base64 DER ECDSA P-256 with SHA-256). The signed text is these lines joined by `\n`:

    RMC1
    <method>
    <path and query>
    <phone id>
    <request number>
    <SHA-256 of the body, lowercase hex>

Pairing signs `RMC1-PAIR`, the code and the base64 public key, joined by `\n`.

The phone's clock takes no part, because a thief can change it and a time check would then block the stolen phone's own alerts. Each request carries a number the phone never uses twice. The relay refuses a number it has seen, and one 1,000 or more below the highest it has seen. Requests may arrive out of order inside that window. The number and the request's changes are saved together or not at all.

## On the phone

`core` (plain Kotlin, tested without a phone) reads the QR code, signs, numbers requests and talks to the relay. The `app` module adds the Keystore key and the "Pair" screen, reached from the settings, which uses OwnDroid's QR scanner. The key needs no unlocking to sign, because a stolen phone is locked. Only `https` addresses are read. A paired phone refuses to pair again, for the same reason it cannot change the trusted contact. Scanning and the Keystore key are tested on the spare phone (RMC-41).

## Records

An owner is known by phone number. Submitting `/parear` again with the same number updates the owner and contact and gives a QR code for another phone. The trusted contact changes only on `/parear`, never from a phone, because a thief holding the unlocked phone could otherwise send the alerts to themselves. Phone numbers are stored in E.164 form and must be typed with `+` and the country code. A WhatsApp number equal to the phone number is stored as none.

## Approaches

- **Repeats:** a rising number (picked), a timestamp (breaks when the clock is wrong), or a challenge fetched before each request (doubles round trips on a weak signal).
- **Storage:** SQLite built into Node 24 (picked), or Postgres (a second service for two pilot users).
- **Who makes QR codes:** a page behind a setup key (picked), or SMS sign-in (RMC-12, later).

## Errors

No fallbacks. A missing or short `SETUP_KEY`, or a missing `DATA_DIR` or `ORIGIN`, fails the request with a logged 500. Every refusal the relay makes is logged with its reason and never with personal data, codes or keys. SvelteKit's own cross-site check answers a request without `Content-Type: application/json` before that logging, with a plain-text 403.

## Not here

Positions, events and media (RMC-11), SMS sign-in and Stolen/Parar (RMC-12), setup walkthrough (RMC-18), contact opt-in (RMC-52), encryption and retention (RMC-54), deployment (RMC-13, RMC-40).
