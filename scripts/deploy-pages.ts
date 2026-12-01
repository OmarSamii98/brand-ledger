/**
 * Builds the GitHub Pages edition and publishes it to the `gh-pages` branch.
 * Usage: npm run deploy:pages      (Windows PowerShell: npm.cmd run deploy:pages)
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pagesConfig, run } from './pages-config';

const cfg = pagesConfig();
const root = process.cwd();
const dist = path.join(root, 'client', 'dist-pages');

console.log(`\n▶ Building GitHub Pages edition for ${cfg.siteUrl}`);
run('npx', ['vite', 'build', '--mode', 'github'], { env: { PAGES_BASE: cfg.base } });

fs.writeFileSync(path.join(dist, '.nojekyll'), '');
// Deep links: GitHub Pages serves 404.html for unknown paths; send them to the app.
fs.copyFileSync(path.join(dist, 'index.html'), path.join(dist, '404.html'));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'brand-ledger-pages-'));
fs.cpSync(dist, tmp, { recursive: true });
const name = run('git', ['config', 'user.name'], { quiet: true }).trim() || cfg.owner;
const email = run('git', ['config', 'user.email'], { quiet: true }).trim();
const git = (...args: string[]) => run('git', args, { cwd: tmp, quiet: true });
git('init', '-q', '-b', 'gh-pages');
git('config', 'user.name', name);
if (email) git('config', 'user.email', email);
git('config', 'core.autocrlf', 'false');
git('add', '-A');
git('commit', '-q', '-m', `Deploy site ${new Date().toISOString()}`);
console.log('▶ Publishing to the gh-pages branch…');
run('git', ['push', '--force', '--quiet', cfg.remoteUrl, 'gh-pages'], { cwd: tmp });
fs.rmSync(tmp, { recursive: true, force: true });

// Make sure GitHub Pages serves the gh-pages branch (needs the GitHub CLI; harmless if already on).
try {
  run('gh', ['api', '-X', 'POST', `repos/${cfg.owner}/${cfg.repo}/pages`, '-f', 'source[branch]=gh-pages', '-f', 'source[path]=/'], { quiet: true });
  console.log('▶ GitHub Pages enabled.');
} catch {
  /* already enabled, or gh not available */
}

console.log(`\n✔ Deployed. Live in about a minute at: ${cfg.siteUrl}\n`);
