# Headless runs

Contract: ADR-0002 (`docs/adr/0002-headless-placement-and-prompt-at-launch.md` in the Ruach source repository). Design: `docs/design/headless-placement-plan.md` in the same repository.

`worker.ts start --placement process` runs an OpenCode (`run --standalone`) or Agy (`-p`) worker without Herdr. The assignment is a file given at launch; the launcher copies it into the run directory, records its SHA-256 and sends one fixed launch instruction naming the copy. No later prompt exists: stdin is closed and native approval prompts cannot be answered, so a worker blocked on one shows up as a stall. A correction means `stop`, then a new run under a new name. Herdr placements keep the no-prompt contract.

The observers below need no Herdr. They never read `HERDR_ENV`, never call `herdr`, never retry, relaunch or fall back, and never remove worktrees, branches or run directories. They read only `run.json`, a 4 KiB log tail, Git, the hand-back file and `/proc/meminfo`.

```sh
bun scripts/worker.ts status --runs DIR [--name N]... [--stall DUR]
bun scripts/worker.ts watch  --runs DIR [--journal FILE] [--stall DUR] [--interval DUR] [--timeout DUR] [--name N]...
bun scripts/worker.ts stop   --runs DIR --name N [--grace DUR]
```

Durations are integers with a unit `ms|s|m|h`. Defaults: `--stall 10m`, `--interval 5s`, `--grace 10s`, `--journal <runs>/events.json`. The observers are also runnable directly as `bun scripts/observe.ts <command> …`.

## start

```sh
bun scripts/worker.ts start --placement process --name N --role R --cwd DIR --runs DIR \
  --assignment FILE --budget DUR [--handoff PATH] [--route ID | --kind K --model M [--effort E]] \
  [--repo|--resources|--catalogs DIR] [--worktree DIR] [--branch NAME] [--base REF] [--require-version X.Y.Z] [--dry-run]
```

`--runs`, `--assignment` and `--budget` are required. `--handoff` is relative to the worker's cwd. Every run gets a fresh worktree and branch; a run name that already exists in `--runs` is rejected. `--temp-dir`, native pass-through (`--`) and `--permissions auto-review` are rejected. Only OpenCode and Agy support process placement; any other kind exits 3 `unsupported_placement` before anything is created, and so does a failed `--require-version`. Agy stays gated by its exact version pin.

The launcher starts a detached supervisor (`scripts/supervise.ts`) that owns the worker's process group: stdin is closed, stdout and stderr go to `output.log`, and `HERDR_*` is removed from the environment. At the budget, or on SIGTERM to the supervisor, it sends SIGTERM to the group and SIGKILL after a fixed 10 s grace (not configurable at start). When the worker exits it SIGKILLs the group to reap descendants. The launch payload reaches the supervisor in the internal variable `RUACH_HEADLESS_LAUNCH`, which is removed from the worker's environment and never written to disk; it is not an interface. Start exits 0 once the supervisor records the pid (4 `spawn_uncertain` after 5 s), and prints `run`, `pid`, `pgid` and the redacted argv.

## Run directory and record

`<runs>/<name>/` holds `run.json`, `assignment.md`, `output.log` and `private/`. `run.json` (schema_version 1) records name, role, route, kind, model, permissions, `skill_version`, `cli_version`, `supervisor_pid`, `pid`, `pgid`, redacted `argv`, `log`, the assignment source, copy and hash, `handoff`, `budget_ms`, `started_at`, `ended_at`, `exit_code`, `signal`, `end_reason`, `base`, `worktree`, `cwd` and `branch`.

`end_reason` is `exited`, `budget`, `stopped` or `lost`. The supervisor records the end. `stop` records it only when the supervisor is already dead. `status` and `watch` record `lost` when no process of the run is alive and no end is recorded. A run recorded in the last 15 seconds with no pid yet is treated as starting.

Recorded pids and process groups are never trusted on their own, because the numbers can be reused after a run ends. Once an end is recorded (anything but `lost`), the observers treat the run as having no live processes and `stop` signals nothing. For a run without a recorded end, a process counts only if its start time (from `/proc`) is not earlier than the record's `started_at`; the supervisor and the group leader must also have started within 15 seconds of it. The supervisor is recognised by the run's own `run.json` path in its command line. Group ownership is decided from the leader: a live leader that fails the check makes the whole group foreign, children included. A run with no verified process is reported as `lost`.

## status

One pass, one JSON object on stdout (`schema_version`, `mem_available_kb`, `runs`, and `journal_events`, the last 20 entries of `<runs>/events.json` or of `--journal`) and a short table on stderr. Per run:

