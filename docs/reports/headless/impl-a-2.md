task: headless-impl-a-2
status: complete
candidate_revision: bf40173ab888e6ca852d82dc7358a22cd8ecaa6f
tested_revision: bf40173ab888e6ca852d82dc7358a22cd8ecaa6f
outcome: "Unit B (123adcd, handoff faa4464) is merged and integrated; worker.ts status|watch|stop|start --placement process work end to end. Conditional Unit C: Agy 1.5.11 could not be verified read-only, so the 1.4.7 pin is unchanged and Agy is reported blocked."
artifacts:
  - skills/ruach-herdr/scripts/worker.ts
  - skills/ruach-herdr/scripts/observe.ts
  - skills/ruach-herdr/references/headless.md
  - skills/ruach-herdr/tests/headless-start.test.ts
verification:
  - "git merge ruach/headless-impl-b into ruach/headless-impl-a: clean, no conflicts (merge 3ad8e9f); integration commit bf40173"
  - "flock /tmp/ruach-heavy.lock bun test (skills/ruach-herdr) at bf40173: 347 pass, 0 fail, 8 files"
  - "just check at bf40173: exit 0 (check.ts and tsc clean)"
  - "bun run test (repo root) at bf40173: 101 pass, 0 fail, 10 files. An earlier run on an uncommitted tree failed only the typecheck test on a type error in my new e2e test; fixed before bf40173"
  - "bun run release-check at bf40173: Release v0.7.1 verified"
  - "New e2e test in tests/headless-start.test.ts (worker.ts start, status, watch exit event without repeats, stop on a hung fake with a grandchild; pgrep -g empty; HERDR_ENV unset, no herdr on PATH, no herdr call): passes"
  - "Not run: live paid runs; any real Agy or OpenCode session"
review: not-run
discoveries:
  - "ADR-0002 already reads `Status: accepted 2026-11-18`; nothing to change."
  - "Integration done: literal import('./observe'), process.exitCode = await main(argv), observe.ts imports RunRecord from contracts.ts and re-exports the type. tsc accepted Unit B's looser local type against the stricter contracts type."
  - "Docs reconciled: SKILL.md and AGENTS.md wording from Unit B already qualifies the no-prompt statements to Herdr placements. I added a `start` section to references/headless.md (fixed 10 s kill grace, internal RUACH_HEADLESS_LAUNCH, rejected options, unsupported kinds)."
  - "Unit C evidence (read-only, no model call): `agy --version` is 1.5.11. `agy --help` lists -p/--print, --print-timeout, --model, --add-dir, --effort and --output-format, so the flags exist. `agy changelog` (1.4.8 to 1.5.11, lines 1-266) says nothing that confirms or breaks the additive role include in a rule file in an --add-dir root. It does record changes in the same area that nothing local can verify: 'Changed the default Agent Mode from Default to Auto ... including headless -p runs'; 'plugins and skills listed in .agents/skills.json now load only from inside the workspace or its repository root, entries that point elsewhere through absolute paths, ../ or symbolic links are skipped'; skills without a frontmatter name are now named after their folder; -p exit code and AGY_ERROR changes. The adapter's skills are symlinks in an --add-dir root, which is close to that skipped-symlink behavior."
  - "Whether rules in an added root load always-on, whether the include expands, and whether symlinked skills are discovered on 1.5.11 can only be shown in a model session, which is out of bounds. The pin in scripts/adapters/agy.ts and references/agy.md were left untouched, so there is no Unit C commit."
  - "Agy remains blocked for process placement and Herdr placements on this host (exit 3 at the version gate). Needs a separately authorized 1.5.x live verification before any pin change."
blockers:
  - "Agy 1.5.11 interface re-verification needs an authorized model session (rule include, add-dir skills with symlinks, -p behavior under Auto mode)."
