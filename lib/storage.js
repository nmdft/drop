import { randomUUID } from 'node:crypto';

export class BusyError extends Error {}

export const STALE_LOCK_MS = 180000;

export async function exclusive(store, operation, { timeout = 15000, pause = 80, staleMs = STALE_LOCK_MS, now = Date.now } = {}) {
  const identity = randomUUID();
  const key = `locks/${identity}`;
  const started = now();
  const readTickets = async () => {
    const { blobs } = await store.list({ prefix: 'locks/' });
    const entries = await Promise.all(blobs.map(async blob => ({ key: blob.key, ticket: await store.get(blob.key, { type: 'json' }) })));
    const active = [];
    const expired = [];
    const current = now();
    for (const { key: lockKey, ticket } of entries) {
      if (!ticket) continue;
      if (ticket.identity !== identity && Number.isFinite(ticket.started) && current - ticket.started >= staleMs) {
        expired.push(lockKey);
      } else {
        active.push(ticket);
      }
    }
    if (expired.length) await Promise.allSettled(expired.map(lockKey => store.delete(lockKey)));
    return active;
  };
  try {
    await store.setJSON(key, { identity, choosing: true, number: 0, started });
    const number = Math.max(0, ...(await readTickets()).map(ticket => ticket.number)) + 1;
    await store.setJSON(key, { identity, choosing: false, number, started });
    while (true) {
      const blocked = (await readTickets()).some(ticket => ticket.identity !== identity && (
        ticket.choosing || ticket.number < number ||
        (ticket.number === number && ticket.identity < identity)
      ));
      if (!blocked) return await operation();
      if (now() - started >= timeout) throw new BusyError('服务暂时繁忙，请稍后重试。');
      await new Promise(resolve => setTimeout(resolve, pause));
    }
  } finally {
    await store.delete(key).catch(() => {});
  }
}

export async function records(store, prefix) {
  const { blobs } = await store.list({ prefix });
  const result = [];
  for (let offset = 0; offset < blobs.length; offset += 20) {
    const batch = await Promise.all(blobs.slice(offset, offset + 20).map(async blob => ({
      key: blob.key, value: await store.get(blob.key, { type: 'json' }),
    })));
    result.push(...batch.filter(record => record.value));
  }
  return result;
}
