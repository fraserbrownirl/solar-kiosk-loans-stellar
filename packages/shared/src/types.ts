export const PHASES = ["Funding", "Funded", "Disbursed", "Active", "Repaid", "Refunding"] as const;

export type Phase = (typeof PHASES)[number];
export type NetworkName = "testnet" | "mainnet";
export type EnergyDataSource = "vrm" | "simulation";

export interface TokenConfig {
  code: string;
  issuer: string;
  sac: string;
}

export interface PublicConfig {
  network: NetworkName;
  networkPassphrase: string;
  rpcUrl: string;
  horizonUrl: string;
  contractId: string;
  reporterAddress: string;
  token: TokenConfig;
  explorerUrl: string;
}

export interface LoanTerms {
  principal: string;
  return_bps: number;
  rate_per_kwh: string;
  funding_deadline: number;
  supplier: string;
  operator: string;
  reporter: string;
}

export interface Loan {
  id: string;
  terms: LoanTerms;
  manager: string;
  phase: Phase;
  raised: string;
  total_owed: string;
  /** Unix seconds when the raise filled, or 0. Starts the disbursement window. */
  funded_at: number;
  first_day: number;
  next_week: number;
  total_invoiced: string;
  total_paid: string;
  total_claimed: string;
  reward_index: string;
  reward_remainder: string;
}

export interface LoanMetadata {
  display_name: string;
  operator_name: string;
  town: string;
  country: string;
  latitude: number | null;
  longitude: number | null;
  description: string;
  photo_url: string;
  kit_description: string;
  vrm_site_id: string;
  data_source: EnergyDataSource;
  last_vrm_data_at: number | null;
  vrm_error: string | null;
}

export interface LoanView extends Loan, LoanMetadata {
  arrears: string;
}

export interface PositionView {
  id: string;
  lender: string;
  contributed: string;
  claimed: string;
  claimable: string;
  refunded: boolean;
  display_name: string;
  phase: Phase;
  total_paid: string;
  total_claimed: string;
  funding_deadline: number;
  funded_at: number;
}

export interface OperatorLoanView extends LoanView {
  open_invoices: WeekView[];
}

export interface ReportView {
  id: string;
  day: number;
  readings: number[];
  wh_total: string;
  submitted_at: number;
  tx_hash: string | null;
}

/** Victron's own solar figures for one UTC day, for comparison with the signed report. */
export interface VictronComparison {
  siteId: string;
  day: number;
  readings: number[];
  devices: Array<{ type: string; product: string; lastSeen: number | null }>;
}

/** What the platform can read from a VRM installation, checked before a loan is created. */
export interface VrmSiteCheck {
  accessible: boolean;
  /** Null when the installation has no location, or the owner hides it from the platform. */
  location: { latitude: number; longitude: number } | null;
}

export interface WeekView {
  id: string;
  week: number;
  wh_total: string;
  due: string;
  paid: string;
  outstanding: string;
  tx_hash: string | null;
}

export interface EnergyPoint {
  timestamp: number;
  wh: string;
}

export interface ReporterStatus {
  address: string;
  xlm_balance: string;
  failures: Array<{
    id: number;
    kind: string;
    loan_id: string;
    day: number | null;
    week: number | null;
    last_error: string;
    updated_at: string;
  }>;
}

export interface LoanMetadataInput {
  display_name: string;
  operator_name: string;
  town: string;
  country: string;
  latitude?: number;
  longitude?: number;
  description: string;
  photo_url: string;
  kit_description: string;
  vrm_site_id: string;
  data_source?: EnergyDataSource;
}
