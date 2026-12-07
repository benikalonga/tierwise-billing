import { db } from '../db/local';
import { syncManager } from './manager';

/**
 * Queue a command for the server. When an optimistic row is given it is written
 * in the same IndexedDB transaction as the outbox entry, flagged `_pending`, and
 * removed again if the server rejects the command and the user discards it.
 */
export async function queue(
  entity: string,
  op: string,
  data: unknown,
  optimistic?: { table: string; row: { id: string } & Record<string, unknown> },
): Promise<void> {
  if (!optimistic) {
    await syncManager.enqueue(entity, op, data);
    return;
  }
  await db.transaction('rw', db.table(optimistic.table), db.outbox, async () => {
    await db.table(optimistic.table).put({ ...optimistic.row, _pending: 1 });
    await syncManager.enqueue(entity, op, data, { table: optimistic.table, id: optimistic.row.id });
  });
}

/** Today as YYYY-MM-DD in the device's local time. */
export function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
