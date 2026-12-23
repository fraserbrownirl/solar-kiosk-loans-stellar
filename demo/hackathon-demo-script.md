# Light Up Africa — hackathon demo script

**Video:** `demo/testnet-demo.mp4`  
**Duration:** 2 minutes 29 seconds  
**Format:** 1440 × 810, H.264 with stereo narration and burned-in captions  
**Audience:** Stellar Hacks: Full Orbit judges  
**Source requirements:** [Official hackathon rules](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules)

The official rules make the demo video optional. This cut prioritizes the scoring criteria: working product, innovation, market fit, and code quality. All product claims are tied to the running app, public repository, or stored Stellar testnet evidence. The animated marketplace map is identified as a simulation; the Victron demo telemetry and loan #5 transactions are real testnet data. Mainnet is described as pending.

## Scene 1 — Title and proposition

**Visual:** Dark teal title card with the solar mark, product name, and “Solar telemetry → on-chain invoices → lender repayments.” Cut to the marketplace.

**Narration:**

Light Up Africa is a working Stellar testnet marketplace for financing solar battery-charging kiosks. Lenders fund a local operator, Victron measures solar production, and repayments flow back on Stellar.

## Scene 2 — The energy-to-repayment mechanism

**Visual:** Marketplace hero. Open “See how it works,” then let the illustrative sequence move from solar production to an unpaid invoice and explicit lender claims.

**Narration:**

The marketplace explains the mechanism before asking for a wallet. Solar output, not sales or household counts, sets the weekly bill. Energy moves through the Victron controller and battery; a signed daily report goes to Stellar. After the operator pays, each lender’s share becomes available to claim.

## Scene 3 — Follow the money

**Visual:** Scroll through “Follow the money.” Open the fourteen collapsed daily reports, then show funding, supplier disbursement, activation, invoicing, payment, and three claims.

**Narration:**

Follow the money reconstructs completed loan five without a wallet or live API. It shows five test USDC of principal, a twenty-five percent fixed return, six point two five USDC paid, and all three lender shares claimed. Every step links to its recorded Stellar transaction.

## Scene 4 — Loan page and Victron evidence

**Visual:** Open loan #5. Show the weekly invoice, report provenance, twenty-four-hour chart, weekly totals, and zero outstanding. Open the hypothetical economics disclosure briefly.

**Narration:**

On the loan page, the latest historical Victron report has twenty-four hourly UTC readings and a submission transaction. Weekly invoices use recorded energy, the fixed rate per kilowatt hour, and the contract’s cap. Loan five is fully repaid with zero outstanding. The monthly economics are explicitly hypothetical and never drive billing.

## Scene 5 — Public Stellar verification

**Visual:** Open the recorded week-close transaction in Stellar Expert. Keep the transaction hash and successful result visible, then show the testnet contract link.

**Narration:**

This is an actual week-close transaction on Stellar Expert. The public evidence file includes the testnet contract ID and hashes for deployment, contributions, supplier disbursement, daily reports, invoicing, operator payment, and lender claims. Judges can verify the complete lifecycle independently.

## Scene 6 — Architecture and code quality

**Visual:** Three-part architecture card: Soroban/Rust contract, Fastify/PostgreSQL reporter and indexer, React/TypeScript app. Include shared UTC vectors, integer accounting, and three-way token verification.

**Narration:**

Under the hood, one Soroban Rust contract holds every loan with checked integer accounting. The TypeScript API indexes events and serializes Victron reporting. Shared UTC test vectors run in Rust and TypeScript, amounts never use floats, and token configuration is verified three ways before transactions are built.

## Scene 7 — Run it and inspect the status

**Visual:** Public GitHub README at “How to run.” Show `npm run demo`, test commands, environment variables, and the testnet contract ID. Show the mainnet status as pending.

**Narration:**

Judges can clone the public Apache-licensed repository, configure testnet, and start PostgreSQL, the API, and the web app with one command: npm run demo. The README lists environment variables, every test command, and the contract evidence. Testnet is deployed and verified; mainnet is honestly marked pending.

## Scene 8 — Closing

**Visual:** Return to the title treatment. Show “Testnet deployed · Full loan lifecycle verified · Open source” and the repository URL.

**Narration:**

Light Up Africa connects real solar telemetry to transparent Stellar repayments: a working product for operators, lenders, and suppliers, built to be inspected, verified, and extended.

## Editing notes

- Keep the distinction between the illustrative animation and actual testnet records explicit.
- Do not remove the mainnet-pending statement unless a verified mainnet evidence file exists.
- If the narration changes, regenerate the voiceover and adjust the scene durations rather than speeding up the speech.
- No hackathon submission or external upload is part of this asset-producing task.
