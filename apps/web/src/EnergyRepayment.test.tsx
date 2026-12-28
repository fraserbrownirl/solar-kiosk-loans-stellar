import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { EnergyRepayment } from "./EnergyRepayment.js";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("moves from production to an unpaid invoice and then explicit claimable shares", () => {
  vi.useFakeTimers();
  render(<EnergyRepayment code="USDC" />);
  const scene = screen.getByRole("img");
  expect(scene).toHaveAccessibleName(
    /0.000 kWh weekly output, invoice 0.00 USDC, operator paid 0.00 USDC, 0.00 USDC available to claim/,
  );
  act(() => {
    vi.advanceTimersByTime(4000);
  });
  expect(scene).toHaveAccessibleName(
    /40.000 kWh weekly output, invoice 4.00 USDC, operator paid 0.00 USDC, 0.00 USDC available to claim/,
  );
  act(() => {
    vi.advanceTimersByTime(2000);
  });
  expect(scene).toHaveAccessibleName(
    /invoice 4.00 USDC, operator paid 4.00 USDC, 4.00 USDC available to claim/,
  );
  expect(
    screen.getByText(
      "The operator pays 4.00. Each lender’s proportional share is available to claim.",
    ),
  ).toBeInTheDocument();
  expect(screen.getAllByText("1.00 USDC")).toHaveLength(2);
  expect(screen.getByText("2.00 USDC")).toBeInTheDocument();
  expect(screen.getByText("Lender 3 · 50%")).toBeInTheDocument();
  act(() => {
    vi.advanceTimersByTime(4000);
  });
  fireEvent.click(screen.getByRole("button", { name: "Replay energy to repayment animation" }));
  expect(scene).toHaveAccessibleName(/0.000 kWh weekly output/);
});

it("shows the completed static view for reduced motion without a wallet or API", () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  render(<EnergyRepayment code="USDC" />);
  expect(screen.getByRole("img")).toHaveAccessibleName(
    /40.000 kWh weekly output, invoice 4.00 USDC, operator paid 4.00 USDC, 4.00 USDC available to claim/,
  );
  expect(screen.queryByRole("button", { name: /connect wallet/i })).not.toBeInTheDocument();
  expect(
    screen.getByText(
      /Stellar testnet · Loan #\d+ · Test USDC · (?:Synthetic VRM data|Victron demo data)/,
    ),
  ).toBeInTheDocument();
});
