\# Tomato Live - Order Dispatch and Live Tracking Backend



A Node.js backend for food order creation, payment confirmation, rider dispatch, and delivery tracking.



\## Technology Stack

\- Node.js and Express

\- PostgreSQL

\- Redis / Valkey

\- BullMQ

\- JWT authentication

\- Zod validation



\## Main Features

1\. Customer order creation with idempotency support.

2\. Payment webhook verification using HMAC-SHA256.

3\. Restaurant order status management.

4\. Nearby rider discovery using Redis geospatial search.

5\. Background dispatch using BullMQ.

6\. Rider offer creation, expiry, acceptance, and reassignment.

7\. Rider capacity checks.

8\. Rider location updates and customer tracking.

9\. Customer ownership checks.

10\. PostgreSQL schema initialization and migrations.



\## Dispatch Configuration

\- Rider search radius: 5 km.

\- Rider heartbeat freshness: 60 seconds.

\- Offer expiry: 120 seconds.

\- Capacity checks include active pending offers.

\- Database row locking protects order assignment.

\- Dispatch retries when no eligible rider is available.



\## Environment Variables

Configure these variables in your local `.env` file:

\- `DATABASE\_URL`

\- `REDIS\_URL`

\- `JWT\_SECRET`

\- `WEBHOOK\_SECRET`

\- `EVAL\_HOOKS`



Never commit `.env` or real credentials.



\## Installation



Install dependencies:



`npm install`



Start the server:



`npm start`



\## Health Endpoints

\- `GET /`

\- `GET /health`



\## Main API Endpoints

\- `POST /api/orders`

\- `GET /api/orders/:id/tracking`

\- `POST /api/riders/:id/location`

\- `GET /api/riders/:id/offers`

\- `POST /api/payments/webhook`

\- `POST /api/eval/actors` (evaluation use only)



Additional restaurant, rider, and order-status routes are implemented in `server.js`.



\## Test Scripts

\- `scripts/test-order.ps1`

\- `scripts/test-payment-webhook.js`



Payment webhook test:



`node --env-file=.env scripts/test-payment-webhook.js <orderId> <amount>`



\## Tracking Notes

Distance is calculated as straight-line distance. ETA is approximate and uses an assumed average speed of 25 km/h. It is not a road-navigation estimate.



\## Limitations

\- A 50,000-orders/day load test has not yet been completed.

\- Evaluation endpoints should not be enabled publicly unless required.

