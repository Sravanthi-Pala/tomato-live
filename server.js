import express from 'express';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import { z } from 'zod';
import { q, tx, redis, init, fail } from './db.js';
import { enqueue, startDispatch } from './dispatch.js';

const { JWT_SECRET, WEBHOOK_SECRET, EVAL_HOOKS, PORT = 3000 } = process.env;
if (!JWT_SECRET || !WEBHOOK_SECRET) throw new Error('Set JWT_SECRET and WEBHOOK_SECRET');
const app = express();
app.use(express.json({ verify: (req, _res, buf) => { req.raw = buf; } }));

const auth = (...roles) => (req, _res, next) => {
  try { req.user = jwt.verify((req.headers.authorization || '').slice(7), JWT_SECRET); }
  catch { throw fail(401, 'UNAUTHORIZED'); }
  if (!roles.includes(req.user.role)) throw fail(403, 'FORBIDDEN');
  next();
};
const geo = z.object({ lat: z.number().min(-85).max(85), lng: z.number().min(-180).max(180) });
const view = ({ idem_key, ...o }) => o;
const mine = (o, u) => u.role === 'admin' || [o.customer_id, o.restaurant_id, o.rider_id].includes(u.id);

// Test hook. Also creates users until you add register/login.
app.post('/api/eval/actors', async (req, res) => {
  if (EVAL_HOOKS !== 'true') throw fail(404, 'NOT_FOUND');
  const n = z.number().int().min(0).max(500).default(0);
  const b = z.object({ riders: n, restaurants: n, customers: n, near: geo,
    rider_capacity: z.number().int().min(1).max(10).default(2) }).parse(req.body);
  const out = {};
  for (const role of ['rider', 'restaurant', 'customer']) {
    const cap = role === 'rider' ? b.rider_capacity : 0;
    out[role + 's'] = [];
    for (let i = 0; i < b[role + 's']; i++) {
      const { rows: [u] } = await q(
        'INSERT INTO users(role,lat,lng,capacity) VALUES($1,$2,$3,$4) RETURNING id',
        [role, b.near.lat, b.near.lng, cap]);
      const token = jwt.sign({ id: u.id, role }, JWT_SECRET, { expiresIn: '1d' });
      out[role + 's'].push({ id: u.id, token, ...(cap && { capacity: cap }) });
    }
  }
  res.json(out);
});

app.post('/api/orders', auth('customer'), async (req, res) => {
  const key = req.get('Idempotency-Key');
  if (!key) throw fail(400, 'MISSING_IDEMPOTENCY_KEY');
  const b = z.object({ restaurant_id: z.string().uuid(), delivery: geo,
    items: z.array(z.object({ name: z.string().min(1), qty: z.number().int().positive(),
      price: z.number().int().positive() })).min(1) }).parse(req.body);
  const r = await q(`SELECT 1 FROM users WHERE id=$1 AND role='restaurant'`, [b.restaurant_id]);
  if (!r.rowCount) throw fail(400, 'UNKNOWN_RESTAURANT');
  const total = b.items.reduce((s, i) => s + i.qty * i.price, 0);
  const made = await q(`INSERT INTO orders(customer_id,restaurant_id,total,items,lat,lng,idem_key)
    VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING *`,
    [req.user.id, b.restaurant_id, total, JSON.stringify(b.items), b.delivery.lat, b.delivery.lng, key]);
  const o = made.rows[0] ?? (await q('SELECT * FROM orders WHERE customer_id=$1 AND idem_key=$2',
    [req.user.id, key])).rows[0];
  res.status(made.rowCount ? 201 : 200).json(view(o));
});

app.get('/api/orders/:id', auth('customer', 'restaurant', 'rider', 'admin'), async (req, res) => {
  const { rows: [o] } = await q('SELECT * FROM orders WHERE id=$1', [req.params.id]);
  if (!o || !mine(o, req.user)) throw fail(404, 'NOT_FOUND');
  res.json(view(o));
});

const NEXT = { PLACED: ['ACCEPTED', 'CANCELLED'], ACCEPTED: ['READY', 'CANCELLED'],
  READY: ['PICKED_UP', 'CANCELLED'], PICKED_UP: ['DELIVERED'] };
const WHO = { ACCEPTED: ['restaurant'], READY: ['restaurant'], PICKED_UP: ['rider'],
  DELIVERED: ['rider'], CANCELLED: ['customer', 'restaurant', 'admin'] };

