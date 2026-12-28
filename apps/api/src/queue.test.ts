import { Account, rpc, scValToNative, type Transaction } from "@stellar/stellar-sdk";
import { describe, expect, it, vi } from "vitest";

import { StellarService } from "./chain.js";
import type { Database } from "./db.js";
import { jobInvocation, type ReporterJob, ReporterQueue } from "./queue.js";
import { reporterFailures } from "./repository.js";
import { describeWithDatabase } from "./testing/database.js";
import { CONFIG, MONDAY, REPORTER, WALLET } from "./testing/fixtures.js";

const { SUCCESS, FAILED, NOT_FOUND } = rpc.Api.GetTransactionStatus;
const readings = Array.from({ length: 24 }, (_, hour) => hour * 10);
const report: ReporterJob = { kind: "report", day: MONDAY, readings };
const closeWeek: ReporterJob = { kind: "close_week", week: MONDAY };

/** A healthy network on which every transaction succeeds; tests override single answers. */
function setup(db: Database) {
  const clock = { now: MONDAY };
  const server = {
    getAccount: vi.fn(() => Promise.resolve(new Account(REPORTER.publicKey(), "1"))),
    getLatestLedger: vi.fn(() => Promise.resolve({ sequence: 1, closeTime: String(clock.now) })),
    simulateTransaction: vi.fn((): Promise<object> => Promise.resolve({ events: [] })),
    prepareTransaction: vi.fn((transaction: Transaction) => Promise.resolve(transaction)),
    getTransaction: vi.fn(() => Promise.resolve({ status: NOT_FOUND })),
    sendTransaction: vi.fn((_transaction: Transaction) => Promise.resolve({ status: "PENDING" })),
    pollTransaction: vi.fn(() => Promise.resolve({ status: SUCCESS })),
  };
  const chain = new StellarService(CONFIG, server as unknown as rpc.Server);
  const onChain = {
    report: vi.spyOn(chain, "report").mockResolvedValue(null),
    week: vi.spyOn(chain, "week").mockResolvedValue(null),
    balance: vi.spyOn(chain, "nativeBalance").mockResolvedValue("100000000"),
  };
  const sentMethods = () =>
    server.sendTransaction.mock.calls.map(([transaction]) => {
      const [operation] = transaction.operations;
      if (
        operation?.type !== "invokeHostFunction" ||
        operation.func.type !== "hostFunctionTypeInvokeContract"
      ) {
        throw new Error("Expected a contract call");
      }
      return operation.func.invokeContract.functionName.toString();
    });
  return { queue: new ReporterQueue(db, chain, REPORTER), server, onChain, clock, sentMethods };
}

async function items(db: Database) {
  type Row = { status: string; signed_xdr: string | null; tx_hash: string | null };
  return (await db.query<Row>("SELECT * FROM reporter_queue ORDER BY id")).rows;
}

describe("jobInvocation", () => {
  it.each<[ReporterJob, string, unknown[]]>([
    [report, "submit_report", [7n, BigInt(MONDAY), readings]],
    [closeWeek, "close_week", [7n, BigInt(MONDAY)]],
    [
      { kind: "bump", lenders: [WALLET], weeks: [MONDAY], days: [] },
      "bump",
      [7n, [WALLET], [BigInt(MONDAY)], []],
    ],
  ])("encodes %o for the contract", (job, method, args) => {
    const invocation = jobInvocation("7", job);
    expect(invocation.method).toBe(method);
    expect(invocation.args.map((value) => scValToNative(value) as unknown)).toEqual(args);
  });
});

