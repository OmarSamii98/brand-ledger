import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeFinance, formatEGP, toCents } from '../shared/finance';

const P1 = { id: 1, slot: 1, name: 'Omar' };
const P2 = { id: 2, slot: 2, name: 'Partner B' };
const partners = [P1, P2];
const egp = (n: number) => n * 100;

test('spec example: 70k / 30k → Partner 2 owes Partner 1 20,000 EGP', () => {
  const r = computeFinance({
    partners,
    expenses: [
      { paidBy: 1, amountCents: egp(70_000) },
      { paidBy: 2, amountCents: egp(30_000) },
    ],
    settlements: [],
  });
  assert.equal(r.totalCents, egp(100_000));
  assert.equal(r.fairShareCents, egp(50_000));
  assert.equal(r.partners[0].paidCents, egp(70_000));
  assert.equal(r.partners[1].paidCents, egp(30_000));
  assert.equal(r.partners[0].differenceCents, egp(20_000));
  assert.equal(r.partners[1].differenceCents, egp(-20_000));
  assert.equal(r.status, 'unbalanced');
  assert.equal(r.overpaidId, 1);
  assert.equal(r.underpaidId, 2);
  assert.deepEqual(r.settlement, { fromId: 2, fromName: 'Partner B', toId: 1, toName: 'Omar', amountCents: egp(20_000) });
  assert.equal(r.partners[0].contributionPct, 70);
  assert.equal(r.partners[1].contributionPct, 30);
});

test('spec scenario (section 11): 50k total, 25k each → balanced', () => {
  const r = computeFinance({
    partners,
    expenses: [
      { paidBy: 1, amountCents: egp(10_000) }, // Website Development
      { paidBy: 2, amountCents: egp(15_000) }, // Fabric Purchase
      { paidBy: 1, amountCents: egp(5_000) }, // Product Samples
      { paidBy: 1, amountCents: egp(10_000) }, // Printing
      { paidBy: 2, amountCents: egp(10_000) }, // Packaging
    ],
    settlements: [],
  });
  assert.equal(r.totalCents, egp(50_000));
  assert.equal(r.partners[0].paidCents, egp(25_000));
  assert.equal(r.partners[1].paidCents, egp(25_000));
  assert.equal(r.fairShareCents, egp(25_000));
  assert.equal(r.status, 'balanced');
  assert.equal(r.settlement, null);
  assert.equal(r.outstandingCents, 0);
});

test('full reimbursement balances partners and does NOT change total brand expenses', () => {
  const r = computeFinance({
    partners,
    expenses: [
      { paidBy: 1, amountCents: egp(70_000) },
      { paidBy: 2, amountCents: egp(30_000) },
    ],
    settlements: [{ fromUserId: 2, toUserId: 1, amountCents: egp(20_000) }],
  });
  assert.equal(r.totalCents, egp(100_000), 'settlement must not be counted as an expense');
  assert.equal(r.expenseCount, 2);
  assert.equal(r.totalSettledCents, egp(20_000));
  assert.equal(r.partners[0].paidCents, egp(70_000), 'actual payments are preserved');
  assert.equal(r.partners[0].netCents, 0);
  assert.equal(r.partners[1].netCents, 0);
  assert.equal(r.status, 'balanced');
});

test('partial reimbursement leaves the remainder outstanding', () => {
  const r = computeFinance({
    partners,
    expenses: [
      { paidBy: 1, amountCents: egp(70_000) },
      { paidBy: 2, amountCents: egp(30_000) },
    ],
    settlements: [{ fromUserId: 2, toUserId: 1, amountCents: egp(5_000) }],
  });
  assert.equal(r.outstandingCents, egp(15_000));
  assert.equal(r.settlement?.fromId, 2);
  assert.equal(r.partners[1].sentCents, egp(5_000));
  assert.equal(r.partners[0].receivedCents, egp(5_000));
});

test('over-reimbursement flips who owes whom', () => {
  const r = computeFinance({
    partners,
    expenses: [{ paidBy: 1, amountCents: egp(1_000) }],
    settlements: [{ fromUserId: 2, toUserId: 1, amountCents: egp(800) }],
  });
  // P1 should get 500 back; got 800 → P1 now owes P2 300.
  assert.equal(r.settlement?.fromId, 1);
  assert.equal(r.settlement?.toId, 2);
  assert.equal(r.outstandingCents, egp(300));
});

