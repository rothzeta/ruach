// `worker.ts start --placement process`: launch one OpenCode or Agy worker without Herdr.
// Contract: docs/adr/0002-headless-placement-and-prompt-at-launch.md. This module never calls
// `herdr`, never reads HERDR_*, and sends exactly one launch instruction in argv.
import { basename, join, resolve } from 'node:path';
import { chmod, lstat, mkdir, realpath, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import {
  contents,
  directory,
  efforts,
  fail,
  Failure,
  identifier,
  kinds,
  string,
  type Permissions,
  type RunRecord,
  type Selection,
} from './contracts';
import { environment, executable, run } from './process';
import { routed } from './routing';
import { prepare } from './adapters';
import { createWorktree, worktreePlan, type Worktree } from './spaces';
import { saveRecord, type Launch } from './supervise';

const usage =
  'bun scripts/worker.ts start --placement process --name NAME --role ROLE --cwd DIR --runs DIR --assignment FILE --budget DUR [--handoff PATH] [--route ID | --kind KIND --model MODEL [--effort LEVEL]] [--repo DIR] [--resources DIR] [--catalogs DIR] [--worktree DIR] [--branch NAME] [--base REF] [--require-version X.Y.Z] [--dry-run]';
const keys = [
  'name', 'role', 'cwd', 'repo', 'resources', 'catalogs', 'route', 'kind', 'model', 'effort', 'permissions',
  'placement', 'runs', 'assignment', 'budget', 'handoff', 'worktree', 'branch', 'base', 'require-version',
];
// Kinds with a verified non-interactive mode, and the native help that proves it.
const supported: Record<string, { help: string[]; flags: RegExp[] }> = {
  opencode: { help: ['run', '--help'], flags: [/--standalone/, /--agent/] },
  agy: { help: ['--help'], flags: [/(^|\s)-p(\s|,|$)/m] },
};
const supervisor = new URL('./supervise.ts', import.meta.url).pathname;
const startupWait = 5000;
const defaultGrace = 10000;

export function duration(value: string, field: string): number {
  const match = /^([1-9]\d*)(ms|s|m|h)$/.exec(value);
  if (!match) fail(2, 'usage', 'Expected a positive integer duration with unit ms, s, m or h', field);
  const ms = Number(match[1]) * { ms: 1, s: 1000, m: 60000, h: 3600000 }[match[2] as 'ms' | 's' | 'm' | 'h'];
  // Longer values overflow the supervisor's 32-bit timer and would fire at once.
  if (ms > 2 ** 31 - 1) fail(2, 'usage', 'Duration must not exceed 2147483647 ms (about 596 hours)', field);
  return ms;
}

function options(args: string[]) {
  const values: Record<string, string> = {};
  let dry = false;
  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (token === '--dry-run') {
      if (dry) fail(2, 'usage', '--dry-run is allowed once', 'dry-run');
      dry = true;
      continue;
    }
    const key = token.slice(2);
    if (!token.startsWith('--') || !keys.includes(key) || Object.hasOwn(values, key))
      fail(2, 'usage', 'Unknown, duplicate or unsupported option for process placement', token === '--' ? 'argv' : key);
    if (++i >= args.length || args[i].startsWith('--')) fail(2, 'usage', 'Launcher option requires a value', key);
    values[key] = string(args[i], key);
  }
  for (const key of ['name', 'role', 'cwd', 'runs', 'assignment', 'budget'])
    if (!values[key]) fail(2, 'usage', 'Missing required launcher option', key);
  if (!/^[a-z][a-z0-9_-]{0,31}$/.test(values.name)) fail(2, 'invalid_name', 'Name must match [a-z][a-z0-9_-]{0,31}', 'name');
  identifier(values.role, 'role');
  const direct = values.kind !== undefined || values.model !== undefined;
  if (direct && (!values.kind || !values.model || values.route))
    fail(2, 'invalid_selection', 'Direct selection requires kind and model and excludes route', 'selection');
  if (!direct && values.effort) fail(2, 'invalid_selection', 'Routed effort comes only from YAML', 'effort');
  if (direct && !kinds.includes(values.kind as any)) fail(2, 'invalid_kind', 'Unknown harness kind', 'kind');
  if (values.effort && !efforts.includes(values.effort as any)) fail(2, 'invalid_effort', 'Unknown effort value', 'effort');
  if (values.permissions && !['inherit', 'auto-review'].includes(values.permissions))
    fail(2, 'invalid_permissions', 'Expected inherit or auto-review', 'permissions');
  if (values.permissions === 'auto-review')
    fail(3, 'unsupported_permissions', 'Process placement has no verified auto-review permission mapping', 'permissions');
  if (values.handoff !== undefined && (values.handoff.startsWith('/') || values.handoff.split('/').includes('..')))
    fail(2, 'invalid_handoff', 'Handoff must be a path relative to the worker cwd', 'handoff');
  return { values, dry, direct, budget: duration(values.budget, 'budget') };
}

