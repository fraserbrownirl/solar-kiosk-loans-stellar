import { formatToken } from "@solar/shared";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import evidence from "../../../deployments/testnet.json" with { type: "json" };
import { MoneyTrail } from "./MoneyTrail.js";

const { loanId, reportCount, dataSource, totalPaid, claims } = evidence.verification;
const transactions = evidence.transactions.filter(({ step }) =>
  new RegExp(`loan #${loanId}\\b`).test(step),
);
const close = transactions.find((transaction) => transaction.step.startsWith("Close and invoice"))!;
const dataLabel = dataSource === "simulation" ? "Synthetic VRM data" : "Victron demo data";

afterEach(cleanup);

describe("testnet money trail", () => {
  it("shows the verified loan, its totals, and only its own transactions", () => {
    render(<MoneyTrail />);
    expect(
      screen.getByText(`Stellar testnet · Loan #${loanId} · Test USDC · ${dataLabel}`),
    ).toBeInTheDocument();
    expect(screen.getByText(`${reportCount} backfilled daily reports`)).toBeInTheDocument();
    expect(screen.getAllByRole("link")).toHaveLength(transactions.length);
    expect(screen.getByText(`${formatToken(totalPaid)} USDC`)).toBeInTheDocument();
    expect(screen.getByText(formatToken(claims[0]!))).toBeInTheDocument();
    expect(screen.getByText("0.00 USDC")).toBeInTheDocument();
  });

  it("uses the stored explorer URL for the recorded week close", () => {
    render(<MoneyTrail />);
    const name = `${close.hash.slice(0, 6)}…${close.hash.slice(-4)} ↗`;
    const link = screen.getByRole("link", { name });
    expect(link).toHaveAttribute("href", close.explorer);
  });
});
