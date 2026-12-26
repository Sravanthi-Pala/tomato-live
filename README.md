# 🍅 Tomato Live – Order Dispatch and Live Tracking Backend

A backend system for food-order management, payment verification, intelligent rider dispatch, and delivery tracking.

Built using Node.js, Express, PostgreSQL, Redis/Valkey, and BullMQ, the system manages the complete order lifecycle and assigns available delivery riders while considering their location and capacity.

**Live API:** https://tomato-live-tuzx.onrender.com  
**GitHub Repository:** https://github.com/Sravanthi-Pala/tomato-live

---

## 1. Project Overview

Tomato Live is a backend solution designed to manage food delivery operations.

The system supports customer order creation, payment confirmation, restaurant order processing, automated rider discovery, delivery assignment, and customer tracking.

The dispatch mechanism uses Redis geospatial search and BullMQ background jobs to identify nearby eligible riders and manage delivery offers.

### Key Objectives

- Process customer orders reliably.
- Verify payment webhook signatures.
- Discover nearby available delivery riders.
- Prevent riders from exceeding their delivery capacity.
- Handle offer expiration and automatic reassignment.
- Provide customers with authorized delivery tracking.

---

## 2. Technology Stack

| Technology | Purpose |
|---|---|
| Node.js | Backend runtime |
| Express.js | REST API framework |
| PostgreSQL | Persistent database |
| Redis / Valkey | Rider location and heartbeat storage |
| BullMQ | Background dispatch job processing |
| JWT | Authentication and authorization |
| Zod | Request validation |
| Git and GitHub | Version control |
| Render | Application deployment |

---

## 3. System Architecture

The application follows a backend-oriented architecture with separate responsibilities for API handling, persistent storage, geospatial operations, and background dispatch.

### Architecture Diagram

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

    C -->|Create Order / Track Order| API
    R -->|Update Order Status| API
    D -->|Location / Offers / Delivery Status| API
    P -->|Payment Webhook| API

    API --> AUTH
    AUTH --> DB
    API --> REDIS

    API -->|Dispatch Job| QUEUE
    QUEUE --> WORKER

    WORKER -->|Nearby Rider Search| REDIS
    WORKER -->|Order and Capacity Checks| DB
    WORKER -->|Offer Management| DB

    API -->|Tracking Data| DB
    API -->|Rider Position| REDIS
    API -->|Tracking Response| C
```

### Main Components

| Component | Responsibility |
|---|---|
| Customer API | Order creation and tracking |
| Restaurant API | Order acceptance and preparation updates |
| Rider API | Location updates, offers, and delivery status |
| Express Server | API routing and request handling |
| JWT Authentication | Role-based access control |
| PostgreSQL | Orders, users, riders, and offers |
| Redis / Valkey | Rider geolocation and heartbeat information |
| BullMQ | Asynchronous dispatch jobs |
| Dispatch Worker | Rider discovery and offer management |
| Payment Webhook | Payment signature verification |

---

## 4. Main Features

| No. | Feature | Description |
|---|---|---|
| 1 | Order Creation | Customers can create orders with idempotency support. |
| 2 | Payment Verification | HMAC-SHA256 signature verification for payment webhooks. |
| 3 | Restaurant Management | Restaurants can update order processing status. |
| 4 | Rider Discovery | Finds nearby riders using Redis geospatial search. |
| 5 | Background Dispatch | Processes dispatch jobs using BullMQ. |
| 6 | Rider Offers | Creates, expires, and manages delivery offers. |
| 7 | Capacity Management | Prevents riders from exceeding their capacity. |
| 8 | Rider Assignment | Protects order assignment using database row locking. |
| 9 | Automatic Retry | Retries dispatch when no eligible rider is available. |
| 10 | Live Tracking | Provides rider coordinates and approximate delivery ETA. |
| 11 | Access Control | Restricts customer tracking to the order owner or an admin. |
| 12 | Database Migrations | Initializes the PostgreSQL schema and migrations. |

---

## 5. Order Dispatch Workflow

The dispatch worker searches for nearby riders and checks their availability and capacity before creating an offer.

### Dispatch Workflow Diagram

```mermaid
flowchart TD
    A[Customer Creates Order]
    B[Save Order in PostgreSQL]
    C[Payment Webhook Verified]
    D[Restaurant Marks Order READY]
    E[Add Dispatch Job to BullMQ]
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

