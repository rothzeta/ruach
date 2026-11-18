import { afterEach, beforeEach, expect, test } from 'bun:test';
import { chmod, cp, lstat, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

// Unit A: `worker.ts start --placement process`. Fake CLIs, temp HOME/PATH, no Herdr.
const worker = resolve(import.meta.dir, '../scripts/worker.ts');
const fixture = join(import.meta.dir, 'fixtures');
const skillVersion = JSON.parse(readFileSync(resolve(import.meta.dir, '../package.json'), 'utf8')).version as string;
let root: string, repo: string, home: string, bin: string, runs: string, assignment: string;
let behavior: any;
const bytes = 'ASSIGNMENT-BYTES-MUST-NOT-TRAVEL-IN-ARGV $() `x`\n';
const direct = ['--kind', 'opencode', '--model', 'native/test-model'];

const git = (cwd: string, ...args: string[]) =>
  Bun.spawnSync(['git', '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd });
async function lines(file: string) {
  const body = await readFile(join(root, file), 'utf8').catch(() => '');
  return body.trim() ? body.trim().split('\n').map(x => JSON.parse(x)) : [];
}
async function wrapper(name: string) {
  await writeFile(join(bin, name), `#!${process.execPath}\nimport '${join(fixture, 'fake-cli.ts')}';\n`);
  await chmod(join(bin, name), 0o700);
}
// `base` options can be replaced (string) or dropped (null) per call; `extra` is appended verbatim.
async function launch(extra: string[] = [], env: Record<string, string | undefined> = {}, base: Record<string, string | null> = {}) {
  await writeFile(join(root, 'behavior.json'), JSON.stringify(behavior));
  const environment: Record<string, string | undefined> = {
    ...process.env, HOME: home, PATH: bin, FIXTURE_ROOT: root, HERDR_ENV: undefined, HERDR_PANE_ID: undefined, ...env,
  };
  const options: Record<string, string | null> = {
    placement: 'process', name: 'w1', role: 'implementer', cwd: repo, repo, runs, assignment, budget: '60s', ...base,
  };
  const flags = Object.entries(options).flatMap(([key, value]) => (value === null ? [] : [`--${key}`, value]));
  const proc = Bun.spawn([process.execPath, worker, 'start', ...flags, ...extra], {
    cwd: root, env: environment as Record<string, string>, stdout: 'pipe', stderr: 'pipe',
  });
  const [stdout, stderr, exit] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  let result: any = null;
  try { result = JSON.parse(stdout); } catch {}
  return { exit, stdout, stderr, result };
}
const record = async (name = 'w1') => JSON.parse(await readFile(join(runs, name, 'run.json'), 'utf8'));
async function ended(name = 'w1', ms = 8000) {
  const deadline = Date.now() + ms;
  for (;;) {
    const r = await record(name);
    if (r.ended_at) return r;
    if (Date.now() > deadline) throw new Error('run did not end: ' + JSON.stringify(r));
    await Bun.sleep(25);
  }
}
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function dead(pid: number, ms = 5000) {
  const deadline = Date.now() + ms;
  while (alive(pid) && Date.now() < deadline) await Bun.sleep(25);
  return !alive(pid);
}
const groupOf = (pid: number) => {
  const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
  return Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[2]);
};
async function noMutation() {
  expect(await readdir(runs)).toEqual([]);
  expect(git(repo, 'worktree', 'list').stdout.toString().trim().split('\n').length).toBe(1);
  expect(git(repo, 'branch', '--list', 'ruach/*').stdout.toString().trim()).toBe('');
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'ruach-headless-start-'));
  repo = join(root, 'checkout'); home = join(root, 'home'); bin = join(root, 'bin'); runs = join(root, 'runs');
  for (const path of [repo, home, bin, runs, join(repo, '.agents', 'agents')]) await mkdir(path, { recursive: true });
  await writeFile(join(repo, '.agents', 'agents', 'implementer.md'), 'Canonical implementer instructions.');
  await writeFile(join(repo, '.agents', 'agents', 'coordinator.md'), 'Canonical coordinator instructions.');
  await cp(join(fixture, 'routing'), join(repo, '.agents'), { recursive: true });
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'base');
  await symlink(Bun.which('git')!, join(bin, 'git'));
  for (const name of ['opencode', 'agy', 'codex', 'claude']) await wrapper(name);
  assignment = join(root, 'assignment.md');
  await writeFile(assignment, bytes);
  behavior = { headless: { lines: 3, exit: 0 }, agyModels: ['gemini-3.8-flash-low'] };
});
afterEach(async () => {
  // Reap any survivors of a failed test through their recorded process groups.
  for (const name of await readdir(runs).catch(() => [] as string[])) {
    const r = await record(name).catch(() => null);
    for (const pid of [r?.supervisor_pid, r?.pgid ? -r.pgid : null]) {
      if (pid) try { process.kill(pid, 'SIGKILL'); } catch {}
    }
  }
  for (const pid of (await readFile(join(root, 'headless-grandchild.pid'), 'utf8').catch(() => '')).split('\n').filter(Boolean)) {
    try { process.kill(Number(pid), 'SIGKILL'); } catch {}
  }
  git(repo, 'worktree', 'prune');
  await rm(root, { recursive: true, force: true });
});

