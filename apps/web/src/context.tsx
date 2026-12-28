import { StellarWalletsKit } from "@creit.tech/stellar-wallets-kit/sdk";
import { defaultModules } from "@creit.tech/stellar-wallets-kit/modules/utils";
import { KitEventType } from "@creit.tech/stellar-wallets-kit/types";
import type { PublicConfig } from "@solar/shared";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { request } from "./api.js";
import { SolarClient } from "./stellar.js";

interface AppContextValue {
  config: PublicConfig | null;
  client: SolarClient | null;
  address: string;
  error: string;
  connect: () => Promise<void>;
  disconnect: () => void;
  adminToken: string;
  adminSignIn: () => Promise<void>;
  adminSignOut: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);
let initialized = false;

export function AppProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [address, setAddress] = useState("");
  const [adminToken, setAdminToken] = useState("");
  const [error, setError] = useState("");
  const expiryTimer = useRef<number | null>(null);
  const client = useMemo(() => (config ? new SolarClient(config) : null), [config]);

  const adminSignOut = useCallback(() => {
    setAdminToken("");
    if (expiryTimer.current) window.clearTimeout(expiryTimer.current);
  }, []);

  const disconnect = useCallback(() => {
    setAddress("");
    adminSignOut();
  }, [adminSignOut]);

  useEffect(() => {
    if (!initialized) {
      StellarWalletsKit.init({ modules: defaultModules() });
      initialized = true;
    }
    void request<PublicConfig>("/config")
      .then(setConfig)
      .catch((reason) => setError(reason.message));
    return StellarWalletsKit.on(KitEventType.STATE_UPDATED, (event) => {
      const next = event.payload.address ?? "";
      setAddress((current) => {
        if (current && current !== next) adminSignOut();
        return next;
      });
    });
  }, [adminSignOut]);

  const connect = useCallback(async () => {
    if (!config) throw new Error("Deployment configuration is still loading");
    try {
      const { address: connected } = await StellarWalletsKit.authModal({});
      const network = await StellarWalletsKit.getNetwork();
      if (network.networkPassphrase !== config.networkPassphrase) {
        throw new Error(`Switch your wallet to Stellar ${config.network}`);
      }
      setAddress(connected);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }, [config]);

  const adminSignIn = useCallback(async () => {
    if (!config || !address) throw new Error("Connect an admin wallet first");
    const challenge = await request<{ id: string; message: string }>("/auth/challenge", {
      method: "POST",
      body: JSON.stringify({ wallet: address }),
    });
    const { signedMessage, signerAddress } = await StellarWalletsKit.signMessage(
      challenge.message,
      {
        networkPassphrase: config.networkPassphrase,
        address,
      },
    );
    if (signerAddress && signerAddress !== address) throw new Error("Wallet changed while signing");
    const { token } = await request<{ token: string }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ id: challenge.id, wallet: address, signature: signedMessage }),
    });
    setAdminToken(token);
    if (expiryTimer.current) window.clearTimeout(expiryTimer.current);
    const segment = token.split(".")[1] ?? "";
    const base64 = segment
      .replace(/-/g, "+")
      .replace(/_/g, "/")
      .padEnd(Math.ceil(segment.length / 4) * 4, "=");
    const payload = JSON.parse(atob(base64)) as { exp?: number };
    if (payload.exp) {
      expiryTimer.current = window.setTimeout(
        adminSignOut,
        Math.max(0, payload.exp * 1000 - Date.now()),
      );
    }
  }, [address, adminSignOut, config]);

  const value = useMemo(
    () => ({
      config,
      client,
      address,
      error,
      connect,
      disconnect,
      adminToken,
      adminSignIn,
      adminSignOut,
    }),
    [config, client, address, error, connect, disconnect, adminToken, adminSignIn, adminSignOut],
  );
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const value = useContext(AppContext);
  if (!value) throw new Error("useApp must be used inside AppProvider");
  return value;
}

export async function signTransaction(
  xdr: string,
  options: { networkPassphrase: string; address: string },
): Promise<string> {
  const { signedTxXdr } = await StellarWalletsKit.signTransaction(xdr, options);
  return signedTxXdr;
}

export const walletKit = StellarWalletsKit;

export function walletSession(address: string) {
  return {
    address,
    getNetwork: () => StellarWalletsKit.getNetwork(),
  };
}
