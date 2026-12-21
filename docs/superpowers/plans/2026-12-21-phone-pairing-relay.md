# Phone pairing: relay plan (PR 1)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** the relay pairs a phone by QR code and accepts only signed, unrepeated requests from it.

**Architecture:** small modules in `src/lib/server`, each taking the database and clock as arguments; routes wire them together. Refusals are thrown with SvelteKit's `error()`, so the existing `handleError` hook logs them.

**Tech Stack:** SvelteKit 3, `node:sqlite`, `node:crypto`, `uqr` 0.1.3, Vitest, fast-check, Stryker, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-21-phone-pairing-design.md`

## Global Constraints

- Node 24.19.0, npm 11.9.0. No fallbacks; every error logged. No content tests. Every mutant in a changed file killed.
- Codes: 32 random bytes, base64url, 10 minutes. Number window: 1,000. `SETUP_KEY`: at least 32 characters.

## Review Focus

- A replayed request, also after a restart: refused (Task 4).
- Two requests arriving out of order: both accepted (Task 4).
- A QR code scanned by two phones: only the first pairs (Task 5).
- A failed pairing attempt with a bad key: the code still works for the real phone (Task 5).
- A name with invisible or control characters: refused, since it later goes into SMS and email (Task 2).

## Tasks

- [ ] **1. Settings and database.** `settings.ts`: `setupKey(): string`, `dataDir(): string`. `database.ts`: `openDatabase(dir: string): DatabaseSync` (creates the schema, keeps data on reopen, refuses an unknown schema version), `database(): DatabaseSync` (one open handle).
- [ ] **2. People.** `people.ts`: `parsePerson(input: unknown): { person: Person } | { invalid: Field[] }`, `saveOwner(db, owner, contact, now): string`, `saveContact(db, ownerId, contact, now): void`.
- [ ] **3. Signatures.** `signatures.ts`: `requestText(...)`, `pairingText(code, publicKey)`, `readPublicKey(base64): KeyObject | null`, `isSignedBy(key, text, signature): boolean`.
- [ ] **4. Signed requests.** `requests.ts`: `takeNumber(db, phoneId, number): 'taken' | 'repeated' | 'too old'`, `readSigned(db, request): Promise<{ phoneId, ownerId, body }>`, `readJson(body): unknown`.
- [ ] **5. Pairing.** `pairing.ts`: `newPairingCode(db, ownerId, now): string`, `pairPhone(db, input, now): string`, `qr.ts`: `qrPath(text): { size, path }`.
- [ ] **6. Routes and page.** `POST /api/v1/pair` (201), `PUT /api/v1/contact` (200), `/parear` form action and page.
- [ ] **7. Container, CI, docs, E2E.** `/data` in the Dockerfile, variables in `relay.yml`, `.env.example`, README and AGENTS.md, `e2e/pairing.spec.ts`.

Each task is test first: write the tests, watch them fail, implement, watch them pass, run Stryker on the files, commit.
