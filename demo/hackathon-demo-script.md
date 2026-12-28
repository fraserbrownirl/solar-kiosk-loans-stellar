# Light Up Africa — hackathon demo script

**Video:** `demo/testnet-demo.mp4`  
**Duration:** 3 minutes 15 seconds<br>
**Format:** 1440 × 810, H.264 with burned-in captions. Fraser narrates.
**Audience:** Stellar Hacks: Full Orbit judges  
**Source requirements:** [Official hackathon rules](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules)

The official rules make the demo video optional. This cut prioritizes the scoring criteria: working product, innovation, market fit, and code quality. All product claims are tied to the running app, public repository, or stored Stellar testnet evidence. The animated marketplace map is identified as a simulation; the Victron demo telemetry and loan #6 transactions are real testnet data. Mainnet is described as pending.

## Scene 1a — Title and proposition

**Visual:** Dark teal title card with the solar mark, product name, and “Solar telemetry → on-chain invoices → lender repayments.” Cut to the marketplace.

**Narration:**

Light Up Africa supports the financing of solar kiosk energy hubs in Africa. It connects real solar telemetry to transparent Stellar repayments. Lenders fund a local kiosk operator, Victron measures solar production, and proportional repayments are made using Stellar.

## Scene 1b — What are Solar Hubs

**Narration:**

The following video from a recent Tether keynote explains Solar Hubs and why they work.

**Video insert:** File: [ardoino-across-africa-first-time.mp4](/Users/fraserbrown/Downloads/ardoino-kiosk-clip/ardoino-across-africa-first-time.mp4). Remove the last second of this clip where it pans out from the video presentation before adding it to our demo video.

## Scene 2 — The energy-to-repayment mechanism

**Visual:** Marketplace hero. Open “See how it works,” then let the illustrative sequence move from solar production to an unpaid invoice and explicit lender claims.

**Narration:**

Crowdfunding works best when supporters can see and connect progress to their funding. Our crowdfunding site not just allows funders anywhere in the world to discover opportunities to support new solar kiosks in Africa, solar output is the transparent repayment signal: it is measurable, and supporters can monitor it day to day to understand the health of the micro-enterprise they supported. The kilowatt-hours measured by a Victron controller determine the daily reports on Stellar and generate the weekly repayment. After the operator pays, each lender’s share becomes available to claim.

## Scene 3 — Follow the money

**Visual:** Scroll through “Follow the money.” Open the fourteen collapsed daily reports, then show funding, supplier disbursement, activation, invoicing, payment, and three claims.

**Narration:**

Here we reconstruct a completed loan for demo purposes. It shows five test USDC of principal, a twenty-five percent fixed return, six point two five USDC paid, and all three lender shares claimed. Every step is linked to its recorded Stellar transaction.

## Scene 4 — Loan page and Victron evidence

**Visual:** Open loan #6. Show the weekly invoice, report provenance, twenty-four-hour chart, weekly totals, and zero outstanding. Open the hypothetical economics disclosure briefly.

**Narration:**

On the loan page, the latest historical Victron report has twenty-four hourly UTC readings and a submission transaction. Weekly invoices use recorded energy, the fixed rate per kilowatt hour, and the contract’s cap. As you can see, loan six is fully repaid with zero outstanding.

## Scene 5 — Public Stellar verification

**Visual:** Open the recorded week-close transaction in Stellar Expert. Keep the transaction hash and successful result visible, then show the testnet contract link.

**Narration:**

This is an actual week-close transaction on Stellar Expert. The public evidence file includes the testnet contract ID and hashes for deployment, contributions, supplier disbursement, daily reports, invoicing, operator payment, and lender claims. Judges can verify the complete lifecycle independently.

## Scene 6 — Architecture and code quality

**Visual:** Three-part architecture card: Soroban/Rust contract, Fastify/PostgreSQL reporter and indexer, React/TypeScript app. Include shared UTC vectors, integer accounting, and three-way token verification.

**Narration:**

In terms of architecture, one Soroban Rust contract manages every loan. The TypeScript API indexes events and serializes Victron reporting. Shared UTC test vectors run in Rust and TypeScript.

## Scene 7 — Run it and inspect the status

**Visual:** Public GitHub README at “How to run.” Show `npm run demo`, test commands, environment variables, and the testnet contract ID. Show the mainnet status as pending.

**Narration:**

Anyone can clone the public repository, configure testnet, and start PostgreSQL, the API, and the web app with one command: npm run demo. The README lists environment variables, every test command, and the contract evidence. Testnet is deployed and verified; mainnet is pending for now.

## Scene 8 — Closing

**Visual:** Return to the title treatment. Show “Testnet deployed · Full loan lifecycle verified · Open source” and the repository URL.

**Narration:**

Light Up Africa connects real solar telemetry to transparent Stellar repayments: a working crowdfunding mechanism for helping scale a proven, transformational idea.

## Editing notes

- Keep the distinction between the illustrative animation and actual testnet records explicit.
- Do not remove the mainnet-pending statement unless a verified mainnet evidence file exists.
- If the narration changes, regenerate the voiceover and adjust the scene durations rather than speeding up the speech.
- No hackathon submission or external upload is part of this asset-producing task.
