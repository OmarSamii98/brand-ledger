import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { History, RotateCcw } from 'lucide-react';
import { get, post } from '../lib/api';
import type { ActivityEntry } from '../lib/types';
import { formatDate, relativeTime } from '../lib/format';
import { Avatar, Button, Card, EmptyState, ErrorState, PageHeader, PageLoader, cx } from '../components/ui';
import { useToast } from '../components/Toast';

const ACTION_TONE: Record<string, string> = {
  create: 'bg-pos-bg text-pos',
  update: 'bg-surface-2 text-ink-2',
  delete: 'bg-neg-bg text-neg',
  restore: 'bg-pos-bg text-pos',
};

export function ActivityPage() {
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['activity'], queryFn: () => get<ActivityEntry[]>('/activity?limit=300') });
  const [restoring, setRestoring] = useState<number | null>(null);
  const qc = useQueryClient();
  const toast = useToast();

  if (isLoading) return <PageLoader />;
  if (error || !data) return <ErrorState error={error} onRetry={refetch} />;

  const restore = async (id: number) => {
    setRestoring(id);
    try {
      await post(`/expenses/${id}/restore`);
      await qc.invalidateQueries();
      toast.success('Expense restored', 'It is counted in the totals again.');
    } catch (err) {
      toast.error('Could not restore', (err as Error).message);
    } finally {
      setRestoring(null);
    }
  };

  // Group by day
  const days = new Map<string, ActivityEntry[]>();
  for (const a of data) {
    const key = a.createdAt.slice(0, 10);
    days.set(key, [...(days.get(key) ?? []), a]);
  }

  return (
    <>
      <PageHeader title="Activity log" subtitle="An immutable audit trail of every change either partner makes — nothing is silently altered." />
      {data.length === 0 ? (
        <Card>
          <EmptyState icon={<History className="size-5" />} title="No activity yet" message="Changes to expenses, settlements and categories will appear here." />
        </Card>
      ) : (
        <div className="space-y-6">
          {[...days.entries()].map(([day, items]) => (
            <section key={day}>
              <h2 className="mb-2 text-[12px] font-semibold tracking-wide text-ink-3 uppercase">
                {formatDate(items[0].createdAt, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
              </h2>
              <Card>
                <ul className="divide-y divide-line">
                  {items.map((a) => (
                    <li key={a.id} className="flex items-start gap-3 px-5 py-3.5">
                      {a.userName ? <Avatar name={a.userName} color={a.userColor ?? '#888'} size="sm" /> : <span className="size-6" />}
                      <div className="min-w-0 flex-1">
                        <p className="text-sm text-ink">{a.summary}</p>
                        <p className="mt-0.5 flex items-center gap-2 text-[12px] text-ink-3">
                          <span className={cx('rounded px-1.5 py-px text-[11px] font-medium capitalize', ACTION_TONE[a.action] ?? 'bg-surface-2 text-ink-2')}>
                            {a.action}
                          </span>
                          <span className="capitalize">{a.entity}</span>·
                          <time dateTime={a.createdAt} title={new Date(a.createdAt).toLocaleString('en-GB')}>
                            {relativeTime(a.createdAt)}
                          </time>
                        </p>
                      </div>
                      {a.canRestore === 1 && a.entityId && (
                        <Button size="sm" icon={<RotateCcw className="size-3.5" />} loading={restoring === a.entityId} onClick={() => restore(a.entityId!)}>
                          Restore
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              </Card>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
