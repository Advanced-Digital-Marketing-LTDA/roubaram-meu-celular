# Repository guidance

One repo, two folders: `relay` (SvelteKit, adapter-node, deployed by Coolify from `/relay`) and `android` (started from OwnDroid, GPL-3.0; keep OwnDroid's license notice in that folder).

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
npm run build
```
