/**
 * GitHub-hosted backend: implements the app's /api surface in the browser.
 *  - Sign-in: email + password decrypt the shared GitHub key from vault.json
 *  - Data: ledger.json in the private data repo, via the shared ledger engine
 *  - Writes: optimistic (sha-checked) with automatic retry on conflicts
 *  - Sync: polls GitHub every ~10s (cheap 304s) and announces partner changes
 */
import { handle, isMutation, toProblem, type Ledger, ApiProblem, exportExpenses, financeOf, buildReport, buildLedgerRows, listSettlements } from '../../../shared/ledger';
import { hashEmail, openSecret, type Vault } from '../../../shared/vault';
import { expensesCsv, fileStamp, reportWorkbook, settlementsCsv } from '../../../shared/exports';
import { expenseQuerySchema, rangeQuerySchema } from '../../../shared/schemas';
import { ALLOWED_UPLOAD_TYPES, MAX_UPLOAD_BYTES } from '../../../shared/constants';
import { GitHubConflict, GitHubError, GitHubRepo } from './github';

const API_BASE = (import.meta.env.VITE_GITHUB_API as string | undefined) || 'https://api.github.com';
const SESSION_KEY = 'bl_gh_session';
const POLL_VISIBLE_MS = 10_000;
const POLL_HIDDEN_MS = 60_000;

interface Session {
  token: string;
  slot: number;
}

export interface SyncEvent {
  type: 'change';
  actorId: number | null;
  summary: string;
}

type Listener = (e: SyncEvent | { type: 'status'; connected: boolean }) => void;

let vaultPromise: Promise<Vault | null> | null = null;
let repo: GitHubRepo | null = null;
let session: Session | null = null;
let ledger: Ledger | null = null;
let sha: string | null = null;
let etag = '';
let lastActivityId = 0;
let lastSync = 0;
let pollTimer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<Listener>();

export function loadVault(fresh = false): Promise<Vault | null> {
  if (fresh) vaultPromise = null;
  // Cache-busting query: GitHub Pages' CDN may otherwise serve a copy up to 10 minutes old.
  vaultPromise ??= fetch(`${import.meta.env.BASE_URL}vault.json?t=${Date.now()}`, { cache: 'no-store' })
    .then((r) => (r.ok ? (r.json() as Promise<Vault>) : null))
    .then((v) => (v && Array.isArray(v.entries) && v.entries.length ? v : null))
    .catch(() => null);
  return vaultPromise;
}

function readStoredSession(): Session | null {
  for (const store of [sessionStorage, localStorage]) {
    try {
      const raw = store.getItem(SESSION_KEY);
      if (raw) return JSON.parse(raw) as Session;
    } catch {
      /* storage unavailable */
    }
  }
  return null;
}

