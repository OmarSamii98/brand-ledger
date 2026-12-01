import { Router, type Response } from 'express';
import ExcelJS from 'exceljs';
import { getMeta } from '../db';
import { parse } from '../http';
import { expenseQuerySchema, rangeQuerySchema } from '../schemas';
import { allExpensesForExport, buildLedger, buildReport, listSettlements, loadFinance } from '../queries';
import { COST_GROUPS } from '../../shared/constants';

export const exportsRouter = Router();

const egp = (cents: number) => Math.round(cents) / 100;

/** Neutralise spreadsheet formula injection in user-entered text. */
function safe(v: unknown): string {
  const s = v == null ? '' : String(v);
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

function csv(rows: (string | number)[][]): string {
  const esc = (v: string | number) => {
    const s = typeof v === 'number' ? String(v) : safe(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  // BOM so Excel opens UTF-8 (Arabic names etc.) correctly.
  return '﻿' + rows.map((r) => r.map(esc).join(',')).join('\r\n');
}

function sendFile(res: Response, name: string, type: string, body: string | Buffer) {
  res.setHeader('Content-Type', type);
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  res.send(body);
}

const stamp = () => new Date().toISOString().slice(0, 10);

exportsRouter.get('/expenses.csv', (req, res) => {
  const f = parse(expenseQuerySchema, req.query);
  const rows = allExpensesForExport(f);
  sendFile(
    res,
    `expenses-${stamp()}.csv`,
    'text/csv; charset=utf-8',
    csv([
      ['ID', 'Payment Date', 'Title', 'Description', 'Category', 'Cost Group', 'Paid By', 'Amount (EGP)', 'Notes', 'Attachments', 'Created By', 'Created At'],
      ...rows.map((e) => [
        e.id,
        e.paymentDate,
        e.title,
        e.description ?? '',
        e.category.name,
        e.category.group,
        e.paidBy.name,
        egp(e.amountCents),
        e.notes ?? '',
        e.attachmentCount,
        e.createdBy.name,
        e.createdAt,
      ]),
    ]),
  );
});

exportsRouter.get('/settlements.csv', (_req, res) => {
  const rows = listSettlements();
  sendFile(
    res,
    `settlements-${stamp()}.csv`,
    'text/csv; charset=utf-8',
    csv([
      ['ID', 'Date', 'From (paid)', 'To (received)', 'Amount (EGP)', 'Method', 'Notes', 'Recorded By'],
      ...rows.map((s) => [s.id, s.date, s.fromName, s.toName, egp(s.amountCents), s.method ?? '', s.notes ?? '', s.createdByName]),
    ]),
  );
});

exportsRouter.get('/report.xlsx', async (req, res) => {
  const { from, to } = parse(rangeQuerySchema, req.query);
  const brand = getMeta('brand_name') ?? 'Brand';
  const finance = loadFinance();
  const report = buildReport(from, to);
  const expenses = allExpensesForExport({ from, to });
  const settlements = listSettlements().filter((s) => (!from || s.date >= from) && (!to || s.date <= to));
  const ledger = buildLedger(from, to);

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Brand Ledger';
  wb.created = new Date();
  const money = '#,##0.00 "EGP"';
  const header = (ws: ExcelJS.Worksheet) => {
    const row = ws.getRow(1);
    row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF18181B' } };
    ws.views = [{ state: 'frozen', ySplit: 1 }];
  };

  // Summary
  const s = wb.addWorksheet('Summary');
  s.columns = [{ width: 34 }, { width: 22 }, { width: 22 }];
  s.addRow([`${brand} — Financial Summary`]).font = { bold: true, size: 14 };
  s.addRow([`Generated ${new Date().toLocaleString('en-GB')}`, '', '']);
  s.addRow([`Balances are all-time. Report period: ${from ?? 'beginning'} → ${to ?? 'today'}`]);
  s.addRow([]);
  s.addRow(['Total brand expenses (all-time)', egp(finance.totalCents)]).getCell(2).numFmt = money;
  s.addRow(['Equal share per partner (50%)', egp(finance.fairShareCents)]).getCell(2).numFmt = money;
  s.addRow(['Total reimbursements recorded', egp(finance.totalSettledCents)]).getCell(2).numFmt = money;
  s.addRow([]);
  const [p1, p2] = finance.partners;
  const head = s.addRow(['', p1?.name ?? 'Partner 1', p2?.name ?? 'Partner 2']);
  head.font = { bold: true };
  const lines: [string, keyof (typeof finance.partners)[number]][] = [
    ['Actual amount paid', 'paidCents'],
    ['Fair share (50%)', 'fairShareCents'],
    ['Difference (paid − share)', 'differenceCents'],
    ['Reimbursements sent', 'sentCents'],
    ['Reimbursements received', 'receivedCents'],
    ['Net balance (+ is owed / − owes)', 'netCents'],
  ];
  for (const [label, key] of lines) {
    const r = s.addRow([label, egp(Number(p1?.[key] ?? 0)), egp(Number(p2?.[key] ?? 0))]);
    r.getCell(2).numFmt = money;
    r.getCell(3).numFmt = money;
  }
  s.addRow([]);
  s.addRow([
    'Status',
    finance.settlement ? `${finance.settlement.fromName} owes ${finance.settlement.toName} ${egp(finance.settlement.amountCents).toLocaleString('en-US')} EGP` : 'Balanced',
  ]).font = { bold: true };

  // Expenses
  const e = wb.addWorksheet('Expenses');
  e.columns = [
    { header: 'Date', key: 'date', width: 12 },
    { header: 'Title', key: 'title', width: 32 },
    { header: 'Category', key: 'category', width: 28 },
    { header: 'Paid By', key: 'paidBy', width: 16 },
    { header: 'Amount', key: 'amount', width: 16, style: { numFmt: money } },
    { header: 'Description', key: 'description', width: 40 },
    { header: 'Notes', key: 'notes', width: 30 },
  ];
  for (const x of expenses)
    e.addRow({
      date: x.paymentDate,
      title: safe(x.title),
      category: x.category.name,
      paidBy: x.paidBy.name,
      amount: egp(x.amountCents),
      description: safe(x.description),
      notes: safe(x.notes),
    });
  header(e);

  // Settlements
  const st = wb.addWorksheet('Settlements');
  st.columns = [
    { header: 'Date', key: 'date', width: 12 },
    { header: 'From (paid)', key: 'from', width: 18 },
    { header: 'To (received)', key: 'to', width: 18 },
    { header: 'Amount', key: 'amount', width: 16, style: { numFmt: money } },
    { header: 'Method', key: 'method', width: 16 },
    { header: 'Notes', key: 'notes', width: 36 },
  ];
  for (const x of settlements)
    st.addRow({ date: x.date, from: x.fromName, to: x.toName, amount: egp(x.amountCents), method: safe(x.method), notes: safe(x.notes) });
  header(st);

  // By category
  const c = wb.addWorksheet('By Category');
  c.columns = [
    { header: 'Category', key: 'name', width: 32 },
    { header: 'Group', key: 'group', width: 26 },
    { header: 'Expenses', key: 'count', width: 10 },
    { header: 'Total', key: 'total', width: 16, style: { numFmt: money } },
    { header: '% of total', key: 'pct', width: 12, style: { numFmt: '0.0"%"' } },
  ];
  for (const x of report.byCategory)
    c.addRow({ name: x.name, group: COST_GROUPS.find((g) => g.key === x.group)?.label, count: x.count, total: egp(x.totalCents), pct: x.pct });
  header(c);

  // Monthly
  const m = wb.addWorksheet('Monthly');
  m.columns = [
    { header: 'Month', key: 'month', width: 12 },
    ...report.partners.map((p) => ({ header: p.name, key: `p${p.id}`, width: 18, style: { numFmt: money } })),
    { header: 'Total', key: 'total', width: 18, style: { numFmt: money } },
  ];
  for (const x of report.monthly) {
    const row: Record<string, unknown> = { month: x.month, total: egp(x.totalCents) };
    for (const p of report.partners) row[`p${p.id}`] = egp(x.byPartner[p.id] ?? 0);
    m.addRow(row);
  }
  header(m);

  // Ledger
  const l = wb.addWorksheet('Ledger');
  l.columns = [
    { header: 'Date', key: 'date', width: 12 },
    { header: 'Type', key: 'kind', width: 14 },
    { header: 'Description', key: 'title', width: 32 },
    { header: 'Category', key: 'category', width: 28 },
    { header: 'Party', key: 'party', width: 26 },
    { header: 'Amount', key: 'amount', width: 16, style: { numFmt: money } },
    { header: 'Running brand total', key: 'running', width: 20, style: { numFmt: money } },
  ];
  for (const x of ledger)
    l.addRow({
      date: x.date,
      kind: x.kind === 'expense' ? 'Brand expense' : 'Settlement',
      title: safe(x.title),
      category: x.category ?? '—',
      party: x.kind === 'expense' ? `Paid by ${x.partyA}` : `${x.partyA} → ${x.partyB}`,
      amount: egp(x.amountCents),
      running: egp(x.runningTotalCents),
    });
  header(l);

  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  sendFile(res, `financial-report-${stamp()}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buf);
});
