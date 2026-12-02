/**
 * One-time setup (and password reset) for the GitHub Pages edition.
 * Run by Partner 1 from the project folder:
 *     npm run github:setup          (Windows PowerShell: npm.cmd run github:setup)
 *
 * 1. You create a GitHub access key limited to the private data repository.
 * 2. You choose the brand name and both partners' names, emails and passwords.
 * 3. The key is encrypted separately with each partner's password (vault.json),
 *    the data file is created, and the site is published to GitHub Pages.
 * The key itself is never written anywhere in plain text.
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { execFileSync } from 'node:child_process';
import { GitHubRepo } from '../client/src/github/github';
import { createLedger, type Ledger } from '../shared/ledger';
import { MIN_VAULT_PASSWORD, sealSecret, type Vault } from '../shared/vault';
import { pagesConfig, run } from './pages-config';

const cfg = pagesConfig();

/** Optional prefill: --brand "Name" --p1 "Name" --p1-email a@b.c --p2 "Name" --p2-email d@e.f */
const argv = process.argv.slice(2);
const flag = (name: string) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1]?.trim() || undefined : undefined;
};
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
let muted = false;
const rlo = rl as unknown as { _writeToOutput: (s: string) => void; output: NodeJS.WriteStream };
rlo._writeToOutput = (s: string) => {
  if (!muted) rlo.output.write(s);
  else if (s.includes('\n') || s.includes('\r')) rlo.output.write('\n');
};

function ask(question: string, opts: { hidden?: boolean; def?: string } = {}): Promise<string> {
  return new Promise((resolve) => {
    const q = opts.def ? `${question} [${opts.def}]: ` : `${question}: `;
    rl.question(q, (answer) => {
      if (opts.hidden) {
        muted = false;
        process.stdout.write('\n');
      }
      resolve(answer.trim() || opts.def || '');
    });
    if (opts.hidden) muted = true;
  });
}

const bold = (s: string) => `\x1b[1m${s}\x1b[0m`;
const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;

async function askRequired(q: string, def?: string, valid?: (v: string) => string | null) {
  for (;;) {
    const v = await ask(q, { def });
    const err = !v ? 'This is required.' : valid?.(v) ?? null;
    if (!err) return v;
    console.log(`  ✖ ${err}`);
  }
}

const emailOk = (v: string) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? null : 'Enter a valid email address.');

/** Strong, readable random password, e.g. "Kq7m-x2Pa-9vRt-Lw4e". */
function generatePassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const chars = [...bytes].map((b) => alphabet[b % alphabet.length]).join('');
  return chars.match(/.{4}/g)!.join('-');
}

const generated: { name: string; email: string; password: string }[] = [];

async function askPassword(who: string, email: string) {
  for (;;) {
    const p1 = await ask(`  Password for ${who} — press Enter to auto-generate a strong one (or type one, min ${MIN_VAULT_PASSWORD} chars, hidden)`, {
      hidden: true,
    });
    if (!p1) {
      const pw = generatePassword();
      generated.push({ name: who, email, password: pw });
      console.log('  ✔ Strong password generated (saved to partner-passwords.txt at the end).');
      return pw;
    }
    if (p1.length < MIN_VAULT_PASSWORD) {
      console.log(`  ✖ Use at least ${MIN_VAULT_PASSWORD} characters — longer is safer.`);
      continue;
    }
    const p2 = await ask('  Type it again', { hidden: true });
    if (p1 !== p2) {
      console.log('  ✖ The passwords did not match, try again.');
      continue;
    }
    return p1;
  }
}

function openBrowser(url: string) {
  try {
    if (process.platform === 'win32') execFileSync('cmd', ['/c', 'start', '', url.replace(/&/g, '^&')], { stdio: 'ignore' });
    else execFileSync(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { stdio: 'ignore' });
  } catch {
    /* the URL is printed anyway */
  }
}

