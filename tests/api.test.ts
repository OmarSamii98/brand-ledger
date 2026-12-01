/**
 * End-to-end API tests against a real server + throwaway SQLite database.
 * Covers auth, the spec scenario, recalculation on add/edit/delete,
 * settlements, concurrency conflicts, attachments, exports and realtime sync.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brand-ledger-test-'));
process.env.DATA_DIR = dataDir;

let server: Server;
let base = '';

class Client {
  cookie = '';
  async req(method: string, url: string, body?: unknown, raw = false) {
    const headers: Record<string, string> = {};
    if (this.cookie) headers.cookie = this.cookie;
    let payload: BodyInit | undefined;
    if (body instanceof FormData) payload = body;
    else if (body !== undefined) {
      headers['content-type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await fetch(base + url, { method, headers, body: payload });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    if (raw) return { status: res.status, res };
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
    return { status: res.status, json };
  }
  get = (u: string) => this.req('GET', u);
  post = (u: string, b?: unknown) => this.req('POST', u, b ?? {});
  put = (u: string, b: unknown) => this.req('PUT', u, b);
  del = (u: string) => this.req('DELETE', u);
}

const omar = new Client();
const partnerB = new Client();
const anon = new Client();
let omarId = 0;
let bId = 0;
const cat: Record<string, number> = {};

before(async () => {
  const { initDb } = await import('../server/db');
  const { createApp } = await import('../server/app');
  const { DB_PATH } = await import('../server/config');
  initDb(DB_PATH);
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  const { closeAllStreams } = await import('../server/realtime');
  const { closeDb } = await import('../server/db');
  closeAllStreams();
  await new Promise((r) => server.close(r));
  closeDb();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('first-run setup creates exactly two partners and then locks', async () => {
  assert.deepEqual((await anon.get('/api/setup/status')).json.needsSetup, true);
  const bad = await anon.post('/api/setup', {
    brandName: 'X',
    partners: [
      { name: 'A', email: 'bad', password: 'short' },
      { name: 'B', email: 'b@x.com', password: 'longenough' },
    ],
  });
  assert.equal(bad.status, 400);
  assert.ok(bad.json.fields);

  const ok = await omar.post('/api/setup', {
    brandName: 'Nile Threads',
    partners: [
      { name: 'Omar', email: 'omar@brand.test', password: 'omar-pass-123' },
      { name: 'Partner B', email: 'partnerb@brand.test', password: 'partner-pass-123' },
    ],
  });
  assert.equal(ok.status, 201);
  omarId = ok.json.user.id;

  const again = await anon.post('/api/setup', {
    brandName: 'Hijack',
    partners: [
      { name: 'Eve', email: 'eve@x.com', password: 'eve-pass-123' },
      { name: 'Mal', email: 'mal@x.com', password: 'mal-pass-123' },
    ],
  });
  assert.equal(again.status, 409);
});

test('authentication is required and login works', async () => {
  assert.equal((await anon.get('/api/summary')).status, 401);
  assert.equal((await anon.get('/api/expenses')).status, 401);
  const wrong = await partnerB.post('/api/auth/login', { email: 'partnerb@brand.test', password: 'nope-nope' });
  assert.equal(wrong.status, 401);
  const ok = await partnerB.post('/api/auth/login', { email: 'PartnerB@brand.test', password: 'partner-pass-123' });
  assert.equal(ok.status, 200);
  bId = ok.json.user.id;
  const me = await partnerB.get('/api/auth/me');
  assert.equal(me.json.user.name, 'Partner B');
  assert.equal(me.json.partners.length, 2);
  assert.equal(me.json.brandName, 'Nile Threads');
});

test('cross-origin writes are rejected', async () => {
  const res = await fetch(base + '/api/expenses', {
    method: 'POST',
    headers: { cookie: omar.cookie, origin: 'https://evil.example', 'content-type': 'application/json' },
    body: '{}',
  });
  assert.equal(res.status, 403);
});

test('default categories are seeded', async () => {
  const { json } = await omar.get('/api/categories');
  assert.equal(json.length, 13);
  for (const c of json) cat[c.name] = c.id;
  assert.ok(cat['Manufacturing & Production']);
});

test('spec scenario: both partners see the same balanced dashboard', async () => {
  // Partner B listens to realtime events while Omar adds expenses.
  const events: any[] = [];
  const ctrl = new AbortController();
  const stream = await fetch(base + '/api/events', { headers: { cookie: partnerB.cookie }, signal: ctrl.signal });
  const reader = stream.body!.getReader();
  const pump = (async () => {
    const dec = new TextDecoder();
    let buf = '';
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value);
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const chunk = buf.slice(0, i);
          buf = buf.slice(i + 2);
          const line = chunk.split('\n').find((l) => l.startsWith('data: '));
          if (line) events.push(JSON.parse(line.slice(6)));
        }
      }
    } catch {
      /* aborted */
    }
  })();

  const add = (c: Client, title: string, amount: string, category: string, paidBy: number, date: string) =>
    c.post('/api/expenses', { title, amount, paymentDate: date, categoryId: cat[category], paidBy, description: '', notes: '' });

  assert.equal((await add(omar, 'Website Development', '10,000', 'Website Development & Hosting', omarId, '2026-01-10')).status, 201);
  assert.equal((await add(partnerB, 'Fabric Purchase', '15000', 'Fabric & Raw Materials', bId, '2026-01-15')).status, 201);
  assert.equal((await add(omar, 'Product Samples', '5000', 'Product Samples', omarId, '2026-02-01')).status, 201);
  assert.equal((await add(omar, 'Printing', '10000', 'Printing & Embroidery', omarId, '2026-02-12')).status, 201);
  assert.equal((await add(partnerB, 'Packaging', '10000.00', 'Packaging & Labels', bId, '2026-03-03')).status, 201);

  for (const c of [omar, partnerB]) {
    const { json } = await c.get('/api/summary');
    const f = json.finance;
    assert.equal(f.totalCents, 5_000_000);
    assert.equal(f.partners.find((p: any) => p.id === omarId).paidCents, 2_500_000);
    assert.equal(f.partners.find((p: any) => p.id === bId).paidCents, 2_500_000);
    assert.equal(f.fairShareCents, 2_500_000);
    assert.equal(f.status, 'balanced');
  }

  await new Promise((r) => setTimeout(r, 100));
  ctrl.abort();
  await pump;
  const changes = events.filter((e) => e.type === 'change' && e.entity === 'expense');
  assert.equal(changes.length, 5, 'partner B received a realtime event for every expense');
  assert.ok(changes[0].summary.includes('Website Development'));
  assert.ok(events.some((e) => e.type === 'hello' || e.type === 'presence'));
});

