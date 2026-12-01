import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { getDb } from '../db';
import { idParam, notFound } from '../http';
import { UPLOAD_DIR } from '../config';
import { record } from '../activity';

export const attachmentsRouter = Router();

interface AttachmentRow {
  id: number;
  expense_id: number;
  original_name: string;
  stored_name: string;
  mime_type: string;
}

function find(id: number) {
  return getDb().prepare('SELECT id, expense_id, original_name, stored_name, mime_type FROM attachments WHERE id = ?').get(id) as
    | AttachmentRow
    | undefined;
}

attachmentsRouter.get('/:id', (req, res) => {
  const a = find(idParam(req));
  if (!a) throw notFound('Attachment');
  const file = path.join(UPLOAD_DIR, path.basename(a.stored_name));
  if (!fs.existsSync(file)) throw notFound('Attachment file');
  const disposition = req.query.download ? 'attachment' : 'inline';
  res.setHeader('Content-Type', a.mime_type);
  res.setHeader('Content-Disposition', `${disposition}; filename*=UTF-8''${encodeURIComponent(a.original_name)}`);
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
  res.sendFile(file);
});

attachmentsRouter.delete('/:id', (req, res) => {
  const a = find(idParam(req));
  if (!a) throw notFound('Attachment');
  getDb().prepare('DELETE FROM attachments WHERE id = ?').run(a.id);
  fs.rmSync(path.join(UPLOAD_DIR, path.basename(a.stored_name)), { force: true });
  const me = req.user!;
  record(me, 'detach', 'expense', a.expense_id, `${me.name} removed attachment "${a.original_name}"`);
  res.json({ ok: true });
});