function skillVersion(): string {
  return JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
}

const sha = (text: string) => createHash('sha256').update(text).digest('hex');
// Fixed, launcher-owned message. The assignment itself stays in the file it names.
const instruction = (role: string, name: string, copy: string) =>
  `You are the ${role} worker "${name}". Read and carry out the assignment at ${copy} under your role. This run is non-interactive: stdin is closed and no one will answer questions; record blockers in your handoff.`;

async function probe(kind: string, cwd: string) {
  const need = supported[kind];
  const result = await run([executable(kind), ...need.help], cwd);
  const text = result.stdout + result.stderr;
  if (result.exit !== 0 || result.timedOut || need.flags.some(flag => !flag.test(text)))
    fail(3, 'unsupported_cli', 'Installed CLI help does not verify its non-interactive mode', kind);
}

export async function main(args: string[]): Promise<number> {
  let phase = 'preflight';
  let worktree: Worktree | undefined;
  let created: 'not-created' | 'unknown' | 'created' = 'not-created';
  let runDir: string | undefined;
  let name: string | null = null;
  try {
    const o = options(args);
    const v = o.values;
    name = v.name;
    if (v.placement !== 'process') fail(2, 'invalid_placement', 'Expected process placement', 'placement');
    const version = skillVersion();
    if (v['require-version'] !== undefined && v['require-version'] !== version)
      fail(3, 'skill_version_mismatch', `Installed skill is ${version}, not the required ${v['require-version']}`, 'require-version');
    await directory(resolve(v.cwd), 'cwd');
    const cwd = await realpath(resolve(v.cwd));
    const g = await run([executable('git'), '-C', cwd, 'rev-parse', '--show-toplevel'], cwd);
    const repo = v.repo ? resolve(v.repo) : g.exit === 0 ? await realpath(g.stdout.trim()) : undefined;
    if (!repo) fail(2, 'repository_required', 'Cannot infer repository; supply --repo', 'repo');
    await directory(repo, 'repo');
    const resources = resolve(v.resources ?? join(repo, '.agents'));
    const catalogs = resolve(v.catalogs ?? join(repo, '.agents'));
    await directory(resources, 'resources');
    const roleFile = join(resources, 'agents', `${v.role}.md`);
    const roleBody = await contents(roleFile);
    if (!roleBody.trim()) fail(2, 'invalid_role', 'Canonical role file is empty', 'role');
    const assignmentText = await contents(resolve(v.assignment));
    const runs = resolve(v.runs);
    runDir = join(runs, v.name);
    if (await lstat(runDir).catch(() => null)) fail(2, 'run_exists', 'A run with this name already exists in the runs directory', 'name');
    const selection = o.direct
      ? { kind: v.kind as Selection['kind'], model: v.model, effort: v.effort, route: undefined as string | undefined, provenance: 'explicit CLI' }
      : await routed(repo, v.role, v.route, catalogs, resources);
    if (!Object.hasOwn(supported, selection.kind))
      fail(3, 'unsupported_placement', `Process placement is not verified for ${selection.kind}`, 'kind');
    let selected: Selection = {
      name: v.name, role: v.role, roleFile, roleHash: sha(roleBody), repo, cwd,
      ...(v.resources ? { resources } : {}),
      ...selection,
      permissions: 'inherit' as Permissions,
    };
    await probe(selected.kind, cwd);
    let plan = await prepare(selected, []);
    if (!plan.headless) fail(3, 'unsupported_placement', `Process placement is not verified for ${selected.kind}`, 'kind');
    worktree = await worktreePlan(cwd, v.name, v);
    const text = instruction(v.role, v.name, join(runDir, 'assignment.md'));
    const shared = () => ({
      schema_version: 1,
      ok: true,
      selection: selected,
      permissions: 'inherit',
      placement: 'process',
      worktree,
      worktree_state: created,
      skill_version: version,
      cli_version: plan.version,
      argv: [basename(executable(selected.kind)), ...plan.headless!(plan.redactedArgv, '<launch-instruction>')],
      hidden_workflows: plan.hiddenWorkflows,
      temporary_operations: plan.operations,
      assignment: { source: resolve(v.assignment), sha256: sha(assignmentText) },
      budget_ms: o.budget,
      handoff: v.handoff ?? null,
      launchable: true,
      coverage: plan.coverage,
      diagnostics: [],
      limits: [
        'No paid session, native prompt/skill acceptance, account entitlement or model availability is established by preflight.',
        'A new worktree starts from the resolved commit; uncommitted source changes are not copied.',
        'Native approval prompts cannot be answered; a blocked worker shows as a stall and is never auto-approved.',
      ],
    });
    if (o.dry) {
      console.log(JSON.stringify({ ...shared(), action: 'dry-run' }));
      return 0;
    }

    phase = 'worktree';
    await mkdir(runs, { recursive: true, mode: 0o700 });
    created = 'unknown';
    await createWorktree(cwd, worktree);
    created = 'created';
    selected = { ...selected, cwd: worktree.cwd, resources };
    phase = 'prepare';
    plan = await prepare(selected, []);
    if (!plan.headless) fail(3, 'unsupported_placement', `Process placement is not verified for ${selected.kind}`, 'kind');
    phase = 'record';
    await mkdir(runDir, { mode: 0o700 });
    await chmod(runDir, 0o700);
    const copy = join(runDir, 'assignment.md');
    await writeFile(copy, assignmentText, { mode: 0o600, flag: 'wx' });
    const log = join(runDir, 'output.log');
    await writeFile(log, '', { mode: 0o600, flag: 'wx' });
    const privateDir = join(runDir, 'private');
    await mkdir(privateDir, { mode: 0o700 });
    const nativeArgv = plan.materialize ? await plan.materialize(privateDir) : plan.argv;
    const exe = executable(selected.kind);
    const record: RunRecord = {
      schema_version: 1,
      name: v.name,
      role: v.role,
      route: selected.route ?? null,
      kind: selected.kind,
      model: selected.model,
      effort: selected.effort ?? null,
      permissions: 'inherit',
      placement: 'process',
      skill_version: version,
      cli_version: plan.version,
      supervisor_pid: null,
      pid: null,
      pgid: null,
      argv: [basename(exe), ...plan.headless(plan.redactedArgv, '<launch-instruction>').map(x => x.replaceAll('<private-temp>', privateDir))],
      log,
      assignment: { source: resolve(v.assignment), copy, sha256: sha(assignmentText) },
      handoff: v.handoff ?? null,
      budget_ms: o.budget,
      started_at: new Date().toISOString(),
      ended_at: null,
      exit_code: null,
      signal: null,
      end_reason: null,
      base: worktree.base,
      worktree: worktree.path,
      cwd: worktree.cwd,
      branch: worktree.branch,
    };
    const recordPath = join(runDir, 'run.json');
    saveRecord(recordPath, record);

    phase = 'spawn';
    const launch: Launch = {
      exe,
      argv: plan.headless(nativeArgv, text),
      cwd: worktree.cwd,
      grace_ms: defaultGrace,
    };
    const proc = Bun.spawn([process.execPath, supervisor, recordPath], {
      cwd: worktree.cwd,
      env: {
        ...Object.fromEntries(Object.entries({ ...environment(), ...plan.environment }).filter(([key]) => !key.startsWith('HERDR_'))),
        RUACH_HEADLESS_LAUNCH: JSON.stringify(launch),
      } as Record<string, string>,
      stdin: 'ignore',
      stdout: 'ignore',
      stderr: 'ignore',
      detached: true,
    });
    proc.unref();
    const deadline = Date.now() + startupWait;
    let live: RunRecord | undefined;
    while (Date.now() < deadline) {
      live = JSON.parse(await Bun.file(recordPath).text()) as RunRecord;
      if (live.pid !== null || live.ended_at !== null) break;
      await Bun.sleep(25);
    }
    if (!live || live.pid === null)
      fail(4, 'spawn_uncertain', 'The native process did not start; inspect the run record and log before any new invocation', 'run');
    console.log(
      JSON.stringify({
        ...shared(),
        action: 'started',
        worktree_state: 'created',
        run: recordPath,
        log,
        pid: live.pid,
        pgid: live.pgid,
        supervisor_pid: live.supervisor_pid,
        submission_state: 'started',
      }),
    );
    return 0;
  } catch (e) {
    const mutated = created !== 'not-created';
    const error =
      e instanceof Failure
        ? e
        : new Failure(mutated ? 4 : 2, 'operation_failed', 'Operation failed; raw native output is withheld');
    console.error(`${error.code}: ${error.message}`);
    console.log(
      JSON.stringify({
        schema_version: 1,
        ok: false,
        launchable: false,
        diagnostics: [{ code: error.code, message: error.message, field: error.field ?? null }],
        phase,
        name,
        placement: 'process',
        worktree: worktree ?? null,
        worktree_state: created,
        run: runDir && created === 'created' ? runDir : null,
        cleanup: mutated ? 'Inspect the reported worktree, branch and run directory before removing resources or launching again.' : null,
      }),
    );
    return mutated ? 4 : error.exit;
  }
}