test('OpenCode process start writes a complete run record, redacted argv and a hash-matching assignment copy', async () => {
  const r = await launch([...direct, '--handoff', 'docs/reports/w1.md']);
  expect(r.exit, r.stderr).toBe(0);
  expect(r.result).toMatchObject({ ok: true, action: 'started', placement: 'process', skill_version: skillVersion });
  const rec = await record();
  expect(r.result.run).toBe(join(runs, 'w1', 'run.json'));
  expect(r.result.pid).toBe(rec.pid);
  expect(r.result.pgid).toBe(rec.pgid);
  expect(Object.keys(rec).sort()).toEqual([
    'argv', 'assignment', 'base', 'branch', 'budget_ms', 'cli_version', 'cwd', 'effort', 'end_reason', 'ended_at', 'exit_code',
    'handoff', 'kind', 'log', 'model', 'name', 'permissions', 'pgid', 'pid', 'placement', 'role', 'route', 'schema_version',
    'signal', 'skill_version', 'started_at', 'supervisor_pid', 'worktree',
  ].sort());
  expect(rec).toMatchObject({
    schema_version: 1, name: 'w1', role: 'implementer', route: null, kind: 'opencode', model: 'native/test-model',
    effort: null, permissions: 'inherit', placement: 'process', skill_version: skillVersion, cli_version: '2.1.4',
    handoff: 'docs/reports/w1.md', budget_ms: 60000, branch: 'ruach/w1',
    log: join(runs, 'w1', 'output.log'),
  });
  expect(rec.argv).toEqual(['opencode', 'run', '--standalone', '--agent', 'build', '<launch-instruction>']);
  expect(rec.pgid).toBe(rec.pid);
  expect(rec.supervisor_pid).toBeGreaterThan(0);
  expect(Number.isNaN(Date.parse(rec.started_at))).toBe(false);
  expect(rec.base).toBe(git(repo, 'rev-parse', 'HEAD').stdout.toString().trim());
  expect(rec.cwd).toBe(rec.worktree);
  expect(rec.worktree).not.toBe(repo);
  expect(rec.assignment).toEqual({
    source: assignment, copy: join(runs, 'w1', 'assignment.md'), sha256: createHash('sha256').update(bytes).digest('hex'),
  });
  expect(await readFile(rec.assignment.copy, 'utf8')).toBe(bytes);
  expect((await lstat(join(runs, 'w1'))).mode & 0o777).toBe(0o700);
  expect((await lstat(rec.assignment.copy)).mode & 0o777).toBe(0o600);
  expect(r.stdout + JSON.stringify(rec)).not.toContain('ASSIGNMENT-BYTES');

  const done = await ended();
  expect(done).toMatchObject({ end_reason: 'exited', exit_code: 0, signal: null });
  expect(await readFile(rec.log, 'utf8')).toContain('line 2');
  // The native argv carries the fixed instruction (role, name, copy path), never the assignment bytes.
  const [native] = await lines('headless-launches.jsonl');
  expect(native.args.slice(0, 4)).toEqual(['run', '--standalone', '--agent', 'build']);
  expect(native.args.at(-1)).toContain('implementer');
  expect(native.args.at(-1)).toContain('"w1"');
  expect(native.args.at(-1)).toContain(rec.assignment.copy);
  expect(JSON.stringify(native.args)).not.toContain('ASSIGNMENT-BYTES');
  expect(native.cwd).toBe(rec.cwd);
  expect(native.config.model).toEqual({ providerID: 'native', model: 'test-model' });
});

