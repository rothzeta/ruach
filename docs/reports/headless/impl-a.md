task: headless-impl-a
status: complete
outcome: "`worker.ts start --placement process` launches OpenCode and Agy workers headlessly per ADR-0002 and the plan; status|watch|stop dispatch to ./observe main(argv) is wired."
artifacts:
  - skills/ruach-herdr/scripts/headless.ts
  - skills/ruach-herdr/scripts/supervise.ts
  - skills/ruach-herdr/scripts/worker.ts
  - skills/ruach-herdr/scripts/contracts.ts
  - skills/ruach-herdr/scripts/adapters/opencode.ts
  - skills/ruach-herdr/scripts/adapters/agy.ts
  - skills/ruach-herdr/tests/fixtures/fake-cli.ts
  - skills/ruach-herdr/tests/headless-start.test.ts
verification:
  - "bun test tests/headless-start.test.ts (skills/ruach-herdr): 27 pass, 0 fail, run 4 times, stable"
  - "flock /tmp/ruach-heavy.lock bun test (skills/ruach-herdr): 323 pass, 0 fail across 7 files; existing tests unchanged"
  - "flock /tmp/ruach-heavy.lock just check (root): exit 0 (check.ts and tsc clean) after bun install --frozen-lockfile in skills/ruach-handoff and ruach-harness-eval"
  - "Dispatch checked by hand with a throwaway scripts/observe.ts stub (deleted, not committed): `worker.ts status --runs /x` reached its main(argv) and returned its exit code"
  - "No live paid runs; Agy live launch not run (see discoveries)"
review: not-run
discoveries:
  - "Agy process start still fails at the exact 1.4.7 pin on the installed 1.5.11 (exit 3); pin untouched, Unit C owns it. The fake-cli agy help now also lists -p."
  - "worker.ts imports ./observe through a variable specifier (`const module = './observe'`) so tsc passes before Unit B's file exists; after integration replace with a literal `import('./observe')`."
  - "headless.ts re-implements the selection assembly of worker.ts (role file, route, repo/resources/catalogs) rather than refactoring worker.ts, to keep worker.ts edits minimal."
  - "The launch payload (exe, real argv, cwd, grace) goes to the supervisor in env RUACH_HEADLESS_LAUNCH, removed from the child env, so nothing with config content is written to disk. Kill grace after budget/stop is fixed at 10s (no start option)."
  - "`record.argv` for Agy has `<private-temp>` replaced with the real private dir path; the instruction stays `<launch-instruction>`."
  - "Process start does the kind check, the help probe (opencode `run --help` needs --standalone and --agent; agy --help needs -p) and prepare() before any mutation; the version check comes first."
  - "supervise.ts exports saveRecord (tmp+fsync+rename+fsync dir); Unit B may reuse or keep its own."
blockers: []

# Report headless/impl-a

Base 919a961 on ruach/headless-impl-a. Changes are committed on this branch (see `git log`).

## Behavior implemented
- Process branch in `worker.ts` before any Herdr probe; no `herdr` call or HERDR_* read; HERDR_* stripped from the supervisor and child env. `status|watch|stop` dispatch to `./observe` main.
- Options: requires `--runs`, `--assignment`, `--budget`; rejects `--temp-dir`, `--`, auto-review (exit 3), existing run name (exit 2, `run_exists`); `--require-version`; `--dry-run`. Herdr placements still reject these options as usage errors (tested).
- Order: validation, version, selection, unsupported-kind (exit 3, nothing created), help probe, prepare, worktreePlan, then dry-run exit or mutation: createWorktree, re-prepare, run dir 0700 with assignment.md 0600, output.log, private/, run.json, supervisor spawn, wait up to 5s for pid (else exit 4).
- Supervisor: own process group, stdin /dev/null, combined log, budget timer (TERM, then KILL after grace), SIGTERM/INT/HUP means `stopped`, SIGKILL of the group after the child exits to reap descendants, end fields recorded atomically.
- Adapters: `Plan.headless` for opencode (`run --standalone --agent <id> <instruction>`) and agy (`... -p <instruction>`); `RunRecord` in contracts.ts per the plan.

## Not covered
- Live OpenCode/Agy runs; SIGKILL escalation after the 10s grace (no fast knob); `lost` handling and stop (Unit B).

## Proposed doc text (for Unit B / Coordinator)
- references/headless.md: document the start options above, the run directory, `RUACH_HEADLESS_LAUNCH` being internal, and that the 10s kill grace is fixed.
- SKILL.md: qualify "sends no task prompt" to Herdr placements; add that process placement sends one fixed launch instruction naming the assignment copy.
