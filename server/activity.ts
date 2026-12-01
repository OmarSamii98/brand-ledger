import { getDb, nowIso } from './db';
import { broadcast, type ChangeEvent } from './realtime';
import type { AuthUser } from './auth';

/**
 * Writes an immutable audit-log entry and notifies every connected partner.
 * Call AFTER the change has been committed.
 */
export function record(
  user: AuthUser,
  action: string,
  entity: ChangeEvent['entity'],
  entityId: number | null,
  summary: string,
  before?: unknown,
  after?: unknown,
) {
  getDb()
    .prepare(
      `INSERT INTO activity_log (user_id, action, entity, entity_id, summary, before_json, after_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      user.id,
      action,
      entity,
      entityId,
      summary,
      before === undefined ? null : JSON.stringify(before),
      after === undefined ? null : JSON.stringify(after),
      nowIso(),
    );
  broadcast({ type: 'change', entity, action, actorId: user.id, actorName: user.name, summary });
}
