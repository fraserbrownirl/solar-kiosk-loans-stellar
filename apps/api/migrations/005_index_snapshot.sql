-- funded_at starts the seven-day disbursement window, after which lenders can take refunds.
ALTER TABLE loans ADD COLUMN funded_at BIGINT NOT NULL DEFAULT 0;

-- An earlier decoder stored the phase of new loans as "0". The rebuild below restores real values.
UPDATE loans SET phase = 'Funding'
  WHERE phase NOT IN ('Funding', 'Funded', 'Disbursed', 'Active', 'Repaid', 'Refunding');
ALTER TABLE loans ADD CONSTRAINT loans_phase_check
  CHECK (phase IN ('Funding', 'Funded', 'Disbursed', 'Active', 'Repaid', 'Refunding'));

-- contract_id pins this database to one deployment, because loan IDs restart at 1 in each contract.
-- snapshot_ledger is the ledger of the last rebuild; events up to it only add history.
ALTER TABLE indexer_state ADD COLUMN contract_id TEXT;
ALTER TABLE indexer_state ADD COLUMN snapshot_ledger BIGINT;

-- Clearing the cursor makes the indexer rebuild every loan from the contract on its next run.
UPDATE indexer_state SET cursor = NULL;

-- Earlier state syncs erased the transaction links of reports and invoices; stored events have them.
UPDATE reports SET tx_hash = event.tx_hash FROM raw_events event
  WHERE reports.tx_hash IS NULL AND event.name = 'ReportSubmitted'
    AND event.loan_id = reports.id AND (event.data ->> 'day')::BIGINT = reports.day;
UPDATE weeks SET tx_hash = event.tx_hash FROM raw_events event
  WHERE weeks.tx_hash IS NULL AND event.name = 'WeekInvoiced'
    AND event.loan_id = weeks.id AND (event.data ->> 'week')::BIGINT = weeks.week;

CREATE INDEX positions_lender_idx ON positions (lender);
CREATE INDEX loans_operator_idx ON loans (operator);
