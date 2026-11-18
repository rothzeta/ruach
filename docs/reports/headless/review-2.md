task: headless-review-2
role: reviewer
status: complete
outcome: "Changes requested. D1 is closed. O1 to O5 are dispositioned honestly. B1 is only partly closed: ended runs, single-process reused groups and impostor supervisors are now handled, but a reused process group whose unrelated leader has children is still reported as running, and stop still killed it in a reproduction. No other regressions found."
reviewed_revision: 003d75e5c979099a5f618c55c6cd017d371e6bba
tested_revision: 003d75e5c979099a5f618c55c6cd017d371e6bba
artifacts:
  - docs/reports/headless/review-2.md
  - docs/reports/headless/review-1.md
  - "Reviewed: git diff bf40173..003d75e (e51c754 fix, 003d75e docs), plus docs-only 9c755d2 for just check"
verification:
  - "Scratch detached worktree at 003d75e with every skill's deps installed (removed afterwards). All runs serialized with flock /tmp/ruach-heavy.lock"
  - "bun test (skills/ruach-herdr): 359 pass, 0 fail, 9 files"
  - "just check at 003d75e: exit 0"
  - "bun run test (root): 101 pass, 0 fail, 10 files"
  - "bun run release-check: 'Release v0.7.1: package, plugin, marketplace, agents and changelog verified', exit 0"
  - "just check at 9c755d2 (adds only the impl-a-3 assignment and handoff): exit 0"
  - "Reproduction R1 (observe.ts at 003d75e, scratch fixture, no model): an unrelated setsid group (bash leader plus two sleep children) stands in for a reused pgid. The record has pid = pgid = that leader, started_at 60 s ago, a dead supervisor_pid and no recorded end. status reported state running. stop exited 0 with recorded_by_stop true, killed both children, and the unrelated leader then exited"
  - "Not run: live paid runs; anything off Linux"
review:
  - "Blocking: B1-residual, a reused process group with children (observe.ts:132-136, 151-155, 364, 667-671)"
  - "Optional: N1 stale stop text in headless.md:72; N2 empty pid file read as a stale lock; N3 hard-coded clock tick rate"
  - "Closed: D1; O2; O3; O5. Documented honestly as known limits: O1 (partial), O4"
discoveries:
  - "The kernel does not reuse a pid number while a process group with that id still has members. So when a group's leader (pid == pgid) is absent, the remaining members are genuine survivors of this run. When the leader is present but did not start with the run, the whole group is foreign. This gives a precise ownership rule with no per-member guessing."
blockers: []

# Review headless/review-2

Reviewed code revision: `003d75e` (fix `e51c754`, docs fix `003d75e`), against review-1's `bf40173`. HEAD `9c755d2` adds only the impl-a-3 assignment and handoff; it was checked with `just check`. The acceptance conditions are unchanged from review-1.

## Dispositions of review-1 findings

| Finding | Disposition | Evidence |
|---|---|---|
| B1 stale pgid or pid | **Partly closed** (see below) | Ended runs are now inert: `ended()` makes `stop` signal nothing. The supervisor must have this run's `run.json` path in its cmdline and must have started with the run. A single-process reused group fails the founder start-time check. The four new tests in `headless-liveness.test.ts` cover these cases with real unrelated processes, and their oracles (the stranger is still alive, the run reads `lost`) are independent of the implementation. |
| Residual 15 s start window | Acceptable | A reuse inside 15 s of start needs the pid space (pid_max 4194304 here) to wrap within that time. It is documented. |
| D1 `just check` | Closed | Exit 0 at both `003d75e` and `9c755d2`. |
| O1 journal lock race | Partly fixed; honestly documented | A lock with no pid is held for 5 s (`observe.ts` claimJournal). The remaining simultaneous-reclaim race is listed under "Known limits". See also N2. |
| O2 timer overflow | Closed | Durations above 2^31−1 ms exit 2 in `headless.ts` `duration` and in observe.ts. Tests cover `600h` for `--budget`, `--stall`, `--interval`, `--timeout` and `--grace`. |
| O3 worktree_state | Closed | The state is `unknown` while worktree creation is in flight or has failed, and `created` only after it succeeds. Exit 4 is kept because the outcome is uncertain. Test at `headless-start.test.ts:361`. |
| O4 concurrent writers and stop grace | Grace wait fixed; race documented | `stop` waits `max(--grace, 10 s) + 3 s` for the supervisor. The unlocked writers are listed under "Known limits". |
| O5 docs and environment | Closed | The CHANGELOG now covers start, the supervisor and Agy being blocked by the 1.4.7 pin versus 1.5.11. `DEPENDENCY_UNAVAILABLE` is documented. The test fails early with the install instruction. `status --journal` is honored. |

