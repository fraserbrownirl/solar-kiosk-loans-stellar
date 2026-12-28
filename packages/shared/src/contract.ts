import { Address, nativeToScVal, xdr } from "@stellar/stellar-sdk";

import { PHASES, type LoanTerms, type Phase } from "./types.js";

/** Error codes returned by the contract. Mirrors `ContractError` in contract/src/types.rs. */
export const CONTRACT_ERRORS = {
  NotInitialized: 1,
  AlreadyInitialized: 2,
  Unauthorized: 3,
  InvalidInput: 4,
  InvalidPhase: 5,
  DeadlinePassed: 6,
  DeadlineNotPassed: 7,
  FundingCapExceeded: 8,
  AlreadyRefunded: 9,
  MisalignedTimestamp: 10,
  DayNotEnded: 11,
  ReportExists: 12,
  WeekAlreadyInvoiced: 13,
  WeekNotReady: 14,
  WeekOutOfOrder: 15,
  Overpayment: 16,
  NothingToClaim: 17,
  Overflow: 18,
} as const;

/**
 * Extracts the contract error code from an RPC or SDK error, or null when the failure did not come
 * from the contract. Stellar RPC only exposes the code inside the message text.
 */
export function contractErrorCode(error: unknown): number | null {
  const message = error instanceof Error ? error.message : String(error);
  const match = message.match(/Error\(Contract,\s*#(\d+)\)/);
  return match ? Number(match[1]) : null;
}

/**
 * Normalises a contract `Phase`. The same enum reaches us in three shapes: `["Funding"]` from
 * decoded events, `{ tag: "Funding" }` from spec-aware view calls, and a plain string from SQL.
 */
export function parsePhase(value: unknown): Phase {
  let name = value;
  if (Array.isArray(value)) name = value[0];
  else if (value && typeof value === "object" && "tag" in value) name = value.tag;
  const phase = PHASES.find((candidate) => candidate === name);
  if (!phase) throw new Error(`Unknown loan phase ${JSON.stringify(value)}`);
  return phase;
}

export function u64(value: string | number | bigint): xdr.ScVal {
  return nativeToScVal(BigInt(value), { type: "u64" });
}

export function i128(value: string | bigint): xdr.ScVal {
  return nativeToScVal(BigInt(value), { type: "i128" });
}

export function u32(value: number): xdr.ScVal {
  return nativeToScVal(value, { type: "u32" });
}

export function address(value: string): xdr.ScVal {
  return new Address(value).toScVal();
}

export function readingsScVal(readings: number[]): xdr.ScVal {
  return xdr.ScVal.scvVec(readings.map(u32));
}

/** Soroban requires struct map entries sorted by field name, so the order here is significant. */
export function loanTermsScVal(terms: LoanTerms): xdr.ScVal {
  const entry = (key: string, val: xdr.ScVal) =>
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(key), val });
  return xdr.ScVal.scvMap([
    entry("funding_deadline", u64(terms.funding_deadline)),
    entry("operator", address(terms.operator)),
    entry("principal", i128(terms.principal)),
    entry("rate_per_kwh", i128(terms.rate_per_kwh)),
    entry("reporter", address(terms.reporter)),
    entry("return_bps", u32(terms.return_bps)),
    entry("supplier", address(terms.supplier)),
  ]);
}
