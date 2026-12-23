import type { MediaImage } from "../../../../cod-shared/media/model";
import type { TrackingStanding } from "../../../../cod-shared/queries/tracking-config";

/**
 * The part of a page's tracking that a list row or a badge needs — everything
 * except the credential. Widened by `LandingPageTracking` for the edit dialog.
 */
export interface LandingPageTrackingSummary {
  pixelId: string;
  conversionEvent: "Lead" | "Purchase" | "Purchase_Confirmed" | "Purchase_Delivered";
  enabled: boolean;
  testMode: boolean;
}

export interface LandingPageImage {
  id: string;
  landingPageId: string;
  key: string;
  url: string;
  altText: string | null;
  source: "upload" | "ai";
  position: number;
  width: number | null;
  height: number | null;
  createdAt: string;
}

export type LandingPageStatus = "draft" | "published" | "archived";

export interface LandingPageProductRef {
  id: string;
  name: string;
  handle: string;
  price: number;
  /** Its first picture. */
  image: MediaImage | null;
}

export interface LandingPage {
  id: string;
  slug: string;
  name: string;
  productId: string;
  status: LandingPageStatus;
  imageGap: number;
  metaTitle: string | null;
  metaDescription: string | null;
  /** Server-resolved shareable URL (store domain or deployment fallback). */
  publicUrl: string;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  images: LandingPageImage[];
  product: LandingPageProductRef | null;
}

export interface LandingPageListItem {
  id: string;
  slug: string;
  name: string;
  status: "draft" | "published" | "archived";
  productId: string;
  productName: string | null;
  productHandle: string | null;
  productImage: MediaImage | null;
  imageCount: number;
  publicUrl: string;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** This page's own pixel, or null when it inherits the store's. Never the token. */
  tracking: LandingPageTrackingSummary | null;
  trackingStanding: TrackingStanding;
}

export interface CreateLandingPageInput {
  name: string;
  slug?: string;
  productId: string;
}

export interface UpdateLandingPageInput {
  name?: string;
  slug?: string;
  imageGap?: number;
  metaTitle?: string | null;
  metaDescription?: string | null;
}

/**
 * A landing page's own Meta Pixel + Conversions API configuration, which
 * REPLACES the store's for that page. Absent (null) for a page that inherits
 * the store pixel — the default for every page.
 */
export interface LandingPageTracking extends LandingPageTrackingSummary {
  id: string;
  landingPageId: string;
  adAccountName: string | null;
  /** Last four characters only — the token itself never leaves the server. */
  accessTokenMasked: string;
  testEventCode: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SaveLandingPageTrackingInput {
  pixelId: string;
  /** Required when creating; empty on an update keeps the stored token. */
  accessToken?: string;
  adAccountName?: string | null;
  testEventCode?: string | null;
  conversionEvent: "Purchase" | "Purchase_Confirmed" | "Purchase_Delivered" | "Lead";
  testMode?: boolean;
  enabled?: boolean;
}

/**
 * The most recent Conversions API attempt for an order this page produced.
 * Proof that a campaign is reporting — including Meta's own message when it
 * is not.
 */
export interface LandingPageTrackingActivity {
  eventName: string;
  stage: string;
  status: string;
  pixelId: string | null;
  error: string | null;
  sentAt: string;
}

/** What the tracking panel reads: the configuration and the proof. */
export interface LandingPageTrackingState {
  config: LandingPageTracking | null;
  lastEvent: LandingPageTrackingActivity | null;
  standing: TrackingStanding;
  /** Whether the Meta App lets landing pages have their own pixel. */
  ownPixelAllowed: boolean;
}
