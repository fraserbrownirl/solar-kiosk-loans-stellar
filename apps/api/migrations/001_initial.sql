CREATE TABLE IF NOT EXISTS schema_migrations (
  name TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS loans (
  id BIGINT PRIMARY KEY,
  manager TEXT NOT NULL,
  phase TEXT NOT NULL,
  principal NUMERIC NOT NULL,
  return_bps INTEGER NOT NULL,
  rate_per_kwh NUMERIC NOT NULL,
  funding_deadline BIGINT NOT NULL,
  supplier TEXT NOT NULL,
  operator TEXT NOT NULL,
  reporter TEXT NOT NULL,
  raised NUMERIC NOT NULL DEFAULT 0,
  total_owed NUMERIC NOT NULL,
  first_day BIGINT NOT NULL DEFAULT 0,
  next_week BIGINT NOT NULL DEFAULT 0,
  total_invoiced NUMERIC NOT NULL DEFAULT 0,
  total_paid NUMERIC NOT NULL DEFAULT 0,
  total_claimed NUMERIC NOT NULL DEFAULT 0,
  reward_index NUMERIC NOT NULL DEFAULT 0,
  reward_remainder NUMERIC NOT NULL DEFAULT 0,
  display_name TEXT NOT NULL DEFAULT '',
  operator_name TEXT NOT NULL DEFAULT '',
  town TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '',
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  description TEXT NOT NULL DEFAULT '',
  photo_url TEXT NOT NULL DEFAULT '',
  kit_description TEXT NOT NULL DEFAULT '',
  vrm_site_id TEXT NOT NULL DEFAULT '',
  last_vrm_data_at BIGINT,
  vrm_error TEXT
);

CREATE TABLE IF NOT EXISTS positions (
  id BIGINT NOT NULL,
  lender TEXT NOT NULL,
  contributed NUMERIC NOT NULL DEFAULT 0,
  claimed NUMERIC NOT NULL DEFAULT 0,
  refunded BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (id, lender)
);

CREATE TABLE IF NOT EXISTS reports (
  id BIGINT NOT NULL,
  day BIGINT NOT NULL,
  readings JSONB NOT NULL,
  wh_total NUMERIC NOT NULL,
  submitted_at BIGINT NOT NULL,
  tx_hash TEXT,
  PRIMARY KEY (id, day)
);

CREATE TABLE IF NOT EXISTS weeks (
  id BIGINT NOT NULL,
  week BIGINT NOT NULL,
  wh_total NUMERIC NOT NULL,
  due NUMERIC NOT NULL,
  paid NUMERIC NOT NULL DEFAULT 0,
  tx_hash TEXT,
  PRIMARY KEY (id, week)
);

CREATE TABLE IF NOT EXISTS payments (
  event_id TEXT PRIMARY KEY,
  id BIGINT NOT NULL,
  operator TEXT NOT NULL,
  amount NUMERIC NOT NULL,
  total_paid NUMERIC NOT NULL,
  settled JSONB NOT NULL,
  tx_hash TEXT NOT NULL,
  ledger BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS claims (
  event_id TEXT PRIMARY KEY,
  id BIGINT NOT NULL,
  lender TEXT NOT NULL,
  amount NUMERIC NOT NULL,
  total_claimed NUMERIC NOT NULL,
  tx_hash TEXT NOT NULL,
  ledger BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS refunds (
  event_id TEXT PRIMARY KEY,
  id BIGINT NOT NULL,
  lender TEXT NOT NULL,
  amount NUMERIC NOT NULL,
  tx_hash TEXT NOT NULL,
  ledger BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS raw_events (
  id TEXT PRIMARY KEY,
  contract_id TEXT NOT NULL,
  name TEXT NOT NULL,
  loan_id BIGINT NOT NULL,
  topic JSONB NOT NULL,
  data JSONB NOT NULL,
  tx_hash TEXT NOT NULL,
  ledger BIGINT NOT NULL,
  ledger_closed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS indexer_state (
  singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton),
  cursor TEXT
);

INSERT INTO indexer_state (singleton, cursor) VALUES (TRUE, NULL) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS challenges (
  id TEXT PRIMARY KEY,
  wallet TEXT NOT NULL,
  origin TEXT NOT NULL,
  message TEXT NOT NULL,
  expires_at BIGINT NOT NULL,
  consumed_at BIGINT
);

CREATE INDEX IF NOT EXISTS challenges_wallet_idx ON challenges (wallet, expires_at);

CREATE TABLE IF NOT EXISTS reporter_queue (
  id BIGSERIAL PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('report', 'close_week', 'bump')),
  loan_id BIGINT NOT NULL,
  day BIGINT,
  week BIGINT,
  payload JSONB,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  signed_xdr TEXT,
  tx_hash TEXT,
  time_bounds BIGINT,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS reporter_report_pending_unique
  ON reporter_queue (loan_id, day)
  WHERE kind = 'report' AND status IN ('pending', 'sent');
CREATE UNIQUE INDEX IF NOT EXISTS reporter_week_pending_unique
  ON reporter_queue (loan_id, week)
  WHERE kind = 'close_week' AND status IN ('pending', 'sent');
CREATE INDEX IF NOT EXISTS reporter_queue_status_idx ON reporter_queue (status, id);

CREATE TABLE IF NOT EXISTS reporter_attempts (
  id BIGSERIAL PRIMARY KEY,
  queue_id BIGINT NOT NULL REFERENCES reporter_queue(id),
  outcome TEXT NOT NULL,
  detail TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
