# Activity Logs API

The Activity Logs endpoint provides an immutable, centralized audit trail for the Wocart system. It records administrative operations, order lifecycle transitions, customer updates, inventory modifications, driver management actions, and AI/MCP agent interactions.

All activity log endpoints are strictly **Admin-Only** (`role === "admin"`).

---

## Directory Structure

```
src/endpoints/activity-logs/
├── activity.e2e.test.ts  # Reading the log through its routes, on a real D1
├── recorded.e2e.test.ts  # What each change made through the API leaves in the log
├── handlers.test.ts      # Unit tests of the logging helpers
├── handlers.ts           # HTTP request controllers for querying the audit trail
├── routes.ts             # @hono/zod-openapi route definitions with adminOnly middleware
├── validation.ts         # The filters, and the cursor `next` and `before` share
└── README.md             # Endpoint reference documentation (this file)
```

> **Note on OpenAPI:** Routes in this module are defined using `@hono/zod-openapi` in `routes.ts`, serving as the single source of truth for request validation and OpenAPI 3.1 specification generation.

---

## Core Concepts & Architecture

### 1. Data Model (`activity_logs`)
Each audit entry is permanently recorded with the following schema:
* `id` (*string*): Unique UUID generated on creation.
* `actorId` (*string*): UUID of the team member or service account performing the action.
* `actorName` (*string*): Denormalized display name (preserved even if the user is later deleted; falls back to `"Unknown"`).
* `actorRole` (*string*): `"admin"` or `"staff"`.
* `action` (*string*): Standardized dot-notation action identifier (e.g., `order.status_changed`, `stock.adjusted`, `mcp.tool_called`).
* `entityType` (*string*): Entity domain category (one of `ACTIVITY_ENTITIES`: `order`, `customer`, `product`, `stock`, `app`…).
* `entityId` (*string*): Primary key/ID of the target entity.
* `entityLabel` (*string*, optional): Human-readable snapshot at the time of the action (e.g., order number `ORD-2026-0042`, driver name, product title).
* `metadata` (*string*, optional): JSON-encoded contextual payload (e.g., `{ "from": "pending", "to": "confirmed" }`, `{ "role": "admin" }`, `{ "wilayaId": 16 }`).
* `createdAt` (*string / ISO 8601*): Timestamp when the action took place.

### 2. Fire-and-Forget Logging (`src/lib/activity.ts`)
Audit entries are created asynchronously via the `logActivity` helper:
```typescript
import { logActivity, ACTIONS } from "@/lib/activity";

await logActivity(
  db,
  actor, // Pick<AuthUser, "id" | "name" | "role">
  ACTIONS.ORDER_STATUS_CHANGED,
  { type: "order", id: orderId, label: orderNumber },
  { from: oldStatus, to: newStatus }
);
```
**Resilience Guarantee**: `logActivity` silently catches and logs any internal database write failures, ensuring that an audit logging issue never fails or rolls back the primary business transaction.

### 3. Actions, entities and areas

They are written once, in `cod-shared/activity/actions.ts`: `ACTIONS` (what was done), `ACTIVITY_ENTITIES` (what it was done to, and the area of the store that belongs to) and `ACTIVITY_AREAS` (`orders`, `customers`, `products`, `delivery`, `money`, `store`, `team`, `apps`). A new action needs its text in the dashboard's three languages (`locales/*/activity.json`); a test refuses one without.

`changedFields(before, sent)` gives the fields a save really changed, for actions whose metadata is `{ fields }`. Metadata never holds a key, a secret or what was typed into an App's settings.

---

## REST Endpoints

All activity log endpoints require **Admin role** (`role === "admin"`). Requests by non-admin users return `403 Forbidden` (`PERMISSION_DENIED`).

### 1. List Activity Logs
Get a paginated list of system-wide activity logs, ordered by `createdAt` descending.

