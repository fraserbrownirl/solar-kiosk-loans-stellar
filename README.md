# Light Up Africa — Solar kiosk loans on Stellar

[![CI](https://github.com/fraserbrownirl/solar-kiosk-loans-stellar/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/fraserbrownirl/solar-kiosk-loans-stellar/actions/workflows/ci.yml)

Light Up Africa lets lenders fund solar battery-charging kiosks. An operator repays the principal plus a fixed return at a fixed token rate per kWh reported by the kiosk’s Victron charge controller. Hourly VRM readings become daily Soroban reports, weekly invoices, proportional lender repayments, and publicly verifiable Stellar events.

**[Open the live demo](https://lightupafrica.vercel.app)** · **[Watch the video (4 min 36 s)](https://www.youtube.com/watch?v=YCyeDJeW-fk)**

The live demo runs on Stellar testnet and needs no wallet to browse.

**Or run it yourself in one command.** You need Docker, and no wallet, account, or configuration:

```sh
git clone --depth 1 https://github.com/fraserbrownirl/solar-kiosk-loans-stellar.git
cd solar-kiosk-loans-stellar
docker compose up --build
```

Open <http://localhost:5173>. The first start takes a few minutes to build, then reads every loan from the live testnet contract.

**Read further:** [how to contribute](CONTRIBUTING.md) · [security and trust model](SECURITY.md) · [product requirements](docs/product-requirements.md)

## Who it is for

- **Kiosk operators** finance charging equipment and repay from measured solar production.
- **Lenders** fund real-world energy activity and claim proportional repayments.
- **Suppliers** receive the full principal when a funded loan is disbursed.
- **Admins** create and manage loans, monitor VRM, and keep the reporter healthy.

The Stellar-specific innovation is the direct path from real Victron telemetry to on-chain invoices and lender distributions, without extra metering hardware, NFTs, or a secondary market.

## Why this market

**The need is large.** Over 560 million people in Sub-Saharan Africa have no electricity ([UN, June 2026](https://www.un.org/en/desa/655-million-people-still-living-without-electricity-underscore-urgent-need-to-deliver-on-universal-energy-access-target)).

**Battery-charging kiosks already work.** In his [Plan ₿ Forum 2026 keynote](https://x.com/paoloardoino/status/2115151361029611596) (from 19:14), Tether’s CEO describes a kiosk company it invested in: about 1,500 kiosks serving 2 million people who pay 3 to 5 USDT a month, with a plan for 100,000 kiosks and 30 million households in five years. That plan implies 300 households per kiosk, or about 900 USDT a month at the lowest price. These are his figures and our arithmetic, and we have no affiliation with either company.

**Small operators can’t get finance.** Local off-grid solar firms in Africa raised just $9.9 million in 2025, down 81% in a year, while the whole sector raised $315 million. The industry association GOGLA blames minimum investment sizes, transaction costs, and investors’ risk criteria ([Ecofin, June 2026](https://www.ecofinagency.com/news-industry/1206-56425-local-off-grid-solar-firms-in-africa-raised-just-9-9-million-in-2025-down-81-year-on-year-report)). Loans the size of one kiosk, funded by many lenders, are aimed at exactly that gap.

**People already lend this way.** Debt crowdfunding has raised over $300 million for energy access since 2016. It has stayed near $50 million a year, held back partly by unpaid loans and the difficulty of managing risk ([Crowd Power 2023–24](https://www.energy4impact.org/sites/default/files/2024-08/e4i_crowdpower_2023-2024_rgb_26-07.pdf)). Showing lenders what each kiosk produces every day is our answer to that.

**Lending is moving on-chain.** [RWA.xyz](https://app.rwa.xyz/private-credit) counted $45.3 billion of tokenized credit on 28 December 2026, $7.8 billion of it in tokens that can move between wallets.

**What we have not proven:** no real kiosk operator has borrowed through Light Up Africa yet. The kiosks in the demo are simulated, and their operator and lenders are our own test wallets.

## What a kiosk needs

As little as possible: a Victron solar charge controller and a cellular link. Victron’s GlobalLink 530 [sends the controller’s solar yield to VRM every 15 minutes](https://www.victronenergy.com/upload/documents/GlobalLink_530/19329-GlobalLink_520___530-pdf-en.pdf) over 4G or 2G, with five years of data included, so there is no Cerbo, router, or monthly fee. Its SIM [covers Tanzania but not Kenya](https://a.storyblok.com/f/335000/x/8f7999b185/1nce-coverage-en.pdf), where a local SIM is needed. We have not yet tested our reader against a site that has only this equipment.

The Victron demo system on loan `#11` is real but far larger than a kiosk.

## Who signs what

- **Lenders and operators** sign their own payments and claims in their own wallets.
- **The reporter**, a server key, signs one energy report per kiosk per day automatically. Nobody signs by hand. The operator does not sign readings, because a lower reading means a smaller bill.
- **Growing:** on testnet a report costs about 0.15 XLM and takes about 5 seconds, so one reporter account can handle roughly 16,000 kiosks a day. Each loan names its own reporter, so more accounts can share the work without changing the contract: 100,000 kiosks would need about seven. The current API runs one.
- **If an operator stops paying**, nothing on-chain can force them, and lenders carry the loss. Unpaid invoices stay visible to everyone on the loan page. See [SECURITY.md](SECURITY.md).

## Implementation status

The public source includes the Soroban contract, TypeScript API, PostgreSQL indexer and serial reporter queue, React wallet UI, deployment scripts, and tests. Deployment evidence is written to `deployments/` only after the relevant network run succeeds. Any network without an evidence file has not been deployed from this checkout.

| Network | Payment asset | Contract ID | Evidence |
| --- | --- | --- | --- |
| Stellar testnet | Circle test USDC | [`CB55XBYX5S7ZCB4CG6UJ7EUASB632NPN7AD23J4D4JXRUK733HROLGQ5`](https://stellar.expert/explorer/testnet/contract/CB55XBYX5S7ZCB4CG6UJ7EUASB632NPN7AD23J4D4JXRUK733HROLGQ5) | [`deployments/testnet.json`](deployments/testnet.json) |
| Stellar mainnet | USDT0 | Pending mainnet deployment | `deployments/mainnet.json` after deployment |

[CI](.github/workflows/ci.yml) runs every test suite, rebuilds the contract and checks that its hash is the deployed one, and starts the demo below. The contract has not had an external audit.

The testnet 5 USDC lifecycle succeeded on loan `#6`: `62,500,000` base units paid and all `62,500,000` base units claimed. Loan `#11` is the current reference run: 14 real daily reports from VRM site `209689`, a 10% fixed return, `55,000,000` base units paid and all `55,000,000` claimed. Loans `#12` (Nakuru), `#13` (Kogelo), and `#14` (Mto wa Mbu) are open for funding on the synthetic kiosks. Seeded loans also exist on VRM demo sites `209689`, `219742`, and `374891`. The same kiosks have also completed the whole cycle at that 10% return, on loans `#15` (Nakuru), `#16` (Mto wa Mbu), and `#17` (Kogelo): 14 reports, `55,000,000` base units paid, and all `55,000,000` claimed on each, explicitly marked `dataSource: simulation`. The reporter read them through the same public Victron links that lenders open. Loans `#8`–`#10` are earlier runs at 25%. The evidence file links every deployment, contribution, report, invoice, payment, and claim transaction.

**Known issue in older loans:** loans `#1`–`#10` were created before the default return changed from 25% to 10%. Reports signed for loans on real Victron sites before `#11` also counted energy from the battery and grid as solar, so they over-state production. The reporter now counts only solar flows (`Pc + Pb + Pg`), and the loan page flags the older reports. A report is final once its week is invoiced, so those figures stay on testnet.

[Watch the narrated testnet demo on YouTube (4 min 36 s)](https://www.youtube.com/watch?v=YCyeDJeW-fk). This repository also holds [the same video with a synthetic voice-over](demo/testnet-demo.mp4) and [its script](demo/hackathon-demo-script.md). The video covers the energy-to-repayment mechanism, why kiosks need finance, one synthetic kiosk (Kogelo, loan #17) followed from its village and shared Victron dashboard to its signed report and the operator’s payment on Stellar, all three kiosks repaid, a real Victron system (loan #11), architecture, and the one-command demo. No mainnet deployment is claimed yet.

## Architecture

```mermaid
flowchart LR
  VRM[Victron VRM] -- hourly solar readings --> Jobs
  subgraph API ["apps/api"]
    Jobs[Reporter and closer] --> Queue[Signed transaction queue]
    Indexer --> DB[(PostgreSQL)] --> REST[REST API]
  end
  Queue -- daily reports, week closes --> Contract["contract/ on Stellar"]
  Contract -- events and views --> Indexer
  REST --> Web["apps/web"]
  Web -- transactions the user signs --> Contract
```

| Folder | Contents |
| --- | --- |
| `contract/` | Rust Soroban contract that holds the money and enforces every rule. Start with the comment at the top of `lib.rs`. |
| `apps/api/` | Fastify REST API, indexer, VRM client, admin sign-in, and the reporter's jobs and transaction queue |
| `apps/web/` | React app: marketplace, loans, lender portfolio, operator payments, admin, and owner pages |
| `packages/shared/` | Types, network configuration, amounts, and time rules used by both apps and the scripts |
| `scripts/` | Deployment, test accounts, seeding, and the end-to-end run |
| `test-vectors/` | Time constants and boundary cases that both the Rust and TypeScript tests must match |
| `deployments/` | Public contract IDs, transaction evidence, and details of the demo loans. Never secrets. |
| `simulation/` | Synthetic Victron installations for the demo |

The contract is the source of truth for time: day `86400`, week `604800`, grace `172800`, and Monday 00:00 UTC when `(t − 345600) % 604800 == 0`. Token amounts use `i128` in Rust, `bigint` in TypeScript, and decimal strings over the API. Floating-point display conversion happens only at the UI edge.

## What a lender can check

**Where the kiosk is.** Loans with coordinates have a **Google Maps** link on the marketplace card and at the top of the loan page. It opens a satellite view with a pin on the kiosk and the village around it. Victron stores an installation’s location, so **Check VRM access** on the admin page fills the coordinates in from there. The admin can check the pin, or clear the fields if the operator doesn’t want the location public. For the synthetic kiosks the places are real and the kiosks are not.

**What the kiosk is producing.** Every loan page with an open Victron site has a **Victron’s data against Stellar’s record** panel. For the latest reported day it fetches the 24 hourly solar readings from VRM, shows them beside the 24 readings signed on Stellar, and says whether they match. It also lists the equipment on site and links to the system’s Victron dashboard and to the Stellar transaction.

**The system on Victron’s own site.** The three synthetic kiosks are shared publicly, so these open without a login: [Nakuru](https://vrm.victronenergy.com/installation/1089342/share/eeaab52f), [Kogelo](https://vrm.victronenergy.com/installation/1089340/share/0223d35e) and [Mto wa Mbu](https://vrm.victronenergy.com/installation/1089341/share/65344d92). The reporter and the comparison panel read them through the same links, so they see what a lender sees and need no Victron account. To add another shared system, put its share token in [`packages/shared/src/victron.ts`](packages/shared/src/victron.ts).

To open the real demo system, go to <https://vrm.victronenergy.com/login>, choose **Try our free demo**, then open <https://vrm.victronenergy.com/installation/209689/dashboard>. No account is needed.

## Synthetic multi-kiosk VRM demo

Three independent synthetic installations can run through the real VRM API, each with its own simulator, logger, and persistent portal ID. See [simulation/README.md](simulation/README.md) for registration and token setup. Synthetic loans are labelled `simulation` in the API and **Synthetic demo** in the UI; they are separate from the real Victron evidence and are never intended for mainnet.

```sh
npm run simulation:up
npm run simulation:ids
```

## How to run

### Prerequisites

- Node.js 22.12 or newer and npm
- To build or deploy the contract: [rustup](https://rustup.rs), which installs the compiler pinned in `rust-toolchain.toml`, and Stellar CLI 30.1
- Docker with Compose

Copy the safe template and fill in values for your deployment:

```sh
cp .env.example .env
npm ci
```

`.env` and `.env.*.local` are ignored. Keep test secrets in `.env.testnet.local` and mainnet secrets in `.env.mainnet.local`. Do not commit either file.

### Testnet deployment

1. Build the contract:

   ```sh
   stellar contract build
   ```

2. Create test keypairs for `OWNER`, `ADMIN`, `REPORTER`, `LENDER_1`, `LENDER_2`, `LENDER_3`, `OPERATOR`, and `SUPPLIER`. Put their secret keys in `.env.testnet.local` using the variable names in `.env.example`.

3. Fund every account with test XLM and create the required USDC trustlines:

   ```sh
   npm run accounts:setup
   ```

4. Open [Circle Faucet](https://faucet.circle.com), choose **Stellar Testnet**, and fund all three lender accounts and the operator account with Circle test USDC. The end-to-end preflight verifies the exact issuer and will stop if funds are missing.

5. Deploy and initialize the contract:

   ```sh
   npm run deploy
   ```

   The script uploads the WASM, derives and validates the USDC SAC, atomically deploys and initializes the contract, verifies its token, owner, and admins, and writes the WASM hash and source commit to `deployments/testnet.json`.

6. Copy the printed contract ID and the reporter’s public address into `.env`:

   ```dotenv
   CONTRACT_ID=your_testnet_contract_id
   REPORTER_ADDRESS=your_reporter_public_address
   ```

7. Seed the three VRM demo sites and run the full lifecycle:

   ```sh
   npm run seed
   npm run e2e
   ```

   The end-to-end run creates a 5 USDC loan on VRM site `209689` with a default test rate of 0.2 USDC/kWh, a 10% fixed return, fills it from three lenders, disburses to the supplier, activates two weeks in the past, uses the backend reporter and closer for VRM backfill and invoicing, pays the operator invoice, claims for every lender, and verifies final on-chain totals. Set `E2E_RATE_PER_KWH` or `E2E_RETURN_BPS` to override the rate or return, or `E2E_LOAN_ID` to reverify an existing loan without creating another.

### One-command demo

```sh
npm run demo
```

This runs `docker compose up --build` and starts PostgreSQL, the API, and the web app. Without an `.env` file it shows the testnet contract listed above; `CONTRACT_ID` in `.env` selects your own. Open:

- Web app: <http://localhost:5173>
- API health: <http://localhost:3001/health>, and <http://localhost:3001/ready> once every loan has been read
- Swagger UI: <http://localhost:3001/docs>
- OpenAPI JSON: <http://localhost:3001/openapi.json>

The default demo is read-only because it has no reporter secret. Set `JOBS_ENABLED=true` and provide `REPORTER_SECRET_KEY` to enable the reporter, weekly closer, storage keeper, and serial queue. Run one API replica when jobs are enabled.

A database belongs to one contract. The API refuses to start with the database of another, so after deploying a new contract use a new one, or `docker compose down -v` to delete the demo's.

### Mainnet USDT0 demo

Mainnet uses the same contract WASM and a separate deployment, database, accounts, and VRM production token. Supply real USDT0 and XLM to the relevant accounts, set `VRM_ACCESS_TOKEN`, and use the mainnet values below. Mainnet additionally requires `ALLOW_MAINNET=true` as an explicit real-funds confirmation.

```sh
STELLAR_NETWORK=mainnet ALLOW_MAINNET=true npm run deploy
# Set the mainnet CONTRACT_ID in .env.mainnet.local first for subsequent commands.
STELLAR_NETWORK=mainnet ALLOW_MAINNET=true npm run e2e
```

The mainnet run uses 5 USDT0 and records the fill, disbursement, activation/backfill, invoice, payment, and all three claims in `deployments/mainnet.json`. Mainnet requires `VRM_MODE=production`; the Victron demo login is rejected.

## Environment variables

| Variable | Testnet | Mainnet |
| --- | --- | --- |
| `STELLAR_NETWORK` | `testnet` | `mainnet` |
| `STELLAR_NETWORK_PASSPHRASE` | `Test SDF Network ; September 2015` | `Public Global Stellar Network ; September 2015` |
| `STELLAR_RPC_URL` | `https://soroban-testnet.stellar.org` | `https://mainnet.sorobanrpc.com` |
| `HORIZON_URL` | `https://horizon-testnet.stellar.org` | `https://horizon.stellar.org` |
| `TOKEN_CODE` | `USDC` | `USDT0` |
| `TOKEN_ISSUER` | `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5` | `GATISXX6BZ6NC7IKQBY37CJD4SOZL3CYZJWXEDG6JVIY4WBS6KXJHN6Q` |
| `TOKEN_SAC` | Empty for deterministic derivation | `CBSJZEIO5C7KC2SF3MKSNXXJSW5G3VTNBX4ATMKUI3B2MR4JKM4R26YF` |
| `CONTRACT_ID` | Generated by `npm run deploy` | Generated by the mainnet deploy |
| `REPORTER_ADDRESS` | Reporter public key | Reporter public key |
| `DATABASE_URL` | `postgres://solar:solar@localhost:5432/solar`, for processes outside Docker | Use a separate mainnet database |
| `DOCKER_DATABASE_URL` | Empty for the bundled database | Database for the API container |
| `VRM_MODE` | `demo` | `production` |
| `VRM_DATA_SOURCE` | `vrm` or `simulation` | `vrm` |
| `VRM_ACCESS_TOKEN` | Empty for VRM demo | Required production read-only token |
| `JOBS_ENABLED` | `false` for read-only demo, `true` for reporting | `true` |
| `MIN_REPORTER_STROOPS` | `50000000` (5 XLM) | Same default; tune for fees and storage |
| `JWT_SECRET` | Local demo value; replace in production | Required, at least 32 characters |
| `ALLOWED_ORIGIN` | `http://localhost:5173` | Deployed frontend origin |
| `ALLOW_MAINNET` | `false` | `true` only for intentional real-funds runs |

The role secrets are `OWNER_SECRET_KEY`, `ADMIN_SECRET_KEY`, `REPORTER_SECRET_KEY`, `LENDER_1_SECRET_KEY`, `LENDER_2_SECRET_KEY`, `LENDER_3_SECRET_KEY`, `OPERATOR_SECRET_KEY`, and `SUPPLIER_SECRET_KEY`. Optional overrides include `WASM_PATH`, `VRM_DEMO_SITES`, `SEED_PRINCIPAL`, `SEED_RATE_PER_KWH`, `SEED_RETURN_BPS`, `E2E_LOAN_ID`, `E2E_RATE_PER_KWH`, `E2E_RETURN_BPS`, `E2E_VRM_SITE_ID`, `E2E_DATA_SOURCE`, `E2E_BACKFILL_DAYS`, `PORT`, `HOST`, `LOG_LEVEL`, and `API_PROXY_TARGET`.

At startup, the backend derives the SAC from code plus issuer, compares it with `TOKEN_SAC`, and compares it with the token returned by the deployed contract. The frontend performs the same three-way check and verifies the wallet and RPC passphrases before building any transaction. Any mismatch stops startup or transaction construction.

## Tests

Everything that needs no external service, with formatting, lint, types, and builds:

```sh
npm run check
```

PostgreSQL tests of the indexer, queue, and API. Each test file creates and drops its own database and leaves existing ones alone:

```sh
docker compose up -d --wait db
TEST_DATABASE_URL=postgres://solar:solar@localhost:5432/solar npm test -w @solar/api
```

Rebuild the contract and check that it is byte for byte the deployed one. This needs a Mac with Apple Silicon, because the same source compiles to a different hash on other systems. CI also runs it on every change:

```sh
npm run contract:verify
```

Run the live Victron demo API test:

```sh
LIVE_VRM_TEST=1 npm test -w @solar/api -- src/vrm.test.ts
```

Run the deployed testnet lifecycle:

```sh
npm run e2e
```

## Implementation choices

- In Docker, nginx serves the built web app and forwards `/api` to the API. Other hosting must do the same.
- API jobs are opt-in so a judge can run a read-only demo without holding a reporter secret. Production reporting uses exactly one API replica.
- Reporter transactions require a default minimum of 5 XLM and five-minute time bounds. All are serialized through PostgreSQL, with the signed envelope and hash saved before submission.
- VRM energy chart responses are cached for 15 minutes and ranges are limited to one year. Reporter submissions never use cached or simulated VRM values.
- Empty metadata photos use a built-in solar placeholder. No loan, energy value, transaction, or deployment is mocked.
- The public mainnet RPC default is `https://mainnet.sorobanrpc.com`; production deployments should set a provider with suitable retention and availability.
- Contract events include a loan ID (`0` for global admin events) and all fields needed to maintain read models. Stellar RPC keeps events for about seven days, so a new or long-stopped database is first rebuilt from contract views. Transaction links for reports and payments older than that are missing from a new database.
- Names, places, and the simulated-data label are not on-chain. For the demo loans they come from `deployments/`, so that a new database never shows simulated energy as real.
- Mainnet actions require both the explicit `ALLOW_MAINNET=true` safeguard and preflight token checks.

## API and security

Swagger documents every endpoint with its request and response types. [SECURITY.md](SECURITY.md) explains who can do what, what lenders have to trust, and the known limits.

## License

Apache-2.0. See `LICENSE`.
