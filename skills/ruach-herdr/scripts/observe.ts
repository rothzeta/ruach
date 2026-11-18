#!/usr/bin/env bun
// Observers for headless runs started with `worker.ts start --placement process`:
// status, watch and stop. They read run records, log tails, Git state, hand-back files and
// /proc only. They never call Herdr, never read HERDR_ENV and never launch or clean up a run.
import { createHash } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  readFileSync,
  rmSync,
  statSync,
  openSync,
  readSync,
  closeSync,
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { claim, hash, save } from './journal';
import { run } from './process';
import type { RunRecord } from './contracts';

export type { RunRecord };

class Exit extends Error {
  constructor(
    readonly exit: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
const fail = (exit: number, code: string, message: string): never => {
  throw new Exit(exit, code, message);
};

// Kill grace of the supervisor (scripts/supervise.ts); `stop --grace` only applies to direct signalling.
const SUPERVISOR_GRACE_MS = 10_000;
const CLAIM_MS = 5_000;
const MAX_TIMER_MS = 2 ** 31 - 1;
const durations: Record<string, number> = {
  ms: 1,
  s: 1000,
  m: 60_000,
  h: 3_600_000,
};
function duration(value: string, option: string): number {
  const match = /^(\d+)(ms|s|m|h)$/.exec(value);
  if (!match || Number(match[1]) === 0)
    return fail(2, 'invalid_duration', `--${option} needs an integer with unit ms|s|m|h`);
  const ms = Number(match[1]) * durations[match[2]];
  // Longer values overflow the 32-bit timer limit and would fire at once.
  if (ms > MAX_TIMER_MS)
    return fail(2, 'invalid_duration', `--${option} must not exceed ${MAX_TIMER_MS} ms`);
  return ms;
}

const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

// ---- liveness -------------------------------------------------------------

type Stat = { state: string; pgid: number };
function procStat(pid: number): Stat | null {
  try {
    const text = readFileSync(`/proc/${pid}/stat`, 'utf8');
    const rest = text.slice(text.lastIndexOf(')') + 2).split(' ');
    return { state: rest[0], pgid: Number(rest[2]) };
  } catch {
    return null;
  }
}
const STARTUP_MS = 15_000;
const hasProc = existsSync('/proc/self/stat');

// Live members of a process group. Zombies are gone for our purposes.
function groupMembers(pgid: number): number[] {
  if (!hasProc) {
    try {
      process.kill(-pgid, 0);
      return [pgid];
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === 'EPERM' ? [pgid] : [];
    }
  }
  const found: number[] = [];
  for (const entry of readdirSync('/proc')) {
    if (!/^\d+$/.test(entry)) continue;
    const stat = procStat(Number(entry));
    if (stat && stat.state !== 'Z' && stat.pgid === pgid)
      found.push(Number(entry));
  }
  return found;
}

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
  return procStat(pid)?.state !== 'Z';
}

// Start time of a process in epoch ms, from /proc (field 22 in clock ticks since boot).
// Null when it cannot be established, for example off Linux.
// USER_HZ, the unit of /proc start times, is 100 on mainstream Linux builds; assumed, not read.
const TICKS_PER_SECOND = 100;
let bootMs: number | null | undefined;
function startedAt(pid: number): number | null {
  try {
    if (bootMs === undefined) {
      const line = readFileSync('/proc/stat', 'utf8').split('\n').find((l) => l.startsWith('btime '));
      bootMs = line ? Number(line.split(' ')[1]) * 1000 : null;
    }
    if (bootMs === null) return null;
    const text = readFileSync(`/proc/${pid}/stat`, 'utf8');
    const ticks = Number(text.slice(text.lastIndexOf(')') + 2).split(' ')[19]);
    return Number.isFinite(ticks) ? bootMs + (ticks / TICKS_PER_SECOND) * 1000 : null;
  } catch {
    return null;
  }
}
// Clock tolerance (btime has one-second resolution), and how soon after the record a process
// that the launcher or supervisor itself started must have appeared.
const SKEW_MS = 2_000;
const FOUNDER_MS = STARTUP_MS;
// A process belongs to a run only if it started after the run did. The supervisor and the group
// leader are started by the launcher or supervisor within moments of the record, so a pid that
// began much later is a reused number, not this run's process.
function belongs(pid: number, rec: RunRecord, founder: boolean): boolean {
  const began = startedAt(pid);
  if (began === null) return true;
  const recorded = Date.parse(rec.started_at);
  return began >= recorded - SKEW_MS && (!founder || began <= recorded + FOUNDER_MS);
}
// Only a run whose end was not recorded (or was recorded as lost) can have live processes to act on.
const ended = (rec: RunRecord) => rec.ended_at !== null && rec.end_reason !== 'lost';

// The recorded worker pid only counts while it is still in the recorded group and started with the run.
function workerAlive(rec: RunRecord): boolean {
  if (ended(rec) || !rec.pid || !rec.pgid) return false;
  if (!pidAlive(rec.pid)) return false;
  const stat = procStat(rec.pid);
  if (stat !== null && stat.pgid !== rec.pgid) return false;
  return belongs(rec.pid, rec, rec.pid === rec.pgid);
}

// Verified live members of the run's process group.
function ownGroup(rec: RunRecord): { members: number[]; all: boolean } {
  if (ended(rec) || !rec.pgid || rec.pgid <= 1) return { members: [], all: true };
  const found = groupMembers(rec.pgid);
  // Ownership is decided from the leader (pid == pgid). A live leader that did not start with the
  // run means the number was reused: the whole group is foreign, whatever its children started.
  if (found.includes(rec.pgid) && !belongs(rec.pgid, rec, true)) return { members: [], all: true };
  // With the leader gone the kernel keeps the number reserved while members exist, so those
  // members cannot belong to a reused group; each only needs to have started with the run.
  const members = found.filter((pid) => belongs(pid, rec, false));
  return { members, all: members.length === found.length };
}

function sameFile(a: string, b: string): boolean {
  if (a === b) return true;
  if (!a.endsWith('run.json')) return false;
  try {
    return realpathSync(a) === realpathSync(b);
  } catch {
    return false;
  }
}
// A recorded process only counts as the supervisor while its command line names this run's
// record and it started with the run.
function supervisorAlive(rec: RunRecord, record: string): boolean {
  const pid = rec.supervisor_pid;
  if (ended(rec) || !pid || !pidAlive(pid)) return false;
  const args = commandLine(pid)?.split('\0') ?? null;
  if (args !== null && !args.some((arg) => sameFile(arg, record))) return false;
  return belongs(pid, rec, true);
}
function commandLine(pid: number): string | null {
  try {
    return readFileSync(`/proc/${pid}/cmdline`, 'utf8');
  } catch {
    return null;
  }
}

// ---- runs -----------------------------------------------------------------

const recordPath = (runs: string, name: string) =>
  join(runs, name, 'run.json');

function readRecord(path: string): RunRecord {
  let rec: any;
  try {
    rec = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return fail(4, 'invalid_record', `Unreadable run record ${path}`);
  }
  if (
    !rec ||
    rec.schema_version !== 1 ||
    typeof rec.name !== 'string' ||
    typeof rec.started_at !== 'string' ||
    Number.isNaN(Date.parse(rec.started_at)) ||
    !Number.isFinite(rec.budget_ms) ||
    typeof rec.log !== 'string'
  )
    return fail(4, 'invalid_record', `Unsupported run record ${path}`);
  return rec;
}

function selectNames(runs: string, requested: string[]): string[] {
  let entries: string[];
  try {
    entries = readdirSync(runs, { withFileTypes: true })
      .filter((e) => e.isDirectory() && existsSync(recordPath(runs, e.name)))
      .map((e) => e.name)
      .sort();
  } catch {
    return fail(3, 'runs_unreadable', 'Runs directory is unreadable');
  }
  for (const name of requested)
    if (!entries.includes(name))
      fail(2, 'unknown_run', `No run named ${name} in the runs directory`);
  return requested.length ? [...new Set(requested)].sort() : entries;
}

type Handoff = {
  present: boolean;
  path: string | null;
  sha256: string | null;
  validator: { ok: boolean; codes: string[] } | 'unavailable' | null;
  modified: number | null;
};
type Observation = {
  rec: RunRecord;
  path: string;
  state: 'running' | 'exited' | 'lost';
  now: number;
  elapsed: number;
  overBudget: boolean;
  logBytes: number;
  growthAt: number;
  growthAge: number;
  stalled: boolean;
  lastLine: string | null;
  commitsAhead: number | null;
  handoff: Handoff;
};

function endLost(path: string): RunRecord {
  // Re-read just before writing: the supervisor may have recorded the end meanwhile.
  const rec = readRecord(path);
  if (rec.ended_at === null && rec.end_reason === null) {
    rec.ended_at = new Date().toISOString();
    rec.end_reason = 'lost';
    save(path, rec);
  }
  return rec;
}

function logTail(path: string): { bytes: number; mtime: number; line: string | null } {
  let stat;
  try {
    stat = statSync(path);
  } catch {
    return { bytes: 0, mtime: 0, line: null };
  }
  const length = Math.min(stat.size, 4096);
  const buffer = Buffer.alloc(length);
  const fd = openSync(path, 'r');
  try {
    readSync(fd, buffer, 0, length, stat.size - length);
  } finally {
    closeSync(fd);
  }
  const rows = buffer
    .toString('utf8')
    .split(/\r\n|\r|\n/)
    // eslint-disable-next-line no-control-regex
    .map((row) => row.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ''))
    .filter((row) => row.trim().length > 0);
  const last = rows.at(-1);
  return {
    bytes: stat.size,
    mtime: stat.mtimeMs,
    line: last === undefined ? null : last.slice(0, 200),
  };
}

