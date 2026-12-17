import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { EnergyChart } from "./components.js";

describe("on-chain energy chart", () => {
  it("plots 24 hourly readings and the daily total", () => {
    render(<EnergyChart report={{
      id: "1",
      day: 1767225600,
      readings: Array.from({ length: 24 }, (_, hour) => hour * 100),
      wh_total: "27600",
      submitted_at: 1767312000,
      tx_hash: null,
    }} />);
    expect(screen.getByRole("img")).toBeInTheDocument();
    expect(screen.getByText("27.6")).toBeInTheDocument();
    expect(screen.getByText("00:00 UTC")).toBeInTheDocument();
  });
});
