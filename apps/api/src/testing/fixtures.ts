import { type Loan, resolveNetworkConfig, WEEK_SECONDS } from "@solar/shared";
import { Keypair, rpc } from "@stellar/stellar-sdk";

import events from "../fixtures/testnet-events.json" with { type: "json" };

export const CONTRACT_ID = events.contractId;
export const WALLET = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
export const REPORTER = Keypair.random();

export const CONFIG = resolveNetworkConfig("testnet", {
  contractId: CONTRACT_ID,
  reporterAddress: REPORTER.publicKey(),
});

/** Monday 2026-01-05, 00:00 UTC. */
export const MONDAY = 1_767_571_200;

/** An active loan of 5 tokens at 25% whose first billable day is a Monday. */
export function activeLoan(overrides: Partial<Loan> = {}): Loan {
  return {
    id: "1",
    terms: {
      principal: "50000000",
      return_bps: 2500,
      rate_per_kwh: "1000000",
      funding_deadline: MONDAY - 2 * WEEK_SECONDS,
      supplier: WALLET,
      operator: WALLET,
      reporter: REPORTER.publicKey(),
    },
    manager: WALLET,
    phase: "Active",
    raised: "50000000",
    total_owed: "62500000",
    funded_at: MONDAY - 3 * WEEK_SECONDS,
    first_day: MONDAY,
    next_week: MONDAY,
    total_invoiced: "0",
    total_paid: "0",
    total_claimed: "0",
    reward_index: "0",
    reward_remainder: "0",
    ...overrides,
  };
}

/** Every event of testnet loans 1 (still funding) and 10 (repaid), as RPC returned them. */
export function testnetEvents(): rpc.Api.EventResponse[] {
  return rpc.parseRawEvents({
    events: events.events,
    cursor: "",
    latestLedger: 0,
    oldestLedger: 0,
    latestLedgerCloseTime: "",
    oldestLedgerCloseTime: "",
  } as unknown as rpc.Api.RawGetEventsResponse).events;
}
