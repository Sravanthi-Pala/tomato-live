
import { Queue, Worker } from 'bullmq';
import { redis, q, tx } from './db.js';

const QUEUE_NAME = 'dispatch';
const OFFER_EXPIRY_SECONDS = 120;
const RIDER_ONLINE_MS = 60000;
const RECENT_OFFER_MINUTES = 2;
const RECOVERY_INTERVAL_MS = 3000;

const queue = new Queue(QUEUE_NAME, {
  connection: redis,
  defaultJobOptions: {
    attempts: 5,
    backoff: {
      type: 'exponential',
      delay: 1000
    },

    // Remove completed and failed jobs so the same order ID
    // can be queued again by the recovery scheduler.
    removeOnComplete: true,
    removeOnFail: true
  }
});

// Add an order to the dispatch queue.
// The order ID prevents duplicate active/waiting jobs.
export const enqueue = id =>
  queue.add('offer', { id }, { jobId: id });

// Find a nearby rider and reserve capacity safely.
async function offer(orderId) {
  const { rows: [order] } = await q(
    `SELECT o.id, r.lat, r.lng
     FROM orders o
     JOIN users r ON r.id = o.restaurant_id
     WHERE o.id = $1
       AND o.status = 'READY'
       AND o.rider_id IS NULL`,
    [orderId]
  );

  if (!order || order.lat == null || order.lng == null) {
    return 'NOT_ELIGIBLE';
  }

  // Find riders within 5 km, nearest first.
  const nearby = await redis.geosearch(
    'riders',
    'FROMLONLAT',
    order.lng,
    order.lat,
    'BYRADIUS',
    5,
    'km',
    'ASC',
    'COUNT',
    100
  );

  if (!nearby.length) {
    return 'NO_RIDER';
  }

  // A rider is online only if their heartbeat is recent.
  const heartbeats = await redis.zmscore('seen', ...nearby);

  const online = nearby.filter(
    (_, index) =>
      heartbeats[index] !== null &&
      Number(heartbeats[index]) > Date.now() - RIDER_ONLINE_MS
  );

  if (!online.length) {
    return 'NO_RIDER';
  }

  // Lock the order before creating an offer.
  return tx(async client => {
    const lockedOrder = await client.query(
      `SELECT id
       FROM orders
       WHERE id = $1
         AND status = 'READY'
         AND rider_id IS NULL
       FOR UPDATE`,
      [orderId]
    );

    if (!lockedOrder.rowCount) {
      return 'NOT_ELIGIBLE';
    }

    // Mark expired offers so they no longer block a new offer.
    await client.query(
      `UPDATE offers
       SET status = 'EXPIRED'
       WHERE order_id = $1
         AND status = 'PENDING'
         AND expires_at <= now()`,
      [orderId]
    );

    // Do not create a second live offer for this order.
    const existing = await client.query(
      `SELECT id
       FROM offers
       WHERE order_id = $1
         AND status = 'PENDING'
         AND expires_at > now()
       LIMIT 1`,
      [orderId]
    );

    if (existing.rowCount) {
      return 'OFFER_EXISTS';
    }

    // Try riders in nearest-first order.
    for (const riderId of online) {
      const riderResult = await client.query(
        `SELECT id, capacity, load
         FROM users
         WHERE id = $1
           AND role = 'rider'
         FOR UPDATE SKIP LOCKED`,
        [riderId]
      );

      if (!riderResult.rowCount) {
        continue;
      }

      const rider = riderResult.rows[0];

      // Avoid repeatedly offering the same order to the same rider.
      const recentOffer = await client.query(
        `SELECT id
         FROM offers
         WHERE order_id = $1
           AND rider_id = $2
           AND expires_at > now() - ($3 * interval '1 minute')
         LIMIT 1`,
        [orderId, riderId, RECENT_OFFER_MINUTES]
      );

      if (recentOffer.rowCount) {
        continue;
      }

      // Pending offers reserve rider capacity.
      const pendingResult = await client.query(
        `SELECT COUNT(*)::int AS count
         FROM offers
         WHERE rider_id = $1
           AND status = 'PENDING'
           AND expires_at > now()`,
        [riderId]
      );

      const pendingOffers = pendingResult.rows[0].count;

      if (rider.load + pendingOffers >= rider.capacity) {
        continue;
      }

      // Create a new offer valid for 30 seconds.
      const inserted = await client.query(
        `INSERT INTO offers (
           order_id,
           rider_id,
           expires_at
         )
         VALUES (
           $1,
           $2,
           now() + ($3 * interval '1 second')
         )
         ON CONFLICT DO NOTHING
         RETURNING id`,
        [orderId, riderId, OFFER_EXPIRY_SECONDS]
      );

      if (inserted.rowCount) {
        console.log('Rider offer created:', {
          orderId,
          riderId,
          offerId: inserted.rows[0].id
        });

        return 'OFFER_CREATED';
      }
    }

    console.log('No available rider for order:', orderId);
    return 'NO_RIDER';
  });
}

// Start the dispatch worker and recovery scheduler.
export function startDispatch() {
  const worker = new Worker(
    QUEUE_NAME,
    async job => {
      return offer(job.data.id);
    },
    {
      connection: redis,
      concurrency: 10
    }
  );

  worker.on('completed', (job, result) => {
    console.log('Dispatch job completed:', {
      jobId: job.id,
      result
    });
  });

  worker.on('failed', (job, error) => {
    console.error(
      'Dispatch job failed:',
      job?.id,
      error.message
    );
  });

  worker.on('error', error => {
    console.error('Dispatch worker error:', error.message);
  });

  let recoveryRunning = false;

  const recoveryTimer = setInterval(async () => {
    if (recoveryRunning) return;

    recoveryRunning = true;

    try {
      // Find READY orders that have no rider and no live offer.
      const { rows } = await q(
        `SELECT o.id
         FROM orders o
         WHERE o.status = 'READY'
           AND o.rider_id IS NULL
           AND NOT EXISTS (
             SELECT 1
             FROM offers f
             WHERE f.order_id = o.id
               AND f.status = 'PENDING'
               AND f.expires_at > now()
           )
         ORDER BY o.id
         LIMIT 100`
      );

      // Requeue eligible orders.
      // Active jobs are protected by their stable order ID.
      await Promise.all(
        rows.map(order => enqueue(order.id))
      );

      // Remove stale rider locations and heartbeats.
      const stale = await redis.zrangebyscore(
        'seen',
        0,
        Date.now() - RIDER_ONLINE_MS,
        'LIMIT',
        0,
        500
      );

      if (stale.length) {
        await redis.multi()
          .zrem('riders', ...stale)
          .zrem('seen', ...stale)
          .exec();
      }
    } catch (error) {
      console.error('Dispatch recovery error:', error.message);
    } finally {
      recoveryRunning = false;
    }
  }, RECOVERY_INTERVAL_MS);

  return {
    worker,
    recoveryTimer,

    async close() {
      clearInterval(recoveryTimer);
      await worker.close();
      await queue.close();
    }
  };
}
