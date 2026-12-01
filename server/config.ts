import path from 'node:path';

export const ROOT = process.cwd();

/** Running on Railway (it injects RAILWAY_ENVIRONMENT and, with a volume, RAILWAY_VOLUME_MOUNT_PATH). */
export const ON_RAILWAY = Boolean(process.env.RAILWAY_ENVIRONMENT);

export const DATA_DIR = path.resolve(process.env.DATA_DIR ?? process.env.RAILWAY_VOLUME_MOUNT_PATH ?? path.join(ROOT, 'data'));
export const DB_PATH = path.join(DATA_DIR, 'brand-ledger.db');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
export const BACKUP_DIR = path.join(DATA_DIR, 'backups');
export const CLIENT_DIST = path.join(ROOT, 'client', 'dist');

export const PORT = Number(process.env.PORT ?? 4000);
export const HOST = process.env.HOST ?? '0.0.0.0';
const flag = (name: string, fallback: boolean) => (process.env[name] === undefined ? fallback : process.env[name] === 'true');

/** Secure cookies when serving over HTTPS. Defaults to on for Railway (always HTTPS). */
export const COOKIE_SECURE = flag('COOKIE_SECURE', ON_RAILWAY);
/** Optional: if set, the first-run setup form requires this token. */
export const SETUP_TOKEN = process.env.SETUP_TOKEN ?? '';
/** Set TRUST_PROXY=true behind a reverse proxy (nginx, Caddy...). Defaults to on for Railway. */
export const TRUST_PROXY = flag('TRUST_PROXY', ON_RAILWAY);

export const SESSION_DAYS = 30;
export const BACKUP_KEEP = Number(process.env.BACKUP_KEEP ?? 14);
export const BACKUP_INTERVAL_HOURS = Number(process.env.BACKUP_INTERVAL_HOURS ?? 24);