describeWithDatabase("ReporterQueue", (db) => {
  it("sends jobs in the order they were queued", async () => {
    const { queue, sentMethods } = setup(db());
    await queue.enqueue("1", report);
    await queue.enqueue("1", closeWeek);
    await queue.processAll();
    expect(sentMethods()).toEqual(["submit_report", "close_week"]);
    expect((await items(db())).map((item) => item.status)).toEqual(["succeeded", "succeeded"]);
    expect(await reporterFailures(db())).toEqual([]);
  });

  it("queues an identical waiting job once, and again after it is done", async () => {
    const { queue } = setup(db());
    await queue.enqueue("1", report);
    await queue.enqueue("1", report);
    expect(await items(db())).toHaveLength(1);
    await queue.processAll();
    await queue.enqueue("1", report);
    expect(await items(db())).toHaveLength(2);
  });

  it("skips work that is already on-chain", async () => {
    const { queue, server, onChain } = setup(db());
    onChain.week.mockResolvedValue({} as never);
    onChain.report.mockResolvedValue({ readings } as never);
    await queue.enqueue("1", report);
    await queue.enqueue("1", closeWeek);
    await queue.processAll();
    expect(server.sendTransaction).not.toHaveBeenCalled();
    expect((await items(db())).every((item) => item.status === "succeeded")).toBe(true);
  });

  it("sends a correction when the on-chain readings differ", async () => {
    const { queue, onChain, sentMethods } = setup(db());
    onChain.report.mockResolvedValue({ readings: readings.map(() => 1) } as never);
    await queue.enqueue("1", report);
    await queue.processAll();
    expect(sentMethods()).toEqual(["submit_report"]);
  });

  it("holds the queue while the reporter is short of XLM", async () => {
    const { queue, server, onChain } = setup(db());
    onChain.balance.mockResolvedValue("1");
    await queue.enqueue("1", report);
    expect(await queue.processNext()).toBe("retry-later");
    expect(server.sendTransaction).not.toHaveBeenCalled();
    const [failure] = await reporterFailures(db());
    expect(failure!.last_error).toContain("Reporter XLM balance 1 stroops");
  });

  it("looks up a stored envelope after a crash instead of sending twice", async () => {
    const { queue, server } = setup(db());
    server.pollTransaction.mockRejectedValueOnce(new Error("connection reset"));
    await queue.enqueue("1", report);
    expect(await queue.processNext()).toBe("retry-later");
    server.getTransaction.mockResolvedValue({ status: SUCCESS });
    expect(await queue.processNext()).toBe("processed");
    expect(server.sendTransaction).toHaveBeenCalledTimes(1);
    expect(server.prepareTransaction).toHaveBeenCalledTimes(1);
  });

  it("re-sends the same envelope until it expires, then builds a new one", async () => {
    const { queue, server, clock } = setup(db());
    server.pollTransaction.mockResolvedValue({ status: NOT_FOUND });
    await queue.enqueue("1", report);
    await queue.processNext();
    const [first] = await items(db());
    await queue.processNext();
    expect((await items(db()))[0]!.tx_hash).toBe(first!.tx_hash);
    clock.now += 301;
    await queue.processNext();
    expect((await items(db()))[0]).toMatchObject({ status: "pending", signed_xdr: null });
    server.pollTransaction.mockResolvedValue({ status: SUCCESS });
    await queue.processNext();
    const [last] = await items(db());
    expect(last!.status).toBe("succeeded");
    expect(last!.tx_hash).not.toBe(first!.tx_hash);
  });

  it.each(["ERROR", "TRY_AGAIN_LATER"])("retries when RPC answers %s", async (status) => {
    const { queue, server } = setup(db());
    server.sendTransaction.mockResolvedValueOnce({ status });
    await queue.enqueue("1", report);
    expect(await queue.processNext()).toBe("retry-later");
    expect(await queue.processNext()).toBe("processed");
    expect((await items(db()))[0]!.status).toBe("succeeded");
  });

  it("records an on-chain failure and moves on", async () => {
    const { queue, server } = setup(db());
    server.pollTransaction.mockResolvedValueOnce({ status: FAILED });
    await queue.enqueue("1", report);
    await queue.enqueue("2", report);
    await queue.processAll();
    expect((await items(db())).map((item) => item.status)).toEqual(["failed", "succeeded"]);
    expect(await reporterFailures(db())).toMatchObject([{ loan_id: "1", kind: "report" }]);
  });

  it("fails at once when the contract rejects the call", async () => {
    const { queue, server } = setup(db());
    server.simulateTransaction.mockResolvedValueOnce({
      error: "HostError: Error(Contract, #9)",
      events: [],
    });
    await queue.enqueue("1", report);
    expect(await queue.processNext()).toBe("processed");
    expect((await items(db()))[0]).toMatchObject({ status: "failed", signed_xdr: null });
  });

  it("gives up after ten outages so later jobs are not blocked forever", async () => {
    const { queue, server } = setup(db());
    server.getAccount.mockRejectedValue(new Error("RPC down"));
    await queue.enqueue("1", report);
    for (let attempt = 0; attempt < 9; attempt += 1) {
      expect(await queue.processNext()).toBe("retry-later");
    }
    expect(await queue.processNext()).toBe("processed");
    expect((await items(db()))[0]).toMatchObject({ status: "failed", last_error: "RPC down" });
  });

  it("lets only one worker send at a time", async () => {
    const { queue, server } = setup(db());
    let finish = () => {};
    server.pollTransaction.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ status: SUCCESS });
        }),
    );
    await queue.enqueue("1", report);
    const first = queue.processNext();
    await vi.waitFor(() => expect(server.pollTransaction).toHaveBeenCalled());
    expect(await queue.processNext()).toBe("retry-later");
    finish();
    expect(await first).toBe("processed");
    expect(await queue.processNext()).toBe("empty");
  });
});
