import { StellarWalletsKit } from "@creit.tech/stellar-wallets-kit/sdk";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "./api.js";
import { AppProvider } from "./AppProvider.js";
import { useApp } from "./context.js";
import { CONFIG, OTHER_WALLET, WALLET } from "./testing.js";

vi.mock("./api.js");
vi.mock("@creit.tech/stellar-wallets-kit/modules/utils", () => ({ defaultModules: () => [] }));
vi.mock("@creit.tech/stellar-wallets-kit/types", () => ({
  KitEventType: { STATE_UPDATED: "STATE_UPDATED" },
}));
vi.mock("@creit.tech/stellar-wallets-kit/sdk", () => ({
  StellarWalletsKit: {
    init: vi.fn(),
    on: vi.fn(),
    authModal: vi.fn(),
    getNetwork: vi.fn(),
    signMessage: vi.fn(),
  },
}));

const kit = vi.mocked(StellarWalletsKit);
let walletChanged: (address: string) => void;

function Probe() {
  const app = useApp();
  return (
    <>
      <output>{JSON.stringify({ wallet: app.address, token: app.adminToken })}</output>
      <p>{app.error}</p>
      <button onClick={() => void app.connect()}>connect</button>
      <button onClick={() => void app.adminSignIn()}>sign in</button>
    </>
  );
}
const state = () => JSON.parse(screen.getByRole("status").textContent) as unknown;
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const adminToken = (lifetime: number) =>
  `header.${btoa(JSON.stringify({ exp: Date.now() / 1000 + lifetime }))}.signature`;

describe("AppProvider", () => {
  beforeEach(async () => {
    vi.mocked(api.config).mockResolvedValue(CONFIG);
    vi.mocked(api.challenge).mockResolvedValue({ id: "1", message: "Sign in" });
    kit.on.mockImplementation(((_event: string, callback: (event: object) => void) => {
      walletChanged = (address) => act(() => callback({ payload: { address } }));
      return () => {};
    }) as never);
    kit.authModal.mockResolvedValue({ address: WALLET });
    kit.getNetwork.mockResolvedValue({
      network: "TESTNET",
      networkPassphrase: CONFIG.networkPassphrase,
    });
    kit.signMessage.mockResolvedValue({ signedMessage: "signature", signerAddress: WALLET });
    render(
      <AppProvider>
        <Probe />
      </AppProvider>,
    );
    await act(async () => {});
  });
  afterEach(() => vi.useRealTimers());

  it("connects a wallet only on the deployment's network", async () => {
    kit.getNetwork.mockResolvedValueOnce({ network: "PUBLIC", networkPassphrase: "other" });
    press("connect");
    expect(await screen.findByText("Switch your wallet to Stellar testnet")).toBeInTheDocument();
    press("connect");
    await waitFor(() => expect(state()).toEqual({ wallet: WALLET, token: "" }));
  });

  it("ends the admin session when the wallet changes", async () => {
    const token = adminToken(3_600);
    vi.mocked(api.login).mockResolvedValue({ token });
    walletChanged(WALLET);
    press("sign in");
    await waitFor(() => expect(state()).toEqual({ wallet: WALLET, token }));
    expect(api.login).toHaveBeenCalledWith({ id: "1", wallet: WALLET, signature: "signature" });
    walletChanged(OTHER_WALLET);
    expect(state()).toEqual({ wallet: OTHER_WALLET, token: "" });
  });

  it("ends the admin session when the token expires", async () => {
    vi.useFakeTimers();
    vi.mocked(api.login).mockResolvedValue({ token: adminToken(60) });
    walletChanged(WALLET);
    press("sign in");
    await act(() => vi.advanceTimersByTimeAsync(59_000));
    expect(state()).not.toEqual({ wallet: WALLET, token: "" });
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    expect(state()).toEqual({ wallet: WALLET, token: "" });
  });
});
