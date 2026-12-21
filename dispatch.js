import { Queue, Worker } from 'bullmq';
import { redis, q } from './db.js';

const queue = new Queue('dispatch', { connection: redis });
// jobId = orderId, so the same order is never queued twice at once
export const enqueue = id =>
  queue.add('offer', { id }, { jobId: id, removeOnComplete: true, removeOnFail: true });

async function offer(orderId) {
  const { rows: [o] } = await q(
    `SELECT o.id, r.lat, r.lng FROM orders o JOIN users r ON r.id=o.restaurant_id
     WHERE o.id=$1 AND o.status='READY' AND o.rider_id IS NULL`, [orderId]);
  if (!o) return;
  await q(`UPDATE offers SET status='EXPIRED'
           WHERE order_id=$1 AND status='PENDING' AND expires_at<=now()`, [o.id]);
  const near = await redis.geosearch('riders', 'FROMLONLAT', o.lng, o.lat,
    'BYRADIUS', 5, 'km', 'ASC', 'COUNT', 100);
  if (!near.length) return;
  const seen = await redis.zmscore('seen', ...near);
  const online = near.filter((_, i) => Number(seen[i]) > Date.now() - 60000);
  // nearest online rider with spare capacity who did not just get this order
  await q(`INSERT INTO offers(order_id, rider_id, expires_at)
    SELECT $1::uuid, u.id, now() + interval '30 seconds'
    FROM unnest($2::uuid[]) WITH ORDINALITY AS n(id, pos) JOIN users u ON u.id=n.id
    WHERE u.load + (SELECT count(*) FROM offers p WHERE p.rider_id=u.id
                    AND p.status='PENDING' AND p.expires_at>now()) < u.capacity
      AND NOT EXISTS (SELECT 1 FROM offers x WHERE x.order_id=$1 AND x.rider_id=u.id
                      AND x.expires_at > now() - interval '2 minutes')
    ORDER BY n.pos LIMIT 1
    ON CONFLICT DO NOTHING`, [o.id, online]);
}

export function startDispatch() {
  new Worker('dispatch', job => offer(job.data.id), { connection: redis, concurrency: 10 })
    .on('failed', (_, e) => console.error(e));
  // Sweeper: re-queues orders whose offer timed out or that found no rider
  setInterval(async () => {
    try {
      const { rows } = await q(`SELECT id FROM orders o WHERE status='READY' AND rider_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM offers f WHERE f.order_id=o.id
                        AND f.status='PENDING' AND f.expires_at>now())`);
      for (const r of rows) await enqueue(r.id);
      const stale = await redis.zrangebyscore('seen', 0, Date.now() - 60000);
      if (stale.length) await redis.multi().zrem('riders', ...stale).zrem('seen', ...stale).exec();
    } catch (e) { console.error(e); }
  }, 1000);
}
