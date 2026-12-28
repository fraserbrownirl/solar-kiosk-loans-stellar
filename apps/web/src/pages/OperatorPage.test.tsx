import type { OperatorLoanView } from "@solar/shared";
import { scValToNative } from "@stellar/stellar-sdk";
import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { api } from "../api.js";
import { loanView, renderPage, WALLET } from "../testing.js";
import { OperatorPage } from "./OperatorPage.js";

vi.mock("../api.js");

const loan: OperatorLoanView = {
  ...loanView({ phase: "Active", total_invoiced: "3000000", arrears: "2000000" }),
  open_invoices: [
    {
      id: "1",
      week: 1_766_966_400,
      wh_total: "40123",
      due: "3000000",
      paid: "1000000",
      outstanding: "2000000",
      tx_hash: null,
    },
  ],
};

describe("OperatorPage", () => {
  it("pays the full outstanding amount", async () => {
    vi.mocked(api.operatorLoans).mockResolvedValue([loan]);
    const { app } = renderPage(<OperatorPage />);
    expect(await screen.findByText("40.123 kWh")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pay" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Full outstanding" }));
    fireEvent.click(screen.getByRole("button", { name: "Pay" }));
    await screen.findByText(/Transaction confirmed/);
    const [method, args] = app.submit.mock.calls[0]!;
    expect(method).toBe("pay");
    expect(args.map((value) => scValToNative(value) as unknown)).toEqual([WALLET, 1n, 2_000_000n]);
  });

  it("has nothing to pay without arrears", async () => {
    vi.mocked(api.operatorLoans).mockResolvedValue([{ ...loan, arrears: "0", open_invoices: [] }]);
    renderPage(<OperatorPage />);
    await screen.findByText("Kibera Solar Hub");
    expect(screen.queryByRole("button", { name: "Pay" })).toBeNull();
  });

  it("asks for a wallet, and explains when it operates nothing", async () => {
    renderPage(<OperatorPage />, { app: { address: "" } });
    expect(screen.getByRole("button", { name: "Connect operator wallet" })).toBeInTheDocument();
    vi.mocked(api.operatorLoans).mockResolvedValue([]);
    renderPage(<OperatorPage />);
    expect(await screen.findByText("No operator loans")).toBeInTheDocument();
  });
});
