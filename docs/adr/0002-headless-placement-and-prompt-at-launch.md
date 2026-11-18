# ADR-0002: Headless process placement takes its assignment at launch

Status: accepted 2026-11-18 by the Coordinator on the owner's delegation (proposed by architect assignment `headless/architect-1`, 2026-11-18). Forwarding headless events into the Codex queue is deferred.

## Context

The `ruach-herdr` launcher contract says `start` "sends no task prompt". The Coordinator delivers the assignment afterwards into an interactive Herdr session, once readiness and native identity are verified. That separation is load-bearing for Herdr placements. Startup can stop at a trust or approval dialog, readiness and identity are checked before any work, and an assignment is never sent into a session that has not been verified.

Headless CLIs have no session to send to after start. `opencode run [message]` and `agy -p <prompt>` take their only turn from argv and exit when it ends. Stdin is closed, so nothing can be added later. Requested by snakeexp (`RUACH-HEADLESS.md`, 2026-11-18): run these workers without Herdr, with a run record, `status`, `watch` and `stop`.

## Options considered

1. **Keep the no-prompt contract and drive headless CLIs through a side channel**, for example a fixed "read your assignment" prompt baked into the role. This hides the prompt inside the adapter while claiming no prompt is sent. The claim would be false, and the assignment's identity would not be recorded.
2. **Allow an optional prompt for every placement.** This weakens the Herdr readiness and identity rule: a prompt could reach an unverified or blocked interactive session.
3. **A separate, explicit contract for `--placement process` only (chosen).** The headless placement requires `--assignment FILE` at launch. The Herdr placements (`worktree`, `pane`) keep the no-prompt contract unchanged and reject `--assignment`.

## Decision

- `worker.ts start --placement process` is a distinct launch contract. It requires `--assignment FILE`, `--runs DIR` and `--budget DURATION`. It may take `--handoff PATH`. It rejects Herdr-only options.
- The assignment is a file, not inline text. The launcher copies it into the run directory and records its SHA-256. The native CLI receives one fixed, launcher-owned instruction that names the role and the absolute path of that copy. The worker reads the assignment with its own tools. The assignment's bytes never travel in argv, so argv stays small and process listings and redacted output show no assignment content. A caller with only text writes it to a file first.
- The launcher sends exactly this one launch instruction. It sends no further prompt, follow-up or continuation. There is no stdin, and no answer to native approval requests.
- Only kinds with a verified non-interactive mode support process placement. In this increment those are `opencode` (`run --standalone`) and `agy` (`-p`). Every other kind fails with exit 3, `unsupported_placement`, before anything is created.
- Process placement neither needs nor reads Herdr. It does not probe `herdr`, does not require `HERDR_ENV`, and strips `HERDR_*` variables from the child's environment.

## Unchanged

- Herdr `worktree` and `pane` placements: no prompt, the same readiness and `assignment_ready` and identity rules, the same results and exit codes.
- Route resolution, exact OpenCode variants and Agy slugs, adapter preparation and permission policy. `--permissions auto-review` is still rejected for these kinds, and OpenCode `--auto` is never emitted.
- No automatic retry, relaunch, route change or fallback, after any exit, stall, budget kill or stop.
- No merges, review decisions or resource cleanup by the launcher or the observers. `stop` ends processes only. It never removes worktrees, branches or run directories.
- `scripts/waiting.ts` and its Codex-queue continuation stay unchanged and available for Herdr-registered workers.

## Consequences

- An assignment cannot be amended mid-run. A correction means `stop`, then a new run under a new name and assignment, chosen by the Coordinator.
- The run's input is durable and auditable: the assignment copy, its hash and the redacted argv are in the run record.
- Native approval prompts cannot be answered. A worker that blocks on one shows up as a `stall` event and is never auto-approved. Consumers pick native permission settings that suit unattended runs. Ruach adds no bypass.
- The skill's stated scope grows from "launch only" to "launch, plus observation and stop of the headless runs it launched". `status`, `watch` and `stop` read only run records, log tails, Git state, hand-back files and `/proc/meminfo`. They read no transcripts.

## Statements to amend (with the implementation, not in this ADR)

- `skills/ruach-herdr/SKILL.md`:
  - the front-matter `description` ("excludes … monitoring, prompts") and `compatibility` ("Requires … Herdr");
  - the paragraph stating that `resolve`/`start` require a live Herdr session;
  - "Neither sends a task prompt or retries" (qualify it to the Herdr placements);
  - "the launcher sends no initialization or task prompt" (qualify it to Herdr placements);
  - the paragraph saying waiting "does not extend `worker.ts` or this skill's launch-only invocation contract".
- `skills/ruach-herdr/references/waiting.md:3`: "`worker.ts` still only launches workers" now applies to Herdr workers only. Add a pointer to the new headless reference.
- `skills/ruach-herdr/scripts/worker.ts:194`: the readiness note stays, and is emitted only for Herdr placements.
- `AGENTS.md`: "Assignments and prompts are sent separately after startup." Qualify it to Herdr placements.
- New `skills/ruach-herdr/references/headless.md` documents the process contract, the run record and the observers.