| Field | Meaning |
|---|---|
| `state` | `running`, `exited` or `lost` |
| `exit_code`, `end_reason`, `skill_version` | from the record |
| `elapsed_ms`, `budget_ms`, `over_budget` | `over_budget` also for a budget kill |
| `log_bytes`, `last_growth_age_ms`, `stalled` | log size, age of the last write, a running run idle longer than `--stall` |
| `last_line` | last non-empty line of the last 4 KiB, control characters stripped, 200 characters at most |
| `commits_ahead` | `git rev-list --count base..branch`, or `null` |
| `handoff` | `{present, path, sha256, validator}`; `validator` is `{ok, codes}` from the handoff validator run with `--repo`, or `"unavailable"` when the sibling `ruach-handoff` skill is not installed. If it is installed without its dependencies, the result is `{ok:false, codes:["DEPENDENCY_UNAVAILABLE"]}`; run `bun install --frozen-lockfile` in `skills/ruach-handoff` (`just install` does) |

The last line is the worker's own output, shown unredacted.

## watch

Every `--interval`, `watch` derives events from the same observations and prints exactly one JSON line for the oldest event not yet journaled, then exits 0. The event is persisted (fsync, rename) before it is printed, so a restarted watcher never prints it twice. A watcher killed between persisting and printing loses that print; the event stays in the journal and in `status`.

```json
{"schema_version":1,"id":"…","type":"exit","name":"w1","at":"…","run":"<run.json>","detail":{}}
```

| Type | Identity (with runs, name, `started_at`) | Detail |
|---|---|---|
| `exit` | end reason, exit code, signal; also for `stopped` and `lost` | those fields |
| `over-budget` | once per run; a budget kill, or a running run past its budget | `budget_ms`, `elapsed_ms` |
| `stall` | `log_bytes`; a new stall needs new log growth | `log_bytes`, `last_growth_age_ms` |
| `hand-back` | file SHA-256; first appearance and every content change | `path`, `sha256`, `validator` |

The journal `<runs>/events.json` is `{schema_version, runs, events:[{id,type,name,created}]}`. A watcher holds `events.json.lock` while it runs. A lock held by a live watcher fails with exit 3. A lock whose recorded pid is not a live watcher is reclaimed, since journal writes are atomic. `--name` limits the watched runs. Forwarding events into the Codex queue is not implemented; `waiting.ts` is unchanged and still serves Herdr workers. Any harness can wake on the exit of `watch`.

## stop

`stop --name N` sends SIGTERM to a live supervisor and waits for it to record the end. Any verified process of the run still alive then gets SIGTERM (the whole group when every member is verified, otherwise the verified members one by one), and SIGKILL after `--grace`. It then verifies that none survive and exits 4 if any do. It records `stopped` when the supervisor did not. Stopping a run whose end is already recorded succeeds and signals nothing. If the group's leader is alive but did not start with the run, the process group number was reused and the whole group is treated as foreign: it is never signalled and the run reads `lost`. If the leader is gone, the remaining members are survivors of the run, each checked against the run's start time. A descendant that calls `setsid()` leaves the group and is not tracked.

## Known limits

- `stop --grace` applies to signals `stop` sends itself. When the supervisor is alive it runs its own fixed 10 s kill grace, and `stop` waits for it, so a short `--grace` does not shorten that.
- `status`, `watch` and `stop` each read, change and write `run.json` without a lock. If they race after a supervisor dies, the last writer's end reason (`lost` or `stopped`) wins, and a watcher can journal two `exit` events for that run.
- The journal lock is reclaimed from a dead watcher without an atomic handover. A lock with no pid is treated as held for 5 s. Two watchers that find the same stale lock at the same instant can still both claim it; run one watcher per journal.
- Process start times are read from `/proc` with a one-second clock resolution. Off Linux the start-time checks are skipped.

## Exit codes

| Code | status | watch | stop |
|---|---|---|---|
| 0 | report produced | one event printed | group gone, recorded |
| 2 | usage, unknown run | usage, unknown run | usage, unknown run |
| 3 | runs directory unreadable | journal held by a live watcher | permission denied on signal |
| 4 | invalid record | journal unreadable or not writable | processes survive SIGKILL |
| 5 | none | `--timeout` elapsed, or every selected run has ended and all its events are journaled | none |

Diagnostics go to stderr as `code: message`, and exits other than 0 and 5 also print a JSON diagnostic on stdout.

## Consumer version pinning

The skill version is in `package.json` (0.3.0 adds the observers). `skill_version` is in every run record and `status` row. Consumers install a release snapshot with `install.ts --version` and pass `--require-version 0.3.0` from their wrapper so a stale installed skill fails before launch. Adopting this in a consumer repository is that consumer's work.
