task: headless-review-1
role: reviewer
status: complete
outcome: "Changes requested. One blocking code finding (stop and the liveness checks trust a recorded pgid or pid after it may have been reused, and stop killed an unrelated process group in a reproduction). One blocking delivery finding (just check fails at branch HEAD 8adc557 on a link in the impl-a-2 handoff). Five optional findings. The other acceptance conditions are met."
reviewed_revision: bf40173ab888e6ca852d82dc7358a22cd8ecaa6f
tested_revision: bf40173ab888e6ca852d82dc7358a22cd8ecaa6f
artifacts:
  - docs/reports/headless/review-1.md
  - "Reviewed: git diff 919a961..bf40173, plus docs-only 8adc557"
verification:
  - "flock bun test (skills/ruach-herdr, fresh worktree at 8adc557, code identical to bf40173): 346 pass, 1 fail. The failure is 'status reports a running worker with every field' (validator.ok false). Cause: the sibling skills/ruach-handoff had no installed deps, so the validator returned DEPENDENCY_UNAVAILABLE. Disposition: environment-blocked, not a regression"
  - "After bun install --frozen-lockfile in skills/ruach-handoff: bun test tests/headless-observe.test.ts tests/headless-start.test.ts -> 51 pass, 0 fail"
  - "just check at bf40173 (scratch detached worktree, all skill deps installed): exit 0"
  - "just check at HEAD 8adc557: exit 1 'Broken target in docs/reports/headless/impl-a-2.md: role'. Disposition: regression introduced by the docs-only commit"
  - "Reproduction B1 (scratch fixture, no model): a run.json with ended_at set and pgid set to an unrelated setsid sleep. observe.ts stop exited 0 and killed the unrelated process. status reported a lost run (dead supervisor_pid) as state running, stalled, over_budget"
  - "Reproduction O2: duration('600h') = 2160000000. supervise.ts with that budget printed TimeoutOverflowWarning and recorded end_reason budget within about 1 s"
  - "Not run: bun run test at the root, release-check, live paid runs (excluded by the assignment)"
review:
  - "Blocking: B1 stale pgid or pid trust in stop and liveness; D1 just check fails at HEAD"
  - "Optional: O1 journal lock reclaim race; O2 budget timer overflow; O3 worktree_state misreported when createWorktree fails; O4 unlocked concurrent run.json writers; O5 docs, changelog and test environment gaps"
discoveries:
  - "The ruach-herdr suite depends on the sibling ruach-handoff skill's installed deps (validator). In a fresh worktree, one test fails until that skill is installed. Document this, or have the test install it."
  - "On this host pid_max is 4194304, so pid reuse is slow but unbounded over long-lived run directories"
blockers: []

# Review headless/review-1

Reviewed revision: `bf40173` on `ruach/headless-impl-a`, the whole change against `919a961`. `8adc557` adds only the impl-a-2 assignment and handoff; it was checked for `just check` only.

## Acceptance conditions

| Condition | Result |
|---|---|
| ADR-0002 resolves prompt-at-launch; Herdr placements unchanged | Met. `worker.ts:199-210` dispatches before any Herdr probe. The Herdr parser is unchanged and still rejects `--assignment`/`--runs`/`--budget` (tests `headless-start.test.ts:305`). Existing worker and waiting tests pass. |
| start: route reuse, stdin closed, own group, budget, no Herdr, complete record, no secrets | Met, except O2 and O3. Argv is redacted to `<launch-instruction>`. The assignment bytes are only in the 0600 copy. `RUACH_HEADLESS_LAUNCH` is deleted before the child env is built (`supervise.ts:43-48`). `HERDR_*` is stripped in both the launcher and the supervisor. |
| status fields, JSON and table, log tail only | Met (`observe.ts:437-485`). Liveness is wrong under pid reuse (B1). |
| watch: one event, the four types, no duplicate after restart, waiting.ts unchanged | Met under a single watcher. `journal.ts` matches the removed code verbatim. Concurrent watchers can break the lock (O1). |
| stop kills the group, records it, no wrong-process kill | **Not met** (B1). |
| No retry, fallback, merge or global writes; skills self-contained | Met. SKILL.md and headless.md name docs only in code spans. |
| Tests behavior-based; version pinning; Agy blocked documented honestly | Met. The tests use fake CLIs and real process groups, and their oracles do not come from the implementation. `--require-version` and `skill_version` are present. Agy blocked is honest in the impl-a-2 report, the plan (D1) and headless.md ("gated by its exact version pin"), but missing from the CHANGELOG (O5). |

## Blocking

### B1. stop and liveness trust a recorded pgid or pid that may have been reused

- **Location:**
  - `skills/ruach-herdr/scripts/observe.ts:593-610` (stop);
  - `:100-105` (`workerAlive`), `:107-112` (`supervisorAlive`), `:297-301` (`observeRun`).
