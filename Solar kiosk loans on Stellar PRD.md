# Solar kiosk loans on Stellar — PRD

Dec 17, 2026 · @Fraser Brown

## Goal

Build a platform on Stellar where lenders fund solar battery-charging kiosks with USDT0 loans. Each kiosk operator repays a fixed rate per kWh of solar energy their Victron charge controller produces, billed weekly, until the principal plus a fixed return is repaid.

- Energy production is read from the Victron VRM cloud API. No extra hardware is installed.
- Every daily kWh reading, weekly invoice, payment and lender distribution is recorded on-chain.
- Loan positions are not transferable. There are no NFTs and no secondary market.
- Deliverables: a Soroban smart contract, a TypeScript backend (VRM reporter, weekly billing, chain indexer, REST API), a web frontend, and an automated test suite.

## Roles

| Role | Holds | Can do |
| --- | --- | --- |
| Contract owner | Deployer key | Initialise the contract; set the admin list (1–10 distinct addresses) |
| Admin | Address on the admin list | Create loans; acts as that loan’s manager |
| Loan manager | The admin who created the loan | Disburse funds to the supplier; activate the loan |
| Lender | Any Stellar address | Fund a loan; claim repayments; claim a refund if the raise fails |
| Operator | Address set per loan | Pay weekly invoices |
| Supplier | Address set per loan | Receives the full principal when the loan is disbursed |
| Reporter | The backend’s reporter account; the same address is set on every loan | Submit daily kWh reports |

Removing an admin stops them creating new loans only. Loans they already created keep them as manager.

## Loan lifecycle and terms

Each loan is fixed at creation by these terms:

| Term | Meaning |
| --- | --- |
| `principal` | USDT0 to raise, in base units (USDT0 on Stellar has 7 decimals) |
| `return_bps` | Fixed return in basis points, e.g. 2500 = 25% |
| `total_owed` | Computed: `principal × (10000 + return_bps) / 10000` |
| `rate_per_kwh` | USDT0 base units owed per kWh produced |
| `funding_deadline` | Unix timestamp; the raise must fill before it |
| `supplier`, `operator`, `reporter` | Addresses for those roles |
| `vrm_site_id` | Victron installation ID; kept off-chain in the backend |

Phases, in order:

1. **Funding.** Lenders contribute USDT0 until `raised == principal`. A contribution that would take `raised` past `principal` is rejected.
2. **Funded.** Reached automatically on the contribution that fills the raise. No more contributions are accepted.
3. **Disbursed.** The loan manager sends exactly `principal` from the loan’s escrow to the supplier.
4. **Active.** The loan manager sets the first reporting day (a UTC midnight). From then on, the reporter submits daily kWh, weeks are invoiced, and the operator repays.
5. **Repaid.** Reached automatically when `total_paid == total_owed`. No more reports or invoices. Lenders can still claim.

If `funding_deadline` passes while still in Funding, the loan moves to **Refunding**. Each lender can then withdraw exactly what they contributed. Nothing else is possible on that loan.

Repayment rules:

- A week runs Monday 00:00 UTC to the next Monday 00:00 UTC. The week ID is its start timestamp.
- A week’s invoice = (sum of that week’s daily Wh) × `rate_per_kwh` / 1000, rounded down, capped at `total_owed − total_invoiced`.
- A day with no report counts as 0 Wh when its week is invoiced. Reports for an invoiced week are rejected.
- The operator may pay any amount at any time, up to the total outstanding. Payments settle open invoices oldest first.
- Arrears = total invoiced − total paid. It is public on-chain.
- Every payment is shared among lenders in proportion to their contribution.

## Smart contract (Soroban, Rust)

One contract holds every loan. All USDT0 (contributions, escrow, repayments) is held by the contract and accounted per loan.

The payment token is USDT0, Tether’s USDT on Stellar.

- It is a classic Stellar asset, `USDT0:GATISXX6BZ6NC7IKQBY37CJD4SOZL3CYZJWXEDG6JVIY4WBS6KXJHN6Q`, with a Stellar Asset Contract at `CBSJZEIO5C7KC2SF3MKSNXXJSW5G3VTNBX4ATMKUI3B2MR4JKM4R26YF`. It has 7 decimals, so 1 USDT0 = 10,000,000 base units.
- Other issuers also publish assets named USDT0. Never accept the asset by its code alone. At deploy time, derive the SAC from the code plus that issuer, check it matches the address above, and pass it to `init`.
- The frontend and backend identify the asset everywhere by code plus issuer, or by that SAC address.
- The issuer has clawback enabled. The contract’s per-loan accounting must never assume its token balance only goes up; claims and refunds rely on the contract’s own records.

