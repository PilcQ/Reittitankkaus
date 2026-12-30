# AGENTS.md

## Common rules (same in every PilcQ repo)

- Do not read the whole repository. Start with the files under "What to read first" and read more only when the task needs it.
- Search large files before reading them, and read only the relevant part.
- For bugs, find the cause first: read the failing code and every caller. For security reviews, read all related code.
- Make the smallest change that solves the task. No unrelated refactoring or new dependencies without asking.
- Run the tests before saying a change works. Say what you could not run.
- The repo is public: never commit secrets, private keys, tokens or personal data.
- Work on a branch and open a pull request. Do not push to `main`, tag or release without permission.
- Update `README.md` when behaviour, setup or files change.

## What to read first

Reittitankkaus: cheapest fuel along a route. Home Assistant integration, web app and Supabase backend.

1. `README.md` (only the sections the task needs)
2. `package.json` (workspace scripts)
3. `custom_components/reittitankkaus/manifest.json`
4. `packages/ui-card/src/types.ts`
5. `supabase/migrations/` (only for database work)

## Where things are

- Integration: `custom_components/reittitankkaus/`
- Shared UI: `packages/ui-card/`; Home Assistant card: `packages/ha-card/`
- Web app: `apps/web/`
- Edge functions: `supabase/functions/`

## Test

Integration (Python 3.13 or 3.14):

```bash
pip install -r requirements_test.txt
ruff check . && ruff format --check .
pytest
```

Web, card and backend (Node 22; database tests need Docker):

```bash
npm ci
npm run card:check && npm run card:test
npm run web:check && npm run web:test
npm run ha-card:check && npm run ha-card:test
npm run functions:check && npm run functions:test
npm run db:lint && npm run db:test
```

## Do not break

- The integration's card is built with `npm run ha-card:build`: edit `packages/`, not the built file.
- Change the database only with a new migration. Do not run commands against the remote Supabase project without permission.
- A new version in `custom_components/reittitankkaus/manifest.json` on `main` publishes a release automatically. Change the version only when a release is wanted. Add `.github/release-notes/vX.Y.Z.md`.
- Changes to `apps/web/` or `packages/ui-card/` on `main` also deploy the web app.
- Distribution is the Home Assistant Marketplace, not HACS. Once accepted to the Marketplace, the major version is at least 1.
- Releases are GitHub Releases with a downloadable file attached.
- `README.md` keeps its badges and, at the bottom, the support info with the Buy Me a Coffee (pilcq) link and badge.
