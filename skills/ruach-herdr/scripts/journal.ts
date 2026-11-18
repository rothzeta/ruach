// Durable-journal helpers shared by the Herdr waiting watcher and the headless observers.
import { createHash } from 'node:crypto';
import {
  closeSync,
  fsyncSync,
  mkdirSync,
  openSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';

export const hash = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');

// Rename plus fsync: an event or uncertain submission is durable before any external effect.
export function save(path: string, value: unknown) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const tmp = path + '.partial',
    fd = openSync(tmp, 'w', 0o600);
  try {
    writeFileSync(fd, JSON.stringify(value, null, 2) + '\n');
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(tmp, path);
  const dir = openSync(dirname(path), 'r');
  try {
    fsyncSync(dir);
  } finally {
    closeSync(dir);
  }
}

export function claim(path: string) {
  const lock = path + '.lock';
  try {
    mkdirSync(lock, { mode: 0o700 });
  } catch {
    throw new Error(
      'Watcher lock exists; verify recorded PID has ended before removing the lock',
    );
  }
  writeFileSync(resolve(lock, 'pid'), String(process.pid));
  return () => rmSync(lock, { recursive: true });
}
