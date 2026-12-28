import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../api.js";
import { loanView, renderPage } from "../testing.js";
import { MarketplacePage } from "./MarketplacePage.js";

vi.mock("../api.js");

describe("marketplace", () => {
  beforeEach(() => {
    vi.mocked(api.loans).mockResolvedValue([loanView()]);
  });

  it("links to the kiosk chapter of the original keynote", async () => {
    renderPage(<MarketplacePage />);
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
    renderPage(<MarketplacePage />);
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

  it("lists loans that are open for funding first, then the newest", async () => {
    vi.mocked(api.loans).mockResolvedValue([
      loanView({ id: "1", display_name: "Older open kiosk" }),
      loanView({ id: "2", display_name: "Newer open kiosk" }),
      loanView({ id: "3", display_name: "Newest repaid kiosk", phase: "Repaid" }),
    ]);
    renderPage(<MarketplacePage />);
    await screen.findByText("Newest repaid kiosk");
    expect(screen.getAllByText(/ kiosk$/).map((name) => name.textContent)).toEqual([
      "Newer open kiosk",
      "Older open kiosk",
      "Newest repaid kiosk",
    ]);
  });

  it("filters loans by phase", async () => {
    vi.mocked(api.loans).mockResolvedValue([
      loanView(),
      loanView({ id: "2", display_name: "Repaid kiosk", phase: "Repaid" }),
    ]);
    renderPage(<MarketplacePage />);
    await screen.findByText("Repaid kiosk");
    fireEvent.click(screen.getByRole("button", { name: "Funding" }));
    expect(screen.queryByText("Repaid kiosk")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Active" }));
    expect(screen.getByText("No loans in this phase")).toBeInTheDocument();
  });

  it("does not claim the marketplace is empty when loading fails", async () => {
    vi.mocked(api.loans).mockRejectedValue(new Error("API is down"));
    renderPage(<MarketplacePage />);
    expect(await screen.findByText("API is down")).toBeInTheDocument();
    expect(screen.queryByText(/ready for its first loan/)).toBeNull();
  });
});