const handoffLimit = 4 * 1024 * 1024;
async function inspectHandoff(rec: RunRecord): Promise<Handoff> {
  const none: Handoff = {
    present: false,
    path: null,
    sha256: null,
    validator: null,
    modified: null,
  };
  if (!rec.handoff) return none;
  const base = resolve(rec.cwd);
  const path = resolve(base, rec.handoff);
  const within = relative(base, path);
  if (within.startsWith('..') || resolve(within) === within)
    return { ...none, path };
  let stat;
  try {
    stat = lstatSync(path);
  } catch {
    return { ...none, path };
  }
  if (!stat.isFile() || stat.size > handoffLimit) return { ...none, path };
  const sha256 = createHash('sha256').update(readFileSync(path)).digest('hex');
  const validator = join(
    import.meta.dir,
    '../../ruach-handoff/scripts/validate.ts',
  );
  let verdict: Handoff['validator'] = 'unavailable';
  if (existsSync(validator)) {
    const result = await run(
      [process.execPath, validator, path, '--repo', rec.worktree ?? base],
      base,
      15000,
    );
    try {
      const parsed = JSON.parse(result.stdout);
      if (!result.timedOut && typeof parsed.ok === 'boolean')
        verdict = {
          ok: parsed.ok,
          codes: (parsed.diagnostics ?? []).map((d: any) => String(d.code)),
        };
    } catch {}
  }
  return { present: true, path, sha256, validator: verdict, modified: stat.mtimeMs };
}

