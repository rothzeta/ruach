# Headless placement, status, watch and stop: plan

Assignment `headless/architect-1`. Requirement: snakeexp `RUACH-HEADLESS.md` (2026-11-18). Contract decision: [ADR-0002](../adr/0002-headless-placement-and-prompt-at-launch.md). Base: `502eaab`.

## Verified facts (2026-11-18, this host)

- `worker.ts` (737 lines) does selection → `prepare()` → optional `worktreePlan`/`createWorktree` (`spaces.ts`, plain `git worktree add`) → Herdr launch. Herdr probing (`executable('herdr')`, `HERDR_ENV`) happens after selection and before `prepare()`.
- The OpenCode adapter returns argv `['--standalone']`. Model, variant, agent (`default_agent` id, normally `build`), role instructions and skills travel in `OPENCODE_CONFIG_CONTENT`, verified against native readers. `opencode run --help` (v2.1.4) lists `--standalone`, `--agent`, `--model`, `--format` and a positional message.
- The Agy adapter returns `['--model', slug, '--add-dir', <private-temp>]`. It is **pinned to exactly 1.4.7**. The installed Agy is **1.5.11**, which has `-p/--print`, `--print-timeout`, `--effort` and `--output-format`. The Agy live smoke is therefore blocked until a 1.5.x re-verification (see Risks, D1).
- `waiting.ts` builds event IDs as `hash([...identity fields, seq, state])`. Its journal is written by `save()`: write `.partial`, fsync, rename, fsync dir. It uses a `claim()` lock directory with a `pid` file. None of these is exported.
- `process.ts run()` already spawns helpers `detached` (own process group) and kills `-pid`.
- `install.ts` pins consumer snapshots by release tag, with a manifest of revision and file hashes. The skill's own `package.json` version is `0.2.1`.

## CLI surface

All observer commands are dispatched from `worker.ts` to a new module. None of them needs Herdr.

```
worker.ts start --placement process --name N --role R --cwd DIR --runs DIR
                --assignment FILE --budget DUR [--handoff PATH]
                [--route ID | --kind K --model M [--effort E]] [--repo/--resources/--catalogs DIR]
                [--worktree DIR] [--branch NAME] [--base REF] [--require-version X.Y.Z] [--dry-run]
worker.ts status --runs DIR [--name N]... [--stall DUR]
worker.ts watch  --runs DIR [--journal FILE] [--stall DUR] [--interval DUR] [--timeout DUR] [--name N]...
worker.ts stop   --runs DIR --name N [--grace DUR]
```

- `DUR` is an integer with a unit: `ms|s|m|h`. Defaults: `--stall 10m`, `--interval 5s`, `--grace 10s`, `--journal <runs>/events.json`. There is no default for `--budget` or `--runs`.
- Process placement always creates a fresh worktree and branch, with the same defaults and rejections as worktree placement. A headless worker never runs in the caller's checkout.
- `--handoff` is relative to the worker's cwd, and is typically the assignment's report path.
- Process placement rejects `--temp-dir`, native pass-through flags (`--`), `--permissions auto-review`, and `--assignment` on other placements. The assignment file is read with `contents()` (bounded regular file).
- `--require-version`: exit 3 `skill_version_mismatch` before any mutation when it differs from the skill's `package.json` version.

Exit codes. The existing 0/2/3/4 keep their meanings.

| Code | start | status | watch | stop |
|---|---|---|---|---|
| 0 | spawned (or dry-run) | report produced | one event printed | group gone, recorded |
| 2 | usage/config | usage | usage | usage, unknown name |
| 3 | unsupported kind/placement, missing CLI, version mismatch | runs dir unreadable | journal locked by a live watcher | permission denied on signal |
| 4 | failure after the worktree exists (recovery info, worktree kept) | — | journal write failure | processes survive after SIGKILL |
| 5 | — | — | `--timeout` elapsed, or no run can produce a new event | — |

## Run directory and record

`<runs>/<name>/` is mode 0700 and holds:

