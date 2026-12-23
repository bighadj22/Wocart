/**
 * The storefront's side of abandoned checkouts, over mocked queries. The
 * dashboard's side is `recovery.e2e.test.ts`, on real D1.
 */

import { describe, it, expect, beforeEach, vi } from "vitest";
import { signIn } from "@/test-utils/sign-in";
import { OpenAPIHono } from "@hono/zod-openapi";
import type { AppContext } from "@/types";
import { errorHandler } from "@/middleware/error";
import { openApiValidationHook } from "@/openapi/validation-hook";
import storeAbandonedRouter from "./store-routes";
import {
  upsertAbandonedOrder,
  markAbandonedOrderConverted,
} from "../../../../cod-shared/queries/abandoned-orders";

vi.mock("@/db", () => ({ getDb: vi.fn(() => mockDb) }));
vi.mock("../../../../cod-shared/queries/abandoned-orders");

let mockDb: any;

describe("the storefront's abandoned checkouts", () => {
  let app: OpenAPIHono<AppContext>;

  beforeEach(() => {
    app = new OpenAPIHono<AppContext>({ defaultHook: openApiValidationHook });
    app.use("*", async (c, next) => {
      c.env = { DB: mockDb } as any;
      signIn(c, {
        id: "admin_user_001",
        email: "admin@example.com",
        name: "Admin User",
        role: "admin",
        status: "active",
        apiKey: "cod_admin_key",
        scopes: ["*"],
      } as any);
      await next();
    });
    app.onError(errorHandler);
    app.route("/store", storeAbandonedRouter);
    mockDb = {};
    vi.clearAllMocks();
  });

  // ─── Storefront ─────────────────────────────────────────────────────────────

  describe("POST /store/abandoned", () => {
    it("upserts a record and returns its id with 200", async () => {
      vi.mocked(upsertAbandonedOrder).mockResolvedValue("ab_new" as any);

      const res = await app.request("/store/abandoned", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: "9b2f8a3c-1d4e-5f67-a89b-cd012345ef67",
          customerName: "Ahmed Benali",
          phone: "0551234567",
          productName: "Galaxy A54",
          price: 9000,
        }),
      });

      expect(res.status).toBe(200);
      const body: any = await res.json();
      expect(body.id).toBe("ab_new");
      expect(upsertAbandonedOrder).toHaveBeenCalledWith(
        mockDb,
        expect.objectContaining({ sessionId: "9b2f8a3c-1d4e-5f67-a89b-cd012345ef67" })
      );
    });

    it("rejects a malformed phone number with 400", async () => {
      const res = await app.request("/store/abandoned", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: "9b2f8a3c-1d4e-5f67-a89b-cd012345ef67",
          customerName: "Ahmed Benali",
          phone: "call me maybe",
        }),
      });

      expect(res.status).toBe(400);
    });
  });

  describe("PATCH /store/abandoned/{sessionId}/convert", () => {
    it("records conversion fire-and-forget", async () => {
      vi.mocked(markAbandonedOrderConverted).mockResolvedValue(undefined as any);

      const res = await app.request("/store/abandoned/sess-1a2b-3c4d/convert", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: "ord_9", orderNumber: "ORD-20260821-0007" }),
      });

      expect(res.status).toBe(200);
      const body: any = await res.json();
      expect(body.success).toBe(true);
    });

    it("stays 200 even when the underlying update fails", async () => {
      vi.mocked(markAbandonedOrderConverted).mockRejectedValue(new Error("db down"));

      const res = await app.request("/store/abandoned/sess_x/convert", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: "ord_9", orderNumber: "ORD-X" }),
      });

      expect(res.status).toBe(200);
    });
  });
});