async function commitsAhead(rec: RunRecord): Promise<number | null> {
  if (!rec.base || !rec.branch || !rec.worktree) return null;
  const result = await run(
    ['git', '-C', rec.worktree, 'rev-list', '--count', `${rec.base}..${rec.branch}`],
    rec.worktree,
    10000,
  );
  const count = Number(result.stdout.trim());
  return result.exit === 0 && Number.isSafeInteger(count) ? count : null;
}

async function observeRun(
  runs: string,
  name: string,
  stall: number,
): Promise<Observation> {
  const path = recordPath(runs, name);
  let rec = readRecord(path);
  const now = Date.now();
  let state: Observation['state'] = 'exited';
  if (rec.ended_at === null) {
    // The launcher records the run before the supervisor fills in any pid.
    const starting =
      rec.supervisor_pid === null &&
      rec.pid === null &&
      now - Date.parse(rec.started_at) < STARTUP_MS;
    const alive =
      starting ||
      supervisorAlive(rec, path) ||
      workerAlive(rec) ||
      ownGroup(rec).members.length > 0;
    if (alive) state = 'running';
    else {
      rec = endLost(path);
      state = rec.end_reason === 'lost' ? 'lost' : 'exited';
    }
  } else if (rec.end_reason === 'lost') state = 'lost';
  const started = Date.parse(rec.started_at);
  const elapsed = (rec.ended_at ? Date.parse(rec.ended_at) : now) - started;
  const log = logTail(rec.log);
  const growthAt = log.mtime || started;
  const growthAge = Math.max(0, now - growthAt);
  return {
    rec,
    path,
    state,
    now,
    elapsed,
    overBudget: rec.end_reason === 'budget' || elapsed > rec.budget_ms,
    logBytes: log.bytes,
    growthAt,
    growthAge,
    stalled: state === 'running' && growthAge > stall,
    lastLine: log.line,
    commitsAhead: await commitsAhead(rec),
    handoff: await inspectHandoff(rec),
  };
}

