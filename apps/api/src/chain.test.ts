import { DAY_SECONDS, WEEK_SECONDS } from "@solar/shared";
import { Account, type rpc, type Transaction } from "@stellar/stellar-sdk";
import { describe, expect, it, vi } from "vitest";

import { StellarService } from "./chain.js";
import { activeLoan, CONFIG, MONDAY, REPORTER, WALLET } from "./testing/fixtures.js";

const NOT_FOUND = new Error("HostError: Error(Contract, #4)");

type View = (args: Record<string, unknown>) => unknown;

/** A contract whose views are plain functions, returning values the way the SDK decodes them. */
function chainWith(views: Record<string, View>, server: object = {}) {
  const chain = new StellarService(CONFIG, server as rpc.Server);
  vi.spyOn(chain, "query").mockImplementation(async (method, args) => {
    const view = views[method];
    if (!view) throw new Error(`Unexpected call to ${method}`);
    return (await view(args ?? {})) as never;
  });
  return { chain };
}

function rawLoan(overrides = {}) {
  const { id: _id, terms, ...loan } = activeLoan();
  const amounts = Object.fromEntries(
    Object.entries({ ...loan, ...overrides }).map(([key, value]) => [
      key,
      typeof value === "string" && /^\d+$/.test(value) ? BigInt(value) : value,
    ]),
  );
  return {
    ...amounts,
    phase: { tag: "Active" },
    terms: { ...terms, principal: BigInt(terms.principal), rate_per_kwh: 1_000_000n },
  };
}

describe("StellarService views", () => {
  it("normalizes a loan to decimal strings and a named phase", async () => {
    const { chain } = chainWith({ get_loan: () => rawLoan() });
    expect(await chain.loan("1")).toEqual(activeLoan());
  });

  it("returns null for missing entries but surfaces every other failure", async () => {
    const missing = () => {
      throw NOT_FOUND;
    };
    const { chain } = chainWith({ get_report: missing, get_week: missing, get_position: missing });
    expect(await chain.report("1", MONDAY)).toBeNull();
    expect(await chain.week("1", MONDAY)).toBeNull();
    expect(await chain.position("1", WALLET)).toBeNull();

    const outage = chainWith({
      get_report: () => {
        throw new Error("RPC down");
      },
    });
    await expect(outage.chain.report("1", MONDAY)).rejects.toThrow("RPC down");
  });

  it("lists only active loans", async () => {
    const { chain } = chainWith({
      loan_count: () => 3n,
      get_loan: ({ id }) => ({ ...rawLoan(), phase: { tag: id === 2n ? "Active" : "Repaid" } }),
    });
    expect((await chain.activeLoans()).map((loan) => loan.id)).toEqual(["2"]);
  });

  it("collects a loan's positions, reports, and invoices", async () => {
    const position = {
      contributed: 5n,
      index: 0n,
      pending_scaled: 0n,
      claimed: 1n,
      refunded: false,
    };
    const { chain } = chainWith(
      {
        get_loan: () => rawLoan({ next_week: MONDAY + WEEK_SECONDS }),
        lenders: () => [WALLET],
        get_position: () => position,
        get_report: ({ day }) => {
          if (day !== BigInt(MONDAY)) throw NOT_FOUND;
          return { readings: Array<number>(24).fill(1), wh_total: 24n, submitted_at: 9n };
        },
        get_week: () => ({ wh_total: 24n, due: 100n, paid: 40n }),
      },
      {
        getLatestLedger: () =>
          Promise.resolve({ sequence: 1, closeTime: String(MONDAY + 8 * DAY_SECONDS) }),
      },
    );
    const snapshot = await chain.loanSnapshot("1");
    expect(snapshot.positions).toMatchObject([
      { lender: WALLET, position: { contributed: "5", claimed: "1" } },
    ]);
    expect(snapshot.reports.map((report) => report.day)).toEqual([MONDAY]);
    expect(snapshot.weeks).toMatchObject([{ week: MONDAY, due: "100", outstanding: "60" }]);
  });
});

describe("StellarService startup", () => {
  const network = (passphrase: string) => ({ getNetwork: () => Promise.resolve({ passphrase }) });

  it("accepts the configured network and token", async () => {
    const { chain } = chainWith(
      { token: () => CONFIG.token.sac },
      network(CONFIG.networkPassphrase),
    );
    await expect(chain.verifyStartup()).resolves.toBeUndefined();
  });

  it("rides out a short RPC outage, but not a long one", async () => {
    const getNetwork = vi
      .fn(() => Promise.resolve({ passphrase: CONFIG.networkPassphrase }))
      .mockRejectedValueOnce(new Error("fetch failed"));
    const { chain } = chainWith({ token: () => CONFIG.token.sac }, { getNetwork });
    await expect(chain.verifyStartup(0)).resolves.toBeUndefined();
    getNetwork.mockRejectedValue(new Error("fetch failed"));
    await expect(chain.verifyStartup(0)).rejects.toThrow("fetch failed");
  });

  it("refuses another network, another token, and a missing contract", async () => {
    const token = () => CONFIG.token.sac;
    const wrongNetwork = chainWith({ token }, network("Some other network"));
    await expect(wrongNetwork.chain.verifyStartup()).rejects.toThrow("passphrase");
    const wrongToken = chainWith(
      { token: () => CONFIG.contractId },
      network(CONFIG.networkPassphrase),
    );
    await expect(wrongToken.chain.verifyStartup()).rejects.toThrow();
    expect(() => new StellarService({ ...CONFIG, contractId: "" })).toThrow("CONTRACT_ID");
  });
});

describe("signedInvocation", () => {
  const server = {
    getAccount: () => Promise.resolve(new Account(REPORTER.publicKey(), "7")),
    getLatestLedger: () => Promise.resolve({ sequence: 1, closeTime: String(MONDAY) }),
    simulateTransaction: () => Promise.resolve({ events: [] }),
    prepareTransaction: (transaction: Transaction) => Promise.resolve(transaction),
  };

  it("signs a transaction that expires five minutes after the latest ledger", async () => {
    const { chain } = chainWith({}, server);
    const { transaction, hash, timeBounds } = await chain.signedInvocation(REPORTER, "close_week");
    expect(timeBounds).toBe(MONDAY + 300);
    expect(transaction.timeBounds?.maxTime).toBe(String(timeBounds));
    expect(transaction.signatures).toHaveLength(1);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("reports why a simulation failed", async () => {
    const failing = {
      ...server,
      simulateTransaction: () => Promise.resolve({ error: "Error(Contract, #9)", events: [] }),
    };
    await expect(
      chainWith({}, failing).chain.signedInvocation(REPORTER, "close_week"),
    ).rejects.toThrow("close_week simulation failed: Error(Contract, #9)");
  });
});
