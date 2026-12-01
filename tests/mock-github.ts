/**
 * In-memory imitation of the parts of the GitHub REST API the app uses
 * (contents GET/PUT/DELETE with sha + ETag semantics, git blobs), optionally
 * also serving a static site. Used by tests and for local browser testing.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export interface MockGitHub {
  url: string;
  files: Map<string, { content: Buffer; sha: string }>;
  writes: number;
  close: () => Promise<void>;
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
};

export function startMockGitHub(opts: { port?: number; token: string; owner: string; repo: string; staticDir?: string; staticBase?: string }): Promise<MockGitHub> {
  const files = new Map<string, { content: Buffer; sha: string }>();
  const state = { writes: 0 };
  const prefix = `/repos/${opts.owner}/${opts.repo}`;

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url!, 'http://x');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, If-None-Match, X-GitHub-Api-Version, Accept');
    res.setHeader('Access-Control-Allow-Methods', 'GET, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Expose-Headers', 'ETag');
    if (req.method === 'OPTIONS') return res.writeHead(204).end();

    // Static site
    if (opts.staticDir && opts.staticBase && url.pathname.startsWith(opts.staticBase)) {
      let rel = decodeURIComponent(url.pathname.slice(opts.staticBase.length)) || 'index.html';
      let file = path.join(opts.staticDir, rel);
      if (!file.startsWith(opts.staticDir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(opts.staticDir, 'index.html');
      rel = file;
      res.writeHead(200, { 'Content-Type': MIME[path.extname(rel)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
      return res.end(fs.readFileSync(rel));
    }

    const json = (status: number, body: unknown, headers: Record<string, string> = {}) => {
      res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
      res.end(JSON.stringify(body));
    };
    if (req.headers.authorization !== `Bearer ${opts.token}`) return json(401, { message: 'Bad credentials' });
    if (!url.pathname.startsWith(prefix)) return json(404, { message: 'Not Found' });
    const sub = url.pathname.slice(prefix.length);

    const blob = /^\/git\/blobs\/(\w+)$/.exec(sub);
    if (blob && req.method === 'GET') {
      const f = [...files.values()].find((x) => x.sha === blob[1]);
      return f ? json(200, { sha: f.sha, content: f.content.toString('base64'), encoding: 'base64' }) : json(404, { message: 'Not Found' });
    }

    const m = /^\/contents\/(.+)$/.exec(sub);
    if (!m) return json(404, { message: 'Not Found' });
    const p = decodeURIComponent(m[1]);
    const existing = files.get(p);

    if (req.method === 'GET') {
      if (!existing) return json(404, { message: 'Not Found' });
      const etag = `"${existing.sha}"`;
      if (req.headers['if-none-match'] === etag) return res.writeHead(304, { ETag: etag }).end();
      // Like GitHub: files over 1 MB come back without inline content.
      const big = existing.content.length > 1024 * 1024;
      return json(200, { sha: existing.sha, path: p, encoding: big ? 'none' : 'base64', content: big ? '' : existing.content.toString('base64') }, { ETag: etag });
    }

    const body = await new Promise<string>((resolve) => {
      let s = '';
      req.on('data', (c) => (s += c));
      req.on('end', () => resolve(s));
    });
    const b = body ? JSON.parse(body) : {};

    if (req.method === 'PUT') {
      if (existing && b.sha !== existing.sha) return json(409, { message: `${p} does not match ${b.sha}` });
      if (!existing && b.sha) return json(422, { message: 'sha supplied for new file' });
      const content = Buffer.from(b.content, 'base64');
      const sha = crypto.createHash('sha1').update(content).update(String(Date.now() + Math.random())).digest('hex');
      files.set(p, { content, sha });
      state.writes++;
      return json(existing ? 200 : 201, { content: { sha, path: p } });
    }
    if (req.method === 'DELETE') {
      if (!existing) return json(404, { message: 'Not Found' });
      if (b.sha !== existing.sha) return json(409, { message: 'sha mismatch' });
      files.delete(p);
      return json(200, { commit: {} });
    }
    json(405, { message: 'Method not allowed' });
  });

  return new Promise((resolve) => {
    server.listen(opts.port ?? 0, '127.0.0.1', () => {
      const port = (server.address() as { port: number }).port;
      resolve({
        url: `http://127.0.0.1:${port}`,
        files,
        get writes() {
          return state.writes;
        },
        close: () => new Promise<void>((r) => server.close(() => r())),
      });
    });
  });
}
