// @vitest-environment node

import { CONTRACT_ERRORS, resolveNetworkConfig } from "@solar/shared";
import { Account, Keypair, nativeToScVal, rpc, type Transaction } from "@stellar/stellar-sdk";
import { describe, expect, it, vi } from "vitest";

import { friendlyError, SolarClient, validateAddress, type Wallet } from "./stellar.js";

const config = resolveNetworkConfig("testnet", {
  contractId: "CBSJZEIO5C7KC2SF3MKSNXXJSW5G3VTNBX4ATMKUI3B2MR4JKM4R26YF",
});
const wallet: Wallet = {
  address: Keypair.random().publicKey(),
  getNetwork: () => Promise.resolve({ networkPassphrase: config.networkPassphrase }),
  signTransaction: vi.fn((xdr: string) => Promise.resolve(xdr)),
};

function setup(token = config.token.sac) {
  const server = {
    getNetwork: vi.fn(() => Promise.resolve({ passphrase: config.networkPassphrase })),
    queryContract: vi.fn(() => Promise.resolve({ result: token })),
    getAccount: vi.fn(() => Promise.resolve(new Account(wallet.address, "1"))),
    getAccountEntry: vi.fn(() => Promise.resolve({})),
    getAssetBalance: vi.fn((): Promise<object> => Promise.resolve({})),
    getLatestLedger: vi.fn(() => Promise.resolve({ closeTime: "1767225600" })),
    prepareTransaction: vi.fn((transaction: Transaction) => Promise.resolve(transaction)),
    sendTransaction: vi.fn(() => Promise.resolve({ status: "PENDING", hash: "abc123" })),
    pollTransaction: vi.fn(() =>
      Promise.resolve({
        status: rpc.Api.GetTransactionStatus.SUCCESS,
        returnValue: nativeToScVal(7n),
      }),
    ),
  };
  return { server, client: new SolarClient(config, server as unknown as rpc.Server) };
}

describe("SolarClient transactions", () => {
  it("checks the deployment once and returns the decoded result", async () => {
    const { client, server } = setup();
    expect(await client.submit(wallet, "create_loan", [])).toEqual({ hash: "abc123", result: 7n });
    await client.submit(wallet, "create_loan", []);
    expect(server.queryContract).toHaveBeenCalledOnce();
    expect(server.prepareTransaction).toHaveBeenCalledTimes(2);
  });

  it("refuses to build when the wallet is on the wrong network", async () => {
    const { client, server } = setup();
    const wrong = { ...wallet, getNetwork: () => Promise.resolve({ networkPassphrase: "wrong" }) };
    await expect(client.submit(wrong, "claim", [])).rejects.toThrow("Switch your wallet");
    expect(server.getAccount).not.toHaveBeenCalled();
  });

  it("refuses to build when the deployed token differs", async () => {
    const { client, server } = setup("CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAFCT4");
    await expect(client.submit(wallet, "claim", [])).rejects.toThrow("Deployed contract token");
    expect(server.getAccount).not.toHaveBeenCalled();
  });

  it("checks the deployment again after a failed check", async () => {
    const { client, server } = setup();
    server.getNetwork.mockRejectedValueOnce(new Error("RPC down"));
    await expect(client.submit(wallet, "claim", [])).rejects.toThrow("RPC down");
    await expect(client.submit(wallet, "claim", [])).resolves.toMatchObject({ hash: "abc123" });
  });

  it.each([
    ["ERROR", "Transaction rejected"],
    ["TRY_AGAIN_LATER", "network is busy"],
  ])("explains a %s answer", async (status, message) => {
    const { client, server } = setup();
    server.sendTransaction.mockResolvedValue({ status, hash: "abc123" });
    await expect(client.submit(wallet, "claim", [])).rejects.toThrow(message);
  });

  it("does not report success until the network confirms it", async () => {
    const { client, server } = setup();
    server.pollTransaction.mockResolvedValue({
      status: rpc.Api.GetTransactionStatus.FAILED,
      returnValue: nativeToScVal(null),
    });
    await expect(client.addTrustline(wallet)).rejects.toThrow("abc123 did not succeed");
  });

  it("reads balances and requires an authorized trustline", async () => {
    const { client, server } = setup();
    expect(await client.tokenBalance(wallet.address)).toBe("0");
    await expect(client.requireTrustline(wallet.address)).rejects.toThrow("needs a USDC trustline");
    server.getAssetBalance.mockResolvedValue({ balanceEntry: { amount: "5", authorized: true } });
    expect(await client.tokenBalance(wallet.address)).toBe("5");
    await expect(client.requireTrustline(wallet.address)).resolves.toBeUndefined();
  });
});

describe("friendlyError", () => {
  it.each(Object.entries(CONTRACT_ERRORS))("explains %s", (_name, code) => {
    const message = friendlyError(new Error(`HostError: Error(Contract, #${code})`));
    expect(message).not.toContain("Error(");
  });

  it("passes other messages through, including from plain objects", () => {
    expect(friendlyError(new Error("Rejected by user"))).toBe("Rejected by user");
    expect(friendlyError({ code: -4, message: "Wallet is locked" })).toBe("Wallet is locked");
    expect(friendlyError("plain text")).toBe("plain text");
  });
});

it("validates Stellar accounts by checksum", () => {
  expect(validateAddress(wallet.address)).toBe(true);
  expect(validateAddress(`G${"A".repeat(55)}`)).toBe(false);
});
