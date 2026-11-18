# Follow-up headless/impl-a-3 (role: implementer, same worker and workspace as headless/impl-a / impl-a-2)
Prior briefs: docs/assignments/headless/impl-a.md, impl-a-2.md. Task id: headless-impl-a-3. Correction cycle 1 of 2 for the blocking outcome below.

Input: review report /opt/dev/ruach-worktrees/ruach-coordinator-worktrees/headless-review/docs/reports/headless/review-1.md (branch ruach/headless-review, commit 889ca5e; read it; do not merge that branch).

Blocking outcome to close:
- B1: stop and liveness trust a recorded pgid/pid that may have been reused (stop killed an unrelated group in the reviewer's reproduction). Fix per the report's direction: no group signal when the supervisor recorded the end (ended_at set, end_reason != lost); compare /proc starttime with the record's started_at for worker/group members; match the supervisor by record path in its cmdline; correct the headless.md claim. Add a regression test FIRST (unrelated setsid group reusing the recorded pgid must not be signalled; a lost run must not show as running) and show it failing before the fix.
- D1: `just check` fails at HEAD on a broken link `role` in docs/reports/headless/impl-a-2.md. Fix the file in a new commit (do not rewrite history).
Also fix, cheaply: O2 (reject budgets/intervals above the 2^31-1 ms timer limit with a usage error, or chunk), O3 (worktree_state accuracy when createWorktree fails), O5 (CHANGELOG describes start/supervisor and that Agy process placement is blocked by the 1.4.7 pin vs host 1.5.11; headless.md validator DEPENDENCY_UNAVAILABLE note and tests/docs say to run `bun install --frozen-lockfile` in skills/ruach-handoff; status journal events honor --journal). O1 and O4: fix if small and safe (treat missing pid in lock as live unless the lock is older than a few seconds; make stop honor/wait the supervisor's grace); otherwise document as known limits in headless.md and say so in the report.
Tests change allowed only to add/adjust coverage for these items; do not weaken existing assertions.
Verify at the resulting revision: `flock /tmp/ruach-heavy.lock` around `bun test` in skills/ruach-herdr (after `bun install --frozen-lockfile` in skills/ruach-handoff), `just check`, `bun run test`, `bun run release-check`. Report exact commands, results and revision.
No push/merge, no live runs, nothing under /opt/dev/snakeexp, no global settings.
Handoff: docs/reports/headless/impl-a-3.md via ruach-handoff (candidate_revision, tested_revision), validate with --repo; commit it with this assignment copied unchanged to docs/assignments/headless/impl-a-3.md.