async function main() {
  console.log(`\n${bold('Brand Ledger — GitHub setup')}`);
  console.log(dim(`Website:          ${cfg.siteUrl}`));
  console.log(dim(`Private data repo: https://github.com/${cfg.owner}/${cfg.dataRepo}\n`));

  // ---- 1. access key
  const tokenUrl =
    'https://github.com/settings/personal-access-tokens/new?' +
    new URLSearchParams({
      name: `Brand Ledger (${cfg.dataRepo})`,
      description: 'Lets the Brand Ledger website read and save data in the private data repository.',
      target_name: cfg.owner,
      expires_in: 'none',
      contents: 'write',
    }).toString();
  const resetMode = argv.includes('--reset');
  if (resetMode) {
    const listUrl = 'https://github.com/settings/personal-access-tokens';
    console.log(bold('Password reset — step 1: get a fresh access key'));
    console.log('Your GitHub tokens page is opening. On it:');
    console.log(`  • Click ${bold(`Brand Ledger (${cfg.dataRepo})`)}`);
    console.log(`  • Click ${bold('Regenerate token')} → confirm → copy the new key`);
    console.log(dim(`  (If the page didn't open: ${listUrl})\n`));
    openBrowser(listUrl);
  } else {
    console.log(bold('Step 1 — create the access key (one time)'));
    console.log('A GitHub page is opening. On it:');
    console.log(`  • Repository access → ${bold('Only select repositories')} → pick ${bold(cfg.dataRepo)}`);
    console.log(`  • Permissions → Repository → ${bold('Contents: Read and write')} (should be pre-selected)`);
    console.log(`  • Click ${bold('Generate token')} and copy it.`);
    console.log(dim(`  (If the page didn't open: ${tokenUrl})\n`));
    openBrowser(tokenUrl);
  }

  let repo: GitHubRepo;
  let token = '';
  let existing: { ledger: Ledger; sha: string } | null = null;
  for (;;) {
    token = await ask('Paste the access key here (hidden)', { hidden: true });
    if (!token) continue;
    repo = new GitHubRepo(token, { owner: cfg.owner, repo: cfg.dataRepo, branch: 'main' });
    try {
      const r = await repo.readLedger();
      existing = r && r !== 'unchanged' ? { ledger: JSON.parse(r.text) as Ledger, sha: r.sha } : null;
      console.log('  ✔ Key works.\n');
      break;
    } catch (err) {
      console.log(`  ✖ ${(err as Error).message}`);
      console.log(`    Make sure the key has access to ${cfg.dataRepo} with Contents: Read and write.\n`);
    }
  }

  // ---- 2. workspace details
  let ledger: Ledger;
  if (existing) {
    ledger = existing.ledger;
    console.log(bold('Step 2 — existing workspace found'));
    console.log(`  Brand: ${ledger.brandName}`);
    console.log(`  Expenses recorded: ${ledger.expenses.filter((e) => !e.deletedAt).length}`);
    console.log('  Your data is kept. Only the sign-in passwords are replaced.\n');
  } else {
    console.log(bold('Step 2 — your workspace'));
    const pre = async (f: string, q: string, valid?: (v: string) => string | null) => {
      const v = flag(f);
      if (v && !valid?.(v)) {
        console.log(`  ${q}: ${bold(v)}`);
        return v;
      }
      return askRequired(`  ${q}`, undefined, valid);
    };
    const brand = await pre('brand', 'Brand name');
    const p1n = await pre('p1', 'Partner 1 full name (you)');
    const p1e = await pre('p1-email', 'Partner 1 email (used to sign in)', emailOk);
    const p2n = await pre('p2', 'Partner 2 full name');
    const p2e = await pre('p2-email', 'Partner 2 email (used to sign in)', (v) =>
      emailOk(v) ?? (v.toLowerCase() === p1e.toLowerCase() ? 'Each partner needs a different email.' : null),
    );
    ledger = createLedger(brand, [
      { name: p1n, email: p1e },
      { name: p2n, email: p2e },
    ], new Date().toISOString());
    console.log('');
  }

  const partners = [...ledger.partners].sort((a, b) => a.slot - b.slot);
  if (existing && argv.includes('--change-emails')) {
    for (const p of partners) {
      p.email = (await askRequired(`  Sign-in email for ${p.name}`, p.email, emailOk)).toLowerCase();
    }
    if (partners[0].email === partners[1].email) throw new Error('Each partner needs a different email.');
  }

  console.log(`\n${bold('Step 3 — passwords')}`);
  console.log(dim('  Share Partner 2’s password with them privately.\n'));
  const passwords: string[] = [];
  for (const p of partners) passwords.push(await askPassword(p.name, p.email));
  rl.close();

  // ---- 3. save data, vault, publish
  console.log(`\n${bold('Step 4 — saving & publishing')}`);
  await repo.writeLedger(JSON.stringify(ledger, null, 1), existing?.sha ?? null, existing ? 'Update sign-in emails' : `Create workspace "${ledger.brandName}"`);
  console.log('  ✔ Data saved in the private repository');

  console.log(dim('  Encrypting the access key for each partner (takes a few seconds)…'));
  const vault: Vault = {
    version: 1,
    brandName: ledger.brandName,
    owner: cfg.owner,
    repo: cfg.dataRepo,
    branch: 'main',
    entries: await Promise.all(partners.map((p, i) => sealSecret(p.email, passwords[i], { token, slot: p.slot }))),
  };
  const vaultPath = path.join(process.cwd(), 'client', 'public', 'vault.json');
  fs.writeFileSync(vaultPath, JSON.stringify(vault, null, 2) + '\n');
  console.log('  ✔ Encrypted sign-in vault written');

  run('npx', ['tsx', 'scripts/deploy-pages.ts']);

  try {
    run('git', ['add', 'client/public/vault.json'], { quiet: true });
    run('git', ['commit', '-q', '-m', 'Update encrypted sign-in vault'], { quiet: true });
    run('git', ['push', '-q', 'origin', 'HEAD'], { quiet: true });
  } catch {
    /* nothing to commit or offline — the live site already has the vault */
  }

  if (generated.length) {
    const file = path.join(process.cwd(), 'partner-passwords.txt');
    fs.writeFileSync(
      file,
      [
        `Brand Ledger sign-in details — ${cfg.siteUrl}`,
        'Keep this file private. Send your partner their line through a private channel, then delete this file.',
        '',
        ...generated.map((g) => `${g.name}\n  email:    ${g.email}\n  password: ${g.password}\n`),
      ].join('\n'),
    );
    console.log(`  ✔ Generated passwords saved to ${bold(file)} (not uploaded anywhere)`);
  }

  console.log(`${bold('All done!')}`);
  console.log(`  Open:  ${bold(cfg.siteUrl)}`);
  for (const p of partners) console.log(`  ${p.name} signs in with ${p.email}`);
  console.log(dim('  (GitHub can take 1–2 minutes to publish the first time.)\n'));
}

main().catch((err) => {
  rl.close();
  console.error(`\n✖ Setup failed: ${(err as Error).message}\n`);
  process.exit(1);
});
