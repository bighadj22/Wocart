// Dictionary layer: bundles the locale JSON files locally.
// Bundled synchronously on purpose: no loading states for text, ever.
// Add a namespace import here as pages start consuming it.

import arOrders from "../../locales/ar/orders.json";
import arAuth from "../../locales/ar/auth.json";
import arCommon from "../../locales/ar/common.json";
import arNavigation from "../../locales/ar/navigation.json";
import arDashboard from "../../locales/ar/dashboard.json";
import arCustomers from "../../locales/ar/customers.json";
import arCustomerGroups from "../../locales/ar/customer-groups.json";
import arCustomerTags from "../../locales/ar/customer-tags.json";
import arReviews from "../../locales/ar/reviews.json";
import arProducts from "../../locales/ar/products.json";
import arProductGroups from "../../locales/ar/product-groups.json";
import arOffers from "../../locales/ar/offers.json";
import arCoupons from "../../locales/ar/coupons.json";
import arLandingPages from "../../locales/ar/landing-pages.json";
import arDelivery from "../../locales/ar/delivery.json";
import arDeliveryCompanies from "../../locales/ar/delivery_companies.json";
import arDeliveryResults from "../../locales/ar/delivery_results.json";
import arSettings from "../../locales/ar/settings.json";
import arTeam from "../../locales/ar/team.json";
import arMcp from "../../locales/ar/mcp.json";
import arProfile from "../../locales/ar/profile.json";
import arStorePages from "../../locales/ar/store-pages.json";
import arMenus from "../../locales/ar/menus.json";
import arCollections from "../../locales/ar/collections.json";
import arCheckoutForm from "../../locales/ar/checkout-form.json";
import arWhatsapp from "../../locales/ar/whatsapp.json";
import arTranslations from "../../locales/ar/translations.json";
import arEvents from "../../locales/ar/events.json";
import arApps from "../../locales/ar/apps.json";
import arConfirmation from "../../locales/ar/confirmation.json";
import arFinance from "../../locales/ar/finance.json";
import arAds from "../../locales/ar/ads.json";
import arMedia from "../../locales/ar/media.json";
import arActivity from "../../locales/ar/activity.json";
import arExport from "../../locales/ar/export.json";

import enOrders from "../../locales/en/orders.json";
import enAuth from "../../locales/en/auth.json";
import enCommon from "../../locales/en/common.json";
import enNavigation from "../../locales/en/navigation.json";
import enDashboard from "../../locales/en/dashboard.json";
import enCustomers from "../../locales/en/customers.json";
import enCustomerGroups from "../../locales/en/customer-groups.json";
import enCustomerTags from "../../locales/en/customer-tags.json";
import enReviews from "../../locales/en/reviews.json";
import enProducts from "../../locales/en/products.json";
import enProductGroups from "../../locales/en/product-groups.json";
import enOffers from "../../locales/en/offers.json";
import enCoupons from "../../locales/en/coupons.json";
import enLandingPages from "../../locales/en/landing-pages.json";
import enDelivery from "../../locales/en/delivery.json";
import enDeliveryCompanies from "../../locales/en/delivery_companies.json";
import enDeliveryResults from "../../locales/en/delivery_results.json";
import enSettings from "../../locales/en/settings.json";
import enTeam from "../../locales/en/team.json";
import enMcp from "../../locales/en/mcp.json";
import enProfile from "../../locales/en/profile.json";
import enStorePages from "../../locales/en/store-pages.json";
import enMenus from "../../locales/en/menus.json";
import enCollections from "../../locales/en/collections.json";
import enCheckoutForm from "../../locales/en/checkout-form.json";
import enWhatsapp from "../../locales/en/whatsapp.json";
import enTranslations from "../../locales/en/translations.json";
import enEvents from "../../locales/en/events.json";
import enApps from "../../locales/en/apps.json";
import enConfirmation from "../../locales/en/confirmation.json";
import enFinance from "../../locales/en/finance.json";
import enAds from "../../locales/en/ads.json";
import enMedia from "../../locales/en/media.json";
import enActivity from "../../locales/en/activity.json";
import enExport from "../../locales/en/export.json";

