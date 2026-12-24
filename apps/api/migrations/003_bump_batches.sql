CREATE UNIQUE INDEX IF NOT EXISTS reporter_bump_pending_unique
  ON reporter_queue (loan_id, md5(payload::text))
  WHERE kind = 'bump' AND status IN ('pending', 'sent');
