import crypto from 'node:crypto';

const orderId = process.argv[2];
const amount = Number(process.argv[3]);

if (!orderId || !Number.isFinite(amount)) {
  console.error('Usage: node test-payment-webhook.js <orderId> <amount>');
  process.exit(1);
}

if (!process.env.WEBHOOK_SECRET) {
  console.error('WEBHOOK_SECRET is missing from environment.');
  process.exit(1);
}

const timestamp = Math.floor(Date.now() / 1000);

const payload = {
  id: crypto.randomUUID(),
  type: 'payment.succeeded',
  data: {
    order_id: orderId,
    amount
  }
};

const rawBody = JSON.stringify(payload);

const signature = crypto
  .createHmac('sha256', process.env.WEBHOOK_SECRET)
  .update(`${timestamp}.${rawBody}`)
  .digest('hex');

const response = await fetch('http://localhost:3000/api/payments/webhook', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-Signature': `t=${timestamp},v1=${signature}`
  },
  body: rawBody
});

console.log('HTTP Status:', response.status);
console.log('Response:', await response.text());