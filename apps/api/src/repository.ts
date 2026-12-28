import type {
  LoanMetadataInput,
  LoanView,
  OperatorLoanView,
  Phase,
  PositionView,
  ReporterStatus,
  ReportView,
  WeekView,
} from "@solar/shared";
import type { PoolClient } from "pg";

import type { Database } from "./db.js";

const textOrNull = (value: unknown) => (typeof value === "string" ? value : null);

export function mapLoan(row: Record<string, unknown>): LoanView {
  return {
    id: String(row.id),
    terms: {
      principal: String(row.principal),
      return_bps: Number(row.return_bps),
      rate_per_kwh: String(row.rate_per_kwh),
      funding_deadline: Number(row.funding_deadline),
      supplier: String(row.supplier),
      operator: String(row.operator),
      reporter: String(row.reporter),
    },
    manager: String(row.manager),
    phase: row.phase as Phase,
    raised: String(row.raised),
    total_owed: String(row.total_owed),
    funded_at: Number(row.funded_at),
    first_day: Number(row.first_day),
    next_week: Number(row.next_week),
    total_invoiced: String(row.total_invoiced),
    total_paid: String(row.total_paid),
    total_claimed: String(row.total_claimed),
    reward_index: String(row.reward_index),
    reward_remainder: String(row.reward_remainder),
    display_name: String(row.display_name),
    operator_name: String(row.operator_name),
    town: String(row.town),
    country: String(row.country),
    latitude: row.latitude === null ? null : Number(row.latitude),
    longitude: row.longitude === null ? null : Number(row.longitude),
    description: String(row.description),
    photo_url: String(row.photo_url),
    kit_description: String(row.kit_description),
    vrm_site_id: String(row.vrm_site_id),
    data_source: row.data_source === "simulation" ? "simulation" : "vrm",
    last_vrm_data_at: row.last_vrm_data_at === null ? null : Number(row.last_vrm_data_at),
    vrm_error: textOrNull(row.vrm_error),
    arrears: (BigInt(String(row.total_invoiced)) - BigInt(String(row.total_paid))).toString(),
  };
}

export function mapReport(row: Record<string, unknown>): ReportView {
  return {
    id: String(row.id),
    day: Number(row.day),
    readings: (row.readings as unknown[]).map(Number),
    wh_total: String(row.wh_total),
    submitted_at: Number(row.submitted_at),
    tx_hash: textOrNull(row.tx_hash),
  };
}

export function mapWeek(row: Record<string, unknown>): WeekView {
  return {
    id: String(row.id),
    week: Number(row.week),
    wh_total: String(row.wh_total),
    due: String(row.due),
    paid: String(row.paid),
    outstanding: (BigInt(String(row.due)) - BigInt(String(row.paid))).toString(),
    tx_hash: textOrNull(row.tx_hash),
  };
}

const LOAN_SELECT = "SELECT * FROM loans";

export async function listLoans(db: Database): Promise<LoanView[]> {
  const result = await db.query(`${LOAN_SELECT} ORDER BY id`);
  return result.rows.map(mapLoan);
}

export async function getLoan(db: Database, id: string): Promise<LoanView | null> {
  const result = await db.query(`${LOAN_SELECT} WHERE id = $1`, [id]);
  return result.rows[0] ? mapLoan(result.rows[0]) : null;
}

export async function loanReports(db: Database, id: string): Promise<ReportView[]> {
  const result = await db.query("SELECT * FROM reports WHERE id = $1 ORDER BY day DESC", [id]);
  return result.rows.map(mapReport);
}

export async function loanWeeks(db: Database, id: string): Promise<WeekView[]> {
  const result = await db.query("SELECT * FROM weeks WHERE id = $1 ORDER BY week", [id]);
  return result.rows.map(mapWeek);
}

export async function lenderPositions(db: Database, lender: string) {
  const result = await db.query(
    `SELECT p.id, p.lender, p.contributed, p.claimed, p.refunded,
      l.display_name, l.phase, l.total_paid, l.total_claimed, l.funding_deadline,
      l.funded_at
     FROM positions p JOIN loans l ON l.id = p.id
     WHERE p.lender = $1 ORDER BY p.id LIMIT 100`,
    [lender],
  );
  return result.rows.map((row): PositionView => ({
    id: String(row.id),
    lender: String(row.lender),
    contributed: String(row.contributed),
    claimed: String(row.claimed),
    claimable: "0",
    refunded: Boolean(row.refunded),
    display_name: String(row.display_name),
    phase: row.phase as Phase,
    total_paid: String(row.total_paid),
    total_claimed: String(row.total_claimed),
    funding_deadline: Number(row.funding_deadline),
    funded_at: Number(row.funded_at),
  }));
}

export async function operatorLoans(db: Database, operator: string): Promise<OperatorLoanView[]> {
  const loans = await db.query(`${LOAN_SELECT} WHERE operator = $1 ORDER BY id`, [operator]);
  const invoices = await db.query(
    "SELECT * FROM weeks WHERE id = ANY($1) AND paid < due ORDER BY week",
    [loans.rows.map((row) => row.id as string)],
  );
  const weeks = invoices.rows.map(mapWeek);
  return loans.rows.map(mapLoan).map((loan) => ({
    ...loan,
    open_invoices: weeks.filter((week) => week.id === loan.id),
  }));
}

export async function saveMetadata(
  client: PoolClient,
  id: string,
  input: LoanMetadataInput,
): Promise<void> {
  await client.query(
    `UPDATE loans SET display_name = $2, operator_name = $3, town = $4, country = $5,
      latitude = $6, longitude = $7, description = $8, photo_url = $9,
      kit_description = $10, vrm_site_id = $11, data_source = $12 WHERE id = $1`,
    [
      id,
      input.display_name,
      input.operator_name,
      input.town,
      input.country,
      input.latitude ?? null,
      input.longitude ?? null,
      input.description,
      input.photo_url,
      input.kit_description,
      input.vrm_site_id,
      input.data_source ?? "vrm",
    ],
  );
}

/** Jobs that failed or are waiting on a problem, newest first. */
export async function reporterFailures(db: Database): Promise<ReporterStatus["failures"]> {
  const { rows } = await db.query(
    `SELECT id, kind, loan_id, day, week, last_error, updated_at FROM reporter_queue
     WHERE last_error IS NOT NULL AND status <> 'succeeded' ORDER BY updated_at DESC LIMIT 50`,
  );
  return rows.map((row) => ({
    id: Number(row.id),
    kind: String(row.kind),
    loan_id: String(row.loan_id),
    day: row.day === null ? null : Number(row.day),
    week: row.week === null ? null : Number(row.week),
    last_error: String(row.last_error),
    updated_at: (row.updated_at as Date).toISOString(),
  }));
}
