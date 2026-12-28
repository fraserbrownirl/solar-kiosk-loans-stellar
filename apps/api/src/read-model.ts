import type { Loan, ReportView, WeekView } from "@solar/shared";
import type { PoolClient } from "pg";

import type { ChainPosition, LoanSnapshot } from "./chain.js";

/** Writes to the tables that mirror contract state. Every write is an idempotent upsert. */

const LOAN_COLUMNS = [
  "manager",
  "phase",
  "principal",
  "return_bps",
  "rate_per_kwh",
  "funding_deadline",
  "supplier",
  "operator",
  "reporter",
  "raised",
  "total_owed",
  "funded_at",
  "first_day",
  "next_week",
  "total_invoiced",
  "total_paid",
  "total_claimed",
  "reward_index",
  "reward_remainder",
] as const;

const SAVE_LOAN = `INSERT INTO loans (id, ${LOAN_COLUMNS.join(", ")})
  VALUES ($1, ${LOAN_COLUMNS.map((_, index) => `$${index + 2}`).join(", ")})
  ON CONFLICT (id) DO UPDATE SET
  ${LOAN_COLUMNS.map((column) => `${column} = EXCLUDED.${column}`).join(", ")}`;

export async function saveLoan(client: PoolClient, loan: Loan): Promise<void> {
  const { id, terms, ...state } = loan;
  const values = { ...terms, ...state };
  await client.query(SAVE_LOAN, [id, ...LOAN_COLUMNS.map((column) => values[column])]);
}

export async function savePosition(
  client: PoolClient,
  id: string,
  lender: string,
  position: Pick<ChainPosition, "contributed" | "claimed" | "refunded">,
): Promise<void> {
  await client.query(
    `INSERT INTO positions (id, lender, contributed, claimed, refunded) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (id, lender) DO UPDATE SET contributed = EXCLUDED.contributed,
       claimed = EXCLUDED.claimed, refunded = EXCLUDED.refunded`,
    [id, lender, position.contributed, position.claimed, position.refunded],
  );
}

export async function saveReport(client: PoolClient, report: ReportView): Promise<void> {
  await client.query(
    `INSERT INTO reports (id, day, readings, wh_total, submitted_at, tx_hash)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (id, day) DO UPDATE SET readings = EXCLUDED.readings,
       wh_total = EXCLUDED.wh_total, submitted_at = EXCLUDED.submitted_at,
       tx_hash = COALESCE(EXCLUDED.tx_hash, reports.tx_hash)`,
    [
      report.id,
      report.day,
      JSON.stringify(report.readings),
      report.wh_total,
      report.submitted_at,
      report.tx_hash,
    ],
  );
}

export async function saveWeek(client: PoolClient, week: WeekView): Promise<void> {
  await client.query(
    `INSERT INTO weeks (id, week, wh_total, due, paid, tx_hash)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (id, week) DO UPDATE SET wh_total = EXCLUDED.wh_total,
       due = EXCLUDED.due, paid = EXCLUDED.paid,
       tx_hash = COALESCE(EXCLUDED.tx_hash, weeks.tx_hash)`,
    [week.id, week.week, week.wh_total, week.due, week.paid, week.tx_hash],
  );
}

export async function saveSetting(client: PoolClient, key: string, value: unknown): Promise<void> {
  await client.query(
    `INSERT INTO settings (key, value) VALUES ($1, $2)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [key, JSON.stringify(value)],
  );
}

/** Makes one loan match the contract exactly, dropping rows the contract does not have. */
export async function saveSnapshot(client: PoolClient, snapshot: LoanSnapshot): Promise<void> {
  const { loan, positions, reports, weeks } = snapshot;
  await saveLoan(client, loan);
  await client.query("DELETE FROM positions WHERE id = $1 AND lender <> ALL($2)", [
    loan.id,
    positions.map(({ lender }) => lender),
  ]);
  await client.query("DELETE FROM reports WHERE id = $1 AND day <> ALL($2)", [
    loan.id,
    reports.map(({ day }) => day),
  ]);
  await client.query("DELETE FROM weeks WHERE id = $1 AND week <> ALL($2)", [
    loan.id,
    weeks.map(({ week }) => week),
  ]);
  for (const { lender, position } of positions) {
    await savePosition(client, loan.id, lender, position);
  }
  for (const report of reports) await saveReport(client, report);
  for (const week of weeks) await saveWeek(client, week);
}
