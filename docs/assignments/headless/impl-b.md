# Assignment headless/impl-b (role: implementer)
Task id: headless-impl-b. Workspace: this worktree, branch ruach/headless-impl-b, based on ruach/headless-architect (commit 919a961, holds ADR-0002 and the plan).

Outcome: observers `status`, `watch`, `stop` for headless runs plus documentation, per ADR-0002 and docs/design/headless-placement-plan.md ("Run directory and record", "status", "watch", "Process lifecycle" stop part, "Consumer version pinning").
Context: requirement /opt/dev/snakeexp/.orchestra/briefs/RUACH-HEADLESS.md (read only; never write under /opt/dev/snakeexp). AGENTS.md, CONTRIBUTING.md, ADR-0001 apply. Owner decisions: ADR-0002 is accepted by the Coordinator on the owner's delegation (change its Status line accordingly, with date 2026-11-18); Codex-queue forwarding of headless events is deferred (waiting.ts stays functionally unchanged). Unit A (parallel, other worktree) builds start/supervise and defines RunRecord in contracts.ts; you work against the frozen run.json schema in the plan and may use an identical local type copy, noted for removal at integration.

Scope: scripts/observe.ts (new: status, watch, stop, exporting main(argv)), scripts/journal.ts (new; move hash/save/claim from waiting.ts unchanged), the import change in scripts/waiting.ts only, tests/headless-observe.test.ts; docs: SKILL.md, references/headless.md (new), the ADR-0002 amendments in references/waiting.md and root AGENTS.md, ADR-0002 status, skill package.json version bump to 0.3.0, CHANGELOG.md entry (Unreleased; do not tag or release). Do not edit headless.ts, supervise.ts, worker.ts, adapters.

Acceptance: Unit B cases in the plan's test plan pass: status fields; watch fires on exit, stall, over-budget and hand-back; no duplicate event after watcher restart; stop kills the whole process group leaving no descendants; HERDR_ENV unset; existing waiting tests pass unchanged.

Verification: write failing tests first with fake CLIs/processes; run your test file then `bun test` in skills/ruach-herdr, and `just check` at the repo root. Shared host: serialize heavy runs with `flock /tmp/ruach-heavy.lock <cmd>`; no live paid runs. Report exact commands, revision tested and results.
Restrictions: no new dependencies, no global harness settings, no merge or push. Disposable files in the OS temp dir.

Scope changes: stop and justify in the report.

Handoff: copy this assignment unchanged to docs/assignments/headless/impl-b.md in your worktree, write docs/reports/headless/impl-b.md using the ruach-handoff skill, validate with its validator (--repo), commit both.
