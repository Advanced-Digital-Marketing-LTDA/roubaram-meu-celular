# Repository guidance

One repo for the relay and the Android app. `relay` holds the SvelteKit relay (adapter-node, deployed by Coolify from `/relay`). `android` holds the Android app, started from OwnDroid (GPL-3.0); keep OwnDroid's `LICENSE.md` and `NOTICE.md` in that folder and add each change from OwnDroid to `NOTICE.md`.

- Tests: only functionality, property and mutation tests. No content tests.
- No fallbacks. Log every error.
- No test may call 190.
- Every provider key is an environment variable documented in the folder's README and `.env.example`. Never commit values.
- Nothing is deployed without Andrew's yes.

Before committing relay changes, from `relay/`:

```sh
npm ci --ignore-scripts
npm run check
npm test
npm run test:mutation
SOURCE_COMMIT=local npm run build
```

Before committing android changes, from `android/`:

```sh
./gradlew :core:test
./gradlew :core:pitest
./gradlew :app:assembleDebug
```