import frOrders from "../../locales/fr/orders.json";
import frAuth from "../../locales/fr/auth.json";
import frCommon from "../../locales/fr/common.json";
import frNavigation from "../../locales/fr/navigation.json";
import frDashboard from "../../locales/fr/dashboard.json";
import frCustomers from "../../locales/fr/customers.json";
import frCustomerGroups from "../../locales/fr/customer-groups.json";
import frCustomerTags from "../../locales/fr/customer-tags.json";
import frReviews from "../../locales/fr/reviews.json";
import frProducts from "../../locales/fr/products.json";
import frProductGroups from "../../locales/fr/product-groups.json";
import frOffers from "../../locales/fr/offers.json";
import frCoupons from "../../locales/fr/coupons.json";
import frLandingPages from "../../locales/fr/landing-pages.json";
import frDelivery from "../../locales/fr/delivery.json";
import frDeliveryCompanies from "../../locales/fr/delivery_companies.json";
import frDeliveryResults from "../../locales/fr/delivery_results.json";
import frSettings from "../../locales/fr/settings.json";
import frTeam from "../../locales/fr/team.json";
import frMcp from "../../locales/fr/mcp.json";
import frProfile from "../../locales/fr/profile.json";
import frStorePages from "../../locales/fr/store-pages.json";
import frMenus from "../../locales/fr/menus.json";
import frCollections from "../../locales/fr/collections.json";
import frCheckoutForm from "../../locales/fr/checkout-form.json";
import frWhatsapp from "../../locales/fr/whatsapp.json";
import frTranslations from "../../locales/fr/translations.json";
import frEvents from "../../locales/fr/events.json";
import frApps from "../../locales/fr/apps.json";
import frConfirmation from "../../locales/fr/confirmation.json";
import frFinance from "../../locales/fr/finance.json";
import frAds from "../../locales/fr/ads.json";
import frMedia from "../../locales/fr/media.json";
import frActivity from "../../locales/fr/activity.json";
import frExport from "../../locales/fr/export.json";

import type { Locale } from "./config";

export const NAMESPACES = ["orders", "auth", "common", "navigation", "dashboard", "customers", "customer-groups", "customer-tags", "reviews", "products", "product-groups", "offers", "coupons", "landing-pages", "delivery", "delivery_companies", "delivery_results", "settings", "team", "mcp", "profile", "store-pages", "menus", "collections", "checkout-form", "whatsapp", "translations", "events", "apps", "confirmation", "finance", "ads", "media", "activity", "export"] as const;
export type Namespace = (typeof NAMESPACES)[number];
export type Dict = Record<string, unknown>;

const DICTS: Record<Locale, Partial<Record<Namespace, Dict>>> = {
  ar: { orders: arOrders, auth: arAuth, common: arCommon, navigation: arNavigation, dashboard: arDashboard, customers: arCustomers, "customer-groups": arCustomerGroups, "customer-tags": arCustomerTags, reviews: arReviews, products: arProducts, "product-groups": arProductGroups, offers: arOffers, coupons: arCoupons, "landing-pages": arLandingPages, delivery: arDelivery, delivery_companies: arDeliveryCompanies, delivery_results: arDeliveryResults, settings: arSettings, team: arTeam, mcp: arMcp, profile: arProfile, "store-pages": arStorePages, menus: arMenus, collections: arCollections, "checkout-form": arCheckoutForm, whatsapp: arWhatsapp, translations: arTranslations, events: arEvents, apps: arApps, confirmation: arConfirmation, finance: arFinance, ads: arAds, media: arMedia, activity: arActivity, export: arExport },
  en: { orders: enOrders, auth: enAuth, common: enCommon, navigation: enNavigation, dashboard: enDashboard, customers: enCustomers, "customer-groups": enCustomerGroups, "customer-tags": enCustomerTags, reviews: enReviews, products: enProducts, "product-groups": enProductGroups, offers: enOffers, coupons: enCoupons, "landing-pages": enLandingPages, delivery: enDelivery, delivery_companies: enDeliveryCompanies, delivery_results: enDeliveryResults, settings: enSettings, team: enTeam, mcp: enMcp, profile: enProfile, "store-pages": enStorePages, menus: enMenus, collections: enCollections, "checkout-form": enCheckoutForm, whatsapp: enWhatsapp, translations: enTranslations, events: enEvents, apps: enApps, confirmation: enConfirmation, finance: enFinance, ads: enAds, media: enMedia, activity: enActivity, export: enExport },
  fr: { orders: frOrders, auth: frAuth, common: frCommon, navigation: frNavigation, dashboard: frDashboard, customers: frCustomers, "customer-groups": frCustomerGroups, "customer-tags": frCustomerTags, reviews: frReviews, products: frProducts, "product-groups": frProductGroups, offers: frOffers, coupons: frCoupons, "landing-pages": frLandingPages, delivery: frDelivery, delivery_companies: frDeliveryCompanies, delivery_results: frDeliveryResults, settings: frSettings, team: frTeam, mcp: frMcp, profile: frProfile, "store-pages": frStorePages, menus: frMenus, collections: frCollections, "checkout-form": frCheckoutForm, whatsapp: frWhatsapp, translations: frTranslations, events: frEvents, apps: frApps, confirmation: frConfirmation, finance: frFinance, ads: frAds, media: frMedia, activity: frActivity, export: frExport },
};

export function getDict(locale: Locale, ns: Namespace): Dict {
  return DICTS[locale][ns] ?? DICTS[DEFAULT_LOCALE][ns] ?? {};
}

import { DEFAULT_LOCALE } from "./config";
