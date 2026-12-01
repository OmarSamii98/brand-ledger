import { Router } from 'express';
import { getDb, nowIso } from '../db';
import { HttpError, idParam, notFound, parse } from '../http';
import { categorySchema, categoryUpdateSchema } from '../schemas';
import { record } from '../activity';

export const categoriesRouter = Router();

interface CategoryRow {
  id: number;
  name: string;
  color: string;
  group: string;
  isDefault: number;
  archived: number;
  expenseCount: number;
  totalCents: number;
}

function list(): CategoryRow[] {
  return getDb()
    .prepare(
      `SELECT c.id, c.name, c.color, c.cost_group AS "group", c.is_default AS isDefault, c.archived,
              COUNT(e.id) AS expenseCount, COALESCE(SUM(e.amount_cents), 0) AS totalCents
       FROM categories c LEFT JOIN expenses e ON e.category_id = c.id AND e.deleted_at IS NULL
       GROUP BY c.id ORDER BY c.sort_order, c.name`,
    )
    .all() as unknown as CategoryRow[];
}

const shape = (c: CategoryRow) => ({ ...c, isDefault: Boolean(c.isDefault), archived: Boolean(c.archived) });

categoriesRouter.get('/', (_req, res) => {
  res.json(list().map(shape));
});

categoriesRouter.post('/', (req, res) => {
  const body = parse(categorySchema, req.body);
  const me = req.user!;
  if (getDb().prepare('SELECT id FROM categories WHERE name = ?').get(body.name))
    throw new HttpError(409, 'A category with that name already exists.', { fields: { name: 'Already exists' } });
  const id = Number(
    getDb()
      .prepare('INSERT INTO categories (name, color, cost_group, is_default, created_by, created_at) VALUES (?, ?, ?, 0, ?, ?)')
      .run(body.name, body.color, body.group, me.id, nowIso()).lastInsertRowid,
  );
  record(me, 'create', 'category', id, `${me.name} created the category "${body.name}"`);
  res.status(201).json(shape(list().find((c) => c.id === id)!));
});

categoriesRouter.put('/:id', (req, res) => {
  const id = idParam(req);
  const body = parse(categoryUpdateSchema, req.body);
  const me = req.user!;
  const before = list().find((c) => c.id === id);
  if (!before) throw notFound('Category');
  if (getDb().prepare('SELECT id FROM categories WHERE name = ? AND id <> ?').get(body.name, id))
    throw new HttpError(409, 'A category with that name already exists.', { fields: { name: 'Already exists' } });
  getDb()
    .prepare('UPDATE categories SET name = ?, color = ?, cost_group = ?, archived = ? WHERE id = ?')
    .run(body.name, body.color, body.group, body.archived === undefined ? before.archived : body.archived ? 1 : 0, id);
  const after = list().find((c) => c.id === id)!;
  const verb = before.archived !== after.archived ? (after.archived ? 'archived' : 'unarchived') : 'updated';
  record(me, 'update', 'category', id, `${me.name} ${verb} the category "${after.name}"`, before, after);
  res.json(shape(after));
});

categoriesRouter.delete('/:id', (req, res) => {
  const id = idParam(req);
  const me = req.user!;
  const cat = list().find((c) => c.id === id);
  if (!cat) throw notFound('Category');
  const used = (getDb().prepare('SELECT COUNT(*) AS n FROM expenses WHERE category_id = ?').get(id) as { n: number }).n;
  if (used > 0) throw new HttpError(409, 'This category has expenses (including deleted history). Archive it instead so records stay accurate.');
  getDb().prepare('DELETE FROM categories WHERE id = ?').run(id);
  record(me, 'delete', 'category', id, `${me.name} deleted the category "${cat.name}"`);
  res.json({ ok: true });
});
