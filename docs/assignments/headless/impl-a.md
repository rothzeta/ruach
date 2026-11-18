# Assignment headless/impl-a (role: implementer)
Task id: headless-impl-a. Workspace: this worktree, branch ruach/headless-impl-a, based on ruach/headless-architect (commit 919a961, holds ADR-0002 and the plan).

Outcome: `worker.ts start --placement process` launches an OpenCode or Agy worker headlessly per ADR-0002 and docs/design/headless-placement-plan.md ("CLI surface", "Run directory and record", "Native command construction", "Process lifecycle").
Context: requirement /opt/dev/snakeexp/.orchestra/briefs/RUACH-HEADLESS.md (read only; never write under /opt/dev/snakeexp). AGENTS.md, CONTRIBUTING.md, ADR-0001 apply. Owner decisions: ADR-0002 is accepted (Unit B edits its status line); Codex-queue forwarding of headless events is deferred.

Scope: skills/ruach-herdr/scripts/{headless.ts,supervise.ts} (new), minimal edits to scripts/worker.ts (process branch before any Herdr probe; status|watch|stop dispatch to ./observe main(argv), which Unit B creates in parallel; until merge use a stub only if needed and do not commit a conflicting observe.ts), scripts/contracts.ts (Plan.headless, RunRecord exactly as in the plan), scripts/adapters/{opencode,agy}.ts, tests/fixtures/fake-cli.ts, tests/headless-start.test.ts. Do not edit observe.ts, journal.ts, waiting.ts, SKILL.md or references; propose doc text in your report. Do NOT change the Agy 1.4.7 version pin (Unit C, conditional, owns that).

Acceptance: the Unit A cases in the plan's test plan pass; existing ruach-herdr tests pass unchanged; Herdr placements behave identically; no herdr call or HERDR_ENV read on the process path (test with HERDR_ENV unset and no herdr on PATH).

Verification: write failing tests first; run `bun test tests/headless-start.test.ts` then `bun test` in skills/ruach-herdr, and `just check` at the repo root. Shared host: no live paid runs; serialize heavy runs with `flock /tmp/ruach-heavy.lock <cmd>`. Report exact commands, revision tested and results.
Restrictions: no new dependencies, no global harness settings, no automatic retry/fallback, no merge or push. Disposable files in the OS temp dir.

Scope changes: stop and justify in the report.

Handoff: copy this assignment unchanged to docs/assignments/headless/impl-a.md in your worktree, write docs/reports/headless/impl-a.md using the ruach-handoff skill, validate with its validator (--repo), commit both.
