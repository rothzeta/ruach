task: headless-impl-a-3
status: complete
candidate_revision: 003d75e5c979099a5f618c55c6cd017d371e6bba
tested_revision: 003d75e5c979099a5f618c55c6cd017d371e6bba
outcome: "B1 and D1 are closed, and O1 to O5 are addressed (O1 partly, with the residual race documented). Correction cycle 1 of 2."
artifacts:
  - skills/ruach-herdr/scripts/observe.ts
  - skills/ruach-herdr/scripts/headless.ts
  - skills/ruach-herdr/references/headless.md
  - skills/ruach-herdr/tests/headless-liveness.test.ts
  - CHANGELOG.md
verification:
  - "Regression tests written first: `bun test tests/headless-liveness.test.ts tests/headless-start.test.ts` failed 12 tests before the fix (28 pass), including the three reused-pgid stop/status cases and the impostor supervisor case"
  - "After the fix: `bun test tests/headless-liveness.test.ts tests/headless-start.test.ts tests/headless-observe.test.ts`: 63 pass, 0 fail"
  - "flock /tmp/ruach-heavy.lock bun test (skills/ruach-herdr, after bun install --frozen-lockfile in skills/ruach-handoff): 359 pass, 0 fail, 9 files"
  - "just check: exit 0"
  - "bun run test (root): 101 pass, 0 fail"
  - "bun run release-check: Release v0.7.1 verified"
  - "All run on a tree identical to 003d75e; the fixes are in e51c754 and the D1 fix in 003d75e (new commits, no history rewrite)"
  - "Not run: live paid runs, anything off Linux"
review: not-run
discoveries:
  - "B1: ended runs (end_reason not lost) are treated as having no live processes and stop signals nothing. For other runs a process counts only if its /proc start time is not earlier than started_at (2 s skew); the supervisor and group leader must also have started within 15 s of it. The supervisor is matched by the run's run.json path in its command line, not by the word supervise. stop signals the whole group only when every member is verified, otherwise the verified members individually. headless.md describes this and no longer claims the group check alone guards against reuse."
  - "A reuse that happens within 15 s of the run starting is not distinguishable by start time; that window is accepted."
  - "D1: reworded the Agy include sentence in docs/reports/headless/impl-a-2.md in a separate commit; just check passes."
  - "O2: durations above 2^31-1 ms are a usage error (exit 2) in start and in all observer options."
  - "O3: worktree_state is unknown while git worktree add is in flight or failed, created only after it succeeds; exit 4 is kept because the state is uncertain. No worktree was created in the test case."
  - "O5: CHANGELOG now describes start and the supervisor and that Agy process placement is blocked by the 1.4.7 pin vs the host's 1.5.11. headless.md documents the DEPENDENCY_UNAVAILABLE result and the install step; headless-observe.test.ts fails early with that instruction when skills/ruach-handoff has no dependencies. status honors --journal."
  - "O1: a lock with no pid is treated as held for 5 s. The remaining race (two watchers finding the same stale lock at once) is documented in headless.md as a known limit, with O4's unlocked run.json writers."
  - "O4: stop now waits for the supervisor's fixed 10 s grace (max of --grace and 10 s, plus 3 s) before signalling itself; documented that --grace does not shorten the supervisor's grace. The concurrent-writer race is documented, not fixed."
blockers: []
