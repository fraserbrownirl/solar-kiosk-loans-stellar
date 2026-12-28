# Security

This is a hackathon project running on Stellar **testnet**. It has had no external audit. Do not use it with real funds before one.

## Report a vulnerability

Open an issue that asks for a private contact, without any details of the problem.

## Who is trusted with what

| Role | Can | Cannot |
| --- | --- | --- |
| Owner | Choose the admins; hand over ownership | Move funds or change loans, except by becoming an admin |
| Admin | Create loans; cancel one before disbursement; replace a loan's manager, reporter, or, once funded, its supplier | Take lenders' money directly, or change a loan's amounts, rate, or operator |
| Loan manager | Send the principal to the supplier; start reporting. Must still be an admin. | Choose a different amount or recipient |
| Reporter | Submit energy readings; close weeks | Move funds, or change a week that has been invoiced |
| Anyone | Pay an invoice; close a week the reporter has left open for 14 days; extend storage | |

What lenders have to trust:

- **Admins.** They choose the supplier, and can replace it until the money is sent. A dishonest admin could name themselves.
- **The reporter.** The contract cannot see the solar panels. It accepts any reading up to 1 MWh per hour. Anyone can compare a report with Victron's own figures on the loan page when the site is public.
- **The link between a loan and its Victron system.** The contract does not store the VRM site ID. An admin sets it, so lenders trust that this is the equipment their loan paid for. The equipment list, location, and Victron dashboard on the loan page help them check.
- **The operator.** Nothing on-chain forces an operator to pay an invoice. If they stop, lenders carry the loss.
- **The token issuer.** USDT0's issuer can claw tokens back, including from the contract.

If a raise fails, or a funded loan is not disbursed within seven days, lenders can withdraw without any admin.

## How keys and data are protected

- Wallet keys never reach the backend. Users sign in their own wallet.
- The backend holds one key, the reporter's. It is needed only with `JOBS_ENABLED=true`.
- Admins sign in with a single-use message (SEP-53) that expires after five minutes. The session token lasts one hour and stays in browser memory.
- The API checks on startup that the network, token, and contract match its configuration, and refuses the example `JWT_SECRET` in production.
- Mainnet scripts stop unless `ALLOW_MAINNET=true` is set.

## Known limits

- **Run one API replica.** The reporter's transactions share one sequence number, and the queue assumes a single worker. At about 5 seconds per report, that is roughly 16,000 kiosks a day. Each loan names its own reporter, so growing past that means running several reporters, which the API does not do yet.
- **Reports cannot be edited after invoicing.** Testnet loans on real Victron sites before #11 contain readings that counted battery and grid energy as solar. The loan page points this out.
- **Dependencies.** The API has no known vulnerable runtime dependency, and CI enforces that. `npm audit` still lists some for the web app. They come from the WalletConnect and HOT Wallet modules of `@creit.tech/stellar-wallets-kit`, which this app does not load, so they are installed but not part of the built site.