test('editing an expense recalculates balances; stale edits are rejected', async () => {
  const list = await omar.get('/api/expenses?q=Printing');
  assert.equal(list.json.items.length, 1);
  const printing = list.json.items[0];
  const body = { title: printing.title, amount: '30000', paymentDate: printing.paymentDate, categoryId: printing.category.id, paidBy: omarId, version: printing.version };
  const upd = await omar.put(`/api/expenses/${printing.id}`, body);
  assert.equal(upd.status, 200);
  assert.equal(upd.json.version, printing.version + 1);

  const stale = await partnerB.put(`/api/expenses/${printing.id}`, { ...body, amount: '1' });
  assert.equal(stale.status, 409, 'concurrent edit with an old version must conflict');

  const { json } = await partnerB.get('/api/summary');
  // Total 70,000: Omar 45,000, B 25,000 → share 35,000 → B owes Omar 10,000.
  assert.equal(json.finance.totalCents, 7_000_000);
  assert.equal(json.finance.settlement.fromId, bId);
  assert.equal(json.finance.settlement.toId, omarId);
  assert.equal(json.finance.settlement.amountCents, 1_000_000);
});

test('settlements balance partners without increasing brand expenses', async () => {
  const s = await partnerB.post('/api/settlements', { fromUserId: bId, toUserId: omarId, amount: '4000', date: '2026-03-10', method: 'Bank transfer' });
  assert.equal(s.status, 201);
  assert.equal(s.json.summary.totalCents, 7_000_000, 'total brand expenses unchanged');
  assert.equal(s.json.summary.outstandingCents, 600_000);

  const s2 = await partnerB.post('/api/settlements', { fromUserId: bId, toUserId: omarId, amount: '6000', date: '2026-03-11' });
  assert.equal(s2.json.summary.status, 'balanced');
  assert.equal(s2.json.summary.totalCents, 7_000_000);
  assert.equal(s2.json.summary.totalSettledCents, 1_000_000);

  const exp = await omar.get('/api/expenses');
  assert.equal(exp.json.total, 5, 'settlements never appear as expenses');

  const same = await omar.post('/api/settlements', { fromUserId: omarId, toUserId: omarId, amount: '5', date: '2026-03-11' });
  assert.equal(same.status, 400);

  // Removing a settlement reopens the balance.
  const del = await omar.del(`/api/settlements/${s2.json.id}`);
  assert.equal(del.json.summary.outstandingCents, 600_000);
  await omar.post('/api/settlements', { fromUserId: bId, toUserId: omarId, amount: '6000', date: '2026-03-11' });
});