* **Route:** `GET /api/activity-logs`
* **Access Control:** Admin Only
* **Query Parameters:**
  | Parameter | Type | Required | Default | Description |
  | :--- | :--- | :--- | :--- | :--- |
  | `actorId` | `string` | No | — | Filter by the user ID who performed the action |
  | `area` | `string` | No | — | Filter by the part of the store, one of `ACTIVITY_AREAS` |
  | `entityType` | `string` | No | — | Filter by what was touched (`order`, `customer`, `driver`, `product`, `stock`, `user`…) |
  | `search` | `string` | No | — | Part of the name of what was touched: an order number, a customer, a product |
  | `from` / `to` | ISO 8601 | No | — | From this moment on / up to this moment, not included |
  | `before` | `string` | No | — | Continues after this row: the `next` of the answer before |
  | `limit` | `integer` | No | `50` | Maximum number of logs to return (max `100`) |
  | `offset` | `integer` | No | `0` | Number of logs to skip. Prefer `before`: rows written meanwhile do not shift it |

* **Response (`200 OK`):**
```json
{
  "success": true,
  "count": 1,
  "next": null,
  "data": [
    {
      "id": "e4f87a20-3b12-4c5d-9e6f-7a8b9c0d1e2f",
      "actorId": "usr_staff_01",
      "actorName": "Amira Khalil",
      "actorRole": "staff",
      "action": "order.status_changed",
      "entityType": "order",
      "entityId": "ord_8b1e42a0-1234-4567-89ab-cdef01234567",
      "entityLabel": "ORD-2026-0042",
      "entityExists": true,
      "metadata": "{\"from\":\"pending\",\"to\":\"confirmed\"}",
      "createdAt": "2026-01-20T14:30:00.000Z"
    }
  ]
}
```

`next` is where the older rows start, or `null` after the last one. `entityLabel` is the name kept when it happened, or what the thing is called today when none was kept. `entityExists` is false once it was deleted, and for things that have no row of their own (a file, an App, an AI tool).

---

### 2. Get User Activity Logs
The same log, for one team member.

* **Route:** `GET /api/activity-logs/users/:userId`
* **Access Control:** Admin Only
* **Path Parameters:**
  * `userId`: UUID of the team member
* **Query Parameters:**
  | Parameter | Type | Required | Default | Description |
  | :--- | :--- | :--- | :--- | :--- |
  | `before` | `string` | No | — | Continues after this row: the `next` of the answer before |
  | `limit` | `integer` | No | `30` | Maximum number of logs to return (max `100`) |
  | `offset` | `integer` | No | `0` | Number of logs to skip |

* **Response (`200 OK`):**
```json
{
  "success": true,
  "count": 1,
  "next": null,
  "data": [
    {
      "id": "e4f87a20-3b12-4c5d-9e6f-7a8b9c0d1e2f",
      "actorId": "usr_staff_01",
      "actorName": "Amira Khalil",
      "actorRole": "staff",
      "action": "order.driver_assigned",
      "entityType": "order",
      "entityId": "ord_8b1e42a0-1234-4567-89ab-cdef01234567",
      "entityLabel": "ORD-2026-0042",
      "entityExists": true,
      "metadata": "{\"driverId\":\"c1f76d49-411a-4d76-8051-92b19e2bf471\",\"driver\":\"Mohamed Amiri\"}",
      "createdAt": "2026-01-20T14:30:00.000Z"
    }
  ]
}
```

---

## Error Handling & Error Codes

The Activity Logs endpoint adheres to the platform's standardized JSON error envelope:

```json
{
  "error": "Admin access required",
  "code": "PERMISSION_DENIED",
  "category": "AUTHENTICATION",
  "context": {
    "requiredScope": "admin"
  }
}
```

### Handled Error Codes

| HTTP Status | Error Code | Category | Cause / Context |
| :--- | :--- | :--- | :--- |
| `400 Bad Request` | `VALIDATION_FAILED` | `VALIDATION` | Invalid query parameter (e.g. negative offset, invalid limit number). |
| `401 Unauthorized` | `UNAUTHENTICATED` | `AUTHENTICATION` | Missing or invalid authentication token. |
| `403 Forbidden` | `PERMISSION_DENIED` | `AUTHENTICATION` | Authenticated user is not an administrator (`role !== "admin"`). Context carries `requiredScope: "admin"`. |