test('only one partner has paid anything', () => {
  const r = computeFinance({ partners, expenses: [{ paidBy: 2, amountCents: egp(12_345.5) }], settlements: [] });
  assert.equal(r.partners[0].paidCents, 0);
  assert.equal(r.partners[0].contributionPct, 0);
  assert.equal(r.partners[1].contributionPct, 100);
  assert.equal(r.settlement?.fromId, 1);
  assert.equal(r.outstandingCents, 617_275); // 6,172.75 EGP
});

test('odd piaster totals stay exact and a half piaster counts as balanced', () => {
  const r = computeFinance({
    partners,
    expenses: [
      { paidBy: 1, amountCents: 1001 },
      { paidBy: 2, amountCents: 1000 },
    ],
    settlements: [],
  });
  assert.equal(r.fairShareCents, 1000.5);
  assert.equal(r.partners[0].differenceCents, 0.5);
  assert.equal(r.status, 'balanced');
});

test('nothing recorded yet → zeroes and balanced', () => {
  const r = computeFinance({ partners, expenses: [], settlements: [] });
  assert.equal(r.totalCents, 0);
  assert.equal(r.status, 'balanced');
  assert.equal(r.partners[0].contributionPct, 50);
});

test('sum of partner nets is always zero (randomised)', () => {
  for (let run = 0; run < 200; run++) {
    const expenses = Array.from({ length: 1 + Math.floor(Math.random() * 30) }, () => ({
      paidBy: Math.random() < 0.5 ? 1 : 2,
      amountCents: 1 + Math.floor(Math.random() * 5_000_000),
    }));
    const settlements = Array.from({ length: Math.floor(Math.random() * 4) }, () => {
      const from = Math.random() < 0.5 ? 1 : 2;
      return { fromUserId: from, toUserId: from === 1 ? 2 : 1, amountCents: 1 + Math.floor(Math.random() * 1_000_000) };
    });
    const r = computeFinance({ partners, expenses, settlements });
    const total = expenses.reduce((a, e) => a + e.amountCents, 0);
    assert.equal(r.totalCents, total);
    assert.equal(r.partners[0].paidCents + r.partners[1].paidCents, total);
    assert.ok(Math.abs(r.partners[0].netCents + r.partners[1].netCents) < 1e-9);
    // Applying the suggested settlement must balance the books.
    if (r.settlement) {
      const after = computeFinance({
        partners,
        expenses,
        settlements: [...settlements, { fromUserId: r.settlement.fromId, toUserId: r.settlement.toId, amountCents: r.settlement.amountCents }],
      });
      assert.equal(after.status, 'balanced');
      assert.equal(after.totalCents, total);
    }
  }
});

test('rejects invalid data', () => {
  assert.throws(() => computeFinance({ partners, expenses: [{ paidBy: 3, amountCents: 100 }], settlements: [] }));
  assert.throws(() => computeFinance({ partners, expenses: [{ paidBy: 1, amountCents: -5 }], settlements: [] }));
  assert.throws(() => computeFinance({ partners, expenses: [{ paidBy: 1, amountCents: 1.5 }], settlements: [] }));
  assert.throws(() => computeFinance({ partners, expenses: [], settlements: [{ fromUserId: 1, toUserId: 1, amountCents: 100 }] }));
});

test('toCents parses user input precisely', () => {
  assert.equal(toCents('12,500.75'), 1_250_075);
  assert.equal(toCents('0.29'), 29);
  assert.equal(toCents(0.29), 29);
  assert.equal(toCents('1.1'), 110);
  assert.equal(toCents('100'), 10_000);
  assert.equal(toCents(' 2 000 EGP'), 200_000);
  assert.throws(() => toCents('1.234'));
  assert.throws(() => toCents('-5'));
  assert.throws(() => toCents('abc'));
  assert.throws(() => toCents(''));
});

test('formatEGP', () => {
  assert.equal(formatEGP(2_000_000), '20,000 EGP');
  assert.equal(formatEGP(-2_000_000), '-20,000 EGP');
  assert.equal(formatEGP(2_000_000, { signed: true }), '+20,000 EGP');
  assert.equal(formatEGP(1_250_075), '12,500.75 EGP');
  assert.equal(formatEGP(0, { signed: true }), '0 EGP');
});