function memAvailableKb(): number | null {
  try {
    const match = /^MemAvailable:\s+(\d+)/m.exec(readFileSync('/proc/meminfo', 'utf8'));
    return match ? Number(match[1]) : null;
  } catch {
    return null;
  }
}

// ---- journal --------------------------------------------------------------

type JournalEvent = { id: string; type: string; name: string; created: number };
type Journal = { schema_version: 1; runs: string; events: JournalEvent[] };
function readJournal(path: string, runs: string): Journal {
  if (!existsSync(path)) return { schema_version: 1, runs, events: [] };
  try {
    const journal = JSON.parse(readFileSync(path, 'utf8'));
    if (journal.runs !== runs || !Array.isArray(journal.events))
      throw new Error('mismatch');
    return journal;
  } catch {
    return fail(
      4,
      'invalid_journal',
      'Journal is unreadable or belongs to another runs directory; retain it and choose a new --journal',
    );
  }
}

type Candidate = { id: string; type: string; name: string; at: number; detail: object; run: string };
function candidates(runs: string, o: Observation, stall: number): Candidate[] {
  const { rec } = o;
  const key = [runs, rec.name, rec.started_at];
  const started = Date.parse(rec.started_at);
  const found: Candidate[] = [];
  const add = (type: string, at: number, identity: unknown[], detail: object) =>
    found.push({
      id: hash([...key, ...identity]),
      type,
      name: rec.name,
      at,
      detail,
      run: o.path,
    });
  if (rec.ended_at !== null)
    add('exit', Date.parse(rec.ended_at), ['exit', rec.end_reason, rec.exit_code, rec.signal], {
      end_reason: rec.end_reason,
      exit_code: rec.exit_code,
      signal: rec.signal,
    });
  if (o.overBudget)
    add('over-budget', started + rec.budget_ms, ['over-budget'], {
      budget_ms: rec.budget_ms,
      elapsed_ms: o.elapsed,
    });
  if (o.state === 'running' && o.stalled)
    add('stall', o.growthAt + stall, ['stall', o.logBytes], {
      log_bytes: o.logBytes,
      last_growth_age_ms: o.growthAge,
    });
  if (o.handoff.present)
    add('hand-back', o.handoff.modified ?? o.now, ['hand-back', o.handoff.sha256], {
      path: o.handoff.path,
      sha256: o.handoff.sha256,
      validator: o.handoff.validator,
    });
  return found;
}

// ---- commands -------------------------------------------------------------

const options = {
  runs: { type: 'string' },
  name: { type: 'string', multiple: true },
  stall: { type: 'string' },
  interval: { type: 'string' },
  timeout: { type: 'string' },
  journal: { type: 'string' },
  grace: { type: 'string' },
} as const;
const usage =
  'Usage: observe.ts status --runs DIR [--name N]... [--stall DUR] | watch --runs DIR [--journal FILE] [--stall DUR] [--interval DUR] [--timeout DUR] [--name N]... | stop --runs DIR --name N [--grace DUR]';

function parse(argv: string[], allowed: (keyof typeof options)[]) {
  let values: any;
  try {
    values = parseArgs({ args: argv, options, allowPositionals: false, strict: true }).values;
  } catch {
    return fail(2, 'usage', usage);
  }
  for (const key of Object.keys(values) as (keyof typeof options)[])
    if (!allowed.includes(key)) fail(2, 'usage', `--${key} is not valid here. ${usage}`);
  if (!values.runs) fail(2, 'usage', `--runs is required. ${usage}`);
  return {
    runs: resolve(values.runs),
    names: (values.name ?? []) as string[],
    stall: duration(values.stall ?? '10m', 'stall'),
    interval: duration(values.interval ?? '5s', 'interval'),
    timeout: values.timeout === undefined ? null : duration(values.timeout, 'timeout'),
    grace: duration(values.grace ?? '10s', 'grace'),
    journal: resolve(values.journal ?? join(values.runs, 'events.json')),
  };
}

const iso = (ms: number) => new Date(ms).toISOString();
const flat = (v: unknown) => (typeof v === 'string' ? v : v === null ? '-' : String(v));

