/**
 * GitHub edition: ledger engine, password vault, GitHub storage client and
 * concurrent-write handling (against a mock GitHub API).
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiProblem, createLedger, handle, type Ledger } from '../shared/ledger';
import { hashEmail, openSecret, sealSecret } from '../shared/vault';
import { expensesCsv } from '../shared/exports';
import { GitHubConflict, GitHubRepo } from '../client/src/github/github';
import { startMockGitHub, type MockGitHub } from './mock-github';

const NOW = '2026-12-02T10:00:00.000Z';
const fresh = () => createLedger('Nile Threads', [{ name: 'Omar', email: 'omar@brand.test' }, { name: 'Partner B', email: 'b@brand.test' }], NOW);
const call = (l: Ledger, meId: number, method: string, path: string, body?: unknown, query?: Record<string, string>) =>
  handle(l, { method, path, body, query }, { meId, now: NOW });

test('new ledger has two partners and the 13 default categories', () => {
  const l = fresh();
  assert.equal(l.partners.length, 2);
  assert.deepEqual(l.partners.map((p) => p.slot), [1, 2]);
  assert.equal(l.categories.length, 13);
  assert.equal(l.activity.length, 1);
});

test('spec scenario via the ledger engine: balanced at 25,000 each', () => {
  const l = fresh();
  const [o, b] = l.partners.map((p) => p.id);
  const cat = (n: string) => l.categories.find((c) => c.name === n)!.id;
  const add = (who: number, title: string, amount: string, c: string, d: string) =>
    call(l, who, 'POST', '/expenses', { title, amount, paymentDate: d, categoryId: cat(c), paidBy: who });
  add(o, 'Website Development', '10000', 'Website Development & Hosting', '2026-01-10');
  add(b, 'Fabric Purchase', '15000', 'Fabric & Raw Materials', '2026-01-15');
  add(o, 'Product Samples', '5000', 'Product Samples', '2026-02-01');
  add(o, 'Printing', '10000', 'Printing & Embroidery', '2026-02-12');
  const r = add(b, 'Packaging', '10,000', 'Packaging & Labels', '2026-03-03');
  assert.equal(r.status, 201);
  assert.ok(r.change);
  const s = call(l, o, 'GET', '/summary').json as any;
  assert.equal(s.finance.totalCents, 5_000_000);
  assert.equal(s.finance.status, 'balanced');
  assert.equal(s.finance.partners[0].paidCents, 2_500_000);
  assert.equal(s.recentExpenses.length, 5);
  assert.equal(call(l, o, 'GET', '/summary').change, undefined, 'reads never report a change');
});

test('edit, version conflict, settlement, delete/restore all match server rules', () => {
  const l = fresh();
  const [o, b] = l.partners.map((p) => p.id);
  const misc = l.categories.find((c) => c.name === 'Miscellaneous Expenses')!.id;
  const e = call(l, o, 'POST', '/expenses', { title: 'Big order', amount: '70000', paymentDate: '2026-04-01', categoryId: misc, paidBy: o }).json as any;
  call(l, b, 'POST', '/expenses', { title: 'Small order', amount: '30000', paymentDate: '2026-04-02', categoryId: misc, paidBy: b });
  let f = (call(l, o, 'GET', '/settlements').json as any).summary;
  assert.equal(f.settlement.amountCents, 2_000_000);
  assert.equal(f.settlement.fromId, b);

  // stale edit
  assert.throws(
    () => call(l, b, 'PUT', `/expenses/${e.id}`, { title: 'Stale edit', amount: '1', paymentDate: '2026-04-01', categoryId: misc, paidBy: o, version: 99 }),
    (err: ApiProblem) => err.status === 409,
  );

  // settlement balances without touching totals
  const st = call(l, b, 'POST', '/settlements', { fromUserId: b, toUserId: o, amount: '20000', date: '2026-04-05' }).json as any;
  assert.equal(st.summary.status, 'balanced');
  assert.equal(st.summary.totalCents, 10_000_000);

  // delete → recalculated → restorable from activity
  call(l, o, 'DELETE', `/expenses/${e.id}`);
  f = (call(l, o, 'GET', '/summary').json as any).finance;
  assert.equal(f.totalCents, 3_000_000);
  const act = call(l, o, 'GET', '/activity').json as any[];
  assert.equal(act.find((a) => a.action === 'delete' && a.entityId === e.id).canRestore, 1);
  call(l, o, 'POST', `/expenses/${e.id}/restore`);
  assert.equal((call(l, o, 'GET', '/summary').json as any).finance.status, 'balanced');
});

test('validation errors carry field messages', () => {
  const l = fresh();
  const o = l.partners[0].id;
  assert.throws(
    () => call(l, o, 'POST', '/expenses', { title: '', amount: '-1', paymentDate: '2026-02-30', categoryId: 999, paidBy: o }),
    (err: ApiProblem) => err.status === 400 && Boolean(err.fields.title && err.fields.amount && err.fields.paymentDate),
  );
  assert.throws(() => call(l, o, 'POST', '/settlements', { fromUserId: o, toUserId: o, amount: '5', date: '2026-01-01' }), (err: ApiProblem) => err.status === 400);
  assert.throws(() => call(l, 999, 'GET', '/summary'), (err: ApiProblem) => err.status === 401);
});

test('filters, search, sorting, reports, categories and CSV export', () => {
  const l = fresh();
  const [o, b] = l.partners.map((p) => p.id);
  const id = (n: string) => l.categories.find((c) => c.name === n)!.id;
  call(l, o, 'POST', '/expenses', { title: 'Meta ads', amount: '9000', paymentDate: '2026-05-10', categoryId: id('Marketing & Advertising'), paidBy: o, description: 'Launch' });
  call(l, b, 'POST', '/expenses', { title: 'Cotton', amount: '12000', paymentDate: '2026-06-01', categoryId: id('Fabric & Raw Materials'), paidBy: b });
  call(l, b, 'POST', '/expenses', { title: 'Hoodie samples', amount: '3000', paymentDate: '2026-06-20', categoryId: id('Product Samples'), paidBy: b });
  const q = (query: Record<string, string>) => call(l, o, 'GET', '/expenses', undefined, query).json as any;
  assert.equal(q({ partner: String(b) }).total, 2);
  assert.equal(q({ q: 'launch' }).items[0].title, 'Meta ads');
  assert.equal(q({ from: '2026-06-01', to: '2026-06-30' }).totalCents, 1_500_000);
  assert.equal(q({ sort: 'amount', order: 'desc' }).items[0].title, 'Cotton');
  assert.equal(q({ sort: 'date', order: 'asc' }).items[0].title, 'Meta ads');

  const rep = call(l, o, 'GET', '/reports').json as any;
  assert.deepEqual(rep.monthly.map((m: any) => m.month), ['2026-05', '2026-06']);
  assert.equal(rep.groups.find((g: any) => g.group === 'production').totalCents, 1_500_000);
  assert.equal(rep.groups.find((g: any) => g.group === 'marketing').totalCents, 900_000);
  assert.equal(rep.ledger.at(-1).runningTotalCents, 2_400_000);

  const c = call(l, o, 'POST', '/categories', { name: 'Pop-up Events', color: '#123456', group: 'marketing' });
  assert.equal(c.status, 201);
  assert.throws(() => call(l, o, 'POST', '/categories', { name: 'pop-up events', color: '#123456', group: 'marketing' }), (e: ApiProblem) => e.status === 409);
  assert.throws(() => call(l, o, 'DELETE', `/categories/${id('Product Samples')}`), (e: ApiProblem) => e.status === 409);

  const csv = expensesCsv(q({ pageSize: '500' }).items);
  assert.equal(csv.trim().split('\r\n').length, 4);
  assert.ok(csv.includes('Hoodie samples'));
});

test('vault: correct password opens the key, wrong password and moved entries do not', async () => {
  const entry = await sealSecret('Omar@Brand.test', 'correct horse battery', { token: 'github_pat_TEST', slot: 1 }, 1000);
  assert.equal(entry.emailHash, await hashEmail(' OMAR@brand.test'));
  assert.ok(!JSON.stringify(entry).includes('github_pat_TEST'), 'key is not stored in plain text');
  assert.ok(!JSON.stringify(entry).toLowerCase().includes('omar@'), 'email is not published in plain text');
  assert.deepEqual(await openSecret(entry, 'omar@brand.test', 'correct horse battery'), { token: 'github_pat_TEST', slot: 1 });
  assert.equal(await openSecret(entry, 'omar@brand.test', 'wrong password!!'), null);
  assert.equal(await openSecret(entry, 'eve@evil.test', 'correct horse battery'), null, 'entry is bound to its email');
});

// ---------------------------------------------------------------- against a mock GitHub API

let gh: MockGitHub;
const REF = { owner: 'acme', repo: 'brand-ledger-data', branch: 'main' };
before(async () => {
  gh = await startMockGitHub({ token: 'tok', owner: REF.owner, repo: REF.repo });
});
after(() => gh.close());

test('GitHub client: create, read with ETag, conflict detection, large files, receipts', async () => {
  const repo = new GitHubRepo('tok', REF, gh.url);
  assert.equal(await repo.readLedger(), null);
  const sha1 = await repo.writeLedger(JSON.stringify(fresh()), null, 'init');
  const r = await repo.readLedger();
  assert.ok(r && r !== 'unchanged');
  assert.equal(r.sha, sha1);
  assert.equal(await repo.readLedger(r.etag), 'unchanged');
  await assert.rejects(repo.writeLedger('{}', 'stale-sha', 'x'), GitHubConflict);

  // > 1 MB ledger is fetched through the blob API
  const big = fresh();
  big.brandName = 'x'.repeat(1_200_000);
  await repo.writeLedger(JSON.stringify(big), sha1, 'big');
  const rb = await repo.readLedger();
  assert.ok(rb && rb !== 'unchanged' && JSON.parse(rb.text).brandName.length === 1_200_000);

  await repo.putFile('receipts/a.pdf', new Uint8Array([37, 80, 68, 70]), 'up');
  assert.deepEqual([...(await repo.getFile('receipts/a.pdf'))], [37, 80, 68, 70]);
  await repo.deleteFile('receipts/a.pdf', 'rm');
  assert.equal(gh.files.has('receipts/a.pdf'), false);

  await assert.rejects(new GitHubRepo('wrong', REF, gh.url).readLedger(), /invalid or expired/);
});

test('two partners saving at the same moment: both changes survive via retry', async () => {
  gh.files.clear();
  const repo = new GitHubRepo('tok', REF, gh.url);
  await repo.writeLedger(JSON.stringify(fresh()), null, 'init');
  const [o, b] = fresh().partners.map((p) => p.id);
  const misc = fresh().categories.find((c) => c.name === 'Miscellaneous Expenses')!.id;

  // Same algorithm the browser backend uses: read → apply → write(sha) → on conflict re-read & retry.
  async function save(meId: number, title: string, amount: string, preRead?: { text: string; sha: string }) {
    for (let attempt = 0; attempt < 6; attempt++) {
      const cur = attempt === 0 && preRead ? preRead : ((await repo.readLedger()) as { text: string; sha: string });
      const l = JSON.parse(cur.text) as Ledger;
      handle(l, { method: 'POST', path: '/expenses', body: { title, amount, paymentDate: '2026-07-01', categoryId: misc, paidBy: meId } }, { meId, now: NOW });
      try {
        await repo.writeLedger(JSON.stringify(l), cur.sha, title);
        return attempt;
      } catch (e) {
        if (!(e instanceof GitHubConflict)) throw e;
      }
    }
    throw new Error('gave up');
  }

  // Both partners loaded the same version before saving.
  const snapshot = (await repo.readLedger()) as { text: string; sha: string };
  const attemptsA = await save(o, 'Omar expense', '100', snapshot);
  const attemptsB = await save(b, 'Partner B expense', '200', snapshot);
  assert.equal(attemptsA, 0);
  assert.equal(attemptsB, 1, 'second writer hit a conflict and retried');

  const final = JSON.parse(((await repo.readLedger()) as { text: string }).text) as Ledger;
  assert.deepEqual(final.expenses.map((e) => e.title).sort(), ['Omar expense', 'Partner B expense']);
  const s = handle(final, { method: 'GET', path: '/summary' }, { meId: o, now: NOW }).json as any;
  assert.equal(s.finance.totalCents, 30_000);
});
