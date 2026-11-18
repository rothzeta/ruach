import { stat, open } from 'node:fs/promises';
import { constants } from 'node:fs';
export const kinds = ['claude', 'codex', 'pi', 'goose', 'opencode', 'dsh', 'omp', 'agy'] as const;
export type Kind = typeof kinds[number];
export const efforts = ['off','none','minimal','low','medium','high','xhigh','max','auto'] as const;
export class Failure extends Error {
  constructor(public exit: 2 | 3 | 4, public code: string, message: string, public field?: string) { super(message); this.name='Failure'; }
}
export function fail(exit: 2 | 3 | 4, code: string, message: string, field?: string): never { throw new Failure(exit,code,message,field); }
export function object(value: unknown, field: string): Record<string, any> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(2,'invalid_mapping','Expected a mapping',field);
  return value as Record<string, any>;
}
export function string(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim() || /[\0\r\n]/.test(value)) fail(2,'invalid_string','Expected a nonempty single-line string',field);
  return value;
}
export function identifier(value: unknown, field: string): string {
  const s=string(value,field);
  if (!/^[a-z][a-z0-9_-]*$/.test(s)) fail(2,'invalid_identifier','Expected a lowercase identifier',field);
  return s;
}
export function exactKeys(value: Record<string, any>, keys: string[], field: string) {
  if (Object.keys(value).some(k=>!keys.includes(k))) fail(2,'unknown_key','Unknown configuration key',field);
}
export async function directory(path: string, field: string) {
  if (!(await stat(path).catch(()=>null))?.isDirectory()) fail(2,'missing_directory','Directory must exist',field);
}
const contentLimit=4*1024*1024;
export async function contents(path: string): Promise<string> {
  // Bounded regular files only: O_NONBLOCK keeps a FIFO from stalling the open, and the
  // descriptor check rejects devices, directories and oversized input.
  let handle;
  try {
    handle=await open(path,constants.O_RDONLY|constants.O_NONBLOCK);
    const info=await handle.stat();
    if(!info.isFile()||info.size>contentLimit)throw Error('unsuitable');
    return await handle.readFile('utf8');
  } catch { return fail(2,'unreadable_file','Required file is unreadable',path); }
  finally { await handle?.close().catch(()=>{}); }
}
export type Permissions = 'inherit' | 'auto-review';
export interface Selection {
  name: string; role: string; roleFile: string; roleHash: string; repo: string; cwd: string;
  resources?: string;
  kind: Kind; model: string; permissions: Permissions; effort?: string; route?: string; provenance: string;
}
export interface Plan {
  argv: string[]; redactedArgv: string[]; coverage: 'live-capable' | 'fixture/failure-only';
  version: string; hiddenWorkflows: string[]; operations: string[];
  configReader?: 'daemon' | 'stdio';
  environment?: Record<string,string>;
  materialize?: (temp: string) => Promise<string[]>;
  // Headless (process placement): applied to the materialized argv. Only adapters with a verified
  // non-interactive mode define it. The instruction is the single launcher-owned launch message.
  headless?: (argv: string[], instruction: string) => string[];
}
export type EndReason = 'exited' | 'budget' | 'stopped' | 'lost';
// run.json, schema_version 1 (docs/design/headless-placement-plan.md "Run directory and record").
export interface RunRecord {
  schema_version: 1;
  name: string; role: string; route: string | null; kind: Kind; model: string; effort: string | null;
  permissions: Permissions; placement: 'process';
  skill_version: string; cli_version: string;
  supervisor_pid: number | null; pid: number | null; pgid: number | null;
  argv: string[]; log: string;
  assignment: { source: string; copy: string; sha256: string };
  handoff: string | null; budget_ms: number;
  started_at: string; ended_at: string | null; exit_code: number | null; signal: string | null;
  end_reason: EndReason | null;
  base: string; worktree: string; cwd: string; branch: string;
}