test('the child has closed stdin, its own process group, no HERDR_* and no launcher payload', async () => {
  const r = await launch(direct, { HERDR_WORKSPACE_ID: 'w', HERDR_SOCKET_PATH: '/x' });
  expect(r.exit, r.stderr).toBe(0);
  await ended();
  const [native] = await lines('headless-launches.jsonl');
  expect(native.stdinBytes).toBe(0);
  expect(native.pgid).toBe(native.pid);
  expect(native.pgid).not.toBe(groupOf(process.pid));
  expect(native.herdrEnv).toEqual([]);
  expect(native.fixtureEnv).toBe(false);
  expect(native.ppid).toBe((await record()).supervisor_pid);
});

test('process start makes no Herdr call and reads no Herdr context when Herdr is absent', async () => {
  const r = await launch(direct);
  expect(r.exit, r.stderr).toBe(0);
  await ended();
  expect((await lines('calls.jsonl')).filter(call => call.exe === 'herdr')).toEqual([]);
});

test('process start with Herdr on PATH and context set still never calls herdr', async () => {
  await wrapper('herdr');
  const r = await launch(direct, { HERDR_ENV: '1', HERDR_PANE_ID: 'w1:p1', HERDR_WORKSPACE_ID: 'ws' });
  expect(r.exit, r.stderr).toBe(0);
  await ended();
  expect((await lines('calls.jsonl')).filter(call => call.exe === 'herdr')).toEqual([]);
  expect((await lines('headless-launches.jsonl'))[0].herdrEnv).toEqual([]);
});

test('the budget terminates the process group and records budget', async () => {
  behavior.headless = { hang: true, grandchild: true };
  const r = await launch(direct, {}, { budget: '400ms' });
  expect(r.exit, r.stderr).toBe(0);
  const rec = await ended();
  expect(rec.end_reason).toBe('budget');
  expect(rec.signal).toBe('SIGTERM');
  expect(rec.exit_code).toBeNull();
  expect(Date.parse(rec.ended_at) - Date.parse(rec.started_at)).toBeLessThan(5000);
  for (const pid of (await readFile(join(root, 'headless-grandchild.pid'), 'utf8')).split('\n').filter(Boolean)) {
    expect(await dead(Number(pid))).toBe(true);
  }
  expect(await dead(rec.supervisor_pid)).toBe(true);
});

test('after the child exits the supervisor reaps lingering descendants of its group', async () => {
  behavior.headless = { grandchild: true, exit: 3 };
  const r = await launch(direct);
  expect(r.exit, r.stderr).toBe(0);
  const rec = await ended();
  expect(rec).toMatchObject({ end_reason: 'exited', exit_code: 3 });
  for (const pid of (await readFile(join(root, 'headless-grandchild.pid'), 'utf8')).split('\n').filter(Boolean)) {
    expect(await dead(Number(pid))).toBe(true);
  }
});

