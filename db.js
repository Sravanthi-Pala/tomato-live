import pg from 'pg';
import Redis from 'ioredis';

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 20 });
export const redis = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: null });
export const q = (sql, params) => pool.query(sql, params);
export const fail = (status, code, message = code) => Object.assign(new Error(message), { status, code });

// Run fn inside one transaction; any throw rolls everything back.
export async function tx(fn) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const out = await fn(c);
    await c.query('COMMIT');
    return out;
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

export const init = () => q(`
CREATE TABLE IF NOT EXISTS users(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), role text NOT NULL,
  lat float8, lng float8, capacity int NOT NULL DEFAULT 0,
  load int NOT NULL DEFAULT 0 CHECK (load >= 0 AND load <= capacity));
CREATE TABLE IF NOT EXISTS orders(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES users, restaurant_id uuid NOT NULL REFERENCES users,
  rider_id uuid REFERENCES users, status text NOT NULL DEFAULT 'PLACED',
  total int NOT NULL, items jsonb NOT NULL, lat float8, lng float8,
  paid boolean NOT NULL DEFAULT false, idem_key text NOT NULL,
  UNIQUE(customer_id, idem_key));
CREATE TABLE IF NOT EXISTS offers(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL REFERENCES orders,
  rider_id uuid NOT NULL REFERENCES users, status text NOT NULL DEFAULT 'PENDING',
  expires_at timestamptz NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS one_live_offer ON offers(order_id) WHERE status='PENDING';
CREATE TABLE IF NOT EXISTS payment_events(id text PRIMARY KEY);
`);
