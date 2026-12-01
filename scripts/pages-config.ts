import { execFileSync } from 'node:child_process';

/** Derives GitHub owner / repo names from the `origin` remote of this checkout. */
export function pagesConfig() {
  const url = execFileSync('git', ['remote', 'get-url', 'origin'], { encoding: 'utf8' }).trim();
  const m = /github\.com[/:]([^/]+)\/([^/.]+?)(?:\.git)?$/.exec(url);
  if (!m) throw new Error(`origin is not a GitHub repository: ${url}`);
  const [, owner, repo] = m;
  return {
    owner,
    repo,
    remoteUrl: url,
    dataRepo: process.env.DATA_REPO ?? `${repo}-data`,
    base: `/${repo}/`,
    siteUrl: `https://${owner.toLowerCase()}.github.io/${repo}/`,
  };
}

export function run(cmd: string, args: string[], opts: { cwd?: string; env?: NodeJS.ProcessEnv; quiet?: boolean } = {}) {
  return execFileSync(cmd, args, {
    cwd: opts.cwd,
    env: { ...process.env, ...opts.env },
    encoding: 'utf8',
    stdio: opts.quiet ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    shell: process.platform === 'win32' && (cmd === 'npm' || cmd === 'npx'),
  });
}
