task: tubal-luna-probe-20261023
status: complete
outcome: Inspected worker launcher at the existing HEAD; it has no machine or host selector, and source executable/config/worktree preparation locations are identified below.
artifacts: [docs/reports/tubal-luna-probe-20261023.md]
tested_revision: db720af0efd1fe7b8a83f6845bbf2c1f130e0d1f
verification:
  - "hostname: tubal"
  - "pwd: /opt/dev/ruach-worktrees/tubal-luna-1023"
  - "git rev-parse HEAD: db720af0efd1fe7b8a83f6845bbf2c1f130e0d1f"
  - "Inspected worker.ts, adapters/index.ts, and spaces.ts; findings recorded below."
  - "bun /opt/dev/ruach/skills/ruach-handoff/scripts/validate.ts docs/reports/tubal-luna-probe-20261023.md --repo /opt/dev/ruach-worktrees/tubal-luna-1023: exit 0; JSON ok=true and tested_revision resolved to db720af0efd1fe7b8a83f6845bbf2c1f130e0d1f."
review: not-run
discoveries:
  - "No machine/host selector: worker.ts accepts a fixed option list at lines 10-25, with name, role, cwd, repo/resources/catalogs, route or kind/model, placement/worktree options, and related flags."
  - "Executable checks occur at worker.ts lines 69-74 before worktree creation; adapter-specific preparation is invoked at lines 97 and 110 through adapters/index.ts lines 49-58."
  - "Worktree planning occurs at worker.ts line 98 and creation at lines 102-106; spaces.ts lines 13-40 resolve and validate path, branch, and base, while lines 67-70 create and verify a standalone Git worktree."
blockers: []

## Evidence

Inspected source at revision `db720af0efd1fe7b8a83f6845bbf2c1f130e0d1f`.

- [worker.ts](../../skills/ruach-herdr/scripts/worker.ts#L10) declares launcher usage and the accepted keys at lines 10-25; neither `machine` nor `host` is accepted. `--kind`/`--model` select a harness, and `--placement` chooses `worktree` or `pane`.
- [worker.ts](../../skills/ruach-herdr/scripts/worker.ts#L69) checks that the Herdr and selected harness executables can be resolved, then checks Herdr capabilities and context (lines 69-96). Adapter preparation runs at line 97. For worktree placement, a plan is resolved at line 98; on start, the worktree is created at lines 102-106, then adapter preparation is repeated with the worker checkout as `cwd` at lines 107-110.
- [adapters/index.ts](../../skills/ruach-herdr/scripts/adapters/index.ts#L49) validates pass-through and permission settings, optionally checks native CLI help, then calls the selected adapter's `prepare` at lines 49-58. The adapter implementations perform native configuration preparation.
- [spaces.ts](../../skills/ruach-herdr/scripts/spaces.ts#L13) resolves the worktree destination, branch and pinned base and validates them in `worktreePlan`; `createWorktree` invokes `git worktree add` at lines 67-70.

## Checks performed

Ran `hostname`, `pwd`, `git rev-parse HEAD`, and `git status --short --branch` in the requested worktree. Inspected the source locations above. Ran the ruach-handoff validator with `--repo` pointing to this worktree; it exited 0 and resolved `tested_revision`. No launch, source/config edit, or test suite was run.
