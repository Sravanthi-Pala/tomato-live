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
| 12 | Database Migrations
