// @vitest-environment node

import { Account, Keypair, nativeToScVal, rpc, scValToNative } from "@stellar/stellar-sdk";
import { resolveNetworkConfig } from "@solar/shared";
import { describe, expect, it, vi } from "vitest";

import { friendlyError, loanTermsScVal, SolarClient } from "./stellar.js";

const wallet = Keypair.random();
const config = resolveNetworkConfig("testnet", {
  contractId: "CBSJZEIO5C7KC2SF3MKSNXXJSW5G3VTNBX4ATMKUI3B2MR4JKM4R26YF",
});
const session = {
  address: wallet.publicKey(),
  getNetwork: async () => ({ network: "TESTNET", networkPassphrase: config.networkPassphrase }),
};

function rpcMock(token = config.token.sac) {
  return {
    getNetwork: vi.fn(async () => ({ passphrase: config.networkPassphrase })),
    queryContract: vi.fn(async () => ({ result: token })),
    getAccount: vi.fn(async () => new Account(wallet.publicKey(), "1")),
    getLatestLedger: vi.fn(async () => ({ closeTime: "1767225600" })),
    prepareTransaction: vi.fn(async (transaction) => transaction),
    sendTransaction: vi.fn(async () => ({ status: "PENDING", hash: "abc123" })),
    pollTransaction: vi.fn(async () => ({
      status: rpc.Api.GetTransactionStatus.SUCCESS,
      returnValue: nativeToScVal(7n),
    })),
  };
}

describe("wallet transaction safeguards", () => {
  it("verifies the deployed token and returns decoded contract results", async () => {
    const server = rpcMock();
    const client = new SolarClient(config, server as never);
    const result = await client.submit(session, async (xdr) => xdr, "create_loan", []);
    expect(result).toEqual({ hash: "abc123", result: 7n });
    expect(server.prepareTransaction).toHaveBeenCalledOnce();
  });

  it("refuses to build when the wallet is on the wrong network", async () => {
    const server = rpcMock();
    const client = new SolarClient(config, server as never);
    await expect(
      client.submit(
        {
          ...session,
          getNetwork: async () => ({ network: "PUBLIC", networkPassphrase: "wrong" }),
        },
        async (xdr) => xdr,
        "claim",
        [],
      ),
    ).rejects.toThrow("Switch your wallet");
    expect(server.getAccount).not.toHaveBeenCalled();
  });

  it("refuses to build when the deployed token differs", async () => {
    const server = rpcMock("CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAFCT4");
    const client = new SolarClient(config, server as never);
    await expect(client.submit(session, async (xdr) => xdr, "claim", [])).rejects.toThrow(
      "Deployed contract token",
    );
    expect(server.getAccount).not.toHaveBeenCalled();
  });
});

describe("contract argument encoding and errors", () => {
  it("encodes terms with bigint base units and account addresses", () => {
    const value = scValToNative(
      loanTermsScVal({
        principal: "50000000",
        return_bps: 2500,
        rate_per_kwh: "100000",
        funding_deadline: 1767225600,
        supplier: wallet.publicKey(),
        operator: wallet.publicKey(),
        reporter: wallet.publicKey(),
      }),
    ) as Record<string, unknown>;
    expect(value.principal).toBe(50000000n);
    expect(value.return_bps).toBe(2500);
    expect(Object.keys(value)).toEqual([
      "funding_deadline",
      "operator",
      "principal",
      "rate_per_kwh",
      "reporter",
      "return_bps",
      "supplier",
    ]);
  });

  it("turns contract errors into plain messages", () => {
    expect(friendlyError(new Error("Error(Contract, #16)"))).toBe(
      "Payment exceeds the outstanding balance",
    );
  });
});
