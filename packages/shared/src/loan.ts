import { DISBURSE_WINDOW_SECONDS } from "./time.js";
import type { Phase } from "./types.js";

export interface RefundState {
  phase: Phase;
  funding_deadline: number;
  funded_at: number;
}

/**
 * Whether the contract would accept a refund at `now` (unix seconds): the raise expired unfilled,
 * the manager missed the disbursement window, or refunding has already started.
 */
export function refundAvailable(loan: RefundState, now: number): boolean {
  if (loan.phase === "Refunding") return true;
  if (loan.phase === "Funding") return now > loan.funding_deadline;
  return loan.phase === "Funded" && now > loan.funded_at + DISBURSE_WINDOW_SECONDS;
}

/** Whether the contract would accept a contribution at `now` (unix seconds). */
export function fundingOpen(loan: Omit<RefundState, "funded_at">, now: number): boolean {
  return loan.phase === "Funding" && now <= loan.funding_deadline;
}
