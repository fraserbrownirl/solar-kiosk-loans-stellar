import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { MoneyTrail } from "./MoneyTrail.js";

afterEach(cleanup);

describe("testnet money trail", () => {
  it("renders every loan 5 group and all 14 report links from stored evidence", () => {
    render(<MoneyTrail />);
    expect(screen.getByText(/14 backfilled daily reports/)).toBeInTheDocument();
    expect(screen.getAllByRole("link")).toHaveLength(25);
    expect(screen.getByText("6.25 USDC")).toBeInTheDocument();
    expect(screen.getByText("1.25")).toBeInTheDocument();
    expect(screen.getByText("0.00 USDC")).toBeInTheDocument();
  });

  it("uses the stored explorer URL for the recorded week close", () => {
    render(<MoneyTrail />);
    const link = screen.getByRole("link", { name: "3b145c…3e9a ↗" });
    expect(link).toHaveAttribute("href", "https://stellar.expert/explorer/testnet/tx/3b145c6478a38630aa27f8cf649b826af6367983bc1562a7bd644db18d5d3e9a");
  });
});