### Storage

| Key | Type | Fields |
| --- | --- | --- |
| `Owner`, `Admins`, `Token`, `LoanCount` | instance | contract settings |
| `Loan(id)` | persistent | terms (above), `manager`, `phase`, `raised`, `first_day`, `next_week`, `total_invoiced`, `total_paid`, `total_claimed`, `reward_index`, `reward_remainder` |
| `Position(id, lender)` | persistent | `contributed`, `index`, `pending_scaled`, `refunded` |
| `Report(id, day)` | persistent | `readings: Vec<u32> (24 hourly Wh values), wh_total: u64`, `submitted_at` |
| `Week(id, week)` | persistent | `wh_total`, `due`, `paid` |
| `OpenWeeks(id)` | persistent | `Vec<u64>` of invoiced weeks not fully paid, oldest first |

Storage and state archival:

- Loans, positions, reports, weeks and open-week lists live in persistent storage, never temporary storage. Settings live in instance storage. Loan IDs are u64, assigned from LoanCount starting at 1. Lenders(id) is a persistent Vec\<Address> of every lender in a loan; a lender is appended on their first contribution, and a lenders(id) view returns it.
- Every function that touches a persistent entry calls `extend_ttl` on it, with the threshold and extend-to set near the network’s `max_ttl()`. Every call also extends the instance, which keeps the contract code and settings alive.
- An entry that archives anyway (a lender who doesn’t touch a loan for months) is restored automatically when a simulated transaction includes it. Contract logic never needs a special path for archived data.
- The contract’s own address holds all USDT0 as a Stellar Asset Contract balance, with no trustline. Lenders, the operator and the supplier are `G...` accounts and each needs a USDT0 trustline to send or receive.
- Time comes from `env.ledger().timestamp()`. Auth is `require_auth()` on the acting address. Token moves use `token::Client` against the USDT0 SAC.
- Amounts are `i128` (USDT0 has 7 decimals). The reward index and remainder are `i128`, scaled by `SCALE = 10^18`.

### Functions

| Function | Auth | Rules |
| --- | --- | --- |
| `init(owner, token, admins)` | owner | Callable once. Admins: 1–10 distinct addresses. |
| `set_admins(admins)` | owner | Replaces the list; same rules as `init`. |
| `create_loan(admin, terms) → id` | admin on list | `principal > 0`, `rate_per_kwh > 0`, `funding_deadline > now`; supplier, operator and reporter are set and none is the contract’s own address. Phase = Funding. |
| `contribute(lender, id, amount)` | lender | Funding phase, `now ≤ funding_deadline`, `amount > 0`, `raised + amount ≤ principal`. Moves USDT0 in and adds to `contributed`. Phase becomes Funded when `raised == principal`. |
| `refund(lender, id)` | lender | If Funding and `now > funding_deadline`, set phase to Refunding. Requires Refunding and not yet refunded. Returns `contributed`. |
| `disburse(id)` | manager | Funded phase. Moves exactly `principal` to the supplier. Phase becomes Disbursed. |
| `activate(id, first_day)` | manager | Disbursed phase. `first_day` is a UTC midnight. Sets `next_week` to the Monday on or before `first_day`. Phase becomes Active. |
| `submit_report(id, day, readings)` | reporter | Active phase. `day` is a UTC midnight, `day ≥ first_day`, `day + 86400 ≤ now`. The day’s week is not yet invoiced. One report per day. readings has exactly 24 values (Wh per UTC hour); the contract stores them and their sum as wh\_total. |
| `close_week(id, week)` | anyone | Active phase. `week == next_week` (weeks close in order). `week + 604800 + 172800 ≤ now` (48-hour grace). Sums the week’s reports, computes `due` (lifecycle rules), records the `Week`, adds it to `OpenWeeks` if `due > 0`, and advances `next_week` by 604800. |
| `pay(operator, id, amount)` | operator | Active phase. `0 < amount ≤ total_invoiced − total_paid`. Moves USDT0 in, settles `OpenWeeks` oldest first, and credits lenders. Phase becomes Repaid when `total_paid == total_owed`. |
| `claim(lender, id)` | lender | Active or Repaid phase. Pays `pending_scaled / SCALE` and keeps the remainder. Fails if nothing is claimable. |
| `get_loan`, `get_position`, `claimable`, `get_report`, `get_week`, `open_weeks`, `admins` | none | Read-only views. Also bump(id), callable by anyone: it extends the TTL of that loan’s entries and the instance, and changes no other state. |

