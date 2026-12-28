# Contributing

## Set up

You need Node.js 22.12 or newer. The contract also needs [rustup](https://rustup.rs), which reads the pinned compiler from `rust-toolchain.toml`, and [Stellar CLI](https://developers.stellar.org/docs/tools/cli) 30.1. PostgreSQL tests need Docker.

```sh
npm ci
npm run check
```

`npm run check` runs everything CI runs except the PostgreSQL tests, the contract hash check, and the Docker demo. No secrets, wallet, or configuration are needed.

## Everyday commands

| Command | What it does |
| --- | --- |
| `npm run dev` | API on port 3001 and web app on port 5173, both reloading on change. The API needs PostgreSQL and the settings from `.env.example`. |
| `npm run format` | Formats with Prettier |
| `npm run lint` | ESLint with type-aware rules |
| `npm run typecheck` | All packages, tests, and scripts |
| `npm test` | Shared, API, and web tests. PostgreSQL tests are skipped without `TEST_DATABASE_URL`. |
| `npm run test:coverage` | The same tests, failing below the coverage limits in each package |
| `npm run contract:test` | Contract tests |
| `npm run contract:lint` | Clippy with warnings as errors |
| `npm run contract:verify` | Rebuilds the contract and compares its hash with the deployed one. Needs a Mac with Apple Silicon. |

To include the PostgreSQL tests:

```sh
docker compose up -d --wait db
TEST_DATABASE_URL=postgres://solar:solar@localhost:5432/solar npm test -w @solar/api
```

Each test file creates its own database, `solar_test_<random>`, and drops it afterwards. Your existing databases are never touched. The user needs permission to create databases.

## Where things are

| To change… | Start in |
| --- | --- |
| Rules about money, phases, or time | `contract/src/lib.rs` |
| How VRM readings become a report | `apps/api/src/vrm.ts` |
| When reports and invoices are submitted | `apps/api/src/reporting.ts` (pure rules), `jobs.ts` (the loop) |
| How transactions are signed and retried | `apps/api/src/queue.ts` |
| How chain state reaches PostgreSQL | `apps/api/src/indexer.ts` |
| REST endpoints | `apps/api/src/routes/`, with their schemas in `schemas.ts` |
| Pages | `apps/web/src/pages/` |
| Wallet and contract calls from the browser | `apps/web/src/stellar.ts` |

## Conventions

- **Money is never a floating-point number.** Use `i128` in Rust, `bigint` in TypeScript, and decimal strings in JSON.
- **Time is in Unix seconds, UTC.** Weeks start on Monday. Constants shared by Rust and TypeScript are checked against `test-vectors/time.json`; change all three together.
- **The contract is the source of truth.** PostgreSQL is a copy that can be deleted and rebuilt, except for loan details such as names and photos.
- **Every endpoint has a schema.** Responses drop fields missing from it, and a test compares the schemas with the shared types.
- **Database changes** go in a new numbered file in `apps/api/migrations/`. Never edit one that has been released.
- **Contract errors keep their numbers.** The web app turns them into messages in `ERROR_MESSAGES`, and TypeScript fails to compile if one is missing.

## Changing the contract

Any change to the contract's code, and even a `///` comment, changes the WASM hash. `npm run contract:verify` and the matching CI job then fail, because the source no longer matches what is deployed. That is intended. Deploy the new version with `npm run deploy`, which updates `deployments/testnet.json`, and use a new database for it.

`//` comments and tests do not change the hash.

## Pull requests

Explain what changes for users and why. Add a test that fails without your change. CI must pass.
