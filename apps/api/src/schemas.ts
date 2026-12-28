import { PHASES } from "@solar/shared";

/**
 * JSON schemas for the REST API. Fastify validates requests with them, serialises responses with
 * them, and publishes them at /docs. Response fields missing here are dropped, which
 * app.test.ts guards against.
 */

const amount = { type: "string", description: "Token base units (7 decimals)" };
const energy = { type: "string", description: "Watt-hours" };
const time = { type: "integer", description: "Unix seconds, UTC" };
const text = { type: "string" };
const nullable = <T extends object>(schema: T) => ({ ...schema, nullable: true });
const dataSource = { type: "string", enum: ["vrm", "simulation"] };

type Properties = Record<string, object>;

function object(properties: Properties, optional: string[] = []) {
  return {
    type: "object",
    properties,
    required: Object.keys(properties).filter((key) => !optional.includes(key)),
  };
}

function named($id: string, properties: Properties) {
  return { $id, title: $id, ...object(properties) };
}

const ref = ($id: string) => ({ $ref: `${$id}#` });
const list = ($id: string) => ({ type: "array", items: ref($id) });

const report = {
  id: text,
  day: time,
  readings: { type: "array", items: { type: "integer" }, description: "24 hourly Wh readings" },
  wh_total: energy,
  submitted_at: time,
  tx_hash: nullable(text),
};

const week = {
  id: text,
  week: time,
  wh_total: energy,
  due: amount,
  paid: amount,
  outstanding: amount,
  tx_hash: nullable(text),
};

const loan = {
  id: text,
  terms: object({
    principal: amount,
    return_bps: { type: "integer", description: "Fixed return; 2500 is 25%" },
    rate_per_kwh: amount,
    funding_deadline: time,
    supplier: text,
    operator: text,
    reporter: text,
  }),
  manager: text,
  phase: { type: "string", enum: [...PHASES] },
  raised: amount,
  total_owed: amount,
  funded_at: time,
  first_day: time,
  next_week: time,
  total_invoiced: amount,
  total_paid: amount,
  total_claimed: amount,
  reward_index: text,
  reward_remainder: text,
  display_name: text,
  operator_name: text,
  town: text,
  country: text,
  latitude: nullable({ type: "number" }),
  longitude: nullable({ type: "number" }),
  description: text,
  photo_url: text,
  kit_description: text,
  vrm_site_id: text,
  data_source: dataSource,
  last_vrm_data_at: nullable(time),
  vrm_error: nullable(text),
  arrears: amount,
};

const position = {
  id: text,
  lender: text,
  contributed: amount,
  claimed: amount,
  claimable: amount,
  refunded: { type: "boolean" },
  display_name: text,
  phase: loan.phase,
  total_paid: amount,
  total_claimed: amount,
  funding_deadline: time,
  funded_at: time,
};

const publicConfig = {
  network: { type: "string", enum: ["testnet", "mainnet"] },
  networkPassphrase: text,
  rpcUrl: text,
  horizonUrl: text,
  contractId: text,
  reporterAddress: text,
  token: object({ code: text, issuer: text, sac: text }),
  explorerUrl: text,
};

const reporterStatus = {
  address: text,
  xlm_balance: { type: "string", description: "Stroops" },
  failures: {
    type: "array",
    items: object({
      id: { type: "integer" },
      kind: text,
      loan_id: text,
      day: nullable(time),
      week: nullable(time),
      last_error: text,
      updated_at: { type: "string", format: "date-time" },
    }),
  },
};

export const sharedSchemas = [
  named("Error", { error: text }),
  named("Config", publicConfig),
  named("Loan", loan),
  named("OperatorLoan", { ...loan, open_invoices: { type: "array", items: object(week) } }),
  named("Report", report),
  named("Week", week),
  named("Position", position),
  named("VictronComparison", {
    siteId: text,
    day: time,
    readings: report.readings,
    devices: {
      type: "array",
      items: object({ type: text, product: text, lastSeen: nullable(time) }),
    },
  }),
  named("VrmSiteCheck", {
    accessible: { type: "boolean" },
    location: nullable(object({ latitude: { type: "number" }, longitude: { type: "number" } })),
  }),
  named("ReporterStatus", reporterStatus),
];

const stellarAccount = { type: "string", pattern: "^G[A-Z2-7]{55}$" };
// Eighteen digits always fit PostgreSQL's BIGINT.
const loanId = { type: "string", pattern: "^\\d{1,18}$" };
const loanParams = object({ id: loanId });

const status = object({
  service: text,
  database: text,
  rpc: text,
  vrm: text,
  network: text,
  token: text,
});

