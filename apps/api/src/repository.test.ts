import { describe, expect, it } from "vitest";

import { mapLoan, mapReport, mapWeek } from "./repository.js";

describe("API row serialization", () => {
  it("maps flat SQL rows into nested loan terms and decimal strings", () => {
    const loan = mapLoan({
      id: 1,
      principal: "50000000",
      return_bps: 2500,
      rate_per_kwh: "100000",
      funding_deadline: "1767225600",
      supplier: "supplier",
      operator: "operator",
      reporter: "reporter",
      manager: "manager",
      phase: "Active",
      raised: "50000000",
      total_owed: "62500000",
      first_day: "1767225600",
      next_week: "1767139200",
      total_invoiced: "2000000",
      total_paid: "500000",
      total_claimed: "0",
      reward_index: "0",
      reward_remainder: "0",
      display_name: "Kiosk",
      operator_name: "Operator",
      town: "Town",
      country: "Country",
      latitude: null,
      longitude: null,
      description: "Description",
      photo_url: "",
      kit_description: "Kit",
      vrm_site_id: "209689",
      last_vrm_data_at: null,
      vrm_error: null,
    });
    expect(loan.terms.principal).toBe("50000000");
    expect(loan.terms.funding_deadline).toBe(1767225600);
    expect(loan.arrears).toBe("1500000");
    expect(loan.data_source).toBe("vrm");
  });

  it("normalizes report and invoice timestamps", () => {
    expect(
      mapReport({
        id: 1,
        day: "1767225600",
        readings: [100],
        wh_total: "100",
        submitted_at: "1767312000",
        tx_hash: null,
      }).day,
    ).toBe(1767225600);
    expect(
      mapWeek({ id: 1, week: "1767139200", wh_total: "100", due: "200", paid: "50", tx_hash: null })
        .outstanding,
    ).toBe("150");
  });
});
