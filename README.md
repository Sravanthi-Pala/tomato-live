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
---

# System Architecture

Tomato Live follows a backend architecture using Node.js, Express, PostgreSQL, Redis/Valkey, and BullMQ. It separates API request handling, persistent data storage, real-time rider location management, and background order dispatch.

## Architecture Diagram

```mermaid
flowchart TD
    C[Customer]
    R[Restaurant]
    D[Rider]
    P[Payment Provider]

    API[Node.js and Express API]
    AUTH[JWT Authentication and Validation]

    DB[(PostgreSQL)]
    REDIS[(Redis / Valkey)]
    QUEUE[BullMQ Dispatch Queue]
    WORKER[Background Dispatch Worker]

    C -->|Create Order| API
    R -->|Update Order Status| API
    D -->|Location and Offer Actions| API
    P -->|Payment Webhook| API

    API --> AUTH
    AUTH --> DB
    AUTH --> REDIS

    API -->|Enqueue Dispatch Job| QUEUE
    QUEUE --> WORKER

    WORKER -->|Find Nearby Riders| REDIS
    WORKER -->|Check Orders and Capacity| DB
    WORKER -->|Create and Manage Offers| DB

    API -->|Tracking Request| DB
    API -->|Rider Location and Heartbeat| REDIS
    API -->|Tracking Response| C
```

## Main Components

| Component | Responsibility |
|---|---|
| Customer API | Order creation and delivery tracking |
| Restaurant API | Order acceptance and preparation status |
| Rider API | Location updates, offers, and delivery status |
| Express Server | API routing and request handling |
| JWT Authentication | Role-based access protection |
| PostgreSQL | Orders, users, riders, offers, and persistent records |
| Redis / Valkey | Rider geolocation and heartbeat information |
| BullMQ | Background dispatch job processing |
| Dispatch Worker | Nearby rider discovery and offer management |
| Payment Webhook | Payment event signature verification |

## Order Dispatch Workflow

```mermaid
flowchart TD
    A[Customer Creates Order]
    B[Order Saved in PostgreSQL]
    C[Payment Webhook Verified]
    D[Restaurant Marks Order READY]
    E[Dispatch Job Added to BullMQ]
    F[Worker Searches Nearby Riders]
    G{Eligible Rider Available?}
    H[Check Rider Capacity]
    I[Create Rider Offer]
    J{Offer Accepted?}
    K[Assign Rider to Order]
    L[Retry Dispatch]
    M[Update Delivery Status]
    N[Release Rider Capacity]

    A --> B --> C --> D --> E --> F --> G
    G -->|Yes| H --> I --> J
    G -->|No| L --> F
    J -->|Yes| K --> M --> N
    J -->|No or Expired| L
```

## Rider Tracking Workflow

1. Rider sends location updates to the API.
2. Rider coordinates are stored in Redis geospatial data.
3. Heartbeat information is used to check location freshness.
4. Customer requests tracking for their order.
5. API verifies customer ownership or admin access.
6. API retrieves the assigned rider's latest location.
7. The response includes rider coordinates, straight-line distance, and approximate ETA when the location is fresh.

## Important Configuration

- Rider discovery radius: 5 km.
- Rider heartbeat freshness: 60 seconds.
- Rider offer expiry: 120 seconds.
- Approximate ETA speed assumption: 25 km/h.
- PostgreSQL row locking is used to protect order assignment.
- Rider capacity checks account for active pending offers.

## Reliability and Safety

- Idempotency support for order creation.
- HMAC-SHA256 verification for payment webhooks.
- JWT authentication and role-based authorization.
- Database transactions and row locking for assignment safety.
- Rider capacity validation.
- Customer ownership validation for tracking.
- Background retry when no eligible rider is available.

## Deployment Architecture

- Source Code: GitHub
- Runtime: Node.js
- Hosting: Render
- Database: Render PostgreSQL
- Cache and Geospatial Storage: Render Valkey
- Background Processing: BullMQ

## Project Limitations

- ETA is an approximate straight-line estimate, not a road-navigation estimate.
- A 50,000-orders/day load test has not yet been completed.
- Evaluation endpoints are intended for controlled evaluation use.