function storeSession(s: Session | null, remember = false) {
  for (const store of [sessionStorage, localStorage]) {
    try {
      store.removeItem(SESSION_KEY);
    } catch {
      /* ignore */
    }
  }
  if (!s) return;
  try {
    (remember ? localStorage : sessionStorage).setItem(SESSION_KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

async function ensureRepo(): Promise<GitHubRepo> {
  if (repo) return repo;
  session ??= readStoredSession();
  if (!session) throw new ApiProblem(401, 'Please sign in to continue.');
  const vault = await loadVault();
  if (!vault) throw new ApiProblem(401, 'Workspace is not set up yet.');
  repo = new GitHubRepo(session.token, { owner: vault.owner, repo: vault.repo, branch: vault.branch }, API_BASE);
  return repo;
}

function emit(e: Parameters<Listener>[0]) {
  for (const l of listeners) l(e);
}

/** Fetch the latest ledger (conditional request). Emits change events for partner activity. */
async function refresh(force = false): Promise<Ledger> {
  const r = await ensureRepo();
  let result;
  try {
    result = await r.readLedger(force || !ledger ? undefined : etag);
  } catch (err) {
    if (err instanceof GitHubError && err.status === 401) signOutLocal();
    emit({ type: 'status', connected: false });
    throw new ApiProblem(err instanceof GitHubError ? (err.status === 401 ? 401 : 503) : 503, (err as Error).message);
  }
  emit({ type: 'status', connected: true });
  lastSync = Date.now();
  if (result === 'unchanged') return ledger!;
  if (result === null) throw new ApiProblem(503, 'No ledger data found in the data repository. Partner 1 needs to run the setup.');
  const next = JSON.parse(result.text) as Ledger;
  const meId = myId(next);
  if (ledger) {
    const fresh = next.activity.filter((a) => a.id > lastActivityId);
    for (const a of fresh) if (a.userId !== meId) emit({ type: 'change', actorId: a.userId, summary: a.summary });
  }
  ledger = next;
  sha = result.sha;
  etag = result.etag;
  lastActivityId = next.activity.at(-1)?.id ?? 0;
  return next;
}

function myId(l: Ledger): number {
  const me = l.partners.find((p) => p.slot === session?.slot);
  if (!me) throw new ApiProblem(401, 'Your partner profile was not found in the data.');
  return me.id;
}

async function current(): Promise<Ledger> {
  if (!ledger || Date.now() - lastSync > 4_000) return refresh();
  return ledger;
}

/** Apply a mutation with optimistic concurrency: re-read and retry if the other partner saved first. */
async function mutate(path: string, method: string, body: unknown, query: Record<string, string>) {
  const r = await ensureRepo();
  for (let attempt = 0; attempt < 6; attempt++) {
    const base = attempt === 0 ? await current() : await refresh(true);
    const copy = structuredClone(base);
    const res = handle(copy, { method, path, query, body }, { meId: myId(copy), now: new Date().toISOString() });
    if (!res.change) return res.json;
    try {
      const text = JSON.stringify(copy, null, 1);
      sha = await r.writeLedger(text, sha, `${res.change.summary}`.slice(0, 200));
      ledger = copy;
      etag = '';
      lastActivityId = copy.activity.at(-1)?.id ?? lastActivityId;
      lastSync = Date.now();
      return res.json;
    } catch (err) {
      if (err instanceof GitHubConflict) continue;
      throw new ApiProblem(503, (err as Error).message);
    }
  }
  throw new ApiProblem(409, 'Your partner is saving changes at the same moment. Please try again.');
}

function signOutLocal() {
  storeSession(null);
  session = null;
  repo = null;
  ledger = null;
  sha = null;
  etag = '';
  lastActivityId = 0;
  stopPolling();
}

// ------------------------------------------------------------------ public API

export async function githubApi(path: string, opts: { method?: string; body?: unknown; form?: FormData } = {}): Promise<unknown> {
  const method = (opts.method ?? 'GET').toUpperCase();
  const [pathname, search = ''] = path.split('?');
  const query = Object.fromEntries(new URLSearchParams(search));
  try {
    return await route(pathname, method, opts.body, opts.form, query);
  } catch (err) {
    throw toProblem(err);
  }
}

async function route(path: string, method: string, body: unknown, form: FormData | undefined, query: Record<string, string>) {
  // --- auth / setup
  if (path === '/setup/status') {
    const v = await loadVault();
    return { needsSetup: !v, requiresToken: false, brandName: v?.brandName ?? 'your brand' };
  }
  if (path === '/auth/login' && method === 'POST') return login(body as { email: string; password: string; remember?: boolean });
  if (path === '/auth/logout') {
    signOutLocal();
    return { ok: true };
  }
  if (path === '/auth/me') {
    const l = await refresh();
    const me = l.partners.find((p) => p.id === myId(l))!;
    startPolling();
    return { user: me, partners: [...l.partners].sort((a, b) => a.slot - b.slot), brandName: l.brandName, online: [] };
  }
  if (path === '/auth/password')
    throw new ApiProblem(400, 'In the GitHub edition, passwords are changed by Partner 1 re-running the setup command (see the README).');
  if (path === '/auth/logout-others') return { ok: true, removed: 0 };
  if (path === '/backups') return [];

  // --- attachments (bytes live as files in the data repo)
  if (method === 'POST' && /^\/expenses\/\d+\/attachments$/.test(path)) return uploadAttachments(path, form);
  if (method === 'DELETE' && /^\/attachments\/\d+$/.test(path)) {
    const res = (await mutate(path, method, body, query)) as { ok: boolean; path: string };
    repo?.deleteFile(res.path, 'Remove receipt').catch(() => undefined);
    return { ok: true };
  }

  if (isMutation(method)) return mutate(path, method, body, query);
  const l = await current();
  return handle(l, { method, path, query, body }, { meId: myId(l), now: new Date().toISOString() }).json;
}

async function login({ email, password, remember }: { email: string; password: string; remember?: boolean }) {
  // Always re-read the vault: passwords may have been reset since this page was opened.
  const vault = await loadVault(true);
  if (!vault) throw new ApiProblem(400, 'This workspace has not been set up yet.');
  const h = await hashEmail(String(email ?? ''));
  const entry = vault.entries.find((e) => e.emailHash === h);
  // Setup trims passwords, so trim here too (pasting often adds a trailing space or newline).
  const pw = String(password ?? '').trim();
  // Always run the key derivation so timing doesn't reveal which emails exist.
  const secret = await openSecret(entry ?? vault.entries[0], entry ? String(email) : '', pw);
  if (!entry || !secret) throw new ApiProblem(401, 'Incorrect email or password.');
  signOutLocal();
  session = { token: secret.token, slot: secret.slot };
  try {
    const l = await refresh(true);
    storeSession(session, remember ?? true);
    return { user: l.partners.find((p) => p.id === myId(l)) };
  } catch (err) {
    signOutLocal();
    throw err;
  }
}

async function uploadAttachments(path: string, form: FormData | undefined) {
  const r = await ensureRepo();
  const files = (form?.getAll('files') ?? []).filter((f): f is File => f instanceof File);
  if (!files.length) throw new ApiProblem(400, 'No files received.');
  const stored: { name: string; path: string; mimeType: string; size: number }[] = [];
  for (const f of files.slice(0, 5)) {
    const ext = ALLOWED_UPLOAD_TYPES[f.type];
    if (!ext) throw new ApiProblem(415, 'Only PDF and image files (JPG, PNG, WEBP, GIF, HEIC) are allowed.');
    if (f.size > MAX_UPLOAD_BYTES) throw new ApiProblem(413, 'File is too large (max 10 MB).');
    const p = `receipts/${crypto.randomUUID()}${ext}`;
    await r.putFile(p, new Uint8Array(await f.arrayBuffer()), `Upload receipt ${f.name}`.slice(0, 200));
    stored.push({ name: f.name, path: p, mimeType: f.type, size: f.size });
  }
  return mutate(path, 'POST', { files: stored }, {});
}

/** Blob for an attachment (receipt) by attachment id. */
export async function attachmentBlob(id: number): Promise<{ blob: Blob; name: string }> {
  const l = await current();
  const a = l.attachments.find((x) => x.id === id);
  if (!a) throw new ApiProblem(404, 'Attachment not found');
  const bytes = await (await ensureRepo()).getFile(a.path);
  return { blob: new Blob([bytes as BlobPart], { type: a.mimeType }), name: a.name };
}

/** Builds export / backup files in the browser. */
export async function githubFile(path: string): Promise<{ blob: Blob; filename: string }> {
  const [pathname, search = ''] = path.split('?');
  const query = Object.fromEntries(new URLSearchParams(search));
  const l = await current();
  const csv = (s: string) => new Blob([s], { type: 'text/csv;charset=utf-8' });
  if (pathname === '/export/expenses.csv')
    return { blob: csv(expensesCsv(exportExpenses(l, expenseQuerySchema.parse(query)))), filename: `expenses-${fileStamp()}.csv` };
  if (pathname === '/export/settlements.csv') return { blob: csv(settlementsCsv(listSettlements(l))), filename: `settlements-${fileStamp()}.csv` };
  if (pathname === '/export/report.xlsx') {
    const { from, to } = rangeQuerySchema.parse(query);
    const buf = await reportWorkbook({
      brand: l.brandName,
      from,
      to,
      finance: financeOf(l),
      report: buildReport(l, from, to),
      expenses: exportExpenses(l, { from, to }),
      settlements: listSettlements(l).filter((s) => (!from || s.date >= from) && (!to || s.date <= to)),
      ledger: buildLedgerRows(l, from, to),
    });
    return {
      blob: new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
      filename: `financial-report-${fileStamp()}.xlsx`,
    };
  }
  if (pathname === '/backups/download')
    return { blob: new Blob([JSON.stringify(l, null, 1)], { type: 'application/json' }), filename: `brand-ledger-backup-${fileStamp()}.json` };
  throw new ApiProblem(404, 'Unknown file');
}

export function dataRepoUrl(): Promise<string | null> {
  return loadVault().then((v) => (v ? `https://github.com/${v.owner}/${v.repo}` : null));
}

// ------------------------------------------------------------------ live sync

export function subscribe(l: Listener) {
  listeners.add(l);
  return () => listeners.delete(l);
}

function startPolling() {
  if (pollTimer) return;
  const tick = async () => {
    try {
      if (session) await refresh();
    } catch {
      /* status already emitted */
    }
    pollTimer = setTimeout(tick, document.visibilityState === 'visible' ? POLL_VISIBLE_MS : POLL_HIDDEN_MS);
  };
  pollTimer = setTimeout(tick, POLL_VISIBLE_MS);
  document.addEventListener('visibilitychange', onVisible);
}

function onVisible() {
  if (document.visibilityState === 'visible' && session && Date.now() - lastSync > 3_000) refresh().catch(() => undefined);
}

function stopPolling() {
  clearTimeout(pollTimer);
  pollTimer = undefined;
  document.removeEventListener('visibilitychange', onVisible);
}
