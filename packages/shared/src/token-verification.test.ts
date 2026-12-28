import { describe, expect, it } from "vitest";

import { assertDeployedTokenMatches, resolveNetworkConfig } from "./config.js";

describe("three-way token verification", () => {
  it("accepts matching derived, configured, and deployed token addresses", () => {
    const config = resolveNetworkConfig("testnet");
    expect(() => assertDeployedTokenMatches(config, config.token.sac)).not.toThrow();
  });

  it("rejects a deployed token that differs from configuration", () => {
    const config = resolveNetworkConfig("testnet");
    expect(() =>
      assertDeployedTokenMatches(
        config,
        "CBSJZEIO5C7KC2SF3MKSNXXJSW5G3VTNBX4ATMKUI3B2MR4JKM4R26YF",
      ),
    ).toThrow("Deployed contract token");
  });

  it("rejects a configured token changed after resolution", () => {
    const config = resolveNetworkConfig("testnet");
    config.token.sac = "CBSJZEIO5C7KC2SF3MKSNXXJSW5G3VTNBX4ATMKUI3B2MR4JKM4R26YF";
    expect(() => assertDeployedTokenMatches(config, config.token.sac)).toThrow(
      "Configured token SAC",
    );
  });
});
