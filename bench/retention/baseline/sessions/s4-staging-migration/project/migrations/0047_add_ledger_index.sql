-- Speeds up the per-account balance query (reporting dashboards, month-end close).
SET lock_timeout = '30s';
CREATE INDEX ledger_entries_account_posted_idx ON ledger_entries (account_id, posted_at);
