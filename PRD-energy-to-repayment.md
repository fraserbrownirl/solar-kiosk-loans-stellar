# Light Up Africa — Energy to repayment

**Build agent** Kimi · **Scope** React/TypeScript, `apps/web` only

**Goal** Within 10 seconds, a visitor can explain what sets the weekly bill and when lenders receive money. Within 30 seconds, they can inspect a completed Stellar testnet loan without a wallet.

Preserve current working-tree edits, hero headline, animated map, satellite links, invoice slider, palette, typography and primary funding CTA. No contract, API, wallet, seed or deployment changes.

## P0 — Show the mechanism

1. In `SolarHero.tsx`, use “Help a local operator bring electricity to homes with rechargeable batteries. Solar production sets the weekly bill. When the operator pays, you can claim your share.” Add **See how it works** beside **Explore loans**. Open an inline, keyboard-accessible disclosure in `pages/MarketplacePage.tsx`. Keep closed initially.
2. Build a responsive SVG scene with panels, Victron controller, battery, kiosk operator and household. Label **Illustrative example**. Animate one 10-second sequence using a single timeline, with pause, replay and a static reduced-motion view.
   - **0–4 s** Gold pulses from panels through controller to battery. Increment weekly output 0–40 kWh and estimated bill 0–4.00 at 0.10 tokens/kWh. Use the configured token. Show the reporting path separately, VRM → signed daily report → Stellar.
   - **4–6 s** Close week. Show invoice 4.00, paid 0.00, claimable 0.00.
   - **6–10 s** Explicit operator payment of 4.00. Green paths show lender shares of 1.00, 1.00 and 2.00 for 25%, 25% and 50% stakes. Label shares **Available to claim**. Never imply automatic collection or guaranteed returns.
3. Extract shared calculation from `EnergyInvoice.tsx`. Match `contract/src/lib.rs::close_week` using bigint base units, `min(wh * rate_per_kwh / 1000n, total_owed - total_invoiced)`. Use recorded `WeekView` values for closed weeks. Sales and household counts never drive billing.

## P0 — Follow the money

Add **Follow the money** inside the disclosure. Render a read-only timeline labelled with the latest completed E2E loan in `deployments/testnet.json`, the test network, test USDC and Victron demo data. Filter the evidence to that loan. Group funding, supplier disbursement, activation, backfilled reports, week close, payment and three claims. Link each recorded hash via its stored explorer URL. Collapse report details.

Show 5.00 principal, 25% fixed return, 6.25 paid, claims of 1.25 / 2.50 / 2.50, zero outstanding. Validate terms against `scripts/e2e.ts`. Keep replay independent of current network, wallet and API availability. Never attach the illustrative 40 kWh to this loan.

## P1 — Connect the loan to its source

- In `pages/LoanPage.tsx`, show VRM site ID, latest reported day, submission time in UTC, hourly chart and report transaction link alongside the invoice breakdown. Distinguish daily readings from weekly totals. Show missing/error states explicitly. Never label historical reports live.
- In `components.tsx`, retain supplied photos. Replace the SOLAR fallback with the kiosk illustration. Use satellite links only for supplied valid coordinates, outside the card’s main anchor. Keep simulated villages separate from loan records.
- Add a compact **Illustrative monthly economics** disclosure. 100 households × $4 − $150 operating costs − $100 assumed loan payment = $150 remaining. Label assumptions hypothetical. Exclude from loan calculations.

## Acceptance

- Test zero production, cap, unpaid → paid → claimable, replay reset, reduced motion, missing reports and correct testnet links. No wallet prompt or transaction submission during demo.
- Verify 320, 390, 768 and 1280 px, keyboard operation, no horizontal page overflow, existing filters and funding flow intact.
- Run `npm run test -w @solar/web` and `npm run build -w @solar/web`. Report changed files, results and unverified items.
