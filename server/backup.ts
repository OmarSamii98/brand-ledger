import fs from 'node:fs';
import path from 'node:path';
import { getDb } from './db';
import { BACKUP_DIR, BACKUP_INTERVAL_HOURS, BACKUP_KEEP } from './config';

/**
 * Consistent online snapshot using SQLite's VACUUM INTO (safe while the app is running).
 * Keeps the newest BACKUP_KEEP automatic snapshots.
 */
export function createBackup(prefix = 'auto'): string {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const file = path.join(BACKUP_DIR, `${prefix}-${stamp}.db`);
  getDb().prepare('VACUUM INTO ?').run(file);
  prune(prefix);
  return file;
}

function prune(prefix: string) {
  const files = fs
    .readdirSync(BACKUP_DIR)
    .filter((f) => f.startsWith(`${prefix}-`) && f.endsWith('.db'))
    .sort()
    .reverse();
  for (const f of files.slice(BACKUP_KEEP)) fs.rmSync(path.join(BACKUP_DIR, f), { force: true });
}

export function listBackups() {
  if (!fs.existsSync(BACKUP_DIR)) return [];
  return fs
    .readdirSync(BACKUP_DIR)
    .filter((f) => f.endsWith('.db'))
    .map((f) => {
      const st = fs.statSync(path.join(BACKUP_DIR, f));
      return { name: f, size: st.size, createdAt: st.mtime.toISOString() };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function scheduleBackups() {
  const run = () => {
    try {
      const file = createBackup('auto');
      console.log(`[backup] snapshot written: ${path.basename(file)}`);
    } catch (err) {
      console.error('[backup] failed', err);
    }
  };
  // First snapshot shortly after boot, then on the configured interval.
  const first = setTimeout(run, 10_000);
  const timer = setInterval(run, BACKUP_INTERVAL_HOURS * 3600_000);
  first.unref();
  timer.unref();
}
