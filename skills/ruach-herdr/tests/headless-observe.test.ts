import { afterEach, expect, test } from 'bun:test';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const scripts = resolve(import.meta.dir, '../scripts');
// The status tests run the sibling handoff validator, which needs that skill's dependencies.
if (!existsSync(resolve(import.meta.dir, '../../ruach-handoff/node_modules')))
  throw new Error('Test prerequisite failed: run `bun install --frozen-lockfile` in skills/ruach-handoff (just install does this) before these tests.');
const roots: string[] = [];
const spawned: { pid: number; kill(): void }[] = [];

afterEach(() => {
  for (const p of spawned.splice(0)) {
    try {
      process.kill(-p.pid, 'SIGKILL');
    } catch {}
  }
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

function temp() {
  const root = mkdtempSync(join(tmpdir(), 'ruach-observe-'));
  roots.push(root);
  return root;
}

const iso = (ms: number) => new Date(ms).toISOString();

// Members of a process group, from /proc; zombies are not alive.
function members(pgid: number): number[] {
  const found: number[] = [];
  for (const entry of readdirSync('/proc')) {
    if (!/^\d+$/.test(entry)) continue;
    try {
      const stat = readFileSync(`/proc/${entry}/stat`, 'utf8');
      const rest = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
      if (rest[0] !== 'Z' && Number(rest[2]) === pgid) found.push(Number(entry));
    } catch {}
  }
  return found;
}

async function until(check: () => boolean, ms = 5000) {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('condition not reached');
    await Bun.sleep(25);
  }
}

// A real process group: a shell and a grandchild, both in their own group.
async function group() {
  const proc = Bun.spawn(['sh', '-c', 'sleep 60 & sleep 60'], {
    detached: true,
    stdin: 'ignore',
    stdout: 'ignore',
    stderr: 'ignore',
  });
  spawned.push(proc);
  await until(() => members(proc.pid).length >= 3);
  return proc;
}

type Run = Record<string, any>;
function record(runs: string, name: string, over: Run = {}): Run {
  const dir = join(runs, name);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const rec: Run = {
    schema_version: 1,
    name,
    role: 'implementer',
    route: 'impl-flash',
    kind: 'opencode',
    model: 'bifrost/deepseek-v4.1-flash#none',
    effort: null,
    permissions: 'inherit',
    placement: 'process',
    skill_version: '0.3.0',
    cli_version: '2.1.4',
    supervisor_pid: null,
    pid: null,
    pgid: null,
    argv: ['opencode', 'run', '<launch-instruction>'],
    log: join(dir, 'output.log'),
    assignment: { source: '/x/a.md', copy: join(dir, 'assignment.md'), sha256: 'a' },
    handoff: null,
    budget_ms: 3_600_000,
    started_at: iso(Date.now() - 2000),
    ended_at: null,
    exit_code: null,
    signal: null,
    end_reason: null,
    base: null,
    worktree: dir,
    cwd: dir,
    branch: null,
    ...over,
  };
  writeFileSync(rec.log, over.logText ?? '');
  delete rec.logText;
  writeFileSync(join(dir, 'run.json'), JSON.stringify(rec));
  return rec;
}
const read = (runs: string, name: string) =>
  JSON.parse(readFileSync(join(runs, name, 'run.json'), 'utf8'));
const ended = {
  ended_at: iso(Date.now() - 500),
  exit_code: 0,
  end_reason: 'exited',
};

function envWithout(extra: Record<string, string> = {}) {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env))
    if (v !== undefined && !k.startsWith('HERDR_')) env[k] = v;
  return { ...env, ...extra };
}
async function observe(
  args: string[],
  opts: { script?: string; env?: Record<string, string> } = {},
) {
  const proc = Bun.spawn(
    ['bun', opts.script ?? join(scripts, 'observe.ts'), ...args],
    { env: opts.env ?? envWithout(), stdout: 'pipe', stderr: 'pipe', stdin: 'ignore' },
  );
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { code, out, err };
}
const lines = (text: string) =>
  text.split('\n').filter(Boolean).map((l) => JSON.parse(l));