const loanMetadata = object(
  {
    display_name: { type: "string", minLength: 1, maxLength: 200 },
    operator_name: { type: "string", maxLength: 200 },
    town: { type: "string", maxLength: 200 },
    country: { type: "string", maxLength: 200 },
    latitude: { type: "number", minimum: -90, maximum: 90 },
    longitude: { type: "number", minimum: -180, maximum: 180 },
    description: { type: "string", maxLength: 5000 },
    photo_url: {
      type: "string",
      maxLength: 2000,
      // The URL is placed in a CSS url(), so quotes, brackets, and whitespace are refused.
      pattern: "^(https?://[^\\s\"'()\\\\<>]+)?$",
    },
    kit_description: { type: "string", maxLength: 5000 },
    vrm_site_id: { type: "string", pattern: "^\\d{1,18}$" },
    data_source: dataSource,
  },
  ["latitude", "longitude", "data_source"],
);

/** Builds a responses block: the success schema plus the documented error statuses. */
function responses(success: object, errors: number[] = [], code = 200) {
  return {
    [code]: success,
    ...Object.fromEntries([400, ...errors].map((error) => [error, ref("Error")])),
  };
}

const admin = { tags: ["admin"], security: [{ bearerAuth: [] }] };
const adminErrors = [401, 403, 503];

export const routes = {
  config: {
    tags: ["public"],
    summary: "Network, contract, and token this deployment is pinned to",
    response: responses(ref("Config")),
  },
  health: {
    tags: ["public"],
    summary: "Status of the database, Stellar RPC, and VRM",
    response: { 200: status, 503: status },
  },
  ready: {
    tags: ["public"],
    summary: "Whether loans have been indexed since the API started",
    response: { 200: object({ ready: { type: "boolean" } }), 503: ref("Error") },
  },
  loans: { tags: ["public"], summary: "All loans", response: responses(list("Loan")) },
  loan: {
    tags: ["public"],
    summary: "One loan",
    params: loanParams,
    response: responses(ref("Loan"), [404]),
  },
  reports: {
    tags: ["public"],
    summary: "Daily energy reports, newest first",
    params: loanParams,
    response: responses(list("Report")),
  },
  weeks: {
    tags: ["public"],
    summary: "Weekly invoices, oldest first",
    params: loanParams,
    response: responses(list("Week")),
  },
  energy: {
    tags: ["public"],
    summary: "Hourly VRM production for charts, cached for 15 minutes",
    params: loanParams,
    querystring: object({ from: time, to: time }),
    response: responses({ type: "array", items: object({ timestamp: time, wh: energy }) }, [404]),
  },
  victron: {
    tags: ["public"],
    summary: "Victron's own solar readings for one day, to compare with the signed report",
    params: object({ id: loanId, day: { ...time, minimum: 0 } }),
    response: responses(ref("VictronComparison"), [404, 409, 502]),
  },
  positions: {
    tags: ["public"],
    summary: "A lender's positions with claimable amounts read from the contract",
    params: object({ address: stellarAccount }),
    response: responses(list("Position")),
  },
  operatorLoans: {
    tags: ["public"],
    summary: "An operator's loans with their unpaid invoices",
    params: object({ address: stellarAccount }),
    response: responses(list("OperatorLoan")),
  },
  challenge: {
    tags: ["auth"],
    summary: "Create a single-use SEP-53 sign-in message, valid for five minutes",
    body: object({ wallet: stellarAccount }),
    response: responses(object({ id: text, message: text, expires_at: time }), [403]),
  },
  login: {
    tags: ["auth"],
    summary: "Exchange a signed challenge for a one-hour admin token",
    body: object({
      id: { type: "string", maxLength: 64 },
      wallet: stellarAccount,
      signature: { type: "string", maxLength: 200, description: "Base64 ed25519 signature" },
    }),
    response: responses(object({ token: text }), [401, 403]),
  },
  saveMetadata: {
    ...admin,
    summary: "Save a loan's off-chain details; loan manager only",
    params: loanParams,
    body: loanMetadata,
    response: responses(ref("Loan"), [...adminErrors, 404, 502]),
  },
  checkVrm: {
    ...admin,
    summary: "Check that the platform can read a VRM installation, and where it is",
    params: object({ siteId: loanMetadata.properties.vrm_site_id! }),
    response: responses(ref("VrmSiteCheck"), [...adminErrors, 502]),
  },
  reporter: {
    ...admin,
    summary: "Reporter balance and unresolved queue problems",
    response: responses(ref("ReporterStatus"), adminErrors),
  },
  queueReport: {
    ...admin,
    summary: "Queue one day's report; loan manager only",
    params: object({ id: loanId, day: time }),
    response: responses(object({ status: text }), [...adminErrors, 404, 409], 202),
  },
};
