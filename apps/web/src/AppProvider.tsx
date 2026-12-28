import { defaultModules } from "@creit.tech/stellar-wallets-kit/modules/utils";
import { StellarWalletsKit } from "@creit.tech/stellar-wallets-kit/sdk";
import { KitEventType } from "@creit.tech/stellar-wallets-kit/types";
import type { PublicConfig } from "@solar/shared";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { api } from "./api.js";
import { AppContext, type AppContextValue } from "./context.js";
import { friendlyError, SolarClient, type Wallet } from "./stellar.js";

function walletFor(address: string): Wallet {
  return {
    address,
    getNetwork: () => StellarWalletsKit.getNetwork(),
    signTransaction: async (xdr, options) =>
      (await StellarWalletsKit.signTransaction(xdr, options)).signedTxXdr,
  };
}

function tokenExpiry(token: string): number {
  const payload = (token.split(".")[1] ?? "").replace(/-/g, "+").replace(/_/g, "/");
  return (JSON.parse(atob(payload)) as { exp: number }).exp * 1000;
}

let walletsReady = false;
function initializeWallets(): void {
  if (walletsReady) return;
  StellarWalletsKit.init({ modules: defaultModules() });
  walletsReady = true;
}

/** Holds the deployment configuration, the connected wallet, and the admin session. */
export function AppProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [address, setAddress] = useState("");
  const [adminToken, setAdminToken] = useState("");
  const [error, setError] = useState("");
  const expiryTimer = useRef<number | undefined>(undefined);
  const client = useMemo(() => (config ? new SolarClient(config) : null), [config]);

  const adminSignOut = useCallback(() => {
    setAdminToken("");
    window.clearTimeout(expiryTimer.current);
  }, []);

  const disconnect = useCallback(() => {
    setAddress("");
    adminSignOut();
  }, [adminSignOut]);

  useEffect(() => {
    initializeWallets();
    api.config().then(setConfig, (reason: unknown) => setError(friendlyError(reason)));
    return StellarWalletsKit.on(KitEventType.STATE_UPDATED, (event) => {
      const next = event.payload.address ?? "";
      setAddress((current) => {
        if (current && current !== next) adminSignOut();
        return next;
      });
    });
  }, [adminSignOut]);

  const connect = useCallback(async () => {
    try {
      if (!config) throw new Error("Deployment configuration is still loading");
      const { address: connected } = await StellarWalletsKit.authModal({});
      const network = await StellarWalletsKit.getNetwork();
      if (network.networkPassphrase !== config.networkPassphrase) {
        throw new Error(`Switch your wallet to Stellar ${config.network}`);
      }
      setAddress(connected);
      setError("");
    } catch (reason) {
      setError(friendlyError(reason));
    }
  }, [config]);

  const adminSignIn = useCallback(async () => {
    if (!config || !address) throw new Error("Connect an admin wallet first");
    const { id, message } = await api.challenge(address);
    const { signedMessage, signerAddress } = await StellarWalletsKit.signMessage(message, {
      networkPassphrase: config.networkPassphrase,
      address,
    });
    if (signerAddress && signerAddress !== address) throw new Error("Wallet changed while signing");
    const { token } = await api.login({ id, wallet: address, signature: signedMessage });
    setAdminToken(token);
    window.clearTimeout(expiryTimer.current);
    const remaining = Math.max(0, tokenExpiry(token) - Date.now());
    expiryTimer.current = window.setTimeout(adminSignOut, remaining);
  }, [address, adminSignOut, config]);

  const value = useMemo<AppContextValue>(() => {
    const requireWallet = () => {
      if (!client || !address) throw new Error("Connect a wallet first");
      return { client, wallet: walletFor(address) };
    };
    return {
      config,
      client,
      address,
      error,
      connect,
      disconnect,
      submit: async (method, args) => {
        const connected = requireWallet();
        return connected.client.submit(connected.wallet, method, args);
      },
      addTrustline: async () => {
        const connected = requireWallet();
        return connected.client.addTrustline(connected.wallet);
      },
      adminToken,
      adminSignIn,
      adminSignOut,
    };
  }, [config, client, address, error, connect, disconnect, adminToken, adminSignIn, adminSignOut]);
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