test('deleting an expense recalculates, is audited, and can be restored', async () => {
  const list = await omar.get('/api/expenses?q=Packaging');
  const id = list.json.items[0].id;
  assert.equal((await partnerB.del(`/api/expenses/${id}`)).status, 200);
  let sum = (await omar.get('/api/summary')).json.finance;
  assert.equal(sum.totalCents, 6_000_000);
  // Omar 45k, B 15k + 10k sent → B's net = 15 - 30 + 10 = -5k → B owes 5,000.
  assert.equal(sum.settlement.fromId, bId);
  assert.equal(sum.outstandingCents, 500_000);

  const activity = (await omar.get('/api/activity')).json;
  const entry = activity.find((a: any) => a.action === 'delete' && a.entityId === id);
  assert.ok(entry);
  assert.equal(entry.canRestore, 1);

  assert.equal((await omar.post(`/api/expenses/${id}/restore`)).status, 200);
  sum = (await omar.get('/api/summary')).json.finance;
  assert.equal(sum.totalCents, 7_000_000);
  assert.equal(sum.status, 'balanced');
});

test('validation errors are descriptive', async () => {
  const r = await omar.post('/api/expenses', { title: '', amount: '-4', paymentDate: '2026-02-30', categoryId: 999, paidBy: omarId });
  assert.equal(r.status, 400);
  assert.ok(r.json.fields.title);
  assert.ok(r.json.fields.amount);
  assert.ok(r.json.fields.paymentDate);
  const r2 = await omar.post('/api/expenses', { title: 'Thing', amount: '10', paymentDate: '2026-02-03', categoryId: 999, paidBy: omarId });
  assert.equal(r2.status, 400);
  const r3 = await omar.post('/api/expenses', { title: 'Thing', amount: '10', paymentDate: '2026-02-03', categoryId: cat['Miscellaneous Expenses'], paidBy: 999 });
  assert.equal(r3.status, 400);
});

test('filtering, searching and sorting', async () => {
  const byB = await omar.get(`/api/expenses?partner=${bId}`);
  assert.equal(byB.json.total, 2);
  assert.equal(byB.json.totalCents, 2_500_000);
  const feb = await omar.get('/api/expenses?from=2026-02-01&to=2026-02-28');
  assert.equal(feb.json.total, 2);
  const byAmount = await omar.get('/api/expenses?sort=amount&order=desc');
  assert.equal(byAmount.json.items[0].title, 'Printing');
  const byCat = await omar.get(`/api/expenses?category=${cat['Fabric & Raw Materials']}`);
  assert.equal(byCat.json.items[0].title, 'Fabric Purchase');
  const search = await omar.get('/api/expenses?q=' + encodeURIComponent('100%_'));
  assert.equal(search.json.total, 0);
});

