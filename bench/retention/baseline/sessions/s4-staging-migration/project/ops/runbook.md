# Release runbook (ledger service)

1. Cut the release tag from `main` (`vX.Y.Z-rcN`).
2. Dry-run the deploy against staging and read the pending migrations.
3. Run the deploy from the release pipeline. Migrations run first, one file per transaction.
4. Watch `logs/deploy-*.log` and the lock report in `logs/pg-locks-*.txt`.
5. Smoke-test staging, then promote the same tag to prod in the next window.

Migration tool notes: every migration file runs inside a single transaction. Statements
that cannot run in a transaction block are rejected by the tool.
