task: headless-impl-a-4
status: complete
candidate_revision: 3b68a8d927f2ac4304db944d74285c3fc8c58250
tested_revision: 3b68a8d927f2ac4304db944d74285c3fc8c58250
outcome: "B1-residual is closed: group ownership is decided from the leader, so a reused group with children is foreign. N1, N2 and N3 are done. Correction cycle 2 of 2."
artifacts:
  - skills/ruach-herdr/scripts/observe.ts
  - skills/ruach-herdr/references/headless.md
  - skills/ruach-herdr/tests/headless-liveness.test.ts
verification:
  - "Regression tests first: `bun test tests/headless-liveness.test.ts` failed 2 of 13 before the fix (reused group with leader and two children; empty lock pid file), 11 passed"
  - "After the fix: `bun test tests/headless-liveness.test.ts tests/headless-observe.test.ts tests/headless-start.test.ts`: 66 pass, 0 fail"
  - "flock /tmp/ruach-heavy.lock bun test (skills/ruach-herdr): 362 pass, 0 fail, 9 files"
  - "just check: exit 0; bun run test (root): 101 pass, 0 fail; bun run release-check: Release v0.7.1 verified"
  - "All run at 3b68a8d, one new commit on top of 9c755d2; no history rewrite"
  - "Not run: live paid runs, anything off Linux"
review: not-run
discoveries:
  - "ownGroup: a live process with pid == pgid that fails the founder check (not started within 15 s of started_at) makes the whole group foreign, so it has no members, is never signalled and the run reads lost. With the leader absent, members need only start no earlier than the run (2 s skew). Tests: stranger group with leader and two children (all three survive stop, status lost); orphans after the leader is killed are stopped, leaving no member in the group."
  - "N1: headless.md stop paragraph now matches the ended-run and verified-member behavior and the foreign-leader rule. N2: a lock pid of 0 or an empty pid file counts as missing (held for 5 s). N3: comment states the USER_HZ=100 assumption."
  - "Known remaining limits are unchanged and documented in headless.md: reuse inside 15 s of start, unlocked run.json writers, simultaneous stale-lock reclaim."
blockers: []