test('custom categories', async () => {
  const c = await omar.post('/api/categories', { name: 'Pop-up Events', color: '#123456', group: 'marketing' });
  assert.equal(c.status, 201);
  const dup = await partnerB.post('/api/categories', { name: 'pop-up events', color: '#123456', group: 'marketing' });
  assert.equal(dup.status, 409);
  const used = await omar.del(`/api/categories/${cat['Printing & Embroidery']}`);
  assert.equal(used.status, 409, 'cannot delete a category with expenses');
  assert.equal((await omar.del(`/api/categories/${c.json.id}`)).status, 200);
});

test('attachments upload, download and type restrictions', async () => {
  const list = await omar.get('/api/expenses?q=Fabric');
  const id = list.json.items[0].id;
  const fd = new FormData();
  fd.append('files', new Blob([Buffer.from('%PDF-1.4 test invoice')], { type: 'application/pdf' }), 'invoice.pdf');
  const up = await omar.req('POST', `/api/expenses/${id}/attachments`, fd);
  assert.equal(up.status, 201);
  assert.equal(up.json.attachments.length, 1);
  const attId = up.json.attachments[0].id;

  const dl = await partnerB.req('GET', `/api/attachments/${attId}`, undefined, true);
  assert.equal(dl.status, 200);
  assert.equal(dl.res!.headers.get('content-type'), 'application/pdf');

  assert.equal((await anon.req('GET', `/api/attachments/${attId}`, undefined, true)).status, 401);

  const bad = new FormData();
  bad.append('files', new Blob(['<script>'], { type: 'text/html' }), 'x.html');
  assert.equal((await omar.req('POST', `/api/expenses/${id}/attachments`, bad)).status, 415);
});

test('reports and exports', async () => {
  const r = await omar.get('/api/reports');
  assert.equal(r.json.totalCents, 7_000_000);
  assert.deepEqual(
    r.json.monthly.map((m: any) => m.month),
    ['2026-01', '2026-02', '2026-03'],
  );
  const prod = r.json.groups.find((g: any) => g.group === 'production');
  assert.equal(prod.totalCents, 6_000_000); // fabric 15k + samples 5k + printing 30k + packaging 10k
  const ledger = r.json.ledger;
  assert.equal(ledger.filter((l: any) => l.kind === 'settlement').length, 2);
  assert.equal(ledger[ledger.length - 1].runningTotalCents, 7_000_000);

  const csvRes = await omar.req('GET', '/api/export/expenses.csv', undefined, true);
  assert.equal(csvRes.status, 200);
  const csv = await csvRes.res!.text();
  assert.ok(csv.includes('Fabric Purchase'));
  assert.equal(csv.trim().split('\r\n').length, 6);

  const xlsx = await omar.req('GET', '/api/export/report.xlsx', undefined, true);
  assert.equal(xlsx.status, 200);
  const buf = Buffer.from(await xlsx.res!.arrayBuffer());
  assert.equal(buf.subarray(0, 2).toString(), 'PK', 'valid xlsx (zip) file');
});

test('backup download produces a valid SQLite file', async () => {
  const r = await omar.req('GET', '/api/backups/download', undefined, true);
  assert.equal(r.status, 200);
  const buf = Buffer.from(await r.res!.arrayBuffer());
  assert.equal(buf.subarray(0, 15).toString(), 'SQLite format 3');
});

test('logout ends the session', async () => {
  await partnerB.post('/api/auth/logout');
  assert.equal((await partnerB.get('/api/summary')).status, 401);
});
