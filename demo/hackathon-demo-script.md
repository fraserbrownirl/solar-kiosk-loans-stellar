# Light Up Africa — hackathon demo script

**Video:** `demo/testnet-demo.mp4`  
**Duration:** 4 minutes 17 seconds<br>
**Format:** 1440 × 810, H.264 with burned-in captions and a synthetic voice-over.
**Audience:** Stellar Hacks: Full Orbit judges  
**Source requirements:** [Official hackathon rules](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules)

The official rules make the demo video optional. This cut prioritizes the scoring criteria: working product, innovation, market fit, and code quality. All product claims are tied to the running app, public repository, or stored Stellar testnet evidence. The animated marketplace map is identified as a simulation. Loan #11 uses real readings from a public Victron demo system and has real Stellar testnet transactions. The three named kiosks (loans #12–14) are synthetic installations in real places and are labelled as such. Mainnet is described as pending.

## Scene 1a — Title and proposition

**Visual:** Dark teal title card with the solar mark, product name, and “Solar telemetry → on-chain invoices → lender repayments.” Cut to the marketplace.

**Narration:**

Light Up Africa supports the financing of solar kiosk energy hubs in Africa. It connects real solar telemetry to transparent Stellar repayments. Lenders fund a local kiosk operator, Victron measures solar production, and proportional repayments are made using Stellar.

## Scene 1b — What are Solar Hubs

**Narration:**

The following video from a recent Tether keynote explains Solar Hubs and why they work.

**Video insert (production note, not narration):** A 24-second excerpt of Paolo Ardoino’s Plan ₿ Forum 2026 keynote, with its original sound. The clip is not stored in this repository.

## Scene 2 — The energy-to-repayment mechanism

**Visual:** Marketplace hero. Open “See how it works,” then let the illustrative sequence move from solar production to an unpaid invoice and explicit lender claims.

**Narration:**

Crowdfunding works best when supporters can see and connect progress to their funding. Our crowdfunding site not just allows funders anywhere in the world to discover opportunities to support new solar kiosks in Africa, solar output is the transparent repayment signal: it is measurable, and supporters can monitor it day to day to understand the health of the micro-enterprise they supported. The kilowatt-hours measured by a Victron controller determine the daily reports on Stellar and generate the weekly repayment. After the operator pays, each lender’s share becomes available to claim.

## Scene 3 — The kiosks

**Visual:** Marketplace, newest loans first. Hold on the three named synthetic kiosks: Mto wa Mbu, Kogelo, and Nakuru, each open for funding with a 10% return and a “Synthetic demo” badge.

**Narration:**

Every kiosk is its own investment. Here are three example sites: Nakuru and Kogelo in Kenya, and Mto wa Mbu in Tanzania. Their energy data is synthetic, and labelled that way. Each asks for five test USDC, and offers lenders a fixed ten percent return.

## Scene 3b — See the village

**Visual:** Loan #14, Mto wa Mbu. Click “See Mto wa Mbu on Google Maps” at the top of the page and hold on the satellite view with its pin.

**Narration:**

Lenders can also see where their money goes. Each of these kiosks links to Google Maps, with a pin in the village. This is Mto wa Mbu, seen from above. The kiosk is simulated, but the village is real.

## Scene 3c — The kiosk’s shared Victron dashboard

**Visual:** The public VRM share link for Mto wa Mbu, opened without a login. Step back one day and scroll to the hourly solar chart.

**Narration:**

Its Victron dashboard opens just as easily, with no login. Here is the solar production it recorded yesterday, hour by hour.

## Scene 4 — Victron’s data against Stellar’s record

**Visual:** Open loan #11. Scroll to “Victron’s data against Stellar’s record.” Hold on the two totals, the paired hourly bars, the match badge, and the equipment list.

**Narration:**

Lenders should not have to take our word for it. This test loan is tied to a real off-grid system that Victron shares publicly. The blue bars are read live from Victron. The gold bars are the report we signed on Stellar. All twenty-four hours match. You can also see the equipment on site, and when it was last online.

## Scene 5 — The same system on Victron’s own site

**Visual:** Victron’s VRM portal, public demo login, site 209689 (“Off-grid”). Show the live dashboard, then step back one day and hold on that day’s solar total, the same figure as Scene 4.

**Narration:**

And here is that same system on Victron’s own website. Anyone can open it, read only, without an account. Live power, battery level, and each day’s solar production, straight from the equipment. If our figures were wrong, lenders would see it here.

## Scene 6 — The signed report on Stellar

**Visual:** Stellar Expert, the daily report transaction for loan #11 shown in Scene 4.

**Narration:**

This is the signed report for that day on Stellar. Once a week is invoiced, its reports are final. The contract multiplies the week’s solar by a fixed rate, and that sets the operator’s bill.

## Scene 7 — Follow the money

**Visual:** “Follow the money” for loan #11: summary, claims, then funding, disbursement, invoice, payment, and claim transactions.

**Narration:**

Follow the money, and every step has a transaction. Three lenders put in five test USDC. The operator repaid five point five, the loan plus ten percent, and each lender claimed their share.

## Scene 8 — Architecture and code quality

**Visual:** Three-part architecture card: Soroban/Rust contract, Fastify/PostgreSQL reporter and indexer, React/TypeScript app. Include shared UTC vectors, integer accounting, and three-way token verification.

**Narration:**

In terms of architecture, one Soroban Rust contract manages every loan. The TypeScript API indexes events and serializes Victron reporting. Shared UTC test vectors run in Rust and TypeScript.

## Scene 9 — Run it and inspect the status

**Visual:** Top of the public GitHub README with its one-command start, then the test commands, then the implementation status with mainnet shown as pending.

**Narration:**

Anyone can clone the public repository and start PostgreSQL, the API, and the web app with one command: docker compose up. It needs no keys, and no setup. The README lists every test command, and the contract evidence. Testnet is deployed and verified; mainnet is pending for now.

## Scene 10 — Closing

**Visual:** Return to the title treatment. Show “Testnet deployed · Full loan lifecycle verified · Open source” and the repository URL.

**Narration:**

Light Up Africa connects real solar telemetry to transparent Stellar repayments: a working crowdfunding mechanism for helping scale a proven, transformational idea.

## Editing notes

- Keep the distinction between the illustrative animation and actual testnet records explicit.
- Do not remove the mainnet-pending statement unless a verified mainnet evidence file exists.
- If the narration changes, regenerate the voiceover and adjust the scene durations rather than speeding up the speech.
- No hackathon submission or external upload is part of this asset-producing task.