- `run.json`, the record;
- `assignment.md`, the copy, mode 0600;
- `output.log`, combined stdout and stderr;
- `private/`, the adapter `materialize` material replacing the OS temp dir for this placement.

`<runs>/events.json` is the watch journal. A name that already exists in `<runs>` is rejected (exit 2).

`run.json`, schema_version 1. It is written atomically with the same rename-and-fsync helper.

```json
{"schema_version":1,"name":"w1","role":"implementer","route":"impl-flash","kind":"opencode",
 "model":"bifrost/deepseek-v4.1-flash#none","effort":null,"permissions":"inherit","placement":"process",
 "skill_version":"0.3.0","cli_version":"2.1.4","supervisor_pid":123,"pid":124,"pgid":124,
 "argv":["opencode","run","--standalone","--agent","build","<launch-instruction>"],
 "log":"/abs/runs/w1/output.log","assignment":{"source":"/abs/a.md","copy":"/abs/runs/w1/assignment.md","sha256":"…"},
 "handoff":"docs/reports/x/w1.md","budget_ms":5400000,
 "started_at":"2026-11-18T10:00:00.000Z","ended_at":null,"exit_code":null,"signal":null,
 "end_reason":null,"base":"<sha>","worktree":"/abs/wt","cwd":"/abs/wt","branch":"ruach/w1"}
```

- `end_reason` is one of `exited`, `budget`, `stopped`, `lost`.
- Writers:
  - the launcher writes the record before spawning;
  - the supervisor fills in pids, then the end fields;
  - `stop` writes the end fields only when the supervisor is already dead;
  - `status` and `watch` set `lost` when neither the supervisor nor the group is alive and the end fields are still null.

## Native command construction

`contracts.ts` `Plan` gains `headless?: (argv: string[], instruction: string) => string[]`. It is applied to the materialized argv. Only adapters that define it support process placement.

- **opencode**: `['run', ...argv /* --standalone */, '--agent', id, instruction]`, with the adapter's verified `OPENCODE_CONFIG_CONTENT` environment unchanged. The model and variant stay in config. `id` is the verified agent the adapter already computes. No `--auto`. The help probe also requires `run` to list `--standalone` and `--agent`.
- **agy**: `[...argv /* --model slug --add-dir private */, '-p', instruction]`. Needs D1, a version gate for the release that is actually installed.
- **Other kinds**: exit 3 `unsupported_placement` before any mutation. Claude `-p` and Codex `exec` are plausible later additions, each with its own verification.
- **Launch instruction**, a fixed template, redacted as `<launch-instruction>`: `You are the <role> worker "<name>". Read and carry out the assignment at <abs copy path> under your role. This run is non-interactive: stdin is closed and no one will answer questions; record blockers in your handoff.`

## Process lifecycle

- **Supervisor** (new `scripts/supervise.ts`). The launcher spawns `bun supervise.ts <runs>/<name>/run.json` detached, with stdio ignored, and unrefs it.
  - The supervisor spawns the native CLI `detached`: its own process group, `pgid = pid`. Stdin is `/dev/null`, stdout and stderr go to `output.log` (append), and the environment is `environment()` + adapter environment − `HERDR_*`.
  - It writes the pids, then waits.
  - It arms a budget timer. When the budget is reached it records `end_reason: budget` and sends SIGTERM to the group. After `grace` it sends SIGKILL to the group.
  - SIGTERM to the supervisor (from `stop`) runs the same kill sequence with `end_reason: stopped`.
  - After the child exits, it sends SIGKILL to the group to reap any lingering descendants, then records `exit_code`/`signal`/`ended_at`.
- **Launcher result.** The launcher waits up to 5 s for the supervisor to record `pid`, then prints a result with `action: started`, `run` (record path), `pid` and `pgid`, and exits 0. Spawned but no pid recorded within that time: exit 4 with recovery info.
- **Start ordering.** Selection and `prepare()` run first. Then the version check, and `worktreePlan` → `createWorktree`. Native config is re-read in the worktree, as the worktree placement does. Then materialize into `private/`, write the record, and spawn.
- **stop.** If the supervisor is alive, send SIGTERM to it and wait for `ended_at`. If it is dead, signal `-pgid` directly with TERM, then KILL after grace. Then verify that no process has that pgid (scan `/proc/*/stat`). Exit 4 if any survive.
- **Limitation.** Descendants that call `setsid()` leave the group and are not tracked (see Risks).
- **Isolation.** Start does not call `herdr` and does not read `HERDR_ENV`.

