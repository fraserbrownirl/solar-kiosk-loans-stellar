import type { PublicConfig } from "@solar/shared";
import type { xdr } from "@stellar/stellar-sdk";
import { createContext, useContext } from "react";

import type { ConfirmedCall, SolarClient } from "./stellar.js";

export interface AppContextValue {
  /** Null until the API has said which network, contract, and token it serves. */
  config: PublicConfig | null;
  client: SolarClient | null;
  /** The connected wallet, or "". */
  address: string;
  error: string;
  connect: () => Promise<void>;
  disconnect: () => void;
  /** Calls the contract as the connected wallet. */
  submit: (method: string, args: xdr.ScVal[]) => Promise<ConfirmedCall>;
  addTrustline: () => Promise<ConfirmedCall>;
  /** Kept in memory only, and dropped when it expires or the wallet changes. */
  adminToken: string;
  adminSignIn: () => Promise<void>;
  adminSignOut: () => void;
}

export const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const value = useContext(AppContext);
  if (!value) throw new Error("useApp must be used inside AppProvider");
  return value;
}

/** `useApp` for pages, which the layout renders only once the configuration has loaded. */
export function useDeployment() {
  const app = useApp();
  if (!app.config || !app.client) throw new Error("Pages must be rendered inside Layout");
  return { ...app, config: app.config, client: app.client };
}