test('SIGTERM to the supervisor stops the group and records stopped', async () => {
  behavior.headless = { hang: true, grandchild: true };
  const r = await launch(direct);
  expect(r.exit, r.stderr).toBe(0);
  const rec = await record();
  process.kill(rec.supervisor_pid, 'SIGTERM');
  const done = await ended();
  expect(done.end_reason).toBe('stopped');
  expect(await dead(rec.pid)).toBe(true);
});

test('Agy process start runs agy -p under the existing exact-version gate', async () => {
  const r = await launch(['--kind', 'agy', '--model', 'gemini-3.8-flash-low']);
  expect(r.exit, r.stderr).toBe(0);
  const rec = await ended();
  expect(rec.argv[0]).toBe('agy');
  expect(rec.argv.slice(1, 3)).toEqual(['--model', 'gemini-3.8-flash-low']);
  expect(rec.argv.slice(-2)).toEqual(['-p', '<launch-instruction>']);
  const [native] = await lines('headless-launches.jsonl');
  expect(native.args.at(-2)).toBe('-p');
  expect(native.args[3]).toContain(join(runs, 'w1', 'private'));
  expect(rec.cli_version).toBe('1.4.7');
  // The 1.4.7 pin is not widened here.
  await rm(join(runs, 'w1'), { recursive: true });
  git(repo, 'worktree', 'remove', '--force', rec.worktree);
  git(repo, 'branch', '-D', 'ruach/w1');
  behavior.agyVersion = '1.5.11';
  const blocked = await launch(['--kind', 'agy', '--model', 'gemini-3.8-flash-low']);
  expect(blocked.exit).toBe(3);
  await noMutation();
});

for (const kind of ['claude', 'codex']) {
  test(`${kind} is unsupported for process placement and creates nothing`, async () => {
    const r = await launch(['--kind', kind, '--model', 'test-model']);
    expect(r.exit).toBe(3);
    expect(r.result.diagnostics[0].code).toBe('unsupported_placement');
    await noMutation();
    expect((await lines('headless-launches.jsonl'))).toEqual([]);
  });
}

test('a skill version mismatch fails with exit 3 before any mutation', async () => {
  const r = await launch([...direct, '--require-version', '9.9.9']);
  expect(r.exit).toBe(3);
  expect(r.result.diagnostics[0].code).toBe('skill_version_mismatch');
  await noMutation();
  const ok = await launch([...direct, '--require-version', skillVersion, '--dry-run']);
  expect(ok.exit, ok.stderr).toBe(0);
});

test('dry-run reports the plan and mutates nothing', async () => {
  const r = await launch([...direct, '--dry-run']);
  expect(r.exit, r.stderr).toBe(0);
  expect(r.result).toMatchObject({ action: 'dry-run', placement: 'process', launchable: true });
  expect(r.result.argv.at(-1)).toBe('<launch-instruction>');
  await noMutation();
  expect(await lines('headless-launches.jsonl')).toEqual([]);
});

test('an existing run name is rejected without touching it', async () => {
  await mkdir(join(runs, 'w1'));
  await writeFile(join(runs, 'w1', 'run.json'), '{"keep":true}');
  const r = await launch(direct);
  expect(r.exit).toBe(2);
  expect(r.result.diagnostics[0].code).toBe('run_exists');
  expect(await readFile(join(runs, 'w1', 'run.json'), 'utf8')).toBe('{"keep":true}');
  expect(git(repo, 'branch', '--list', 'ruach/*').stdout.toString().trim()).toBe('');
});

for (const [label, extra, code] of [
  ['--temp-dir', ['--temp-dir', '/tmp'], 'usage'],
  ['native pass-through', ['--', '--add-dir', '/tmp'], 'usage'],
  ['auto-review', ['--permissions', 'auto-review'], 'unsupported_permissions'],
] as const) {
  test(`process placement rejects ${label}`, async () => {
    const r = await launch([...direct, ...extra]);
    expect(r.exit).toBe(label === 'auto-review' ? 3 : 2);
    expect(r.result.diagnostics[0].code).toBe(code);
    await noMutation();
  });
}

