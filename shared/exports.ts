/**
 * CSV / Excel builders shared by the Node server and the GitHub (in-browser) backend.
 * Inputs are plain API-shaped objects, so both backends produce identical files.
 */
import ExcelJS from 'exceljs';
import type { FinanceSummary } from './finance';
import { COST_GROUPS } from './constants';

export interface ExportExpense {
  id: number;
  title: string;
  description: string | null;
  amountCents: number;
  paymentDate: string;
  notes: string | null;
  createdAt: string;
  category: { name: string; group: string };
  paidBy: { name: string };
  createdBy: { name: string };
  attachmentCount: number;
}

export interface ExportSettlement {
  id: number;
  date: string;
  fromName: string;
  toName: string;
  amountCents: number;
  method: string | null;
  notes: string | null;
  createdByName: string;
}

export interface ExportReport {
  byCategory: { name: string; group: string; count: number; totalCents: number; pct: number }[];
  monthly: { month: string; totalCents: number; byPartner: Record<number, number> }[];
  partners: { id: number; name: string }[];
}

export interface ExportLedgerRow {
  kind: 'expense' | 'settlement';
  date: string;
  title: string;
  category: string | null;
  amountCents: number;
  partyA: string;
  partyB: string | null;
  runningTotalCents: number;
}

const egp = (cents: number) => Math.round(cents) / 100;

/** Neutralise spreadsheet formula injection in user-entered text. */
export function safeCell(v: unknown): string {
  const s = v == null ? '' : String(v);
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

export function toCsv(rows: (string | number)[][]): string {
  const esc = (v: string | number) => {
    const s = typeof v === 'number' ? String(v) : safeCell(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  // BOM so Excel opens UTF-8 (Arabic names etc.) correctly.
  return '﻿' + rows.map((r) => r.map(esc).join(',')).join('\r\n');
}

export const fileStamp = () => new Date().toISOString().slice(0, 10);

export function expensesCsv(rows: ExportExpense[]): string {
  return toCsv([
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
  ]);
}

export function settlementsCsv(rows: ExportSettlement[]): string {
  return toCsv([
    ['ID', 'Date', 'From (paid)', 'To (received)', 'Amount (EGP)', 'Method', 'Notes', 'Recorded By'],
    ...rows.map((s) => [s.id, s.date, s.fromName, s.toName, egp(s.amountCents), s.method ?? '', s.notes ?? '', s.createdByName]),
  ]);
}

export async function reportWorkbook(input: {
  brand: string;
  from?: string;
  to?: string;
  finance: FinanceSummary;
  report: ExportReport;
  expenses: ExportExpense[];
  settlements: ExportSettlement[];
  ledger: ExportLedgerRow[];
}): Promise<ArrayBuffer> {
  const { brand, from, to, finance, report, expenses, settlements, ledger } = input;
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
  s.addRow([`Generated ${new Date().toLocaleString('en-GB')}`]);
  s.addRow([`Balances are all-time. Report period: ${from ?? 'beginning'} → ${to ?? 'today'}`]);
  s.addRow([]);
  s.addRow(['Total brand expenses (all-time)', egp(finance.totalCents)]).getCell(2).numFmt = money;
  s.addRow(['Equal share per partner (50%)', egp(finance.fairShareCents)]).getCell(2).numFmt = money;
  s.addRow(['Total reimbursements recorded', egp(finance.totalSettledCents)]).getCell(2).numFmt = money;
  s.addRow([]);
  const [p1, p2] = finance.partners;
  s.addRow(['', p1?.name ?? 'Partner 1', p2?.name ?? 'Partner 2']).font = { bold: true };
  const lines: [string, 'paidCents' | 'fairShareCents' | 'differenceCents' | 'sentCents' | 'receivedCents' | 'netCents'][] = [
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
    finance.settlement
      ? `${finance.settlement.fromName} owes ${finance.settlement.toName} ${egp(finance.settlement.amountCents).toLocaleString('en-US')} EGP`
      : 'Balanced',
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
      title: safeCell(x.title),
      category: x.category.name,
      paidBy: x.paidBy.name,
      amount: egp(x.amountCents),
      description: safeCell(x.description),
      notes: safeCell(x.notes),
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
    st.addRow({ date: x.date, from: x.fromName, to: x.toName, amount: egp(x.amountCents), method: safeCell(x.method), notes: safeCell(x.notes) });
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
      title: safeCell(x.title),
      category: x.category ?? '—',
      party: x.kind === 'expense' ? `Paid by ${x.partyA}` : `${x.partyA} → ${x.partyB}`,
      amount: egp(x.amountCents),
      running: egp(x.runningTotalCents),
    });
  header(l);

  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}
