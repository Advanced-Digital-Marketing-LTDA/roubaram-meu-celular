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
- `npm run test:mutation` runs Stryker on every source file and fails below a 100% mutation score.
- `node scripts/mutate-changed.mjs origin/main` runs Stryker on the source files changed since `origin/main`, and on the sources of changed tests. It fails if any mutant in them survives, or if a changed file is neither mutated nor covered by the E2E suite (`src/app.html` and `.svelte` files). Type declarations (`.d.ts`) and the gate's own entry scripts (`scripts/mutate-changed.mjs`, `scripts/scan-secrets.mjs`) are skipped. Run it from `relay/`. CI runs the base branch's copy of the script and its Stryker configs, so a pull request cannot weaken the gate that checks it; a change to the gate takes effect once it is merged. CI runs it on every pull request.
- `npm run test:e2e` runs Playwright against a running relay, on a desktop and a phone viewport. Set `APP_URL` to the relay and `EXPECTED_COMMIT` to the commit it was built from. CI runs it against the production image.
- `npm run scan:secrets` runs secretlint on every tracked file in the repo, relay and android. CI runs it on every pull request.

No test may call 190.

## Error logging

`src/hooks.server.ts` logs every server error as one JSON line on stderr, with an id, time, the kind SvelteKit gives the error (`app`, `framework`, `validation` or `unknown`), status, method, path, error name, message and stack. Unknown errors and status 500 and up log as `error`, the rest as `warn`. The error page shows the id, so a report can be matched to its log line in Coolify.

## Environment variables

| Name | Used for |
| --- | --- |
| `HOST`, `PORT` | Bind address. Coolify: `0.0.0.0` and `3000` |
| `ORIGIN` | Public HTTPS origin, `https://rmc.advanceddigitalmarketingltda.com` |
| `SOURCE_COMMIT` | Required build input: full commit SHA from Coolify, or `local`. The build fails without it. `/build.json` reports it |
| `RESEND_API_KEY` | Resend API key for email alerts |
| `RESEND_FROM` | Verified Resend sender address |
| `TWILIO_ACCOUNT_SID` | Twilio account SID for SMS and voice alerts |
| `TWILIO_AUTH_TOKEN` | Twilio auth token |
| `TWILIO_FROM_NUMBER` | Twilio sending number in E.164 form |

Andrew enters the provider values in Coolify as runtime variables. `.env.example` lists them with empty values.

## Docker and Coolify

Coolify builds only this folder. In the Coolify application, set Base Directory `/relay`, the Dockerfile build pack, Dockerfile location `/Dockerfile`, port `3000`, and runtime `HOST=0.0.0.0`, `PORT=3000` and `ORIGIN`. Turn on source commit availability in Advanced → Build.

```sh
docker build --build-arg SOURCE_COMMIT=local -t rmc-relay .
docker run --rm -p 127.0.0.1:3000:3000 -e ORIGIN=http://localhost:3000 rmc-relay
```

Check the home page, a missing route returning 404, `/healthz` returning `ok`, and `/build.json` matching the deployed revision. The page blocks indexing.

## License

This folder starts from App-Bootstrap-ADM and keeps its [PolyForm Shield License 1.0.0](LICENSE). See [commercial licensing](COMMERCIAL.md).
