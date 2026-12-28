import type { PositionView } from "@solar/shared";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { api } from "../api.js";
import { daysFromNow, renderPage, WALLET } from "../testing.js";
import { PortfolioPage } from "./PortfolioPage.js";

vi.mock("../api.js");

function position(overrides: Partial<PositionView> = {}): PositionView {
  return {
    id: "1",
    lender: WALLET,
    contributed: "20000000",
    claimed: "0",
    claimable: "0",
    refunded: false,
    display_name: "Nakuru kiosk",
    phase: "Active",
    total_paid: "0",
    total_claimed: "0",
    funding_deadline: daysFromNow(-30),
    funded_at: daysFromNow(-29),
    ...overrides,
  };
}
const show = (...positions: PositionView[]) => {
  vi.mocked(api.positions).mockResolvedValue(positions);
  return renderPage(<PortfolioPage />);
};

describe("PortfolioPage", () => {
  it("claims repayments and reloads the positions", async () => {
    const { app } = show(position({ claimable: "5000000" }));
    fireEvent.click(await screen.findByRole("button", { name: "Claim" }));
    await screen.findByText(/Transaction confirmed/);
    expect(app.submit).toHaveBeenCalledWith("claim", expect.anything());
    expect(api.positions).toHaveBeenCalledTimes(2);
  });

  it("disables claiming when nothing is claimable", async () => {
    show(position());
    expect(await screen.findByRole("button", { name: "Claim" })).toBeDisabled();
  });

  it("offers a refund when the supplier was never paid", async () => {
    const { app } = show(position({ phase: "Funded", funded_at: daysFromNow(-8) }));
    fireEvent.click(await screen.findByRole("button", { name: "Refund" }));
    await waitFor(() => expect(app.submit).toHaveBeenCalledWith("refund", expect.anything()));
  });

  it("does not offer a refund twice", async () => {
    show(position({ phase: "Refunding", refunded: true, contributed: "0" }));
    expect(await screen.findByText("Refunded")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows a contract error in plain words", async () => {
    const { app } = show(position({ claimable: "5" }));
    app.submit.mockRejectedValue(new Error("HostError: Error(Contract, #17)"));
    fireEvent.click(await screen.findByRole("button", { name: "Claim" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Nothing is claimable");
  });

  it("asks for a wallet, and explains an empty portfolio", async () => {
    const { app } = renderPage(<PortfolioPage />, { app: { address: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Connect wallet" }));
    expect(app.connect).toHaveBeenCalled();
    show();
    expect(await screen.findByText("No lender positions yet")).toBeInTheDocument();
  });
});