## Blocking

### B1-residual. A reused group whose leader has children is still treated as the run's

- **Location:** `skills/ruach-herdr/scripts/observe.ts`
  - `:132-136` (`belongs`);
  - `:151-155` (`ownGroup`);
  - `:364` (liveness);
  - `:667-671` (`stop` `hit`).
- **Problem:**
  - Only the leader (pid == pgid) gets the founder check, "started within 15 s of the record". Every other member passes when it started after `started_at`, and in a group created after reuse every member did.
  - So when an unrelated process takes over the old pgid number and has children (a shell job, a launcher with workers), `ownGroup` returns the children as verified members.
  - `status` then reports a dead or lost run as `running`, and `stop` signals those children one by one.
- **Why it matters:** The review-1 condition "no stale-pgid or wrong-process kill hazards" still fails in the common case where the reusing process has children. The new tests use only single-process strangers, so they cannot detect this.
- **Evidence:** Reproduction R1 (verification list).
  - The record's pid and pgid point to the leader of an unrelated `setsid bash -c 'sleep 301 & sleep 302 & wait'` group; `started_at` is 60 s ago, `supervisor_pid` is dead and no end is recorded.
  - `status` printed `"state":"running"`.
  - `stop --grace 300ms` exited 0 with `recorded_by_stop: true`.
  - Both sleep children were killed, and the unrelated leader then exited.
- **Suggested direction:**
  - Decide group ownership from the leader:
    - if the process `pgid` is alive and fails the founder check, the whole group is foreign, so it has no members and is never signalled;
    - if the leader is absent, the remaining members cannot belong to a reused group, because the kernel keeps the number reserved while they exist, and the per-member start-time check suffices.
  - Add a regression test with a stranger group that has children, asserting that both the leader and the children survive `stop` and that `status` reads `lost`.

## Optional

- **N1. Stale stop text** (`skills/ruach-herdr/references/headless.md:72`).
  - It still says leftover processes get "SIGTERM to the whole group" and "Stopping a run that already ended succeeds and signals only stragglers".
  - The new paragraph at `:35` and the code (`ended()`) now signal nothing for an ended run, and only verified members otherwise.
  - Direction: align `:72` with `:35`.
- **N2. Empty pid file read as a stale lock** (`observe.ts:556`).
  - `Number('')` is `0`, which is a safe integer. A lock whose `pid` file exists but is still empty (between create and write in `journal.ts:46`) is therefore judged not live and removed, bypassing the new 5 s claim allowance.
  - It is a tiny window, in the same class as the documented O1 limit.
  - Direction: treat a pid of 0 like a missing pid.
- **N3. Hard-coded clock tick rate** (`observe.ts:109`).
  - `TICKS_PER_SECOND = 100` assumes USER_HZ is 100, which holds on mainstream Linux builds.
  - Acceptable. A comment noting the assumption would do, or read it from `getconf CLK_TCK` once.

No other regressions found in the new code: timer limits, worktree_state, the stop grace wait, `sameFile` record matching, `status --journal`.

## Not verified

- Live OpenCode and Agy runs; behavior off Linux, where the start-time checks are skipped by design.