## status

`status` makes one pass over the runs. It prints one JSON object on stdout:

```json
{"schema_version":1,"mem_available_kb":N,"runs":[…]}
```

It prints a short table on stderr. Each run has:

- `name`;
- `state`: `running`, `exited` or `lost`;
- `exit_code`, `end_reason`;
- `elapsed_ms`, `budget_ms`, `over_budget`;
- `log_bytes`, `last_growth_age_ms` (log mtime), `stalled` (against `--stall`);
- `last_line`: from the last 4 KiB only, control characters stripped, truncated to 200 characters;
- `commits_ahead`: `git rev-list --count base..branch`;
- `handoff`: `{present, path, sha256, validator}`.

`validator` comes from running `../ruach-handoff/scripts/validate.ts <file> --repo <worktree>`, with a timeout. It is `{ok, codes}` from its JSON, or `"unavailable"` when the sibling skill is not installed.

`status` reads only `run.json`, the log tail, Git, the hand-back file and `/proc/meminfo` (`null` off Linux). Liveness is checked with `kill(pid, 0)` and by verifying `/proc/<pid>/stat` pgid. The pgid check guards against pid reuse.

## watch

- **Loop.** Every `--interval`, `watch` derives candidate events from the same observations as `status`. It takes the oldest candidate whose ID is not yet in the journal and persists it (`save`: fsync, then rename). Only then does it print one JSON line to stdout and exit 0. The event ID is printed only after it is persisted, so a restart never prints it twice. If a watcher dies between persisting and printing, the event is not printed, but it stays visible in the journal (`status` reports the last 20 journal events).
- **Event identities.** Each ID is `hash([...])`, using the same function as `waiting.ts`, keyed on fields that are stable across restarts:
  - `exit`: `[runs, name, started_at, 'exit', end_reason, exit_code, signal]`. Used for `exited`, `stopped` and `lost`.
  - `over-budget`: `[…, 'over-budget']`. Emitted for `end_reason: budget`, and also for a still-running process past its budget after a supervisor fault.
  - `stall`: `[…, 'stall', log_bytes]`. A new stall needs new growth first.
  - `hand-back`: `[…, 'hand-back', sha256]`. It fires on first appearance and on each content change.
- **Event line.**

  ```json
  {"schema_version":1,"id","type","name","at","run":"<run.json path>","detail":{exit_code|log_bytes|handoff…}}
  ```

- **Journal.**

  ```json
  {"schema_version":1,"runs":"<abs>","events":[{id,type,name,created}]}
  ```

  `journal.ts` exports `hash`, `save` and `claim`, moved verbatim out of `waiting.ts`. A one-shot watcher holds `events.json.lock` while it runs.
  - Lock held by a live pid: exit 3.
  - Lock held by a dead pid: the lock is reclaimed. This is safe because the journal writes are atomic, and it differs from the long-lived `waiting.ts` watcher, which needs an operator.
- **Exit 5.** `watch` exits 5 when `--timeout` elapses, or immediately when every selected run is terminal and all of its events are already journaled. This keeps a shell loop from blocking forever.
- **Codex sink.** `waiting.ts` and its Codex-queue continuation remain available and unchanged. This increment does not forward headless events into it (D2). Any harness wakes on the exit of `watch`.

## Consumer version pinning

- The skill's `package.json` goes to `0.3.0`, the next minor.
- `skill_version` appears in the start result, in `run.json` and per run in `status`.
- Consumers install a release snapshot with `install.ts --version` (manifest hashes detect drift) and pass `--require-version 0.3.0` from their wrapper, so a stale installed skill fails before launching.
- The snakeexp adoption itself is the consumer's work.

