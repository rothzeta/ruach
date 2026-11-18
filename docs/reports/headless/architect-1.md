task: headless/architect-1
role: architect
status: needs-decision
outcome: "Designed headless process placement with status, watch and stop for ruach-herdr. ADR-0002 (proposed) decides that the process placement takes an assignment file at launch through one fixed launcher instruction, while Herdr placements keep their no-prompt contract. The plan is ready for two parallel implementer units; Agy live smoke is blocked by an adapter version pin."
artifacts:
  - docs/adr/0002-headless-placement-and-prompt-at-launch.md
  - docs/design/headless-placement-plan.md
  - docs/reports/headless/architect-1.md
  - docs/assignments/headless/architect-1.md
  - "branch ruach/headless-architect"
verification:
  - "Read worker.ts, waiting.ts, process.ts, routing.ts, contracts.ts, spaces.ts, the opencode and agy adapters, references/waiting.md and the fake-cli fixture"
  - "opencode --version prints v2.1.4; opencode run --help lists --standalone, --agent, --model and a positional message"
  - "agy --version prints 1.5.11; agy --help lists -p/--print and --print-timeout"
  - "ruach-handoff validate.ts --repo on this report: ok true, no diagnostics"
  - "No code or tests changed, so no test suite was run"
review: not-run
discoveries:
  - "The Agy adapter requires exactly version 1.4.7 (scripts/adapters/agy.ts), but this host has 1.5.11. Every Agy launch fails at the gate, so the requested Agy live smoke cannot pass without re-verification."
  - "The OpenCode adapter carries the model, variant and agent in OPENCODE_CONFIG_CONTENT, not argv. The headless argv must add run and --agent, and the live smoke must confirm that run honors the config."
  - "The skill package.json version is 0.2.1, independent of the Ruach release version 0.7.1. Pinning uses the skill version plus the existing install.ts release snapshot."
  - "waiting.ts hash, save and claim are private. The plan moves them unchanged into a new journal.ts."
blockers:
  - "D1: authorize conditional Unit C (Agy 1.5.11 re-verification), or limit the live smoke to OpenCode."
  - "D2: confirm that forwarding headless events into the Codex queue is deferred."
  - "D3: accept ADR-0002, which is proposed."

# Handoff: headless/architect-1

## Design

- **Contract (ADR-0002).** `start --placement process` is a distinct contract.
  - It requires `--assignment FILE`, `--runs DIR` and `--budget DUR`.
  - The assignment is copied into the run directory and hashed. The CLI receives one fixed instruction that points at the copy, so no assignment bytes go into argv.
  - Herdr placements are unchanged and reject `--assignment`.
  - No retry, fallback, route change, merge or cleanup is added.
  - Process placement has no Herdr dependency: no `herdr` probe, `HERDR_ENV` is not needed, and `HERDR_*` is stripped from the child's environment.
- **Supported kinds.** OpenCode runs as `run --standalone --agent <id> <instruction>` and Agy as `... -p <instruction>`. Every other kind exits 3 before anything is created.
- **Supervisor.** A detached `supervise.ts` owns the child, which runs in its own process group with stdin set to `/dev/null`. It enforces the budget with TERM, a grace period, then KILL, and records the end. `stop` goes through the supervisor, or signals the group directly if the supervisor is dead, then checks `/proc` for surviving members of the group.
- **status.** One pass over the runs: JSON on stdout and a table on stderr. It reads only the run record, the log tail, Git, the hand-back file and its validator, and `/proc/meminfo`.
- **watch.** Prints the first new event, `exit`, `stall`, `over-budget` or `hand-back`, as one JSON line, and exits 0.
  - Event IDs use the same hash function and fsync journal helpers as `waiting.ts`.
  - Each event is persisted before it is printed, so a restart never prints it twice.
  - Exit 5 means the timeout elapsed or no further event is possible.
- **Version pinning.** The skill's `package.json` goes to 0.3.0. Run records and status report the version, and `--require-version` fails a stale installed skill with exit 3 before anything is created.

## Implementation readiness

The plan is ready for Unit A (start and supervisor) and Unit B (observers and docs) in parallel. Their file ownership is disjoint, and their only shared contract is the run-record schema, which the plan fixes. Integration and the live smoke are serial after review. Unit C (Agy 1.5.x) is conditional on D1 and touches the same Agy adapter file as Unit A, so it must run after A. A copyable Unit A assignment is in the plan.

## Risks

The plan's Risks section covers each of these:

- processes that call `setsid` escape the process group;
- native approval prompts cannot be answered and show up only as stalls;
- `opencode run` honoring config-carried agent and model settings is unverified;
- if the supervisor dies, the run's end is unrecorded and is marked `lost`;
- `watch` prints each event at most once, so an event whose print was lost is recoverable only through `status`.
