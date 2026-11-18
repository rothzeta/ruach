// Supervisor for one headless worker: `bun supervise.ts <runs>/<name>/run.json`.
// The launcher spawns it detached with stdio ignored. It owns the native process group, the
// budget, and the end fields of the run record. The launch payload arrives in
// RUACH_HEADLESS_LAUNCH (never on disk) and is removed from the native environment.
import { closeSync, fsyncSync, openSync, readFileSync, renameSync, writeSync } from 'node:fs';
import { dirname } from 'node:path';
import type { EndReason, RunRecord } from './contracts';

export interface Launch {
  exe: string;
  argv: string[];
  cwd: string;
  grace_ms: number;
}

// Atomic record write: write `.partial`, fsync, rename, fsync the directory.
export function saveRecord(path: string, record: RunRecord) {
  const partial = path + '.partial';
  const descriptor = openSync(partial, 'w', 0o600);
  try {
    writeSync(descriptor, JSON.stringify(record) + '\n');
    fsyncSync(descriptor);
  } finally {
    closeSync(descriptor);
  }
  renameSync(partial, path);
  const directory = openSync(dirname(path), 'r');
  try {
    fsyncSync(directory);
  } finally {
    closeSync(directory);
  }
}

function signalGroup(pgid: number, signal: NodeJS.Signals) {
  try {
    process.kill(-pgid, signal);
  } catch {}
}

async function supervise(path: string) {
  const payload = process.env.RUACH_HEADLESS_LAUNCH;
  delete process.env.RUACH_HEADLESS_LAUNCH;
  if (!payload) throw new Error('missing launch payload');
  const launch = JSON.parse(payload) as Launch;
  const record = JSON.parse(readFileSync(path, 'utf8')) as RunRecord;
  const environment = Object.fromEntries(
    Object.entries(process.env).filter(([key, value]) => value !== undefined && !key.startsWith('HERDR_')),
  ) as Record<string, string>;

  const log = openSync(record.log, 'a', 0o600);
  let child: ReturnType<typeof Bun.spawn>;
  try {
    // Own process group (pgid = pid), stdin at EOF, one combined log.
    child = Bun.spawn([launch.exe, ...launch.argv], {
      cwd: launch.cwd,
      env: environment,
      stdin: 'ignore',
      stdout: log,
      stderr: log,
      detached: true,
    });
  } catch (error) {
    writeSync(log, `ruach: could not execute ${launch.exe}\n`);
    saveRecord(path, {
      ...record,
      supervisor_pid: process.pid,
      ended_at: new Date().toISOString(),
      exit_code: 127,
      end_reason: 'exited',
    });
    return;
  } finally {
    closeSync(log);
  }
  const pgid = child.pid;
  let current: RunRecord = { ...record, supervisor_pid: process.pid, pid: child.pid, pgid };
  saveRecord(path, current);

  let reason: EndReason | null = null;
  let escalation: ReturnType<typeof setTimeout> | undefined;
  const terminate = (why: EndReason) => {
    if (reason) return;
    reason = why;
    current = { ...current, end_reason: why };
    saveRecord(path, current);
    signalGroup(pgid, 'SIGTERM');
    escalation = setTimeout(() => signalGroup(pgid, 'SIGKILL'), launch.grace_ms);
  };
  const budget = setTimeout(() => terminate('budget'), record.budget_ms);
  process.on('SIGTERM', () => terminate('stopped'));
  process.on('SIGINT', () => terminate('stopped'));
  process.on('SIGHUP', () => terminate('stopped'));

  const code = await child.exited;
  clearTimeout(budget);
  clearTimeout(escalation);
  // Reap descendants that outlived the leader.
  signalGroup(pgid, 'SIGKILL');
  saveRecord(path, {
    ...current,
    ended_at: new Date().toISOString(),
    exit_code: child.signalCode ? null : code,
    signal: child.signalCode ?? null,
    end_reason: reason ?? 'exited',
  });
}

if (import.meta.main) {
  const path = process.argv[2];
  if (!path) process.exit(2);
  await supervise(path).catch(() => process.exit(1));
  process.exit(0);
}
