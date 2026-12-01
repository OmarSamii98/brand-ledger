/**
 * Minimal GitHub REST client for the data repository (contents API).
 * Works in the browser and in Node 22 (global fetch).
 */
import { fromB64, toB64 } from '../../../shared/vault';

export class GitHubConflict extends Error {}

export class GitHubError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface RepoRef {
  owner: string;
  repo: string;
  branch: string;
}

export const LEDGER_PATH = 'ledger.json';

const utf8ToB64 = (s: string) => toB64(new TextEncoder().encode(s));
const b64ToUtf8 = (b: string) => new TextDecoder().decode(fromB64(b));

export class GitHubRepo {
  constructor(
    private token: string,
    public ref: RepoRef,
    private apiBase = 'https://api.github.com',
  ) {}

  private url(path: string) {
    return `${this.apiBase}/repos/${this.ref.owner}/${this.ref.repo}${path}`;
  }

  async request(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    let res: Response;
    try {
      res = await fetch(this.url(path), {
        method,
        cache: 'no-store',
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${this.token}`,
          'X-GitHub-Api-Version': '2022-11-28',
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...headers,
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new GitHubError(0, 'Cannot reach GitHub. Check your internet connection.');
    }
    if (res.status === 401) throw new GitHubError(401, 'The GitHub access key is invalid or expired. Ask Partner 1 to re-run the setup.');
    if (res.status === 403 && res.headers.get('x-ratelimit-remaining') === '0')
      throw new GitHubError(429, 'GitHub rate limit reached. Please wait a few minutes.');
    return res;
  }

  /** Reads ledger.json. Returns null if it does not exist yet. */
  async readLedger(etag?: string): Promise<{ text: string; sha: string; etag: string } | null | 'unchanged'> {
    const res = await this.request('GET', `/contents/${LEDGER_PATH}?ref=${encodeURIComponent(this.ref.branch)}`, undefined, etag ? { 'If-None-Match': etag } : {});
    if (res.status === 304) return 'unchanged';
    if (res.status === 404) return null;
    if (!res.ok) throw new GitHubError(res.status, `GitHub error ${res.status} reading data`);
    const j = (await res.json()) as { sha: string; content?: string; encoding?: string };
    let text: string;
    if (j.encoding === 'base64' && j.content) text = b64ToUtf8(j.content);
    else {
      // Files over 1 MB come back without content: fetch the blob instead.
      const blob = await this.request('GET', `/git/blobs/${j.sha}`);
      if (!blob.ok) throw new GitHubError(blob.status, 'GitHub error reading large data file');
      text = b64ToUtf8(((await blob.json()) as { content: string }).content);
    }
    return { text, sha: j.sha, etag: res.headers.get('etag') ?? '' };
  }

  /** Writes ledger.json; throws GitHubConflict if someone else wrote first. Returns the new sha. */
  async writeLedger(text: string, sha: string | null, message: string): Promise<string> {
    const res = await this.request('PUT', `/contents/${LEDGER_PATH}`, {
      message,
      content: utf8ToB64(text),
      branch: this.ref.branch,
      ...(sha ? { sha } : {}),
    });
    if (res.status === 409 || res.status === 422) throw new GitHubConflict('Data changed on GitHub');
    if (!res.ok) throw new GitHubError(res.status, `GitHub error ${res.status} saving data`);
    return ((await res.json()) as { content: { sha: string } }).content.sha;
  }

  async putFile(path: string, bytes: Uint8Array, message: string) {
    const res = await this.request('PUT', `/contents/${path}`, { message, content: toB64(bytes), branch: this.ref.branch });
    if (!res.ok) throw new GitHubError(res.status, `GitHub error ${res.status} uploading file`);
  }

  async getFile(path: string): Promise<Uint8Array> {
    const res = await this.request('GET', `/contents/${path}?ref=${encodeURIComponent(this.ref.branch)}`);
    if (!res.ok) throw new GitHubError(res.status, res.status === 404 ? 'Receipt file not found' : `GitHub error ${res.status}`);
    const j = (await res.json()) as { sha: string; content?: string; encoding?: string };
    if (j.encoding === 'base64' && j.content) return fromB64(j.content);
    const blob = await this.request('GET', `/git/blobs/${j.sha}`);
    if (!blob.ok) throw new GitHubError(blob.status, 'GitHub error reading file');
    return fromB64(((await blob.json()) as { content: string }).content);
  }

  async deleteFile(path: string, message: string) {
    const meta = await this.request('GET', `/contents/${path}?ref=${encodeURIComponent(this.ref.branch)}`);
    if (!meta.ok) return;
    const { sha } = (await meta.json()) as { sha: string };
    await this.request('DELETE', `/contents/${path}`, { message, sha, branch: this.ref.branch });
  }
}
