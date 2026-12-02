/**
 * Change ONE partner's password in the GitHub edition — no GitHub key needed.
 *   npm.cmd run change-password -- --email you@example.com
 * The current password unlocks the encrypted key; it is re-locked with the new password,
 * then the site is republished. The other partner's sign-in is untouched.
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { hashEmail, MIN_VAULT_PASSWORD, openSecret, sealSecret, type Vault } from '../shared/vault';
import { pagesConfig, run } from './pages-config';

const cfg = pagesConfig();
const vaultPath = path.join(process.cwd(), 'client', 'public', 'vault.json');
const argv = process.argv.slice(2);
const flag = (n: string) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 ? argv[i + 1]?.trim() : undefined;
};

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
let muted = false;
const rlo = rl as unknown as { _writeToOutput: (s: string) => void; output: NodeJS.WriteStream };
rlo._writeToOutput = (s: string) => {
  if (!muted) rlo.output.write(s);
  else if (s.includes('\n') || s.includes('\r')) rlo.output.write('\n');
};
const ask = (q: string, hidden = false) =>
  new Promise<string>((resolve) => {
    rl.question(`${q}: `, (a) => {
      if (hidden) {
        muted = false;
        process.stdout.write('\n');
      }
      resolve(a.trim());
    });
    if (hidden) muted = true;
  });

function generatePassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  return [...bytes].map((b) => alphabet[b % alphabet.length]).join('').match(/.{4}/g)!.join('-');
}

async function main() {
  if (!fs.existsSync(vaultPath)) throw new Error('No vault found — run npm.cmd run github:setup first.');
  const vault = JSON.parse(fs.readFileSync(vaultPath, 'utf8')) as Vault;
  console.log('\n\x1b[1mBrand Ledger — change password\x1b[0m\n');

  const email = flag('email') || (await ask('Sign-in email'));
  const h = await hashEmail(email);
  const entryIndex = vault.entries.findIndex((e) => e.emailHash === h);
  if (entryIndex < 0) throw new Error(`No partner signs in with ${email}.`);
  console.log(`Changing the password for ${email}`);

  let secret = null;
  for (let tries = 0; tries < 3 && !secret; tries++) {
    const current = await ask('Current password (hidden)', true);
    secret = await openSecret(vault.entries[entryIndex], email, current);
    if (!secret) console.log('  ✖ That is not the current password.');
  }
  if (!secret) throw new Error('Current password not confirmed.');

  let next = '';
  let generatedPw = false;
  for (;;) {
    next = await ask(`New password — press Enter to auto-generate a strong one (or type one, min ${MIN_VAULT_PASSWORD} chars, hidden)`, true);
    if (!next) {
      next = generatePassword();
      generatedPw = true;
      break;
    }
    if (next.length < MIN_VAULT_PASSWORD) {
      console.log(`  ✖ Use at least ${MIN_VAULT_PASSWORD} characters.`);
      continue;
    }
    if ((await ask('Type the new password again', true)) === next) break;
    console.log('  ✖ The passwords did not match, try again.');
  }
  rl.close();

  console.log('\nEncrypting with the new password (a few seconds)…');
  vault.entries[entryIndex] = await sealSecret(email, next, secret);
  fs.writeFileSync(vaultPath, JSON.stringify(vault, null, 2) + '\n');

  if (generatedPw) {
    const file = path.join(process.cwd(), 'partner-passwords.txt');
    fs.writeFileSync(file, `Brand Ledger — ${cfg.siteUrl}\nKeep private and delete after noting it down.\n\n${email}\n  new password: ${next}\n`);
    console.log(`✔ New password saved to ${file} (not uploaded anywhere)`);
  }

  run('npx', ['tsx', 'scripts/deploy-pages.ts']);
  try {
    run('git', ['add', 'client/public/vault.json'], { quiet: true });
    run('git', ['commit', '-q', '-m', 'Update encrypted sign-in vault (password change)'], { quiet: true });
    run('git', ['push', '-q', 'origin', 'HEAD'], { quiet: true });
  } catch {
    /* the live site already has the new vault */
  }
  console.log(`\x1b[1mPassword changed.\x1b[0m In about a minute, sign in at ${cfg.siteUrl} with the new password.`);
  console.log('Devices already signed in stay signed in until they sign out.\n');
}

main().catch((err) => {
  rl.close();
  console.error(`\n✖ ${(err as Error).message}\n`);
  process.exit(1);
});
