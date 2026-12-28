import type { LoanView, PositionView } from "@solar/shared";
import { scValToNative } from "@stellar/stellar-sdk";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api.js";
import type { AppContextValue } from "../../context.js";
import { daysFromNow, HASH, loanView, renderPage, WALLET } from "../../testing.js";
import { LoanPage } from "./LoanPage.js";

vi.mock("../../api.js");

function show(
  loan: Partial<LoanView>,
  { contributed = "0", app = {} }: { contributed?: string; app?: Partial<AppContextValue> } = {},
) {
  vi.mocked(api.loan).mockResolvedValue(loanView(loan));
  vi.mocked(api.positions).mockResolvedValue([{ id: "1", contributed } as PositionView]);
  return renderPage(<LoanPage />, { url: "/loans/1", path: "/loans/:id", app });
}
const expired = { terms: { ...loanView().terms, funding_deadline: daysFromNow(-1) } };
const refundButton = () => screen.queryByRole("button", { name: "Claim refund" });

describe("LoanPage", () => {
  beforeEach(() => {
    vi.mocked(api.reports).mockResolvedValue([]);
    vi.mocked(api.weeks).mockResolvedValue([]);
    vi.mocked(api.victron).mockRejectedValue(new Error("offline"));
  });

  it("sends a contribution in base units and shows the transaction", async () => {
    const { app, client } = show({});
    fireEvent.change(await screen.findByLabelText("Amount in USDC"), { target: { value: "1.5" } });
    fireEvent.click(screen.getByRole("button", { name: "Contribute USDC" }));
    const link = await screen.findByRole("link", { name: /View on Stellar Expert/ });
    expect(link).toHaveAttribute("href", expect.stringContaining(`/tx/${HASH}`));
    expect(client.requireTrustline).toHaveBeenCalledWith(WALLET);
    const [method, args] = vi.mocked(app.submit).mock.calls[0]!;
    expect(method).toBe("contribute");
    expect(args.map((value) => scValToNative(value) as unknown)).toEqual([WALLET, 1n, 15_000_000n]);
  });

  it("fills in the wallet balance or the remaining raise, whichever is smaller", async () => {
    show({});
    fireEvent.click(await screen.findByRole("button", { name: "Max" }));
    await waitFor(() => expect(screen.getByLabelText("Amount in USDC")).toHaveValue("2.5"));
  });

  it("refuses more than the remaining raise without asking the wallet", async () => {
    const { app } = show({});
    fireEvent.change(await screen.findByLabelText("Amount in USDC"), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "Contribute USDC" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Enter an amount up to 2.5");
    expect(app.submit).not.toHaveBeenCalled();
  });

  it("asks visitors to connect before contributing", async () => {
    show({}, { app: { address: "" } });
    expect(
      await screen.findByRole("button", { name: "Connect a wallet to contribute" }),
    ).toBeDisabled();
    expect(api.positions).not.toHaveBeenCalled();
  });

  it("replaces funding with a refund once the deadline passes", async () => {
    const { app } = show(expired, { contributed: "5" });
    fireEvent.click(await screen.findByRole("button", { name: "Claim refund" }));
    expect(screen.queryByLabelText("Amount in USDC")).toBeNull();
    await waitFor(() => expect(app.submit).toHaveBeenCalledWith("refund", expect.anything()));
  });

  it("offers a refund when a funded loan is never disbursed", async () => {
    show({ phase: "Funded", funded_at: daysFromNow(-8) }, { contributed: "5" });
    expect(await screen.findByRole("button", { name: "Claim refund" })).toBeEnabled();
  });

  it("does not offer a refund before the disbursement window closes", async () => {
    show({ phase: "Funded", funded_at: daysFromNow(-6) }, { contributed: "5" });
    await screen.findByText("Loan terms");
    expect(refundButton()).toBeNull();
  });

  it("does not offer a refund to a wallet without a contribution", async () => {
    show({ phase: "Refunding" }, { contributed: "0" });
    await screen.findByText("Loan terms");
    expect(refundButton()).toBeNull();
  });

  it("links every invoice and report to its transaction", async () => {
    vi.mocked(api.reports).mockResolvedValue([
      {
        id: "1",
        day: 1_767_225_600,
        readings: Array<number>(24).fill(100),
        wh_total: "2400",
        submitted_at: 1_767_312_000,
        tx_hash: "b".repeat(64),
      },
    ]);
    vi.mocked(api.weeks).mockResolvedValue([
      {
        id: "1",
        week: 1_766_966_400,
        wh_total: "2400",
        due: "240000",
        paid: "0",
        outstanding: "240000",
        tx_hash: "c".repeat(64),
      },
    ]);
    show({ phase: "Active", data_source: "simulation" });
    expect(await screen.findByText("Synthetic demo")).toBeInTheDocument();
    for (const letter of ["b", "c"]) {
      const name = `${letter.repeat(6)}…${letter.repeat(4)} ↗`;
      expect(screen.getByRole("link", { name })).toBeInTheDocument();
    }
  });

  it("shows where the kiosk is and its live dashboard before any report exists", async () => {
    show({
      town: "Kogelo",
      latitude: -0.14653,
      longitude: 34.12924,
      vrm_site_id: "1089340",
      data_source: "simulation",
    });
    expect(
      await screen.findByRole("link", { name: "See Kogelo on Google Maps ↗" }),
    ).toHaveAttribute("href", "https://www.google.com/maps?q=-0.14653,34.12924&t=k&z=18");
    expect(screen.getByRole("link", { name: "Live Victron dashboard ↗" })).toHaveAttribute(
      "href",
      "https://vrm.victronenergy.com/installation/1089340/share/0223d35e",
    );
    expect(screen.getByText(/This kiosk is a simulation/)).toBeInTheDocument();
  });

  it("offers no map or dashboard for a kiosk that shares neither", async () => {
    show({ vrm_site_id: "42" });
    await screen.findByText("Loan terms");
    expect(screen.queryByRole("link", { name: /Google Maps|Victron dashboard/ })).toBeNull();
  });

  it("shows why a loan could not be loaded", async () => {
    vi.mocked(api.loan).mockRejectedValue(new Error("Loan not found"));
    renderPage(<LoanPage />, { url: "/loans/9", path: "/loans/:id" });
    expect(await screen.findByText("Loan not found")).toBeInTheDocument();
  });
});
