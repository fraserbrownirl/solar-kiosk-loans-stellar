import type { LoanView, PublicConfig } from "@solar/shared";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EnergyInvoice } from "./EnergyInvoice.js";
import { api } from "./api.js";
import { MarketplacePage } from "./pages/MarketplacePage.js";

vi.mock("./api.js", () => ({ api: { loans: vi.fn() } }));
const config: PublicConfig = {
  network: "testnet",
  networkPassphrase: "Test SDF Network ; September 2015",
  rpcUrl: "https://soroban-testnet.stellar.org",
  horizonUrl: "https://horizon-testnet.stellar.org",
  contractId: "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAFCT4",
  reporterAddress: "",
  token: {
    code: "USDC",
    issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
    sac: "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAFCT4",
  },
  explorerUrl: "https://stellar.expert/explorer/testnet",
};
vi.mock("./context.js", () => ({
  useApp: () => ({ config }),
}));

const loan: LoanView = {
  id: "1",
  terms: {
    principal: "50000000",
    return_bps: 2500,
    rate_per_kwh: "100000",
    funding_deadline: 1767225600,
    supplier: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
    operator: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
    reporter: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
  },
  manager: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
  phase: "Funding",
  raised: "25000000",
  total_owed: "62500000",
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
};

afterEach(cleanup);

describe("marketplace", () => {
  beforeEach(() => {
    vi.mocked(api.loans).mockResolvedValue([loan]);
  });

  it("links to the kiosk chapter of the original keynote", async () => {
    render(
      <MemoryRouter>
        <MarketplacePage />
      </MemoryRouter>,
    );
    const link = screen.getByRole("link", { name: /Watch on YouTube/ });
    expect(
      screen.getByText(/no affiliation with Tether, Paolo Ardoino or the kiosk project/),
    ).toBeInTheDocument();
    const source = screen.getByRole("link", { name: /Source · Paolo Ardoino on X/ });
    expect(source).toHaveAttribute("href", "https://x.com/paoloardoino/status/2115151361029611596");
    expect(link).toHaveAttribute("href", "https://www.youtube.com/watch?v=kYogpV-XFdA&t=1033s");
    expect(await screen.findByText("Kibera Solar Hub")).toBeInTheDocument();
  });

  it("opens the keyboard-accessible explanation only on request", async () => {
    render(
      <MemoryRouter>
        <MarketplacePage />
      </MemoryRouter>,
    );
    const button = screen.getByRole("button", { name: "See how it works" });
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(document.getElementById("energy-repayment")).toBeNull();
    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(
      screen.getByRole("region", { name: "Energy to repayment explanation" }),
    ).toBeInTheDocument();
    fireEvent.click(button);
    expect(document.getElementById("energy-repayment")).toBeNull();
    expect(await screen.findByText("Kibera Solar Hub")).toBeInTheDocument();
  });
});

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
