import type { LoanView, PublicConfig } from "@solar/shared";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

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
  last_vrm_data_at: null,
  vrm_error: null,
  arrears: "0",
};

describe("marketplace", () => {
  beforeEach(() => {
    vi.mocked(api.loans).mockResolvedValue([loan]);
  });

  it("renders real loan terms and funding progress", async () => {
    render(<MemoryRouter><MarketplacePage /></MemoryRouter>);
    expect(await screen.findByText("Kibera Solar Hub")).toBeInTheDocument();
    expect(screen.getByText("25% return")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "50");
    expect(screen.getAllByText("USDC").length).toBeGreaterThan(0);
  });
});