## Test plan (fake CLIs, temp HOME/PATH, no Herdr)

- **Unit A**: `tests/headless-start.test.ts`, extending `tests/fixtures/fake-cli.ts` with `opencode run` and `agy -p` branches. Fixture behaviors come from `behavior.json`: print N lines with delays, exit code K, hang, spawn a sleeping grandchild, write the hand-back file.
  - The run record has every field. Argv is redacted, and no assignment bytes appear in argv or the result.
  - The assignment copy hash matches.
  - The child has stdin at EOF, its own pgid ≠ the launcher's, and no `HERDR_*` in its env.
  - The PATH has no `herdr` and `HERDR_ENV` is unset, and `calls.jsonl` shows no herdr call.
  - The budget kill records `budget`.
  - Unsupported kinds (claude, codex) return exit 3 with no worktree.
  - A version mismatch returns exit 3 with no mutation.
  - Herdr placements still reject `--assignment`.
  - The existing worker tests still pass unchanged.
- **Unit B**: `tests/headless-observe.test.ts`, with hand-written `run.json` fixtures plus real `bun -e`/`sleep` child processes in their own groups.
  - Status fields, including the validator present and `unavailable` cases.
  - Watch fires `exit`, `stall` (`--stall 300ms`), `over-budget` and `hand-back`, one per invocation.
  - A second `watch` after the first does not repeat the event. A restart with a killed watcher (stale lock) also does not duplicate.
  - Exit 5 when everything is drained.
  - `stop` on a group with a grandchild leaves no `/proc` entry with that pgid, with and without a live supervisor.
  - Pid reuse guard.
- No long sleeps. Durations are in the 100–500 ms range. Tests run with `bun test` in the skill directory. The host is shared, so run focused files.

## Live smoke (scratch repo, after units land)

1. Create a scratch Git repo with `.agents` catalogs routing `implementer` to OpenCode `bifrost/deepseek-v4.1-flash#none` and a read-only role to Agy `gemini-3.8-flash-low`. Write trivial assignments: create one file, commit, and write a hand-back.
2. Start both with `--placement process --budget 15m` in a shell where `HERDR_ENV` is unset.
3. Loop `watch` until both reach `exit`. Then run `status`: both exited, the OpenCode run shows `commits_ahead ≥ 1` and its hand-back validator result.
4. Start a hung fake (PATH-shadowed `opencode` fixture that spawns `sleep 600`), run `stop`, and confirm `pgrep -g <pgid>` is empty.
5. Record argv, versions and evidence in the release report.

Step 2's Agy part depends on D1.

## Implementation units

Two parallel units, then one serial step.

- **Unit A, start and supervisor.**
  - Owns `scripts/headless.ts` (new: options validation, start flow, record writing), `scripts/supervise.ts` (new), and minimal edits to `scripts/worker.ts`: accept `process`, branch to `headless.ts` before the Herdr probes, and dispatch `status|watch|stop` to `observe.ts main(argv)`.
  - Also owns `scripts/contracts.ts` (`Plan.headless`, the `RunRecord` type, frozen as in this plan), `scripts/adapters/opencode.ts`, `scripts/adapters/agy.ts`, `tests/fixtures/fake-cli.ts` and `tests/headless-start.test.ts`.
- **Unit B, observers.**
  - Owns `scripts/observe.ts` (new: status, watch, stop), `scripts/journal.ts` (new; moves `hash`/`save`/`claim`), the import change in `scripts/waiting.ts` only, and `tests/headless-observe.test.ts`.
  - B works against the frozen `run.json` schema and does not need A's code.
  - B also owns docs: `SKILL.md` and `references/headless.md` (new), plus the ADR-0002 amendments in `references/waiting.md`, root `AGENTS.md`, the `package.json` version bump and `CHANGELOG.md`.