A timestamp `t` is a Monday 00:00 UTC when `(t − 345600) % 604800 == 0` (1970-01-05 was a Monday).

### Lender distribution

On every payment of `amount`:

```
numerator         = amount × SCALE + reward_remainder
reward_index     += numerator / principal
reward_remainder  = numerator % principal
```

Before any change to a position, and before a claim:

```
pending_scaled += contributed × (reward_index − position.index)
position.index  = reward_index
```

A claim pays `pending_scaled / SCALE`, keeps `pending_scaled % SCALE` in the position, and adds the amount paid to `total_claimed`. The contract must never pay out more than `total_paid − total_claimed`. Use checked arithmetic everywhere; any overflow reverts.

### Events

Emit an event for: `AdminsSet`, `LoanCreated`, `Contributed`, `Funded`, `RefundingStarted`, `Refunded`, `Disbursed`, `Activated`, `ReportSubmitted`, `WeekInvoiced`, `Paid` (with each week settled and its amount), `Repaid`, `Claimed`. Each event carries the loan ID and every value the indexer needs to rebuild state without reading storage.

### Errors

Use distinct error codes for: not initialised, already initialised, unauthorised, invalid input, invalid phase, deadline passed, deadline not passed, funding cap exceeded, already refunded, misaligned timestamp, day not ended, report exists, week already invoiced, week not ready, week out of order, overpayment, nothing to claim, overflow.

## Victron VRM integration

The Victron VRM cloud is the meter of record. Each kiosk’s solar charge controller reports to VRM through a GX device or a GlobalLink 520 connected to the internet, and the backend reads the kWh from the VRM REST API. Operators install nothing else.

### API basics

