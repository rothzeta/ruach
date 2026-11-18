task: headless-review-3
role: reviewer
status: complete
outcome: "No blocking finding remains. B1-residual is closed. N1 to N3 are done. No regressions were found, and the original acceptance conditions are met apart from the live smoke and the Agy re-verification, which were never in scope for these reviews (Agy is documented as blocked)."
reviewed_revision: 3b68a8d927f2ac4304db944d74285c3fc8c58250
tested_revision: 3b68a8d927f2ac4304db944d74285c3fc8c58250
artifacts:
  - docs/reports/headless/review-3.md
  - docs/reports/headless/review-2.md
  - docs/reports/headless/review-1.md
  - "Reviewed: git diff 003d75e..3b68a8d; b2ff0e1 (docs only) checked with just check"
verification:
  - "Scratch detached worktree at 3b68a8d with every skill's deps installed (removed afterwards). All runs serialized with flock /tmp/ruach-heavy.lock"
  - "bun test (skills/ruach-herdr): 362 pass, 0 fail, 9 files"
  - "just check at 3b68a8d: exit 0; just check at b2ff0e1: exit 0"
  - "bun run test (root): 101 pass, 0 fail, 10 files"
  - "bun run release-check: 'Release v0.7.1: package, plugin, marketplace, agents and changelog verified', exit 0"
  - "Reproduction R1 against 3b68a8d: unrelated setsid group (bash leader plus two sleep children), pid = pgid = leader, started_at 60 s ago, dead supervisor_pid. status read lost and stop recorded nothing new; the leader and both children survived"
  - "Orphan case: the run's own leader was SIGKILLed after its children started, with the record started 1 s before. status read running; stop exited 0 with recorded_by_stop true, both children were killed and pgrep -g was empty"
  - "Orphans older than the record (leader killed, record written 3 s later): status read lost; stop left both children alive"
  - "Not run: live paid runs; anything off Linux"
review:
  - "Blocking: none"
  - "Closed: B1-residual; N1; N2; N3"
  - "Documented known limits, accepted and unchanged: reuse inside 15 s of start, unlocked concurrent run.json writers, simultaneous stale-lock reclaim, setsid descendants escape the group"
discoveries:
  - "The brief's live smoke (OpenCode and Agy runs observed by status, watch and stop) was not part of these reviews. Agy remains blocked by the 1.4.7 pin versus the host's 1.5.11 until an authorized re-verification."
blockers: []

# Review headless/review-3

Reviewed code revision: `3b68a8d` (one commit after `9c755d2`). HEAD `b2ff0e1` adds only the impl-a-4 assignment and handoff; `just check` passes there.

**No blocking finding remains.**

## B1-residual: closed

`skills/ruach-herdr/scripts/observe.ts`, `ownGroup` (lines 152-161), now decides group ownership from the leader:

- A live leader (pid == pgid) that fails the founder check makes the whole group foreign. Its children are included, and nothing is signalled.
- With the leader gone, the kernel keeps the number reserved while members exist, so members need only have started no earlier than the run.

This is the rule review-2 proposed. `workerAlive` and `supervisorAlive` keep their founder checks from `e51c754`.

My three reproductions against `3b68a8d` (details in the verification list) match the intended behaviour:

| Scenario | Expected | Observed |
|---|---|---|
| R1: reused group, foreign leader plus children | `lost`, nothing signalled | `lost`; leader and both children alive after `stop` |
| Run's own leader died, children remain | `running`; `stop` ends them | `running`; children killed, group empty, `stopped` recorded |
| Leaderless group whose members are older than the record | `lost`, untouched | `lost`; children alive after `stop` |

The new tests in `tests/headless-liveness.test.ts` exercise real process groups:

- a stranger group with two children, asserting that all three survive `stop` and the run reads `lost`;
- orphans after the leader is killed, asserting that no member of the group remains;
- an empty lock pid file.

Their oracles (process survival and `/proc` group membership) are independent of the implementation, and the impl-a-4 report records that two of them failed before the fix.

## N1 to N3: done

- **N1:** the `stop` paragraph in `references/headless.md` now says that an ended run signals nothing and that only verified members are signalled. It also states the foreign-leader rule, and it is consistent with the record section.
- **N2:** an empty pid file, or a pid of 0, counts as a lock still being claimed (`observe.ts:571`), and a test covers it.
- **N3:** a comment states the USER_HZ = 100 assumption.

## Regressions and overall acceptance

- The change is small (+10/−4 in observe.ts) and only narrows which processes count as members. All suites pass.
- The acceptance conditions from review-1 are met at `3b68a8d`:
  - ADR-0002, with Herdr placements unchanged;
  - start, run record and secrets handling;
  - status;
  - watch, including no duplicate after a restart;
  - stop, which now has no wrong-process kill in the reviewed scenarios;
  - no retry, fallback, merge or global writes;
  - behavior-based tests and version pinning.
- Remaining limits are documented in `references/headless.md` under "Known limits" and are not blocking: reuse within 15 s of start, unlocked concurrent record writers, simultaneous stale-lock reclaim, and descendants that call `setsid` escaping the group.
- The live smoke run from the requirement, and the Agy 1.5.x re-verification, remain outstanding outside these reviews.
