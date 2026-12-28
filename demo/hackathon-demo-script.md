# Light Up Africa — hackathon demo script

**Video:** `demo/testnet-demo.mp4`  
**Duration:** 4 minutes 34 seconds<br>
**Format:** 1440 × 810, H.264 with burned-in captions and a synthetic voice-over.
**Audience:** Stellar Hacks: Full Orbit judges  
**Source requirements:** [Official hackathon rules](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules)

The official rules make the demo video optional. This cut prioritizes the scoring criteria: working product, innovation, market fit, and code quality. All product claims are tied to the running app, public repository, or stored Stellar testnet evidence. The animated marketplace map is identified as a simulation. The three named kiosks are synthetic installations in real places and are labelled as such; their loans #15–17 completed the full cycle on Stellar testnet with our own test wallets, and #12–14 are open for funding on the same 10% terms. Loan #11 uses real readings from a public Victron demo system. Mainnet is described as pending.

## Scene 1a — Title and proposition

**Visual:** Dark teal title card with the solar mark, product name, and “Solar telemetry → on-chain invoices → lender repayments.” Cut to the marketplace.

**Narration:**

Light Up Africa supports the financing of solar kiosk energy hubs in Africa. It connects real solar telemetry to transparent Stellar repayments. Lenders fund a local kiosk operator, Victron measures solar production, and proportional repayments are made using Stellar.

## Scene 1b — What are Solar Hubs

**Narration:**

The following video from a recent Tether keynote explains Solar Hubs and why they work.

**Video insert (production note, not narration):** A 24-second excerpt of Paolo Ardoino’s Plan ₿ Forum 2026 keynote, with its original sound. The clip is not stored in this repository.

## Scene 1c — Why now

**Visual:** Card with three figures and their sources: about 1,500 kiosks and 2 million users (Ardoino, Plan ₿ Forum 2026); 100,000 kiosks planned in five years; $9.9 million raised by local off-grid solar firms in Africa in 2025, down 81% (GOGLA).

**Narration:**

In the same talk, he counts about fifteen hundred kiosks, serving two million people, with a plan for a hundred thousand. Yet Africa’s local off-grid solar firms raised just nine point nine million dollars in twenty twenty-five, down eighty-one percent. Small operators struggle to find finance. That is the gap we are building for.

## Scene 2 — The energy-to-repayment mechanism

**Visual:** Marketplace hero. Open “See how it works,” then let the illustrative sequence move from solar production to an unpaid invoice and explicit lender claims.

**Narration:**

Crowdfunding works best when supporters can see and connect progress to their funding. Our crowdfunding site not just allows funders anywhere in the world to discover opportunities to support new solar kiosks in Africa, solar output is the transparent repayment signal: it is measurable, and supporters can monitor it day to day to understand the health of the micro-enterprise they supported. The kilowatt-hours measured by a Victron controller determine the daily reports on Stellar and generate the weekly repayment. After the operator pays, each lender’s share becomes available to claim.

## Scene 3 — The kiosks

**Visual:** Marketplace, loans open for funding first. Hold on the three named synthetic kiosks: Mto wa Mbu, Kogelo, and Nakuru, each open for funding with a 10% return and a “Synthetic demo” badge.

**Narration:**

Every kiosk is its own investment. Here are three example sites: Nakuru and Kogelo in Kenya, and Mto wa Mbu in Tanzania. Their energy data is synthetic, and labelled that way. Each asks for five test USDC, and offers lenders a fixed ten percent return.

## Scene 3b — Follow one kiosk: the village

**Visual:** Loan #17, Kogelo. Click “See Kogelo on Google Maps” at the top of the page and hold on the satellite view with its pin.

**Narration:**

Let’s follow one kiosk, Kogelo, through a complete test loan. One click shows lenders where it is. The village is real. The kiosk is simulated.

## Scene 3c — Its Victron dashboard

**Visual:** The public VRM share link for Kogelo, opened without a login. Step back one day and scroll to the hourly solar chart.

**Narration:**

Its simulated readings go through Victron’s real cloud, and anyone can open the dashboard, with no login. Here is one day’s solar, hour by hour.

## Scene 4 — Victron’s data against Stellar’s record

**Visual:** Loan #17, “Victron’s data against Stellar’s record.” Hold on the two totals, the paired hourly bars, and the match badge.

**Narration:**

Our service reads those figures from Victron, and signs a daily report on Stellar. Blue is Victron, read live. Gold is Stellar. All twenty-four hours match.

## Scene 5 — The signed report on Stellar

**Visual:** Stellar Expert, the daily report transaction for loan #17 shown in Scene 4.

**Narration:**

This is that signed report on Stellar. The contract multiplies each week’s solar by a fixed rate, and that sets the operator’s bill.

## Scene 6 — The operator pays

**Visual:** Loan #17’s paid invoice, then the operator’s payment on Stellar Expert.

**Narration:**

The operator’s wallet then paid the bill. Five test USDC borrowed, five point five repaid: the ten percent we promised. All three lenders claimed their shares.

## Scene 6b — All three kiosks

**Visual:** Marketplace, “Repaid” filter: Kogelo #17, Mto wa Mbu #16, and Nakuru #15.

**Narration:**

Nakuru and Mto wa Mbu have completed the same cycle. One contract runs every loan, and a new kiosk needs no new code.

## Scene 7 — Real equipment

**Visual:** Loan #11: the live comparison and the equipment list of a real Victron demo system.

**Narration:**

It works with real equipment too. This is a real off-grid system that Victron shares publicly, used here for a test loan. Again, all twenty-four hours match. It is far bigger than a kiosk needs. A kiosk can start with a solar charge controller, and a small cellular link.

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
