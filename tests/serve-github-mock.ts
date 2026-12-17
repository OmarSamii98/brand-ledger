/**
 * Local end-to-end check of the GitHub Pages edition without touching real GitHub.
 *   VITE_GITHUB_API=http://127.0.0.1:4300 PAGES_BASE=/brand-ledger/ npx vite build --mode github
 *   node --import tsx tests/serve-github-mock.ts
 * Then open http://127.0.0.1:4300/brand-ledger/ and sign in with a test account below.
 */
import fs from 'node:fs';
import path from 'node:path';
import { startMockGitHub } from './mock-github';
import { createLedger } from '../shared/ledger';
import { sealSecret, type Vault } from '../shared/vault';

// Throwaway test accounts for the mock only.
const TEST_ACCOUNTS = [
  { name: 'Omar Sami', email: 'omar@brand.test', password: 'MockTest-Omar-1' },
  { name: 'Mohammed Tamer', email: 'partnerb@brand.test', password: 'MockTest-PartnerB-1' },
];
const TOKEN = 'mock-token-not-real';
const dist = path.resolve('client/dist-pages');

const gh = await startMockGitHub({ port: 4300, token: TOKEN, owner: 'acme', repo: 'brand-ledger-data', staticDir: dist, staticBase: '/brand-ledger/' });
const ledger = createLedger('Nile Threads', TEST_ACCOUNTS, new Date().toISOString());
gh.files.set('ledger.json', { content: Buffer.from(JSON.stringify(ledger)), sha: 'seed0001' });

const vault: Vault = {
  version: 1,
  brandName: ledger.brandName,
  owner: 'acme',
  repo: 'brand-ledger-data',
  branch: 'main',
  entries: await Promise.all(TEST_ACCOUNTS.map((a, i) => sealSecret(a.email, a.password, { token: TOKEN, slot: i + 1 }))),
};
fs.writeFileSync(path.join(dist, 'vault.json'), JSON.stringify(vault));
console.log(`Mock GitHub + site on ${gh.url}/brand-ledger/`);