- **Problem:**
  - `stop` sends SIGTERM and then SIGKILL to `-pgid` whenever any live process has that pgid. This includes runs whose end the supervisor already recorded, after which no legitimate member can remain, because the supervisor SIGKILLs the group on exit (`supervise.ts:98`).
  - Once the group is gone, the pgid number can be reused. A shell job leader or any `setsid` process has pgid = pid.
  - `workerAlive` checks only that the pid's current pgid equals the recorded pgid, which is always true for a reused group leader. The headless.md claim that this "guards against pid reuse" holds only for non-leader pids.
  - `supervisorAlive` accepts any process whose cmdline contains `supervise`, so a dead run's supervisor pid reused by another run's supervisor is treated as its own. `stop` would then SIGTERM, and so stop, the other run.
- **Why it matters:** The assignment requires "no stale-pgid or wrong-process kill hazards". On a shared host, `stop` on an old run directory can kill an unrelated user's process tree. A lost run can also show as `running` forever, with false stall and over-budget events and no `drained` exit.
- **Evidence:** Reproduction from the verification list. With `ended_at` set and `pgid` set to an unrelated `setsid sleep 300`, `observe.ts stop --name old` printed `action: stopped`, exited 0, and the unrelated process was dead. `status` reported the same pgid under a dead `supervisor_pid` as `state: running`. impl-b.md also states that member start times are not compared.
- **Suggested direction:**
  - Do not group-signal when the supervisor recorded the end (`ended_at` set and `end_reason !== 'lost'`).
  - For liveness and `stop`, accept a pid or group member only if its `/proc/<pid>/stat` starttime (field 22, plus boot time) is not earlier than the record's `started_at`.
  - Match the supervisor by the record path in its cmdline, not by the substring `supervise`.
  - Add a test with an unrelated `setsid` group that reuses the recorded pgid.

### D1. `just check` fails at branch HEAD 8adc557

- **Location:** `docs/reports/headless/impl-a-2.md:24`.
- **Problem:** The Agy rule-include text (`@[..]` immediately followed by `(role)`) is parsed as a relative Markdown link. `scripts/check.ts:39` matches a closing bracket followed by an opening parenthesis even inside code spans, and a backslash escape does not help: `Broken target in docs/reports/headless/impl-a-2.md: role`. The same check passes at bf40173.
- **Why it matters:** The delivered branch tip fails a required check.
- **Suggested direction:** Reword it so that no closing bracket is immediately followed by an opening parenthesis (for example "the `@[..]` role include"), then re-run `just check`.

## Optional

- **O1. Journal lock reclaim race** (`observe.ts:488-509`, `journal.ts:40-46`).
  - `claim()` creates the lock directory before it writes `pid`. A second watcher in that window reads no pid, treats the lock as stale, removes it and claims it.
  - There is also a window between reading a stale pid and `rmSync`, so a watcher can remove a lock that was just claimed.
  - Two watchers can then both journal and print the same event.
  - Direction: treat a missing or unreadable pid as live unless the lock is older than a few seconds, or reclaim by an atomic rename.
- **O2. Budget timer overflow** (`supervise.ts:90`, `headless.ts:39-43`).
  - A budget above 2^31−1 ms (about 596 h) fires after 1 ms, and the run is killed at once and recorded as `budget` (reproduced with 600h).
  - Direction: reject budgets above the limit, or re-arm the timer in chunks. The same applies to `--interval`/`--timeout`/`--stall` sleeps in observe.ts.
- **O3. Worktree state misreported** (`headless.ts:176-179, 292`).
  - `created = true` is set before `createWorktree`. A creation failure therefore reports `worktree_state: created` and exit 4 ("failure after the worktree exists") when no worktree exists.
  - Direction: set it only after `createWorktree` returns, keeping a separate flag for the runs directory.
- **O4. Unlocked concurrent writers of run.json** (`observe.ts:185-194, 614-621`).
  - `status`/`watch` (`endLost`) and `stop` each read, modify and write the record. If they race after the supervisor dies, the last writer wins (`lost` or `stopped`), and a watcher can journal two different `exit` events for one run.
  - Separately, `stop --grace` is not passed to the supervisor, whose grace is fixed at 10 s. With a short `--grace`, `stop` can return `end_reason: null, recorded_by_stop: false` while the supervisor is still finishing.
  - Low impact. Document it, or make `stop` wait for the supervisor's own grace.
- **O5. Docs and environment gaps.**
  - `CHANGELOG.md:7` describes only the observers. It omits `start --placement process` and the supervisor, and does not say that Agy process placement is blocked on this host by the 1.4.7 pin versus the installed 1.5.11.
  - headless.md says the validator is `"unavailable"` only when the sibling skill is absent. When the skill is installed without deps, the result is `{ok:false, codes:[DEPENDENCY_UNAVAILABLE]}`, which also makes the status test fail in a fresh checkout.
  - `status` shows journal events only from the default `<runs>/events.json` (`observe.ts:465`), not from a custom `--journal`.

## Not verified

- Live OpenCode and Agy behavior of `run --agent` and `-p`; approval-prompt behavior in headless mode.
- `bun run test` at the root and release-check.
- Behavior off Linux (the `/proc` fallbacks).
