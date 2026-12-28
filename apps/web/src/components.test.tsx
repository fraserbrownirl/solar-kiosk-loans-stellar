import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DataSourceBadge, EnergyChart } from "./components.js";
import { safePhotoUrl } from "./format.js";
import { KioskIllustration } from "./KioskIllustration.js";

describe("on-chain energy chart", () => {
  it("plots 24 hourly readings and the daily total", () => {
    render(
      <EnergyChart
        report={{
          id: "1",
          day: 1767225600,
          readings: Array.from({ length: 24 }, (_, hour) => hour * 100),
          wh_total: "27600",
          submitted_at: 1767312000,
          tx_hash: null,
        }}
      />,
    );
    expect(screen.getByRole("img")).toBeInTheDocument();
    expect(screen.getByText("27.6")).toBeInTheDocument();
    expect(screen.getByText("00:00 UTC")).toBeInTheDocument();
  });
});

describe("report and kiosk fallbacks", () => {
  it("states explicitly when a loan has no daily VRM reports", () => {
    render(<EnergyChart />);
    expect(
      screen.getByText("No daily VRM reports have been submitted for this loan yet."),
    ).toBeInTheDocument();
  });

  it("uses the kiosk illustration without replacing supplied photos", () => {
    render(<KioskIllustration />);
    expect(
      screen.getByRole("img", { name: "Solar kiosk with panels and rechargeable batteries" }),
    ).toBeInTheDocument();
  });

  it("labels synthetic loans and leaves real VRM loans unbadged", () => {
    const { container, rerender } = render(<DataSourceBadge source="simulation" />);
    expect(screen.getByText("Synthetic demo")).toBeInTheDocument();
    rerender(<DataSourceBadge source="vrm" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("rejects unsafe photo_url values and preserves valid https URLs", () => {
    expect(safePhotoUrl("https://cdn.example.org/kiosk.jpg")).toBe(
      "https://cdn.example.org/kiosk.jpg",
    );
    expect(safePhotoUrl("javascript:alert(1)")).toBeNull();
    expect(safePhotoUrl("data:image/svg+xml,<svg/>")).toBeNull();
    expect(
      safePhotoUrl("https://cdn.example.org/a.jpg),url(https://evil.example/track"),
    ).toBeNull();
    expect(safePhotoUrl("")).toBeNull();
  });
});