### Dispatch Configuration

| Configuration | Value |
|---|---|
| Rider discovery radius | 5 km |
| Rider heartbeat freshness | 60 seconds |
| Rider offer expiry | 120 seconds |
| ETA speed assumption | 25 km/h |
| Dispatch processing | BullMQ background worker |
| Rider location storage | Redis geospatial data |

### Rider Capacity Management

The system checks both the rider's current active load and active pending offers before offering another order.

The capacity condition is:

```text
Current Rider Load + Active Pending Offers < Rider Capacity
```

Database row locking and transaction-based assignment help prevent multiple riders from being assigned to the same order.

When a delivery is completed or cancelled, the rider's active load is released.

---

## 6. Order Status Lifecycle

```mermaid
stateDiagram-v2
    [*] --> PENDING
    PENDING --> ACCEPTED
    ACCEPTED --> READY
    READY --> PICKED_UP
    PICKED_UP --> DELIVERED
    PENDING --> CANCELLED
    ACCEPTED --> CANCELLED
    READY --> CANCELLED
```

The restaurant manages order acceptance and preparation. The assigned rider updates pickup and delivery status.

---

## 7. Rider Tracking Workflow

Rider tracking uses Redis geospatial coordinates and heartbeat information.

1. Rider sends location updates to the API.
2. API stores rider coordinates in Redis.
3. Heartbeat information is used to determine location freshness.
4. Customer requests tracking for their order.
5. API verifies customer ownership or admin access.
6. API retrieves the assigned rider's latest location.
7. The response includes rider coordinates, distance, and approximate ETA when location data is fresh.

### Tracking Response Fields

| Field | Description |
|---|---|
| `order_id` | Requested order ID |
| `status` | Current order status |
| `rider_assigned` | Whether a rider is assigned |
| `rider_location` | Latest available rider coordinates |
| `location_fresh` | Whether the rider location is recent |
| `distance_km` | Approximate straight-line distance |
| `eta_minutes` | Approximate delivery time |

**Note:** Distance is calculated using straight-line geographical distance. ETA uses an assumed average speed of 25 km/h. It is not a road-navigation estimate.

---

## 8. Main API Endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/` | API welcome and health response |
| GET | `/health` | Health check |
| POST | `/api/orders` | Create a customer order |
| GET | `/api/orders/:id/tracking` | Retrieve order tracking |
| POST | `/api/riders/:id/location` | Update rider location |
| GET | `/api/riders/:id/offers` | Retrieve rider offers |
| POST | `/api/payments/webhook` | Process payment webhook |
| POST | `/api/eval/actors` | Create evaluation actors when evaluation hooks are enabled |

Additional restaurant, rider, and order-status endpoints are implemented in `server.js`.

---

## 9. Database and Storage

### PostgreSQL

PostgreSQL stores persistent application data, including:

- User and role information.
- Customer orders.
- Rider information and capacity.
- Delivery offers.
- Order and assignment status.

### Redis / Valkey

Redis is used for:

- Rider geospatial coordinates.
- Rider heartbeat timestamps.
- Nearby rider discovery.
- Fast access to current rider location information.

### BullMQ

BullMQ manages asynchronous dispatch jobs and background processing.

---

## 10. Installation and Setup

### Requirements

- Node.js
- npm
- PostgreSQL
- Redis or Valkey

### Step 1: Clone the Repository

```bash
git clone https://github.com/Sravanthi-Pala/tomato-live.git
cd tomato-live
```

### Step 2: Install Dependencies

```bash
npm install
```

### Step 3: Configure Environment Variables

Create a local `.env` file using `.env.example`.

Required variables:

```env
DATABASE_URL=
REDIS_URL=
JWT_SECRET=
WEBHOOK_SECRET=
EVAL_HOOKS=false
```

Use your own PostgreSQL and Redis connection URLs and strong secrets. Never commit real credentials.

### Step 4: Start the Application

