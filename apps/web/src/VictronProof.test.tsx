import type { LoanView, ReportView } from "@solar/shared";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { api } from "./api.js";
import { VictronProof } from "./VictronProof.js";

const readings = Array.from({ length: 24 }, (_, hour) => (hour > 9 && hour < 16 ? 500 : 0));
const loan = { id: "11", vrm_site_id: "209689", data_source: "vrm" } as LoanView;
const report = {
  id: "11",
  day: 1_797_984_000,
  readings,
  wh_total: "3000",
  submitted_at: 1,
  tx_hash: "abc",
} as ReportView;
const devices = [{ type: "Gateway", product: "Cerbo GX", lastSeen: Math.floor(Date.now() / 1000) }];
const show = (view = loan) =>
  render(<VictronProof loan={view} report={report} explorerUrl="https://explorer.test" />);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("confirms a match and links to both the Victron dashboard and the signed report", async () => {
  vi.spyOn(api, "victron").mockResolvedValue({
    siteId: "209689",
    day: report.day,
    readings,
    devices,
  });
  show();
  expect(await screen.findByText("✓ All 24 hours match")).toBeInTheDocument();
  expect(screen.getByText("Cerbo GX")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /Victron dashboard/ })).toHaveAttribute(
    "href",
    "https://vrm.victronenergy.com/installation/209689/dashboard",
  );
  expect(screen.getByRole("link", { name: /signed report/ })).toHaveAttribute(
    "href",
    "https://explorer.test/tx/abc",
  );
});

it("says plainly when Victron and Stellar disagree", async () => {
  vi.spyOn(api, "victron").mockResolvedValue({
    siteId: "209689",
    day: report.day,
    readings: readings.map((reading, hour) => (hour === 12 ? 400 : reading)),
    devices,
  });
  show();
  expect(await screen.findByText("23 of 24 hours match")).toBeInTheDocument();
});

it("never claims a match, or offers a dead link, for a system that is not public", async () => {
  vi.spyOn(api, "victron").mockRejectedValue(new Error("not open"));
  show({ ...loan, vrm_site_id: "42" });
  expect(await screen.findByText(/isn’t available right now/)).toBeInTheDocument();
  expect(screen.queryByText(/hours match/)).not.toBeInTheDocument();
  expect(screen.queryByRole("link", { name: /Victron dashboard/ })).not.toBeInTheDocument();
});

it("opens a shared kiosk's dashboard even when its data cannot be read", async () => {
  vi.spyOn(api, "victron").mockRejectedValue(new Error("offline"));
  show({ ...loan, vrm_site_id: "1089341", data_source: "simulation" });
  await screen.findByText(/isn’t available right now/);
  expect(screen.getByRole("link", { name: /Victron dashboard/ })).toHaveAttribute(
    "href",
    "https://vrm.victronenergy.com/installation/1089341/share/65344d92",
  );
});

it.each([
  ["more", 600, /more solar for this day than was signed/],
  ["less", 400, /counted battery and grid/],
])("explains why Victron shows %s than was signed", async (_, noon, reason) => {
  vi.spyOn(api, "victron").mockResolvedValue({
    siteId: "209689",
    day: report.day,
    readings: readings.map((reading, hour) => (hour === 12 ? noon : reading)),
    devices,
  });
  show();
  expect(await screen.findByText(reason)).toBeInTheDocument();
  expect(document.querySelectorAll(".proof-note")).toHaveLength(1);
});
