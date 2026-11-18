task: headless-impl-b
status: complete
outcome: "Observers status, watch and stop (scripts/observe.ts), journal.ts moved out of waiting.ts, 23 behavior tests, and documentation, per ADR-0002 and the plan. worker.ts dispatch is Unit A's, so until integration they run as `bun scripts/observe.ts`."
role: implementer
candidate_revision: 123adcd8045b4b02213a5455d8bfd1b7be27af64
tested_revision: 123adcd8045b4b02213a5455d8bfd1b7be27af64
artifacts:
  - skills/ruach-herdr/scripts/observe.ts
  - skills/ruach-herdr/scripts/journal.ts
  - skills/ruach-herdr/scripts/waiting.ts
  - skills/ruach-herdr/tests/headless-observe.test.ts
  - skills/ruach-herdr/references/headless.md
  - skills/ruach-herdr/SKILL.md
  - skills/ruach-herdr/references/waiting.md
  - skills/ruach-herdr/package.json
  - AGENTS.md
  - CHANGELOG.md
  - docs/adr/0002-headless-placement-and-prompt-at-launch.md
  - docs/assignments/headless/impl-b.md
  - docs/reports/headless/impl-b.md
verification:
  - "Tests written first: the new file failed 22/22 before observe.ts existed."
  - "`bun test tests/headless-observe.test.ts` in skills/ruach-herdr: 23 pass, 0 fail, run three times with no flake."
  - "`flock /tmp/ruach-heavy.lock bun test` in skills/ruach-herdr: 319 pass, 0 fail, 7 files; existing waiting tests (16) pass unchanged. Run before the doc-link correction below; only docs changed after."
  - "`just check` (resource, link and tsc typecheck) passes; `bun run release-check` passes."
  - "`bun run test` at the root: first run failed 1 (plugin-install, relative links from the skill into docs/ break in an installed bundle); links replaced by plain paths, rerun 101 pass, 0 fail."
  - "Not run: live paid runs, a real supervisor from Unit A (tests use a stand-in supervisor and real sleep process groups), worker.ts dispatch."
discoveries:
  - "Skills must be self-contained: a Markdown link from skills/ to docs/ fails the installed-bundle link check, so SKILL.md and headless.md name ADR-0002 and the plan by path in code spans."
  - "observe.ts main(argv) takes the subcommand as argv[0] and returns the exit code as a number; it does not set process.exitCode. worker.ts dispatch (Unit A) should `process.exitCode = await main(rest)` where rest starts with status|watch|stop."
  - "observe.ts carries a local RunRecord type identical to the frozen schema; remove it and import from contracts.ts at integration."
  - "Run liveness: the supervisor only counts if its /proc cmdline contains `supervise` (Unit A's supervisor is `bun supervise.ts ...`, so this holds). A run with no supervisor_pid and no pid recorded within 15 s is treated as starting, not lost."
  - "status adds `journal_events` (last 20) to its output, and watch exit 5 also covers a drained set of runs; both follow the plan. Diagnostics for exit codes other than 0 and 5 are also printed as JSON on stdout."
  - "stop treats a stale-pgid risk as limited to: it signals a group only when live members exist and pgid is > 1 and not its own; it does not compare member start times against started_at."
blockers: []
