import { Router } from 'express';
import path from 'node:path';
import { getDb, getMeta, setMeta } from '../db';
import { parse } from '../http';
import { brandSchema, rangeQuerySchema } from '../schemas';
import { buildLedger, buildReport, listExpenses, listSettlements, loadFinance } from '../queries';
import { record } from '../activity';
import { onlineUserIds } from '../realtime';
import { createBackup, listBackups } from '../backup';

export const insightsRouter = Router();

/** Dashboard payload: all-time balances + recent activity. */
insightsRouter.get('/summary', (_req, res) => {
  const report = buildReport();
  res.json({
    brandName: getMeta('brand_name'),
    finance: loadFinance(),
    recentExpenses: listExpenses({ sort: 'date', order: 'desc', pageSize: 6 }).items,
    recentSettlements: listSettlements().slice(0, 3),
    byCategory: report.byCategory,
    monthly: report.monthly.slice(-12),
    groups: report.groups,
    online: onlineUserIds(),
  });
});

insightsRouter.get('/reports', (req, res) => {
  const { from, to } = parse(rangeQuerySchema, req.query);
  res.json({ ...buildReport(from, to), ledger: buildLedger(from, to) });
});

insightsRouter.get('/activity', (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 500);
  const rows = getDb()
    .prepare(
      `SELECT a.id, a.action, a.entity, a.entity_id AS entityId, a.summary, a.created_at AS createdAt,
              u.id AS userId, u.name AS userName, u.color AS userColor,
              CASE WHEN a.entity = 'expense' AND a.action = 'delete'
                   THEN (SELECT e.deleted_at IS NOT NULL FROM expenses e WHERE e.id = a.entity_id) ELSE 0 END AS canRestore
       FROM activity_log a LEFT JOIN users u ON u.id = a.user_id
       ORDER BY a.id DESC LIMIT ?`,
    )
    .all(limit);
  res.json(rows);
});

insightsRouter.put('/settings/brand', (req, res) => {
  const { brandName } = parse(brandSchema, req.body);
  setMeta('brand_name', brandName);
  record(req.user!, 'update', 'settings', null, `${req.user!.name} renamed the brand to "${brandName}"`);
  res.json({ brandName });
});

insightsRouter.get('/backups', (_req, res) => {
  res.json(listBackups());
});

/** Creates a fresh consistent snapshot and streams it to the browser. */
insightsRouter.get('/backups/download', (req, res) => {
  const file = createBackup('manual');
  record(req.user!, 'backup', 'settings', null, `${req.user!.name} downloaded a database backup`);
  res.download(file, path.basename(file), (err) => {
    if (err && !res.headersSent) res.status(500).end();
  });
});
