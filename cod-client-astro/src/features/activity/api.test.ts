import { beforeEach, expect, it, vi } from "vitest";

const seam = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/api", () => ({ apiFetch: seam.apiFetch }));

import { listActivity } from "./api";

beforeEach(() => {
  seam.apiFetch.mockReset();
  seam.apiFetch.mockResolvedValue({ success: true, data: [{ id: "l1" }], count: 1, next: "2026-12-22T08:00:00.000Z~l1" });
});

it("asks only for what narrows the log, and answers its rows and where the older ones start", async () => {
  await expect(listActivity({ actorId: "", area: undefined, search: "" }, null)).resolves.toEqual({ rows: [{ id: "l1" }], next: "2026-12-22T08:00:00.000Z~l1" });
  expect(seam.apiFetch).toHaveBeenCalledWith("/api/activity-logs?limit=50");
});

it("sends each filter, and where the page before ended", async () => {
  await listActivity({ actorId: "u1", area: "orders", search: "ORD 1", from: "2026-12-21T23:00:00.000Z" }, "2026-12-22T08:00:00.000Z~l1");
  const asked = new URL(seam.apiFetch.mock.calls[0]![0], "http://x").searchParams;
  expect(Object.fromEntries(asked)).toEqual({ limit: "50", actorId: "u1", area: "orders", search: "ORD 1", from: "2026-12-21T23:00:00.000Z", before: "2026-12-22T08:00:00.000Z~l1" });
});