async function status(argv: string[]): Promise<number> {
  const a = parse(argv, ['runs', 'name', 'stall', 'journal']);
  const names = selectNames(a.runs, a.names);
  const rows = [];
  for (const name of names) {
    const o = await observeRun(a.runs, name, a.stall);
    rows.push({
      name,
      state: o.state,
      exit_code: o.rec.exit_code,
      end_reason: o.rec.end_reason,
      skill_version: o.rec.skill_version,
      elapsed_ms: o.elapsed,
      budget_ms: o.rec.budget_ms,
      over_budget: o.overBudget,
      log_bytes: o.logBytes,
      last_growth_age_ms: o.growthAge,
      stalled: o.stalled,
      last_line: o.lastLine,
      commits_ahead: o.commitsAhead,
      handoff: {
        present: o.handoff.present,
        path: o.handoff.path,
        sha256: o.handoff.sha256,
        validator: o.handoff.validator,
      },
    });
  }
  const journalPath = a.journal;
  let recent: JournalEvent[] = [];
  try {
    recent = readJournal(journalPath, a.runs).events.slice(-20);
  } catch {}
  console.log(
    JSON.stringify({
      schema_version: 1,
      mem_available_kb: memAvailableKb(),
      runs: rows,
      journal_events: recent,
    }),
  );
  for (const r of rows)
    console.error(
      [r.name, r.state, flat(r.end_reason), `${Math.round(r.elapsed_ms / 1000)}s`, `log ${r.log_bytes}B`, r.stalled ? 'STALLED' : '', r.over_budget ? 'OVER-BUDGET' : '', r.handoff.present ? 'handoff' : '']
        .filter(Boolean)
        .join('  '),
    );
  return 0;
}

// A lock left by a dead watcher is reclaimed: journal writes are atomic, so it is safe.
function claimJournal(journal: string): () => void {
  const lock = journal + '.lock';
  if (existsSync(lock)) {
    let pid = NaN;
    try {
      pid = Number(readFileSync(join(lock, 'pid'), 'utf8'));
    } catch {}
    const cmd = Number.isSafeInteger(pid) && pid > 0 ? commandLine(pid) : null;
    // A claimant creates the lock before it writes its pid: no pid yet means still claiming.
    let fresh = false;
    try {
      fresh = Date.now() - statSync(lock).mtimeMs < CLAIM_MS;
    } catch {}
    const live =
      ((!Number.isSafeInteger(pid) || pid <= 0) && fresh) ||
      (Number.isSafeInteger(pid) &&
        pid > 0 &&
        pidAlive(pid) &&
        (cmd === null || /observe\.ts|worker\.ts/.test(cmd)));
    if (live) fail(3, 'journal_locked', `Journal is held by live watcher ${pid}`);
    rmSync(lock, { recursive: true, force: true });
  }
  try {
    return claim(journal);
  } catch {
    return fail(3, 'journal_locked', 'Journal was claimed by another watcher');
  }
}

async function watch(argv: string[]): Promise<number> {
  const a = parse(argv, ['runs', 'name', 'stall', 'interval', 'timeout', 'journal']);
  const names = selectNames(a.runs, a.names);
  mkdirSync(dirname(a.journal), { recursive: true, mode: 0o700 });
  const release = claimJournal(a.journal);
  let stopped = false;
  const halt = () => {
    stopped = true;
  };
  process.on('SIGTERM', halt);
  process.on('SIGINT', halt);
  const deadline = a.timeout === null ? Infinity : Date.now() + a.timeout;
  try {
    while (!stopped) {
      const journal = readJournal(a.journal, a.runs);
      const known = new Set(journal.events.map((e) => e.id));
      const pending: Candidate[] = [];
      let live = false;
      for (const name of names) {
        const o = await observeRun(a.runs, name, a.stall);
        if (o.state === 'running') live = true;
        pending.push(...candidates(a.runs, o, a.stall).filter((c) => !known.has(c.id)));
      }
      pending.sort((x, y) => x.at - y.at || x.name.localeCompare(y.name));
      const next = pending[0];
      if (next) {
        // Persist first; only a persisted event is ever printed.
        journal.events.push({ id: next.id, type: next.type, name: next.name, created: Date.now() });
        try {
          save(a.journal, journal);
        } catch {
          return fail(4, 'journal_write_failed', 'Could not persist the event journal');
        }
        console.log(
          JSON.stringify({
            schema_version: 1,
            id: next.id,
            type: next.type,
            name: next.name,
            at: iso(next.at),
            run: next.run,
            detail: next.detail,
          }),
        );
        return 0;
      }
      if (!live) return fail(5, 'drained', 'Every selected run has ended and all its events are journaled');
      if (Date.now() >= deadline) return fail(5, 'timeout', 'No new event before --timeout');
      await sleep(Math.min(a.interval, Math.max(10, deadline - Date.now())));
    }
    return fail(5, 'interrupted', 'Watcher interrupted');
  } finally {
    release();
    process.off('SIGTERM', halt);
    process.off('SIGINT', halt);
  }
}

