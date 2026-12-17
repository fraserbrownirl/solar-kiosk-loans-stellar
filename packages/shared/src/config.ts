import { Asset, Networks } from "@stellar/stellar-sdk";

import type { NetworkName, PublicConfig } from "./types.js";

export const TESTNET_USDC = {
  code: "USDC",
  issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
} as const;

export const MAINNET_USDT0 = {
  code: "USDT0",
  issuer: "GATISXX6BZ6NC7IKQBY37CJD4SOZL3CYZJWXEDG6JVIY4WBS6KXJHN6Q",
  sac: "CBSJZEIO5C7KC2SF3MKSNXXJSW5G3VTNBX4ATMKUI3B2MR4JKM4R26YF",
} as const;

interface NetworkDefaults {
  networkPassphrase: string;
  rpcUrl: string;
  horizonUrl: string;
  explorerUrl: string;
  token: { code: string; issuer: string };
}

const DEFAULTS: Record<NetworkName, NetworkDefaults> = {
  testnet: {
    networkPassphrase: Networks.TESTNET,
    rpcUrl: "https://soroban-testnet.stellar.org",
    horizonUrl: "https://horizon-testnet.stellar.org",
    explorerUrl: "https://stellar.expert/explorer/testnet",
    token: TESTNET_USDC,
  },
  mainnet: {
    networkPassphrase: Networks.PUBLIC,
    rpcUrl: "https://mainnet.sorobanrpc.com",
    horizonUrl: "https://horizon.stellar.org",
    explorerUrl: "https://stellar.expert/explorer/public",
    token: MAINNET_USDT0,
  },
};

export interface ConfigOverrides {
  networkPassphrase?: string;
  rpcUrl?: string;
  horizonUrl?: string;
  contractId?: string;
  reporterAddress?: string;
  tokenCode?: string;
  tokenIssuer?: string;
  tokenSac?: string;
}

export function deriveSac(
  code: string,
  issuer: string,
  networkPassphrase: string,
): string {
  return new Asset(code, issuer).contractId(networkPassphrase);
}

export function resolveNetworkConfig(
  network: NetworkName,
  overrides: ConfigOverrides = {},
): PublicConfig {
  const defaults = DEFAULTS[network];
  const networkPassphrase =
    overrides.networkPassphrase ?? defaults.networkPassphrase;
  if (networkPassphrase !== defaults.networkPassphrase) {
    throw new Error(`${network} requires its configured Stellar network passphrase`);
  }
  const tokenCode = overrides.tokenCode ?? defaults.token.code;
  const tokenIssuer = overrides.tokenIssuer ?? defaults.token.issuer;
  if (tokenCode !== defaults.token.code || tokenIssuer !== defaults.token.issuer) {
    throw new Error(
      `${network} requires ${defaults.token.code} issued by ${defaults.token.issuer}`,
    );
  }
  const derivedSac = deriveSac(tokenCode, tokenIssuer, networkPassphrase);
  const tokenSac = overrides.tokenSac || derivedSac;
  if (tokenSac !== derivedSac) {
    throw new Error(
      `Configured SAC ${tokenSac} does not match ${tokenCode}:${tokenIssuer} on ${network}; expected ${derivedSac}`,
    );
  }
  if (network === "mainnet" && tokenSac !== MAINNET_USDT0.sac) {
    throw new Error(`Mainnet USDT0 SAC must be ${MAINNET_USDT0.sac}`);
  }
  return {
    network,
    networkPassphrase,
    rpcUrl: overrides.rpcUrl ?? defaults.rpcUrl,
    horizonUrl: overrides.horizonUrl ?? defaults.horizonUrl,
    contractId: overrides.contractId ?? "",
    reporterAddress: overrides.reporterAddress ?? "",
    token: { code: tokenCode, issuer: tokenIssuer, sac: tokenSac },
    explorerUrl: defaults.explorerUrl,
  };
}

export function assertDeployedTokenMatches(config: PublicConfig, deployedSac: string): void {
  const derivedSac = deriveSac(
    config.token.code,
    config.token.issuer,
    config.networkPassphrase,
  );
  if (config.token.sac !== derivedSac) {
    throw new Error(`Configured token SAC ${config.token.sac} does not match derived SAC ${derivedSac}`);
  }
  if (deployedSac !== derivedSac) {
    throw new Error(`Deployed contract token ${deployedSac} does not match derived SAC ${derivedSac}`);
  }
}

export function configFromEnv(
  env: Record<string, string | undefined>,
): PublicConfig {
  const rawNetwork = env.STELLAR_NETWORK ?? "testnet";
  if (rawNetwork !== "testnet" && rawNetwork !== "mainnet") {
    throw new Error("STELLAR_NETWORK must be testnet or mainnet");
  }
  const network = rawNetwork;
  return resolveNetworkConfig(network, {
    ...(env.STELLAR_NETWORK_PASSPHRASE
      ? { networkPassphrase: env.STELLAR_NETWORK_PASSPHRASE }
      : {}),
    ...(env.STELLAR_RPC_URL ? { rpcUrl: env.STELLAR_RPC_URL } : {}),
    ...(env.HORIZON_URL ? { horizonUrl: env.HORIZON_URL } : {}),
    ...(env.CONTRACT_ID ? { contractId: env.CONTRACT_ID } : {}),
    ...(env.REPORTER_ADDRESS ? { reporterAddress: env.REPORTER_ADDRESS } : {}),
    ...(env.TOKEN_CODE ? { tokenCode: env.TOKEN_CODE } : {}),
    ...(env.TOKEN_ISSUER ? { tokenIssuer: env.TOKEN_ISSUER } : {}),
    ...(env.TOKEN_SAC ? { tokenSac: env.TOKEN_SAC } : {}),
  });
}