- **Serial step: integration.** After both units are reviewed, the Coordinator integrates them. The worker.ts dispatch from A meets B's `observe.ts main`. Then `bun test` in the skill, `just check` and the live smoke (by a Tester). No code overlap is expected. The one shared contract is the `RunRecord` type: A defines it in `contracts.ts`, and B imports it, or until merge uses an identical local copy that the integration step removes.
- **Conditional unit C, Agy 1.5.x re-verification (D1).** Owns `scripts/adapters/agy.ts` and `references/agy.md`, so it must be sequenced after A, or A's Agy change must be folded into it. It re-verifies the rule-include and `--add-dir` skill interface and the `-p` behavior on 1.5.11, then widens or moves the exact pin.

### First assignment (copyable)

```markdown
# Assignment headless/impl-a (role: implementer)
Task id: headless-impl-a. Workspace: this worktree, branch ruach/headless-impl-a, based on <coordinator base SHA>.

Outcome: `worker.ts start --placement process` launches an OpenCode or Agy worker headlessly per ADR-0002 and docs/design/headless-placement-plan.md ("CLI surface", "Run directory and record", "Native command construction", "Process lifecycle").
Context: requirement /opt/dev/snakeexp/.orchestra/briefs/RUACH-HEADLESS.md (read only). AGENTS.md, CONTRIBUTING.md and ADR-0001 apply.

Scope: skills/ruach-herdr/scripts/{headless.ts,supervise.ts} (new), minimal edits to scripts/worker.ts (process branch; status|watch|stop dispatch to ./observe main(argv)), scripts/contracts.ts (Plan.headless, RunRecord exactly as in the plan), scripts/adapters/{opencode,agy}.ts, tests/fixtures/fake-cli.ts, tests/headless-start.test.ts. Do not edit observe.ts, journal.ts, waiting.ts, SKILL.md or references; propose doc text in your report.

Acceptance: the Unit A cases in the plan's test plan pass; existing ruach-herdr tests pass unchanged; Herdr placements behave identically; no herdr call or HERDR_ENV read on the process path.

Verification: write failing tests first; run `bun test tests/headless-start.test.ts` and then `bun test` in skills/ruach-herdr, and `just check` at the repo root. The host is shared: no live paid runs, no parallel full suites.
Restrictions: no new dependencies, no global harness settings, no automatic retry/fallback. Keep disposable files in the OS temp dir.

Scope changes: stop and justify in the report.

Handoff: write docs/reports/headless/impl-a.md with the ruach-handoff leading block, validate it with --repo, and commit it together with this unchanged assignment.
```

Unit B's assignment has the same shape, with the Unit B scope and tests.

## Risks

- **D1, Agy version.** The adapter is pinned to exactly 1.4.7 and the host has 1.5.11, so the Agy launch and smoke fail at the version gate. Re-verifying the rule-include and skill-link interface is adapter work, not something to bypass.
- **Escaped descendants.** Processes that call `setsid` (some browser or daemon launchers) leave the pgid and survive `stop`. The tests cover the pgid guarantee only. Possible mitigations, none in scope: `systemd-run --user --scope`, or cgroup v2.
- **Unanswerable approvals.** A native approval prompt in headless mode can hang or deny. It shows up as a stall. Its exact behavior for OpenCode `run` and Agy `-p` is unverified until the smoke.
- **OpenCode `run` and config-carried agent/model.** Only interactive mode is verified today. The smoke must confirm that `run --agent <id>` uses the config model and variant, and the role instructions.
- **Supervisor death.** If the supervisor is killed (OOM, host restart), the end is unrecorded. Observers mark the run `lost`. A host reboot also loses the process.
- **At-most-once watch printing.** An event whose print was lost after it was persisted is recoverable only through `status` (journal tail), not re-emitted. This trade-off is deliberate: it satisfies the "no duplicate after restart" requirement.
- **Log contents.** The last line is the worker's own output, shown to the caller. Redaction of secrets the worker prints is not attempted.

## Decisions requested

- **D1.** Authorize conditional Unit C (Agy 1.5.11 re-verification), or limit this release's live smoke to OpenCode and record Agy as blocked.
- **D2.** Confirm that forwarding headless events into the Codex queue is deferred. `waiting.ts` remains available, unchanged.
- **D3.** Accept ADR-0002, which is `proposed`.
