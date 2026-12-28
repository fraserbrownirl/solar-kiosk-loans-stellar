import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { EnergyInvoice } from "./EnergyInvoice.js";
import { loanView } from "./testing.js";

const loan = loanView();

describe("energy-linked invoices", () => {
  it("updates the example bill with production and the configured token", () => {
    render(<EnergyInvoice code="USDT0" />);
    const slider = screen.getByRole("slider");
    expect(screen.getByText("4.00 USDT0")).toBeInTheDocument();
    fireEvent.change(slider, { target: { value: "0" } });
    expect(screen.getByText("0.00 USDT0")).toBeInTheDocument();
    fireEvent.change(slider, { target: { value: "75" } });
    expect(screen.getByText("7.50 USDT0")).toBeInTheDocument();
  });

  it("uses the loan rate and caps examples at the uninvoiced balance", () => {
    render(
      <EnergyInvoice
        code="USDC"
        loan={{
          ...loan,
          terms: { ...loan.terms, rate_per_kwh: "12500" },
          total_invoiced: "62100000",
        }}
      />,
    );
    expect(screen.getByText(/0.00125 USDC per kWh/)).toBeInTheDocument();
    expect(screen.getByText("0.04 USDC")).toBeInTheDocument();
    expect(screen.getByText(/invoice is capped/)).toBeInTheDocument();
  });

  it("shows recorded bills and partial payments separately even after the cap is reached", () => {
    render(
      <EnergyInvoice
        code="USDC"
        loan={{ ...loan, total_invoiced: loan.total_owed }}
        week={{
          id: loan.id,
          week: 1766966400,
          wh_total: "40123",
          due: "3000000",
          paid: "1000000",
          outstanding: "2000000",
          tx_hash: null,
        }}
      />,
    );
    expect(screen.queryByRole("slider")).toBeNull();
    for (const value of ["40.123 kWh", "0.30 USDC", "0.10 USDC", "0.20 USDC"]) {
      expect(screen.getByText(value)).toBeInTheDocument();
    }
  });
});
