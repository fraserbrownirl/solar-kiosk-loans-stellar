import { type LoanView, resolveNetworkConfig } from "@solar/shared";
import { Keypair } from "@stellar/stellar-sdk";
import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { vi } from "vitest";

import { AppContext, type AppContextValue } from "./context.js";
import type { ConfirmedCall, SolarClient } from "./stellar.js";

export const WALLET = Keypair.random().publicKey();
export const OTHER_WALLET = Keypair.random().publicKey();
export const HASH = "a".repeat(64);
export const CONFIG = resolveNetworkConfig("testnet", {
  contractId: "CBSJZEIO5C7KC2SF3MKSNXXJSW5G3VTNBX4ATMKUI3B2MR4JKM4R26YF",
  reporterAddress: OTHER_WALLET,
});

/** Unix seconds, `days` from now. */
export const daysFromNow = (days: number) => Math.floor(Date.now() / 1000) + days * 86_400;

/** A half-funded loan of 5 tokens at 25%, still open for contributions. */
export function loanView({ terms, ...overrides }: Partial<LoanView> = {}): LoanView {
  return {
    id: "1",
    terms: {
      principal: "50000000",
      return_bps: 2500,
      rate_per_kwh: "100000",
      funding_deadline: daysFromNow(7),
      supplier: OTHER_WALLET,
      operator: OTHER_WALLET,
      reporter: OTHER_WALLET,
      ...terms,
    },
    manager: OTHER_WALLET,
    phase: "Funding",
    raised: "25000000",
    total_owed: "62500000",
    funded_at: 0,
    first_day: 0,
    next_week: 0,
    total_invoiced: "0",
    total_paid: "0",
    total_claimed: "0",
    reward_index: "0",
    reward_remainder: "0",
    display_name: "Kibera Solar Hub",
    operator_name: "Amina",
    town: "Nairobi",
    country: "Kenya",
    latitude: null,
    longitude: null,
    description: "Neighborhood charging",
    photo_url: "",
    kit_description: "Victron solar kit",
    vrm_site_id: "209689",
    data_source: "vrm",
    last_vrm_data_at: null,
    vrm_error: null,
    arrears: "0",
    ...overrides,
  };
}

/** Renders a page as if the layout had loaded the configuration, with WALLET connected. */
export function renderPage(
  page: ReactElement,
  options: { app?: Omit<Partial<AppContextValue>, "submit">; url?: string; path?: string } = {},
) {
  const client = {
    tokenBalance: vi.fn(() => Promise.resolve("30000000")),
    requireTrustline: vi.fn(() => Promise.resolve()),
    roles: vi.fn(() => Promise.resolve({ owner: WALLET, admins: [OTHER_WALLET] })),
  };
  const app = {
    config: CONFIG,
    client: client as unknown as SolarClient,
    address: WALLET,
    error: "",
    connect: vi.fn(() => Promise.resolve()),
    disconnect: vi.fn(),
    addTrustline: vi.fn((): Promise<ConfirmedCall> =>
      Promise.resolve({ hash: HASH, result: null }),
    ),
    adminToken: "",
    adminSignIn: vi.fn(() => Promise.resolve()),
    adminSignOut: vi.fn(),
    ...options.app,
    submit: vi.fn<AppContextValue["submit"]>(() => Promise.resolve({ hash: HASH, result: null })),
  };
  render(
    <AppContext.Provider value={app}>
      <MemoryRouter initialEntries={[options.url ?? "/"]}>
        <Routes>
          <Route path={options.path ?? "*"} element={page} />
        </Routes>
      </MemoryRouter>
    </AppContext.Provider>,
  );
  return { app, client };
}