const status = async (runs: string, ...more: string[]) => {
  const r = await observe(['status', '--runs', runs, ...more]);
  expect(r.code).toBe(0);
  return JSON.parse(r.out);
};
const watch = (runs: string, ...more: string[]) =>
  observe(['watch', '--runs', runs, '--interval', '50ms', '--timeout', '1500ms', ...more]);

function git(cwd: string, ...args: string[]) {
  const r = Bun.spawnSync(
    ['git', '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args],
    { cwd, env: { PATH: process.env.PATH ?? '', HOME: cwd } },
  );
  if (r.exitCode !== 0) throw new Error(new TextDecoder().decode(r.stderr));
  return new TextDecoder().decode(r.stdout).trim();
}

const validReport =
  'task: t\nstatus: complete\noutcome: done\nartifacts: []\nverification: not-run\ndiscoveries: []\nblockers: []\n\n# Report\n';

test('status reports a running worker with every field', async () => {
  const root = temp();
  const runs = join(root, 'runs');
  const wt = join(root, 'wt');
  mkdirSync(wt);
  git(wt, 'init', '-q', '-b', 'main');
  writeFileSync(join(wt, 'f'), '1');
  git(wt, 'add', '.');
  git(wt, 'commit', '-qm', 'base');
  const base = git(wt, 'rev-parse', 'HEAD');
  git(wt, 'checkout', '-qb', 'work');
  writeFileSync(join(wt, 'g'), '2');
  git(wt, 'add', '.');
  git(wt, 'commit', '-qm', 'one');
  mkdirSync(join(wt, 'reports'));
  writeFileSync(join(wt, 'reports/h.md'), validReport);
  const proc = await group();
  const long = 'x'.repeat(300);
  record(runs, 'w1', {
    pid: proc.pid,
    pgid: proc.pid,
    supervisor_pid: null,
    base,
    branch: 'work',
    worktree: wt,
    cwd: wt,
    handoff: 'reports/h.md',
    budget_ms: 600_000,
    logText: `first\nsecond \u001b[31mred\u0007\n${long}\n`,
  });
  const out = await status(runs, '--name', 'w1');
  expect(out.schema_version).toBe(1);
  expect(typeof out.mem_available_kb).toBe('number');
  const run = out.runs[0];
  expect(run).toMatchObject({
    name: 'w1',
    state: 'running',
    exit_code: null,
    end_reason: null,
    budget_ms: 600_000,
    over_budget: false,
    stalled: false,
    commits_ahead: 1,
  });
  expect(run.elapsed_ms).toBeGreaterThanOrEqual(1500);
  expect(run.log_bytes).toBeGreaterThan(300);
  expect(run.last_growth_age_ms).toBeGreaterThanOrEqual(0);
  expect(run.last_line).toBe('x'.repeat(200));
  expect(run.handoff.present).toBe(true);
  expect(run.handoff.path).toBe(join(wt, 'reports/h.md'));
  expect(run.handoff.sha256).toMatch(/^[0-9a-f]{64}$/);
  expect(run.handoff.validator.ok).toBe(true);
  expect(run.handoff.validator.codes).toEqual([]);
});

test('status strips control characters from the last line', async () => {
  const root = temp();
  const runs = join(root, 'runs');
  const proc = await group();
  record(runs, 'w1', {
    pid: proc.pid,
    pgid: proc.pid,
    logText: 'a\n\u001b[31mred\u0007 tail\u0000\n',
  });
  const out = await status(runs);
  expect(out.runs[0].last_line).toBe('[31mred tail');
});

test('status marks an invalid hand-back and an absent one', async () => {
  const root = temp();
  const runs = join(root, 'runs');
  const wt = join(root, 'wt');
  mkdirSync(wt);
  writeFileSync(join(wt, 'bad.md'), '# nothing structured\n');
  const proc = await group();
  record(runs, 'bad', { pid: proc.pid, pgid: proc.pid, worktree: wt, cwd: wt, handoff: 'bad.md' });
  record(runs, 'none', { pid: proc.pid, pgid: proc.pid, worktree: wt, cwd: wt, handoff: 'missing.md' });
  const out = await status(runs);
  const by = Object.fromEntries(out.runs.map((r: any) => [r.name, r]));
  expect(by.bad.handoff.present).toBe(true);
  expect(by.bad.handoff.validator.ok).toBe(false);
  expect(by.bad.handoff.validator.codes.length).toBeGreaterThan(0);
  expect(by.none.handoff).toMatchObject({ present: false, sha256: null });
});

test('status reports the validator as unavailable without the sibling skill', async () => {
  const root = temp();
  const lonely = join(root, 'skills/ruach-herdr/scripts');
  mkdirSync(lonely, { recursive: true });
  for (const f of ['observe.ts', 'journal.ts', 'process.ts', 'contracts.ts'])
    copyFileSync(join(scripts, f), join(lonely, f));
  const runs = join(root, 'runs');
  const wt = join(root, 'wt');
  mkdirSync(wt);
  writeFileSync(join(wt, 'h.md'), validReport);
  const proc = await group();
  record(runs, 'w1', { pid: proc.pid, pgid: proc.pid, worktree: wt, cwd: wt, handoff: 'h.md' });
  const r = await observe(['status', '--runs', runs], { script: join(lonely, 'observe.ts') });
  expect(r.code).toBe(0);
  expect(JSON.parse(r.out).runs[0].handoff.validator).toBe('unavailable');
});

test('status reports exited, lost and pid reuse', async () => {
  const root = temp();
  const runs = join(root, 'runs');
  record(runs, 'done', { ...ended, pid: 999999, pgid: 999999 });
  record(runs, 'gone', { pid: 999998, pgid: 999998, supervisor_pid: 999997 });
  // A live process that is not in the recorded group: the recorded pid was reused.
  record(runs, 'reused', { pid: process.pid, pgid: 999996 });
  const out = await status(runs);
  const by = Object.fromEntries(out.runs.map((r: any) => [r.name, r]));
  expect(by.done).toMatchObject({ state: 'exited', exit_code: 0, end_reason: 'exited' });
  expect(by.gone).toMatchObject({ state: 'lost', end_reason: 'lost' });
  expect(by.reused).toMatchObject({ state: 'lost', end_reason: 'lost' });
  expect(read(runs, 'gone')).toMatchObject({ end_reason: 'lost' });
  expect(read(runs, 'gone').ended_at).not.toBeNull();
});

test('status treats a freshly recorded run without pids as still starting', async () => {
  const root = temp();
  const runs = join(root, 'runs');
  record(runs, 'new', { started_at: iso(Date.now() - 500) });
  const run = (await status(runs)).runs[0];
  expect(run.state).toBe('running');
  expect(read(runs, 'new').end_reason).toBeNull();
});

test('status flags stall and over-budget', async () => {
  const root = temp();
  const runs = join(root, 'runs');
  const proc = await group();
  const rec = record(runs, 'w1', {
    pid: proc.pid,
    pgid: proc.pid,
    budget_ms: 100,
    logText: 'x\n',
  });
  const old = new Date(Date.now() - 5000);
  utimesSync(rec.log, old, old);
  const run = (await status(runs, '--stall', '300ms')).runs[0];
  expect(run.stalled).toBe(true);
  expect(run.over_budget).toBe(true);
  expect(run.last_growth_age_ms).toBeGreaterThanOrEqual(4000);
});

test('status rejects unknown names and an unreadable runs directory', async () => {
  const root = temp();
  const runs = join(root, 'runs');
  record(runs, 'w1', ended);
  expect((await observe(['status', '--runs', runs, '--name', 'nope'])).code).toBe(2);
  expect((await observe(['status', '--runs', join(root, 'missing')])).code).toBe(3);
  expect((await observe(['status'])).code).toBe(2);
  expect((await observe(['status', '--runs', runs, '--stall', '5'])).code).toBe(2);
});

test('watch fires one exit event per invocation and never repeats it', async () => {
  const root = temp();
  const runs = join(root, 'runs');
  record(runs, 'w1', { ...ended, exit_code: 3, pid: 999999, pgid: 999999 });
  const first = await watch(runs);
  expect(first.code).toBe(0);
  const [event] = lines(first.out);
  expect(event).toMatchObject({ schema_version: 1, type: 'exit', name: 'w1' });
  expect(event.detail.exit_code).toBe(3);
  expect(event.run).toBe(join(runs, 'w1', 'run.json'));
  const journal = JSON.parse(readFileSync(join(runs, 'events.json'), 'utf8'));
  expect(journal.events.map((e: any) => e.id)).toEqual([event.id]);
  const second = await watch(runs);
  expect(second.code).toBe(5);
  expect(second.out).toBe('');
});

test('watch fires stall once per log size', async () => {
  const root = temp();
  const runs = join(root, 'runs');
  const proc = await group();
  const rec = record(runs, 'w1', { pid: proc.pid, pgid: proc.pid, logText: 'quiet\n' });
  const old = new Date(Date.now() - 5000);
  utimesSync(rec.log, old, old);
  const first = await watch(runs, '--stall', '300ms');
  expect(first.code).toBe(0);
  expect(lines(first.out)[0]).toMatchObject({ type: 'stall', name: 'w1' });
  expect(lines(first.out)[0].detail.log_bytes).toBe(6);
  expect((await watch(runs, '--stall', '300ms')).code).toBe(5);
  // New growth, then a new stall: a new event.
  writeFileSync(rec.log, 'quiet\nmore\n');
  utimesSync(rec.log, old, old);
  const third = await watch(runs, '--stall', '300ms');
  expect(third.code).toBe(0);
  expect(lines(third.out)[0].detail.log_bytes).toBe(11);
});

test('watch fires over-budget for a running worker past its budget', async () => {
  const root = temp();
  const runs = join(root, 'runs');
  const proc = await group();
  record(runs, 'w1', { pid: proc.pid, pgid: proc.pid, budget_ms: 100 });
  const first = await watch(runs, '--stall', '1h');
  expect(first.code).toBe(0);
  expect(lines(first.out)[0]).toMatchObject({ type: 'over-budget', name: 'w1' });
  expect((await watch(runs, '--stall', '1h')).code).toBe(5);
});

test('watch fires over-budget for a budget kill, then exit', async () => {
  const root = temp();
  const runs = join(root, 'runs');
  record(runs, 'w1', { ...ended, end_reason: 'budget', exit_code: null, signal: 'SIGTERM', budget_ms: 100 });
  const types: string[] = [];
  for (let i = 0; i < 2; i++) types.push(lines((await watch(runs)).out)[0].type);
  expect(types.sort()).toEqual(['exit', 'over-budget']);
  expect((await watch(runs)).code).toBe(5);
});

test('watch fires hand-back on appearance and on each content change', async () => {
  const root = temp();
  const runs = join(root, 'runs');
  const wt = join(root, 'wt');
  mkdirSync(wt);
  const proc = await group();
  record(runs, 'w1', { pid: proc.pid, pgid: proc.pid, worktree: wt, cwd: wt, handoff: 'h.md' });
  expect((await watch(runs, '--stall', '1h', '--timeout', '300ms')).code).toBe(5);
  writeFileSync(join(wt, 'h.md'), validReport);
  const first = await watch(runs, '--stall', '1h');
  expect(first.code).toBe(0);
  expect(lines(first.out)[0]).toMatchObject({ type: 'hand-back', name: 'w1' });
  expect((await watch(runs, '--stall', '1h', '--timeout', '300ms')).code).toBe(5);
  writeFileSync(join(wt, 'h.md'), validReport + 'more\n');
  const changed = await watch(runs, '--stall', '1h');
  expect(changed.code).toBe(0);
  expect(lines(changed.out)[0].id).not.toBe(lines(first.out)[0].id);
});

test('watch emits the oldest pending event first, one per call', async () => {
  const root = temp();
  const runs = join(root, 'runs');
  const wt = join(root, 'wt');
  mkdirSync(wt);
  writeFileSync(join(wt, 'h.md'), validReport);
  record(runs, 'w1', {
    ...ended,
    ended_at: iso(Date.now() + 60_000),
    pid: 999999,
    pgid: 999999,
    worktree: wt,
    cwd: wt,
    handoff: 'h.md',
  });
  const types: string[] = [];
  for (let i = 0; i < 2; i++) types.push(lines((await watch(runs)).out)[0].type);
  expect(types).toEqual(['hand-back', 'exit']);
});

test('a killed watcher leaves a stale lock that a new watcher reclaims without duplicating', async () => {
  const root = temp();
  const runs = join(root, 'runs');
  const proc = await group();
  record(runs, 'w1', { pid: proc.pid, pgid: proc.pid });
  const blocked = Bun.spawn(
    ['bun', join(scripts, 'observe.ts'), 'watch', '--runs', runs, '--interval', '50ms', '--stall', '1h'],
    { env: envWithout(), stdout: 'pipe', stderr: 'pipe', stdin: 'ignore' },
  );
  await until(() => existsSync(join(runs, 'events.json.lock/pid')));
  const second = await watch(runs);
  expect(second.code).toBe(3);
  blocked.kill('SIGKILL');
  await blocked.exited;
  expect(existsSync(join(runs, 'events.json.lock'))).toBe(true);
  // Now the run ends; the reclaiming watcher emits it once.
  writeFileSync(join(runs, 'w1', 'run.json'), JSON.stringify({ ...read(runs, 'w1'), ...ended }));
  const first = await watch(runs);
  expect(first.code).toBe(0);
  expect(lines(first.out)).toHaveLength(1);
  expect((await watch(runs)).code).toBe(5);
  expect(existsSync(join(runs, 'events.json.lock'))).toBe(false);
});

test('a lock whose recorded pid is not a live watcher is reclaimed', async () => {
  const root = temp();
  const runs = join(root, 'runs');
  record(runs, 'w1', { ...ended });
  mkdirSync(join(runs, 'events.json.lock'), { recursive: true });
  writeFileSync(join(runs, 'events.json.lock/pid'), '999999');
  const r = await watch(runs);
  expect(r.code).toBe(0);
  expect(lines(r.out)[0].type).toBe('exit');
});

test('watch exits 5 on timeout while a run can still produce events', async () => {
  const root = temp();
  const runs = join(root, 'runs');
  const proc = await group();
  record(runs, 'w1', { pid: proc.pid, pgid: proc.pid });
  const start = Date.now();
  const r = await observe(['watch', '--runs', runs, '--interval', '50ms', '--timeout', '400ms', '--stall', '1h']);
  expect(r.code).toBe(5);
  expect(Date.now() - start).toBeGreaterThanOrEqual(350);
});

test('watch reports a journal write failure with exit 4', async () => {
  const root = temp();
  const runs = join(root, 'runs');
  record(runs, 'w1', { ...ended });
  mkdirSync(join(runs, 'events.json.partial'));
  expect((await watch(runs)).code).toBe(4);
});

test('stop ends a whole process group with no supervisor and records it', async () => {
  const root = temp();
  const runs = join(root, 'runs');
  const proc = await group();
  record(runs, 'w1', { pid: proc.pid, pgid: proc.pid, supervisor_pid: 999997 });
  const r = await observe(['stop', '--runs', runs, '--name', 'w1', '--grace', '300ms']);
  expect(r.code).toBe(0);
  expect(members(proc.pid)).toEqual([]);
  expect(read(runs, 'w1')).toMatchObject({ end_reason: 'stopped' });
  expect(read(runs, 'w1').ended_at).not.toBeNull();
  expect(JSON.parse(r.out)).toMatchObject({ action: 'stopped', name: 'w1' });
  expect((await observe(['stop', '--runs', runs, '--name', 'w1'])).code).toBe(0);
});

test('stop escalates to SIGKILL for a group that ignores SIGTERM', async () => {
  const root = temp();
  const runs = join(root, 'runs');
  const proc = Bun.spawn(['sh', '-c', "trap '' TERM; sleep 60 & sleep 60"], {
    detached: true,
    stdin: 'ignore',
    stdout: 'ignore',
    stderr: 'ignore',
  });
  spawned.push(proc);
  await until(() => members(proc.pid).length >= 3);
  record(runs, 'w1', { pid: proc.pid, pgid: proc.pid });
  const r = await observe(['stop', '--runs', runs, '--name', 'w1', '--grace', '300ms']);
  expect(r.code).toBe(0);
  expect(members(proc.pid)).toEqual([]);
});

test('stop signals a live supervisor and leaves no descendants', async () => {
  const root = temp();
  const runs = join(root, 'runs');
  const proc = await group();
  const rec = record(runs, 'w1', { pid: proc.pid, pgid: proc.pid });
  // Stand-in supervisor: on SIGTERM it kills the group and records the end.
  const code = `
    const fs = require('node:fs');
    const [path, pgid] = [process.argv[1], Number(process.argv[2])];
    process.on('SIGTERM', () => {
      try { process.kill(-pgid, 'SIGKILL'); } catch {}
      const r = JSON.parse(fs.readFileSync(path, 'utf8'));
      r.end_reason = 'stopped'; r.ended_at = new Date().toISOString(); r.signal = 'SIGTERM';
      fs.writeFileSync(path, JSON.stringify(r));
      process.exit(0);
    });
    setInterval(() => {}, 1000);
  `;
  const path = join(runs, 'w1', 'run.json');
  // The trailing 'supervise' argument lets observers recognise it by its command line.
  const real = Bun.spawn(['bun', '-e', code, path, String(proc.pid), 'supervise'], {
    detached: true,
    stdin: 'ignore',
    stdout: 'ignore',
    stderr: 'ignore',
  });
  spawned.push(real);
  await Bun.sleep(300);
  writeFileSync(path, JSON.stringify({ ...rec, supervisor_pid: real.pid, pid: proc.pid, pgid: proc.pid }));
  const r = await observe(['stop', '--runs', runs, '--name', 'w1', '--grace', '1s']);
  expect(r.code).toBe(0);
  expect(members(proc.pid)).toEqual([]);
  expect(read(runs, 'w1').end_reason).toBe('stopped');
});

test('stop validates its arguments and the run name', async () => {
  const root = temp();
  const runs = join(root, 'runs');
  record(runs, 'w1', ended);
  expect((await observe(['stop', '--runs', runs])).code).toBe(2);
  expect((await observe(['stop', '--runs', runs, '--name', 'nope'])).code).toBe(2);
  expect((await observe(['frob', '--runs', runs])).code).toBe(2);
});

test('observers never call herdr nor read HERDR_ENV', async () => {
  const root = temp();
  const runs = join(root, 'runs');
  const bin = join(root, 'bin');
  mkdirSync(bin);
  const calls = join(root, 'herdr-calls');
  writeFileSync(join(bin, 'herdr'), `#!/bin/sh\necho "$@" >> ${calls}\nexit 1\n`, { mode: 0o755 });
  const env = envWithout({ PATH: `${bin}:${process.env.PATH}` });
  expect(env.HERDR_ENV).toBeUndefined();
  const proc = await group();
  record(runs, 'w1', { pid: proc.pid, pgid: proc.pid });
  expect((await observe(['status', '--runs', runs], { env })).code).toBe(0);
  const w = await observe(['watch', '--runs', runs, '--interval', '50ms', '--timeout', '200ms', '--stall', '1h'], { env });
  expect(w.code).toBe(5);
  expect((await observe(['stop', '--runs', runs, '--name', 'w1', '--grace', '200ms'], { env })).code).toBe(0);
  expect(existsSync(calls)).toBe(false);
});
