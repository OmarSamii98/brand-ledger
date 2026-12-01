import { Router, type Response } from 'express';
import { getMeta } from '../db';
import { parse } from '../http';
import { expenseQuerySchema, rangeQuerySchema } from '../schemas';
import { allExpensesForExport, buildLedger, buildReport, listSettlements, loadFinance } from '../queries';
import { expensesCsv, fileStamp, reportWorkbook, settlementsCsv } from '../../shared/exports';

export const exportsRouter = Router();

function sendFile(res: Response, name: string, type: string, body: string | Buffer) {
  res.setHeader('Content-Type', type);
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  res.send(body);
}

exportsRouter.get('/expenses.csv', (req, res) => {
  const f = parse(expenseQuerySchema, req.query);
  sendFile(res, `expenses-${fileStamp()}.csv`, 'text/csv; charset=utf-8', expensesCsv(allExpensesForExport(f)));
});

exportsRouter.get('/settlements.csv', (_req, res) => {
  sendFile(res, `settlements-${fileStamp()}.csv`, 'text/csv; charset=utf-8', settlementsCsv(listSettlements()));
});

exportsRouter.get('/report.xlsx', async (req, res) => {
  const { from, to } = parse(rangeQuerySchema, req.query);
  const buf = await reportWorkbook({
    brand: getMeta('brand_name') ?? 'Brand',
    from,
    to,
    finance: loadFinance(),
    report: buildReport(from, to),
    expenses: allExpensesForExport({ from, to }),
    settlements: listSettlements().filter((s) => (!from || s.date >= from) && (!to || s.date <= to)),
    ledger: buildLedger(from, to),
  });
  sendFile(res, `financial-report-${fileStamp()}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', Buffer.from(buf));
});