- Base URL: `https://vrmapi.victronenergy.com/v2`. Reference: [VRM API docs](https://vrm-api-docs.victronenergy.com).
- Hourly solar energy: `GET /installations/{site_id}/stats?type=kwh&interval=hours&start={unix_s}&end={unix_s}`. The `records.kwh` series is a list of `[timestamp_ms, kWh]` pairs, one per hour of solar yield.
- A UTC day’s report = 24 readings, one per UTC hour from `day` to `day + 86400`. Each reading = 1000 × that hour’s `records.kwh` value, rounded to the nearest whole Wh. An hour with no point in the response is 0.
- Cross-check: `GET /installations/{site_id}/overallstats` returns totals for `today`, `week`, `month` and `year`. Each has `totals.total_solar_yield` in kWh. Use it to sanity-check the daily sum; the hourly readings stay the values reported.
- VRM returns HTTP 204 when it has no data. Treat that as no data, and submit nothing.

### Test accounts

- `GET /auth/loginAsDemo` returns a JWT for Victron’s public demo user. Send it as the header `x-authorization: Bearer {token}`, and refresh it when it expires.
- `GET /users/22/installations?extended=1` lists the demo installations. Known demo site IDs: `209689`, `219742`, `374891`.
- Every test loan is created with a demo site ID as its `vrm_site_id`. Test reports, invoices and payments run on real VRM data from those sites.
- The demo login is test-only. Production loans must never use it.

### Production access

- The platform has one VRM account. Each operator invites that account to their installation as a read-only user, in the installation’s VRM user settings.
- The platform account creates a personal access token in VRM under Preferences → Integrations → Access tokens. The backend keeps it server-side only.
- Every request sends it as the header `x-authorization: Token {access_token}`, with exactly one space after `Token`. It never uses `Bearer`, which is for short-lived login tokens such as the demo login.
- When a loan is created, the backend checks that the platform account can read the loan’s `vrm_site_id`. If it can’t, it shows the admin an error.

### Data rules

- No fallback, simulated or cached values are ever reported. If VRM fails or returns no data for a day, no report is submitted for that day. A day is submitted only once VRM holds data from after the day’s end: query stats from the day’s start to now and require at least one point timestamped at or after day + 86400. A GX device that was offline uploads its backlog late, and this rule stops a partial day being reported. The job keeps retrying until the week closes.
- If a VRM site stops reporting, the admin UI shows it per loan, with the date of the last data received.

## Backend

One TypeScript service using `@stellar/stellar-sdk` and Stellar RPC, with a PostgreSQL database. It runs four jobs and a REST API. It holds one secret key: the reporter account. That `G...` account signs reports and week closes and pays their fees, so it must hold enough XLM for its minimum balance reserve, transaction fees and storage fees.

### Daily reporter

- Runs hourly. For each Active loan, it finds every UTC day from `first_day` to yesterday that has no on-chain report and whose week isn’t invoiced yet.
- “Yesterday” and “day ended” are judged by the latest ledger close time from Stellar RPC, not the server clock.
- For each such day, it reads the 24 hourly Wh values from VRM (Victron section) and builds `submit_report`, signed by the reporter account.
- Every backend transaction is built, then simulated and prepared through RPC (which sets resource fees and the footprint), signed, and sent with time bounds of 5 minutes.
- Stellar accepts only one pending transaction per source account at a time. So all reporter transactions (reports and week closes, across every loan) go through one serial queue in Postgres, one at a time.
- Each signed transaction and its hash are saved in Postgres before `sendTransaction`. On a timeout or unclear result, the job checks the hash with `getTransaction`. If it is still within its time bounds, the job re-sends the identical envelope (a repeat returns `DUPLICATE`). It waits on `TRY_AGAIN_LATER`. Only once the time bounds pass without inclusion does it rebuild with a fresh sequence number.
- Before sending, it checks the reporter’s XLM balance. If it is too low, it records the error for the admin and sends nothing.
- Run one backend replica. Every attempt and its outcome is logged per loan and day.
- Admins can trigger the report for one chosen day from the admin page. It joins the same queue.

### Weekly closer

- Runs hourly. For each Active loan, it calls `close_week(id, next_week)` once `next_week + 604800 + 172800 ≤ now` (ledger time). It also waits until the reporter has finished every day of that week: each day has an on-chain report, or VRM shows data after that day yet none within it. If a site’s data is still missing 14 days after the week ends, the closer closes the week anyway (missing days count as 0) and flags it for the admin. If several weeks are ready, it repeats in order until none are. Each call goes through the reporter queue.
- This means each week is invoiced on Wednesday at 00:00 UTC, after a 48-hour grace period for late VRM data.

### Storage keeper

- Runs daily. It covers every loan that is not yet Repaid, and Repaid loans whose lenders haven’t all claimed in full. When the remaining TTL of a loan’s persistent entries or the contract instance falls below 30 days, it extends them by calling the contract’s `bump(id)` through the reporter queue.

### Indexer

- Polls Stellar RPC `getEvents`, filtered to the contract ID, every 10 seconds. It pages with the returned `cursor`, and dedupes by event `id`.
- It stores the raw events, the decoded events and the cursor in Postgres, in one transaction per batch.
- Processing is idempotent: re-reading an event changes nothing.
- It builds read tables for loans, positions, reports, weeks, payments, claims and refunds.
- RPC keeps about 7 days of events (120,960 ledgers by default). If the backend is down longer than that and its cursor falls outside the window, it rebuilds every loan from the contract’s view functions (using lenders(id) to find each position), then resumes from the oldest ledger the RPC still holds. Use an RPC provider with a longer retention window if one is available.

### Loan metadata

These fields are stored off-chain per loan, keyed by loan ID: display name, operator name, location (town, country, coordinates), description, photo URL, kit description, `vrm_site_id`, and the last VRM data timestamp.

### REST API

| Endpoint | Returns |
| --- | --- |
| `GET /health` | Service, database, RPC and VRM status |
| `GET /loans` | All loans with terms, phase, raised, totals, arrears, metadata |
| `GET /loans/{id}` | One loan, plus its VRM status and last data timestamp |
| `GET /loans/{id}/reports` | Daily Wh reports, newest first |
| `GET /loans/{id}/weeks` | Weekly invoices with Wh, due, paid, outstanding |
| `GET /loans/{id}/energy?from&to` | Hourly kWh from VRM for charts, cached for 15 minutes |
| `GET /lenders/{address}/positions` | Contributions, claimed, claimable, refund status per loan |
| `GET /operators/{address}/loans` | Loans with outstanding balance and open invoices |
| `POST /admin/loans/{id}/metadata` | Saves metadata; admin only |
| `GET /admin/reporter` | Reporter address, XLM balance, failed attempts |

- Admin sign-in uses SEP-53 message signing through Stellar Wallets Kit’s `signMessage`.
- `POST /auth/challenge` returns a single-use message containing the frontend origin, wallet, nonce, issue time and expiry (5 minutes).
- `POST /auth/login` verifies the SEP-53 signature: SHA-256 of `"Stellar Signed Message:\n" + message`, checked against the wallet’s ed25519 public key. It then consumes the challenge and checks the wallet against the contract’s `admins` view. It returns a JWT that expires after 1 hour.
- The frontend keeps the JWT in memory only. It clears the JWT on sign-out, wallet change or expiry.
- Auth endpoints are rate-limited to 20 requests per minute per IP. The JWT secret and the allowed origin are required environment variables in production.
- Publish an OpenAPI spec and Swagger UI.
- Wallet transactions (contribute, refund, disburse, activate, pay, claim, create loan) are built, simulated and prepared through RPC, signed in the user’s wallet (including any Soroban auth entries), and submitted from the frontend. The backend never sees a user’s key.

## Frontend

A React and TypeScript web app that works on mobile. It connects wallets through Stellar Wallets Kit (Freighter and other Stellar wallets).

| Page | Who | Shows and does |
| --- | --- | --- |
| Marketplace | Everyone | Loan cards: photo, name, location, principal, % raised, return %, rate per kWh, funding deadline, phase |
| Loan | Everyone | Terms; funding progress; contribute form; daily kWh chart; weekly invoices (Wh, due, paid, outstanding); repayment progress (`total_paid / total_owed`); arrears; links to each transaction in a Stellar explorer |
| Portfolio | Lender | Positions per loan: contributed, claimed, claimable; Claim button; Refund button once a loan’s funding deadline has passed unfilled (the first refund call moves the loan to Refunding) |
| Operator | Operator | Their loans: outstanding balance and open invoices; one Pay action (defaults to the full outstanding, editable) |
| Admin | Admin | Create loan (terms, `vrm_site_id` with a live VRM access check, metadata; the reporter field is prefilled with the backend's reporter address); Disburse; Activate (choose `first_day`); VRM status per loan; reporter balance and failures |
| Owner | Owner | Edit the admin list |

- Before building any transaction, check that the wallet and RPC are on the configured Stellar network (by network passphrase). If they aren’t, refuse.
- Simulate every transaction before signing. Show contract errors as plain messages. Simulation also restores any archived entries automatically.
- Contribute has a Max button that fills in the smaller of the wallet’s USDT0 balance and the loan’s remaining amount.
- Claimable amounts are read live from the contract’s `claimable` view, not from the indexer.
- Loan lists, positions and invoices refresh every 10 seconds.
- If a wallet lacks a USDT0 trustline, prompt the user to add it before they contribute, pay, claim or refund.
- Create loan and Disburse check that the supplier and operator accounts exist and hold a USDT0 trustline. If either doesn’t, they block with a plain message, because a transfer to an account without a trustline fails.
- Show amounts in USDT0 with 2 decimals and energy in kWh with 1 decimal. Charts use the 24 hourly readings stored on-chain.
- Link each transaction to a Stellar explorer (stellar.expert).

## Testing and deployment

### Contract tests (Soroban test environment)

- Every function: the success path, plus every error it can raise.
- Full lifecycle: create → three lenders fill the raise → disburse → activate → reports → week closes → partial and full payments → Repaid → every lender claims.
- Refund path: the deadline passes unfilled → every lender gets back exactly what they put in.
- Distribution: lenders with unequal contributions receive amounts proportional to their contribution. Total claimed never exceeds total paid. Leftover dust is at most 1 base unit per lender.
- Invoicing: missing days count as 0; weeks close only in order and only after the grace period; the last invoice is capped so `total_invoiced` never exceeds `total_owed`; a payment spread across several open weeks settles them oldest first.
- Time rules: misaligned days and weeks are rejected; a report for a day that hasn’t ended is rejected; a report for an invoiced week is rejected.

### Backend tests

- VRM parsing against stored responses from the demo installations, plus one test that calls the live demo API.
- Daily Wh computed from hourly points, including correct UTC day boundaries.
- Indexer: replaying the same events twice gives identical tables; it resumes correctly from its cursor.
- Reporter and closer: no duplicate reports, weeks closed in order, and nothing submitted when VRM returns no data.

### Deployment

- Deploy the contract and run the full system on Stellar mainnet with real USDT0 in small amounts (a few dollars per loan).
- End-to-end run on mainnet: create a loan of 5 USDT0 on demo site `209689` with a small `rate_per_kwh`. Fill it from three lender wallets, disburse to a supplier wallet, and activate it with `first_day` two weeks in the past. The reporter backfills the past days from VRM history and the closer invoices the finished weeks. The operator wallet pays, and each lender claims.
- Ship deploy scripts, a seed script that creates test loans on the demo sites, and a README covering setup, environment variables, the deployed contract ID and how to run every test.

## Out of scope

- NFTs, transferable loan positions and any secondary market
- Platform fees
- KYC and investor eligibility checks
- Fiat on-ramps and off-ramps
- Payment tokens other than USDT0
- Notifications (email, SMS, push)
- Any hardware other than the operator’s Victron system