app.post('/api/orders/:id/status', auth('customer', 'restaurant', 'rider', 'admin'), async (req, res) => {
  const to = z.enum(Object.keys(WHO)).parse(req.body.status);
  const order = await tx(async c => {
    const { rows: [o] } = await c.query('SELECT * FROM orders WHERE id=$1 FOR UPDATE', [req.params.id]);
    if (!o || !mine(o, req.user)) throw fail(404, 'NOT_FOUND');
    if (!WHO[to].includes(req.user.role)) throw fail(403, 'FORBIDDEN');
    if (!NEXT[o.status]?.includes(to)) throw fail(409, 'ILLEGAL_TRANSITION', `${o.status} to ${to}`);
    if (to === 'ACCEPTED' && !o.paid) throw fail(409, 'NOT_PAID');
    if (to === 'CANCELLED' && req.user.role === 'customer' && o.status !== 'PLACED')
      throw fail(409, 'TOO_LATE_TO_CANCEL');
    if (to === 'CANCELLED')
      await c.query(`UPDATE offers SET status='VOID' WHERE order_id=$1 AND status='PENDING'`, [o.id]);
    if (o.rider_id && ['CANCELLED', 'DELIVERED'].includes(to))
      await c.query('UPDATE users SET load=load-1 WHERE id=$1', [o.rider_id]);
    return (await c.query('UPDATE orders SET status=$2 WHERE id=$1 RETURNING *', [o.id, to])).rows[0];
  });
  if (to === 'READY') await enqueue(order.id);
  res.json(view(order));
});

const self = req => { if (req.params.id !== req.user.id) throw fail(403, 'FORBIDDEN'); };

app.post('/api/riders/:id/location', auth('rider'), async (req, res) => {
  self(req);
  const { lat, lng } = geo.parse(req.body);
  await redis.multi().geoadd('riders', lng, lat, req.user.id).zadd('seen', Date.now(), req.user.id).exec();
  res.sendStatus(204);
});

app.get('/api/riders/:id/offers', auth('rider'), async (req, res) => {
  self(req);
  const { rows } = await q(`SELECT id AS offer_id, order_id FROM offers
    WHERE rider_id=$1 AND status='PENDING' AND expires_at>now()`, [req.user.id]);
  res.json({ offers: rows });
});

app.post('/api/riders/:id/offers/:offerId/accept', auth('rider'), async (req, res) => {
  self(req);
  const order = await tx(async c => {
    const { rows: [f] } = await c.query('SELECT * FROM offers WHERE id=$1 AND rider_id=$2',
      [req.params.offerId, req.user.id]);
    if (!f) throw fail(404, 'NOT_FOUND');
    const { rows: [o] } = await c.query('SELECT * FROM orders WHERE id=$1 FOR UPDATE', [f.order_id]);
    const live = await c.query(`UPDATE offers SET status='ACCEPTED'
      WHERE id=$1 AND status='PENDING' AND expires_at>now()`, [f.id]);
    if (!live.rowCount) throw fail(410, 'OFFER_EXPIRED');
    if (o.status !== 'READY' || o.rider_id) throw fail(409, 'ORDER_UNAVAILABLE');
    const room = await c.query('UPDATE users SET load=load+1 WHERE id=$1 AND load<capacity', [req.user.id]);
    if (!room.rowCount) throw fail(409, 'AT_CAPACITY');
    return (await c.query('UPDATE orders SET rider_id=$2 WHERE id=$1 RETURNING *', [o.id, req.user.id])).rows[0];
  });
  res.json(view(order));
});

app.post('/api/payments/webhook', async (req, res) => {
  const [, t, sig] = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(req.get('X-Signature') || '') || [];
  if (!t || Math.abs(Date.now() / 1000 - t) > 300) throw fail(401, 'BAD_SIGNATURE');
  const want = crypto.createHmac('sha256', WEBHOOK_SECRET).update(`${t}.`).update(req.raw ?? '').digest();
  if (!crypto.timingSafeEqual(want, Buffer.from(sig, 'hex'))) throw fail(401, 'BAD_SIGNATURE');
  const e = z.object({ id: z.string(), type: z.literal('payment.succeeded'),
    data: z.object({ order_id: z.string().uuid(), amount: z.number() }) }).parse(req.body);
  await tx(async c => {
    const fresh = await c.query('INSERT INTO payment_events VALUES($1) ON CONFLICT DO NOTHING', [e.id]);
    if (!fresh.rowCount) return; // replay: already handled
    const paid = await c.query('UPDATE orders SET paid=true WHERE id=$1 AND total=$2',
      [e.data.order_id, e.data.amount]);
    if (!paid.rowCount) throw fail(422, 'ORDER_OR_AMOUNT_MISMATCH');
  });
  res.json({ ok: true });
});

app.use((_req, _res) => { throw fail(404, 'NOT_FOUND'); });
app.use((err, _req, res, _next) => {
  const bad = err instanceof z.ZodError || err.code === '22P02';
  const status = bad ? 400 : err.status || 500;
  if (status === 500) console.error(err);
  res.status(status).json({ error: {
    code: bad ? 'VALIDATION_ERROR' : status === 500 ? 'INTERNAL' : err.code || 'BAD_REQUEST',
    message: err instanceof z.ZodError ? err.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ')
      : status === 500 ? 'Something went wrong' : err.message } });
});

await init();
startDispatch();
app.listen(PORT, () => console.log(`listening on ${PORT}`));
