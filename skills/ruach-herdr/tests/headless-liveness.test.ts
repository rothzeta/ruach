import { afterEach, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// Correction cycle 1: recorded pids and process groups can be reused after a run ends or is lost.
const observer = resolve(import.meta.dir, '../scripts/observe.ts');
const roots: string[] = [];
const spawned: { pid: number }[] = [];
afterEach(() => {
  for (const p of spawned.splice(0)) {
    try { process.kill(-p.pid, 'SIGKILL'); } catch {}
    try { process.kill(p.pid, 'SIGKILL'); } catch {}
  }
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
const iso = (ms: number) => new Date(ms).toISOString();
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
function runsDir() {
  const root = mkdtempSync(join(tmpdir(), 'ruach-liveness-'));
  roots.push(root);
  return root;
}
// An unrelated process in its own group, as a reused pid/pgid would be.
async function stranger(cmd: string[] = ['sleep', '300']) {
  const proc = Bun.spawn(cmd, { detached: true, stdin: 'ignore', stdout: 'ignore', stderr: 'ignore' });
  spawned.push(proc);
  await Bun.sleep(100);
  return proc;
}
function record(runs: string, name: string, over: Record<string, any> = {}) {
  const dir = join(runs, name);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const rec = {
    schema_version: 1, name, role: 'implementer', route: null, kind: 'opencode', model: 'native/m', effort: null,
    permissions: 'inherit', placement: 'process', skill_version: '0.3.0', cli_version: '2.1.4',
    supervisor_pid: 999997, pid: null, pgid: null, argv: ['opencode'], log: join(dir, 'output.log'),
    assignment: { source: '/x', copy: join(dir, 'assignment.md'), sha256: 'a' }, handoff: null, budget_ms: 3_600_000,
    started_at: iso(Date.now() - 60_000), ended_at: null, exit_code: null, signal: null, end_reason: null,
    base: null, worktree: dir, cwd: dir, branch: null, ...over,
  };
  writeFileSync(rec.log, '');
  writeFileSync(join(dir, 'run.json'), JSON.stringify(rec));
  return join(dir, 'run.json');
}
async function observe(...args: string[]) {
  const proc = Bun.spawn(['bun', observer, ...args], { stdout: 'pipe', stderr: 'pipe', stdin: 'ignore' });
  const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  return { code, out, err };
}

test('stop does not signal a group reusing the pgid of a run whose end was recorded', async () => {
  const runs = runsDir();
  const other = await stranger();
  record(runs, 'old', {
    pid: other.pid, pgid: other.pid, ended_at: iso(Date.now() - 30_000), exit_code: 0, end_reason: 'exited',
  });
  const r = await observe('stop', '--runs', runs, '--name', 'old', '--grace', '300ms');
  expect(r.code).toBe(0);
  expect(alive(other.pid)).toBe(true);
});

test('a lost run whose pgid was reused by an unrelated group is lost, not running, and stop leaves that group alone', async () => {
  const runs = runsDir();
  const other = await stranger();
  const path = record(runs, 'gone', { pid: other.pid, pgid: other.pid });
  const status = await observe('status', '--runs', runs);
  expect(status.code).toBe(0);
  expect(JSON.parse(status.out).runs[0]).toMatchObject({ state: 'lost', end_reason: 'lost' });
  expect(JSON.parse(readFileSync(path, 'utf8')).end_reason).toBe('lost');
  const stop = await observe('stop', '--runs', runs, '--name', 'gone', '--grace', '300ms');
  expect(stop.code).toBe(0);
  expect(alive(other.pid)).toBe(true);
});

test('stop on a not-yet-lost run with a reused group does not kill it', async () => {
  const runs = runsDir();
  const other = await stranger();
  record(runs, 'stale', { pid: other.pid, pgid: other.pid });
  const stop = await observe('stop', '--runs', runs, '--name', 'stale', '--grace', '300ms');
  expect(stop.code).toBe(0);
  expect(alive(other.pid)).toBe(true);
});

test('a process that merely has supervise in its command line is not another run\'s supervisor', async () => {
  const runs = runsDir();
  const impostor = await stranger(['bun', '-e', 'setInterval(()=>{},1000)', join(runs, 'other', 'supervise.ts'), '/elsewhere/run.json']);
  record(runs, 'w1', { supervisor_pid: impostor.pid, started_at: iso(Date.now() - 1000) });
  const status = await observe('status', '--runs', runs);
  expect(JSON.parse(status.out).runs[0].state).toBe('lost');
  expect(alive(impostor.pid)).toBe(true);
});

for (const option of ['stall', 'interval', 'timeout', 'grace']) {
  test(`--${option} above the timer limit is a usage error`, async () => {
    const runs = runsDir();
    record(runs, 'w1', { ended_at: iso(Date.now()), exit_code: 0, end_reason: 'exited' });
    const command = option === 'grace' ? 'stop' : option === 'stall' ? 'status' : 'watch';
    const extra = command === 'stop' ? ['--name', 'w1'] : [];
    const r = await observe(command, '--runs', runs, ...extra, `--${option}`, '600h');
    expect(r.code).toBe(2);
  });
}

test('status shows the events of a custom --journal', async () => {
  const runs = runsDir();
  record(runs, 'w1', { ended_at: iso(Date.now()), exit_code: 0, end_reason: 'exited' });
  const journal = join(runs, 'custom-events.json');
  const watched = await observe('watch', '--runs', runs, '--journal', journal, '--interval', '100ms', '--timeout', '3s');
  expect(watched.code).toBe(0);
  const status = await observe('status', '--runs', runs, '--journal', journal);
  expect(JSON.parse(status.out).journal_events.map((e: any) => e.type)).toContain('exit');
});

test('a journal lock with no pid yet is held by a watcher that is still claiming it', async () => {
  const runs = runsDir();
  record(runs, 'w1', { ended_at: iso(Date.now()), exit_code: 0, end_reason: 'exited' });
  mkdirSync(join(runs, 'events.json.lock'));
  const r = await observe('watch', '--runs', runs, '--interval', '100ms', '--timeout', '1s');
  expect(r.code).toBe(3);
});

// A reused group whose leader has children: the whole group is foreign.
async function strangerGroup() {
  const leader = await stranger(['bash', '-c', 'sleep 301 & sleep 302 & wait']);
  await Bun.sleep(200);
  const children = Array.from(new Bun.Glob('[0-9]*').scanSync({ cwd: '/proc', onlyFiles: false }))
    .map(Number)
    .filter((pid) => {
      try {
        const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
        return Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[2]) === leader.pid && pid !== leader.pid;
      } catch {
        return false;
      }
    });
  expect(children.length).toBe(2);
  return { leader, children };
}

test('a reused group with a leader and children reads lost and survives stop entirely', async () => {
  const runs = runsDir();
  const { leader, children } = await strangerGroup();
  record(runs, 'reused', { pid: leader.pid, pgid: leader.pid });
  const status = await observe('status', '--runs', runs);
  expect(JSON.parse(status.out).runs[0]).toMatchObject({ state: 'lost', end_reason: 'lost' });
  record(runs, 'reused2', { pid: leader.pid, pgid: leader.pid });
  const stop = await observe('stop', '--runs', runs, '--name', 'reused2', '--grace', '300ms');
  expect(stop.code).toBe(0);
  for (const pid of [leader.pid, ...children]) expect(alive(pid)).toBe(true);
});

test('with the leader gone, remaining members that started with the run are survivors and are stopped', async () => {
  const runs = runsDir();
  const proc = Bun.spawn(['bash', '-c', 'sleep 303 & disown; exec sleep 304'], { detached: true, stdin: 'ignore', stdout: 'ignore', stderr: 'ignore' });
  spawned.push(proc);
  await Bun.sleep(200);
  const pgid = proc.pid;
  record(runs, 'orphans', { pid: pgid, pgid, started_at: iso(Date.now() - 1000) });
  process.kill(pgid, 'SIGKILL'); // the leader dies; its child keeps the group number reserved
  await Bun.sleep(200);
  const stop = await observe('stop', '--runs', runs, '--name', 'orphans', '--grace', '300ms');
  expect(stop.code).toBe(0);
  const left = Array.from(new Bun.Glob('[0-9]*').scanSync({ cwd: '/proc', onlyFiles: false })).filter((p) => {
    try {
      const stat = readFileSync(`/proc/${p}/stat`, 'utf8');
      const rest = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
      return rest[0] !== 'Z' && Number(rest[2]) === pgid;
    } catch {
      return false;
    }
  });
  expect(left).toEqual([]);
});

test('a journal lock whose pid file is empty is still being claimed', async () => {
  const runs = runsDir();
  record(runs, 'w1', { ended_at: iso(Date.now()), exit_code: 0, end_reason: 'exited' });
  mkdirSync(join(runs, 'events.json.lock'));
  writeFileSync(join(runs, 'events.json.lock', 'pid'), '');
  const r = await observe('watch', '--runs', runs, '--interval', '100ms', '--timeout', '1s');
  expect(r.code).toBe(3);
});