for (const key of ['assignment', 'runs', 'budget']) {
  test(`process placement requires ${key}`, async () => {
    const r = await launch(direct, {}, { [key]: null });
    expect(r.exit).toBe(2);
    expect(r.result.diagnostics[0]).toMatchObject({ code: 'usage', field: key });
    await noMutation();
  });
}

for (const budget of ['0s', '10', '1d', '-5s', '1.5s', '600h']) {
  test(`budget ${budget} is rejected`, async () => {
    const r = await launch(direct, {}, { budget });
    expect(r.exit).toBe(2);
  });
}

for (const placement of ['worktree', 'pane']) {
  test(`${placement} placement still rejects --assignment, --runs and --budget`, async () => {
    const r = await launch([...direct, '--dry-run'], {}, { placement });
    expect(r.exit).toBe(2);
    expect(r.result.diagnostics[0].code).toBe('usage');
  });
}

test('an unreadable assignment fails before any mutation', async () => {
  const r = await launch(direct, {}, { assignment: join(root, 'missing.md') });
  expect(r.exit).toBe(2);
  await noMutation();
});

// End to end through worker.ts: start, status, watch and stop, with HERDR_ENV unset and no herdr on PATH.
async function observe(...args: string[]) {
  const proc = Bun.spawn([process.execPath, worker, ...args], {
    cwd: root, stdout: 'pipe', stderr: 'pipe',
    env: { ...process.env, HOME: home, PATH: bin, FIXTURE_ROOT: root, HERDR_ENV: undefined } as unknown as Record<string, string>,
  });
  const [stdout, stderr, exit] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  return { exit, stdout, stderr };
}
test('worker.ts start, status, watch and stop work end to end without Herdr', async () => {
  behavior.headless = { exit: 0, handoff: { path: 'docs/reports/w1.md', content: 'task: x\n' } };
  const first = await launch([...direct, '--handoff', 'docs/reports/w1.md']);
  expect(first.exit, first.stderr).toBe(0);
  await ended();
  const status = await observe('status', '--runs', runs);
  expect(status.exit, status.stderr).toBe(0);
  const report = JSON.parse(status.stdout);
  expect(report.runs[0]).toMatchObject({ name: 'w1', state: 'exited', end_reason: 'exited', exit_code: 0 });
  const seen: string[] = [];
  for (let i = 0; i < 4; i++) {
    const w = await observe('watch', '--runs', runs, '--interval', '100ms', '--timeout', '3s');
    if (w.exit === 5) break;
    expect(w.exit, w.stderr).toBe(0);
    seen.push(JSON.parse(w.stdout).type);
  }
  expect(seen).toContain('exit');
  expect(new Set(seen).size).toBe(seen.length);

  behavior.headless = { hang: true, grandchild: true };
  const hung = await launch(direct, {}, { name: 'w2' });
  expect(hung.exit, hung.stderr).toBe(0);
  const rec = await record('w2');
  const stop = await observe('stop', '--runs', runs, '--name', 'w2', '--grace', '2s');
  expect(stop.exit, stop.stderr).toBe(0);
  expect((await record('w2')).end_reason).toBe('stopped');
  expect(await dead(rec.pid)).toBe(true);
  for (const pid of (await readFile(join(root, 'headless-grandchild.pid'), 'utf8')).split('\n').filter(Boolean)) {
    expect(await dead(Number(pid))).toBe(true);
  }
  expect(Bun.spawnSync(['pgrep', '-g', String(rec.pgid)]).stdout.toString().trim()).toBe('');
  expect((await lines('calls.jsonl')).filter(call => call.exe === 'herdr')).toEqual([]);
});

test('a failed worktree creation is reported as uncertain, not created', async () => {
  const bad = await launch([...direct, '--worktree', '/proc/ruach-nope/wt']);
  expect(bad.exit).toBe(4);
  expect(bad.result.worktree_state).toBe('unknown');
  expect(bad.result.diagnostics[0].code).toBe('worktree_uncertain');
  expect(await readdir(runs)).toEqual([]);
});