```bash
npm start
```

The application initializes the PostgreSQL schema and starts the Express server.

---

## 11. Testing

The repository includes the following test scripts:

| Script | Purpose |
|---|---|
| `scripts/test-order.ps1` | Creates evaluation actors and a sample order |
| `scripts/test-payment-webhook.js` | Sends a signed payment webhook request |

### Payment Webhook Test

```bash
node --env-file=.env scripts/test-payment-webhook.js <orderId> <amount>
```

The script uses the configured `WEBHOOK_SECRET` to generate the HMAC-SHA256 signature.

### Tested Functionality

| Test | Result |
|---|---|
| API health check | Passed |
| PostgreSQL connection and schema initialization | Passed |
| Redis connection | Passed |
| Order creation | Passed |
| Payment webhook | Passed |
| Order status transitions | Passed |
| Rider location update | Passed |
| Nearby rider discovery | Passed |
| Offer creation and retrieval | Passed |
| Offer acceptance | Passed |
| Rider capacity validation | Passed |
| Delivery completion and load release | Passed |
| Tracking endpoint | Passed |
| Customer ownership authorization | Passed |
| Render deployment | Passed |

Testing was performed locally and the deployed health endpoint was verified. A complete production-scale load test has not been performed.

---

## 12. Deployment

The application is deployed using Render.

| Component | Deployment |
|---|---|
| Source Code | GitHub |
| Backend Runtime | Node.js |
| Hosting | Render Web Service |
| Database | Render PostgreSQL |
| Geospatial Storage | Render Valkey |
| Background Jobs | BullMQ |

**Live API:** https://tomato-live-tuzx.onrender.com

The root endpoint returns a JSON health response confirming that the API is running.

---

## 13. Security and Reliability

- JWT-based authentication.
- Role-based authorization.
- HMAC-SHA256 payment webhook verification.
- Idempotency support for order creation.
- Zod request validation.
- PostgreSQL transactions and row locking.
- Rider capacity validation.
- Customer ownership verification for tracking.
- Background retry when no eligible rider is available.
- Environment-based configuration for credentials.

---

## 14. Feature Status and Limitations

| Area | Status |
|---|---|
| Core order management | Implemented and tested |
| Payment verification | Implemented and tested |
| Rider dispatch | Implemented and tested |
| Rider capacity handling | Implemented and tested |
| Order tracking | Implemented and tested |
| Cloud deployment | Deployed and health-checked |
| 50,000 orders/day load testing | Not yet performed |
| Road-based ETA calculation | Not implemented |
| Frontend application | Not included; backend-focused project |

### Known Limitations

1. The system has not yet undergone a 50,000-orders/day load test.
2. ETA is an approximate straight-line estimate, not a road-navigation estimate.
3. Tracking uses API requests to retrieve current location rather than a continuous streaming connection.
4. Production scaling and monitoring require further performance testing.

---

## 15. AI Usage Disclosure

AI tools were used as development assistance for understanding concepts, exploring implementation approaches, debugging, reviewing code, preparing test commands, and improving project documentation.

The implementation was reviewed and tested during development. The developer is prepared to explain the architecture, API workflows, database operations, Redis geospatial operations, BullMQ dispatch, rider capacity checks, and tracking logic.

---

## 16. Repository Structure

```text
tomato-live/
│
├── server.js
├── dispatch.js
├── db.js
├── package.json
├── package-lock.json
├── .env.example
├── .gitignore
│
├── scripts/
│   ├── test-order.ps1
│   └── test-payment-webhook.js
│
├── README.md
└── ARCHITECTURE.md
```

---

## 17. Future Improvements

- Perform load testing for the target of 50,000 orders per day.
- Add road-distance-based ETA calculations.
- Introduce continuous tracking updates using WebSockets or Server-Sent Events.
- Add more detailed monitoring and dispatch metrics.
- Improve automated integration and concurrency testing.

---

## Author

**Project:** Tomato Live – Order Dispatch and Live Tracking Backend  
**Repository:** https://github.com/Sravanthi-Pala/tomato-live  
**Deployment:** https://tomato-live-tuzx.onrender.com

