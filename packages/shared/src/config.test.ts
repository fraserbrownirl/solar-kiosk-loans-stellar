import { Networks } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";

import {
  configFromEnv,
  deriveSac,
  MAINNET_USDT0,
  resolveNetworkConfig,
  TESTNET_USDC,
} from "./config.js";

describe("network token configuration", () => {
  it("derives the documented mainnet USDT0 SAC", () => {
    expect(deriveSac(MAINNET_USDT0.code, MAINNET_USDT0.issuer, Networks.PUBLIC)).toBe(
      MAINNET_USDT0.sac,
    );
  });

  it("derives and returns the testnet USDC SAC", () => {
    const config = resolveNetworkConfig("testnet");
    expect(config.token.code).toBe(TESTNET_USDC.code);
    expect(config.token.sac).toMatch(/^C[A-Z2-7]{55}$/);
  });

  it("rejects a token issuer override", () => {
    expect(() => resolveNetworkConfig("testnet", { tokenIssuer: MAINNET_USDT0.issuer })).toThrow(
      "testnet requires USDC",
    );
  });

  it("rejects a mismatched SAC before deployment", () => {
    expect(() => resolveNetworkConfig("testnet", { tokenSac: MAINNET_USDT0.sac })).toThrow(
      "does not match",
    );
  });

  it("rejects unknown networks and cross-network passphrases", () => {
    expect(() => configFromEnv({ STELLAR_NETWORK: "futurenet" })).toThrow("testnet or mainnet");
    expect(() => resolveNetworkConfig("testnet", { networkPassphrase: Networks.PUBLIC })).toThrow(
      "passphrase",
    );
  });
});