function signal(target: number, sig: NodeJS.Signals) {
  try {
    process.kill(target, sig);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'EPERM') fail(3, 'permission_denied', 'Permission denied sending a signal to the run');
    if (code !== 'ESRCH') throw error;
  }
}
async function until(check: () => boolean, ms: number) {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() >= end) return false;
    await sleep(25);
  }
  return true;
}

async function stop(argv: string[]): Promise<number> {
  const a = parse(argv, ['runs', 'name', 'grace']);
  if (a.names.length !== 1) fail(2, 'usage', `stop needs exactly one --name. ${usage}`);
  const [name] = selectNames(a.runs, a.names);
  const path = recordPath(a.runs, name);
  let rec = readRecord(path);
  const pgid = rec.pgid;
  const safe = pgid !== null && pgid > 1 && pgid !== process.pid;
  // Only processes that belong to this run are ever signalled, and none once its end is recorded.
  const group = () => (safe ? ownGroup(readRecord(path)).members : []);
  const endedNow = () => readRecord(path).ended_at !== null;
  const hit = (sig: NodeJS.Signals) => {
    const mine = ownGroup(readRecord(path));
    // The whole group when every member is verified; otherwise only the verified ones.
    if (mine.all && mine.members.length > 0) signal(-pgid!, sig);
    else for (const pid of mine.members) signal(pid, sig);
  };

  // Prefer the supervisor: it records the end itself, after its own fixed kill grace.
  if (rec.ended_at === null && supervisorAlive(rec, path)) {
    signal(rec.supervisor_pid!, 'SIGTERM');
    await until(() => endedNow() || !supervisorAlive(rec, path), Math.max(a.grace, SUPERVISOR_GRACE_MS) + 3000);
  }
  // Whatever verified processes remain are signalled directly: TERM, then KILL after the grace.
  if (safe && group().length > 0) {
    hit('SIGTERM');
    if (!(await until(() => group().length === 0, a.grace))) {
      hit('SIGKILL');
      await until(() => group().length === 0, 3000);
    }
  }
  const survivors = group();
  if (survivors.length > 0)
    fail(4, 'processes_survive', `Processes ${survivors.join(', ')} survive SIGKILL in group ${pgid}`);
  rec = readRecord(path);
  let recorded = false;
  if (rec.ended_at === null && !supervisorAlive(rec, path)) {
    rec.ended_at = new Date().toISOString();
    rec.end_reason = 'stopped';
    rec.signal = rec.signal ?? 'SIGTERM';
    save(path, rec);
    recorded = true;
  }
  console.log(
    JSON.stringify({
      schema_version: 1,
      action: 'stopped',
      name,
      run: path,
      end_reason: rec.end_reason,
      recorded_by_stop: recorded,
      pgid,
    }),
  );
  return 0;
}

export async function main(argv: string[]): Promise<number> {
  try {
    const [command, ...rest] = argv;
    if (command === 'status') return await status(rest);
    if (command === 'watch') return await watch(rest);
    if (command === 'stop') return await stop(rest);
    return fail(2, 'usage', usage);
  } catch (error) {
    const e =
      error instanceof Exit
        ? error
        : new Exit(4, 'operation_failed', 'Operation failed');
    console.error(`${e.code}: ${e.message}`);
    // Draining (5) is a normal answer for watch; the diagnostic is still on stdout for scripts.
    if (e.exit !== 5)
      console.log(
        JSON.stringify({
          schema_version: 1,
          ok: false,
          diagnostics: [{ code: e.code, message: e.message }],
        }),
      );
    return e.exit;
  }
}
if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
