# Assignment headless/review-1 (role: reviewer)
Review revision: branch ruach/headless-impl-a, candidate revision bf40173ab888e6ca852d82dc7358a22cd8ecaa6f (HEAD 8adc557 adds only docs/handoff). Your worktree is based on that branch. Diff against ruach/headless-architect (919a961) = the whole change; base of the repo is main (a66f7b8).

Requirement: /opt/dev/snakeexp/.orchestra/briefs/RUACH-HEADLESS.md (read only) and ADR-0002 + docs/design/headless-placement-plan.md in the worktree. Implementer reports: docs/reports/headless/impl-a.md, impl-b.md, impl-a-2.md.

Acceptance conditions to review against:
- ADR-0002 resolves the prompt-at-launch conflict; Herdr placements keep the no-prompt contract and behave identically (existing tests unchanged).
- `start --placement process`: reuses route resolution/worktree creation; opencode and agy non-interactive start with stdin closed, own process group, wall-clock budget, no Herdr dependency (HERDR_ENV unset, no herdr probe); run record complete (name, role, kind/model/effort, pid/pgid, redacted argv, log path, start/end, exit code, base SHA, worktree, branch); no secrets or assignment bytes in argv/record/logs it writes.
- `status`: JSON + short table, all requested fields, reads no transcript beyond log tail.
- `watch`: first event as one JSON line, exit 0; exit/stall/over-budget/hand-back; no duplicate after restart (journal identity reuse); waiting.ts behavior unchanged after the journal.ts move.
- `stop`: kills the whole process group, no orphans, records it; no stale-pgid or wrong-process kill hazards.
- No automatic retry/fallback/route change; no merges; no global settings writes; nothing outside the repo's skill/docs scope; skills self-contained (no skill->docs links).
- Tests are behavior-based (fake CLIs), not tautological; version pinning present. Agy pin intentionally untouched (blocked) - judge whether that is documented honestly.
Look especially for: race conditions in supervisor/journal, signal/escape handling, path/argv injection, file modes, doc-vs-code mismatches.

Verification you may run (shared host; serialize heavy runs with `flock /tmp/ruach-heavy.lock`): `bun install --frozen-lockfile` in skills/ruach-herdr, `bun test` there, `just check`. No live paid model runs. Do not modify the code under review.

Report: docs/reports/headless/review-1.md via ruach-handoff (validate with --repo), commit it; findings split blocking/optional with file:line evidence, plus verification commands/results and the reviewed revision. Do not merge or push.
