import type { DeliveryRecord } from "../../../../cod-shared/orders/delivery-record";
import type { OrderStage, OrderStatus } from "@/features/orders/types";

export interface Customer {
  id: string;
  name: string;
  phone: string;
  phone2: string | null;
  email: string | null;
  wilayaId: number | null;
  communeId: string | null;
  wilaya: string;
  commune: string | null;
  address: string | null;
  totalOrders: number;
  totalSpent: number;
  createdAt: string;
  lastOrderAt: string | null;
  recentOrders?: Array<Record<string, unknown>>;
  /** How their orders went; in the customer list and on a single customer's read. */
  deliveryRecord?: DeliveryRecord;
}

export interface CustomerOrderSummary {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  /** Where the order stands overall — delivered, returned… */
  stage: OrderStage;
  /** Calls without an answer: an order on no answer is at Call 1, Call 2, Call 3… */
  unansweredCalls: number;
  price: number;
  createdAt: string;
  wilayaId: number | null;
  communeId: string | null;
  wilaya: string | null;
  commune: string | null;
}

export interface CustomerGroup {
  id: string;
  name: string;
  description: string | null;
  color: string;
  memberCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerTag {
  id: string;
  name: string;
  color: string;
  assignmentCount: number;
  createdAt: string;
  updatedAt: string;
}

export type CustomerGroupMembership = CustomerGroup & { assignedAt: string };
export type CustomerTagMembership = CustomerTag & { assignedAt: string };

export interface CustomerFormValues {
  name: string;
  phone: string;
  phone2: string;
  email: string;
  wilayaId: string;
  communeId: string;
  address: string;
}
