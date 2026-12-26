import pg from 'pg';
import Redis from 'ioredis';

const { Pool } = pg;

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
  keepAlive: true
});

pool.on('error', (error) => {
  console.error('Unexpected PostgreSQL pool error:', error.message);
});

export const redis = new Redis(process.env.REDIS_URL, {
  maxRetriesPerRequest: null,
  enableReadyCheck: true,
  retryStrategy(times) {
    return Math.min(times * 500, 5000);
  }
});

redis.on('error', (error) => {
  console.error('Redis connection error:', error.message);
});

export const q = (sql, params = []) => pool.query(sql, params);

export const fail = (status, code, message = code) =>
  Object.assign(new Error(message), { status, code });

export async function tx(fn) {
  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query('BEGIN');
    transactionStarted = true;

    const result = await fn(client);

    await client.query('COMMIT');
    transactionStarted = false;

    return result;
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error('Transaction rollback failed:', rollbackError.message);
      }
    }
    throw error;
  } finally {
    client.release();
  }
}

export async function init() {
  await q(`
    CREATE EXTENSION IF NOT EXISTS pgcrypto;

    CREATE TABLE IF NOT EXISTS users (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      role text NOT NULL,
      lat float8,
      lng float8,
      capacity int NOT NULL DEFAULT 0,
      load int NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS orders (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      customer_id uuid NOT NULL REFERENCES users(id),
      restaurant_id uuid NOT NULL REFERENCES users(id),
      rider_id uuid REFERENCES users(id),
      status text NOT NULL DEFAULT 'PLACED',
      total int NOT NULL,
      items jsonb NOT NULL,
      lat float8,
      lng float8,
      paid boolean NOT NULL DEFAULT false,
      idem_key text NOT NULL,
      UNIQUE(customer_id, idem_key)
    );

    CREATE TABLE IF NOT EXISTS offers (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      order_id uuid NOT NULL REFERENCES orders(id),
      rider_id uuid NOT NULL REFERENCES users(id),
      status text NOT NULL DEFAULT 'PENDING',
      expires_at timestamptz NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payment_events (
      id text PRIMARY KEY
    );

    -- Add constraints to existing tables only when missing.
    DO $migration$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'users_load_capacity_check'
      ) THEN
        ALTER TABLE users ADD CONSTRAINT users_load_capacity_check
        CHECK (load >= 0 AND load <= capacity);
      END IF;

      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'users_role_check'
      ) THEN
        ALTER TABLE users ADD CONSTRAINT users_role_check
        CHECK (role IN ('customer', 'restaurant', 'rider', 'admin'));
      END IF;

      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'users_lat_check'
      ) THEN
        ALTER TABLE users ADD CONSTRAINT users_lat_check
        CHECK (lat IS NULL OR lat BETWEEN -90 AND 90);
      END IF;

      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'users_lng_check'
      ) THEN
        ALTER TABLE users ADD CONSTRAINT users_lng_check
        CHECK (lng IS NULL OR lng BETWEEN -180 AND 180);
      END IF;

      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'users_capacity_check'
      ) THEN
        ALTER TABLE users ADD CONSTRAINT users_capacity_check
        CHECK (capacity >= 0);
      END IF;

      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'orders_status_check'
      ) THEN
        ALTER TABLE orders ADD CONSTRAINT orders_status_check
        CHECK (status IN (
          'PLACED', 'ACCEPTED', 'READY',
          'PICKED_UP', 'DELIVERED', 'CANCELLED'
        ));
      END IF;

      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'orders_total_check'
      ) THEN
        ALTER TABLE orders ADD CONSTRAINT orders_total_check
        CHECK (total >= 0);
      END IF;

      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'orders_lat_check'
      ) THEN
        ALTER TABLE orders ADD CONSTRAINT orders_lat_check
        CHECK (lat IS NULL OR lat BETWEEN -90 AND 90);
      END IF;

      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'orders_lng_check'
      ) THEN
        ALTER TABLE orders ADD CONSTRAINT orders_lng_check
        CHECK (lng IS NULL OR lng BETWEEN -180 AND 180);
      END IF;

      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'offers_status_check'
      ) THEN
        ALTER TABLE offers ADD CONSTRAINT offers_status_check
        CHECK (status IN ('PENDING', 'EXPIRED', 'ACCEPTED', 'VOID'));
      END IF;
    END
    $migration$;

    -- Performance indexes
    CREATE INDEX IF NOT EXISTS orders_status_created_idx
      ON orders(status);

    CREATE INDEX IF NOT EXISTS orders_rider_status_idx
      ON orders(rider_id, status);

    CREATE INDEX IF NOT EXISTS offers_rider_status_expiry_idx
      ON offers(rider_id, status, expires_at);

    CREATE INDEX IF NOT EXISTS offers_order_status_idx
      ON offers(order_id, status);

    CREATE UNIQUE INDEX IF NOT EXISTS one_live_offer
      ON offers(order_id)
      WHERE status = 'PENDING';
  `);

  console.log('PostgreSQL schema and migrations initialized.');
}

export async function checkConnections() {
  const database = await q('SELECT 1 AS ok');
  const redisStatus = await redis.ping();

  return {
    database: database.rows[0].ok === 1,
    redis: redisStatus === 'PONG'
  };
}
