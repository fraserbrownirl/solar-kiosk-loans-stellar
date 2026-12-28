import { formatToken } from "@solar/shared";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import evidence from "../../../deployments/testnet.json" with { type: "json" };
import { MoneyTrail } from "./MoneyTrail.js";

const loanId =
  evidence.transactions.reduce<string | null>((latest, transaction) => {
    const match = transaction.step.match(/^Create E2E loan #(\d+)$/);
    return match?.[1] ?? latest;
  }, null) ?? "";
const transactions = evidence.transactions.filter((transaction) =>
  transaction.step.includes(`loan #${loanId}`),
);
const close = transactions.find((transaction) => transaction.step.startsWith("Close and invoice"))!;
const reportCount = transactions.filter((transaction) =>
  transaction.step.startsWith("Submit VRM report"),
).length;
const dataSource =
  (evidence.loans as Record<string, { dataSource?: "vrm" | "simulation" } | undefined>)[loanId]
    ?.dataSource ??
  (evidence.verification as { dataSource?: "vrm" | "simulation" } | undefined)?.dataSource ??
  "vrm";
const dataLabel = dataSource === "simulation" ? "Synthetic VRM data" : "Victron demo data";

afterEach(cleanup);

describe("testnet money trail", () => {
  it("renders the latest completed loan and all report links from stored evidence", () => {
    render(<MoneyTrail />);
    expect(
      screen.getByText(`Stellar testnet · Loan #${loanId} · Test USDC · ${dataLabel}`),
    ).toBeInTheDocument();
    expect(screen.getByText(`${reportCount} backfilled daily reports`)).toBeInTheDocument();
    expect(screen.getAllByRole("link")).toHaveLength(transactions.length);
    const { totalPaid, claims } = evidence.verification;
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
