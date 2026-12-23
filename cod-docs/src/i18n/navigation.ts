import type { NavigationItem } from "zudoku";

export const localeCodes = ["en", "fr", "ar"] as const;
export type LocaleCode = (typeof localeCodes)[number];
export function localeOf(pathname: string): LocaleCode {
  if (pathname === "/fr" || pathname.startsWith("/fr/")) return "fr";
  if (pathname === "/ar" || pathname.startsWith("/ar/")) return "ar";
  return "en";
}

export function stripLocale(pathname: string): string {
  return pathname.replace(/^\/(fr|ar)(?=\/|$)/, "") || "/";
}

type Label = { en: string; fr: string; ar: string };
type Page = Label & { slug: string };
type Group = { label: Label; pages: Page[] };

const corePages: Page[] = [
  { slug: "/introduction", en: "Introduction", fr: "Introduction", ar: "مقدمة" },
  { slug: "/getting-started", en: "Getting started", fr: "Démarrage", ar: "البدء" },
  { slug: "/authentication", en: "Authentication", fr: "Authentification", ar: "المصادقة" },
  { slug: "/errors", en: "Errors", fr: "Erreurs", ar: "الأخطاء" },
  { slug: "/webhooks", en: "Webhooks", fr: "Webhooks", ar: "Webhooks" },
  { slug: "/carrier-webhooks", en: "Carrier webhooks", fr: "Webhooks des transporteurs", ar: "Webhooks شركات التوصيل" },
  { slug: "/mcp", en: "MCP server", fr: "Serveur MCP", ar: "خادم MCP" },
];

const coreGroup: Group = {
  label: { en: "Documentation", fr: "Documentation", ar: "التوثيق" },
  pages: corePages,
};

const englishOnlyGroups: Group[] = [
  {
    label: { en: "Platform", fr: "Plateforme (en anglais)", ar: "المنصة (بالإنجليزية)" },
    pages: [{ slug: "/architecture", en: "Architecture", fr: "Architecture", ar: "البنية" }],
  },
  {
    label: { en: "Self-hosting", fr: "Auto-hébergement (en anglais)", ar: "الاستضافة الذاتية (بالإنجليزية)" },
    pages: [
      { slug: "/self-hosting/local", en: "Local setup", fr: "Installation locale", ar: "التشغيل المحلي" },
      { slug: "/self-hosting/configuration", en: "Configuration", fr: "Configuration", ar: "الإعداد" },
      { slug: "/self-hosting/deploy", en: "Deploy", fr: "Déploiement", ar: "النشر" },
      { slug: "/self-hosting/media", en: "Media", fr: "Médias", ar: "الوسائط" },
      { slug: "/self-hosting/upgrading", en: "Upgrading", fr: "Mise à niveau", ar: "الترقية" },
      { slug: "/self-hosting/limitations", en: "Limitations", fr: "Limites", ar: "القيود" },
    ],
  },
  {
    label: { en: "Features", fr: "Fonctionnalités (en anglais)", ar: "الميزات (بالإنجليزية)" },
    pages: [
      { slug: "/features/cart", en: "Shopping cart", fr: "Panier", ar: "سلة التسوق" },
      { slug: "/features/order-form", en: "Order form", fr: "Formulaire de commande", ar: "نموذج الطلب" },
      { slug: "/features/online-payments", en: "Online payments", fr: "Paiement en ligne", ar: "الدفع عبر الإنترنت" },
      {
        slug: "/features/phone-verification",
        en: "Phone verification",
        fr: "Vérification du téléphone",
        ar: "التحقق من الهاتف",
      },
      { slug: "/features/bot-protection", en: "Bot protection", fr: "Protection anti-bots", ar: "الحماية من الروبوتات" },
      { slug: "/features/meta", en: "Meta Pixel and Conversions API", fr: "Meta Pixel et API Conversions", ar: "Meta Pixel وواجهة التحويلات" },
      { slug: "/features/meta-ads", en: "Meta ads reporting", fr: "Rapports publicitaires Meta", ar: "تقارير إعلانات Meta" },
      { slug: "/features/storefront-tags", en: "Clarity and PostHog", fr: "Clarity et PostHog", ar: "Clarity و PostHog" },
      { slug: "/features/order-source", en: "Where an order comes from", fr: "Origine d'une commande", ar: "مصدر الطلب" },
      { slug: "/features/legal-pages", en: "Legal pages", fr: "Pages légales", ar: "الصفحات القانونية" },
      { slug: "/features/email", en: "Email", fr: "E-mail", ar: "البريد الإلكتروني" },
      { slug: "/features/notifications", en: "Notifications", fr: "Notifications", ar: "الإشعارات" },
    ],
  },
];

const englishOnlySlugs = new Set(englishOnlyGroups.flatMap((group) => group.pages.map((page) => page.slug)));

const storefrontGroups: Group[] = [
  {
    label: { en: "Start here", fr: "Commencer ici", ar: "ابدأ من هنا" },
    pages: [
      { slug: "", en: "Overview", fr: "Vue d'ensemble", ar: "نظرة عامة" },
      { slug: "/quickstart", en: "Quick start", fr: "Démarrage rapide", ar: "البدء السريع" },
      { slug: "/how-it-works", en: "How it works", fr: "Fonctionnement", ar: "كيف يعمل" },
    ],
  },
  {
    label: { en: "Data", fr: "Données", ar: "البيانات" },
    pages: [
      {
        slug: "/config",
        en: "Store config and languages",
        fr: "Configuration et langues",
        ar: "إعداد المتجر واللغات",
      },
      {
        slug: "/catalog",
        en: "Products and collections",
        fr: "Produits et collections",
        ar: "المنتجات والمجموعات",
      },
      { slug: "/reviews", en: "Reviews", fr: "Avis", ar: "المراجعات" },
      { slug: "/content", en: "Pages and menus", fr: "Pages et menus", ar: "الصفحات والقوائم" },
    ],
  },
  {
    label: { en: "Cart and checkout", fr: "Panier et commande", ar: "السلة وإتمام الطلب" },
    pages: [
      {
        slug: "/basket",
        en: "Basket and quotes",
        fr: "Panier et devis",
        ar: "السلة وعروض الأسعار",
      },
      {
        slug: "/checkout",
        en: "Checkout and OTP",
        fr: "Commande et OTP",
        ar: "إتمام الطلب وOTP",
      },
      {
        slug: "/delivery",
        en: "Delivery and geography",
        fr: "Livraison et géographie",
        ar: "التوصيل والجغرافيا",
      },
    ],
  },
  {
    label: { en: "Integrate and ship", fr: "Intégrer et livrer", ar: "الدمج والإطلاق" },
    pages: [
      {
        slug: "/presentation",
        en: "Display and Meta events",
        fr: "Affichage et événements Meta",
        ar: "العرض وأحداث Meta",
      },
      {
        slug: "/astro",
        en: "Astro actions and routes",
        fr: "Actions et routes Astro",
        ar: "إجراءات ومسارات Astro",
      },
      {
        slug: "/preview",
        en: "Preview and revalidation",
        fr: "Aperçu et revalidation",
        ar: "المعاينة وإعادة التحقق",
      },
      {
        slug: "/testing",
        en: "Testing a storefront",
        fr: "Tester une vitrine",
        ar: "اختبار واجهة المتجر",
      },
      {
        slug: "/api",
        en: "Public API surface",
        fr: "Surface d'API publique",
        ar: "واجهة API العامة",
      },
    ],
  },
];

const themeGroups: Group[] = [
  {
    label: { en: "Start here", fr: "Commencer ici", ar: "ابدأ من هنا" },
    pages: [
      { slug: "", en: "Overview", fr: "Vue d'ensemble", ar: "نظرة عامة" },
      { slug: "/starter", en: "Quick start with the starter", fr: "Démarrage rapide avec le starter", ar: "البدء السريع بالقالب الأساسي" },
      { slug: "/project", en: "The starter, file by file", fr: "Le starter, fichier par fichier", ar: "القالب الأساسي ملفًا ملفًا" },
      { slug: "/customize", en: "Make it your own", fr: "Le personnaliser", ar: "اجعله قالبك" },
      { slug: "/build", en: "Build from scratch", fr: "Partir de zéro", ar: "البناء من الصفر" },
    ],
  },
  {
    label: { en: "How a theme works", fr: "Fonctionnement d'un thème", ar: "كيف يعمل القالب" },
    pages: [
      { slug: "/fields", en: "Fields", fr: "Champs", ar: "الحقول" },
      { slug: "/composition", en: "Composition", fr: "Composition", ar: "التركيب" },
      { slug: "/pages", en: "Pages and rendering", fr: "Pages et rendu", ar: "الصفحات والعرض" },
    ],
  },
  {
    label: { en: "Appearance and text", fr: "Apparence et textes", ar: "المظهر والنصوص" },
    pages: [
      { slug: "/style", en: "Style and color", fr: "Style et couleur", ar: "النمط واللون" },
      {
        slug: "/settings-copy",
        en: "Settings and copy",
        fr: "Paramètres et textes",
        ar: "الإعدادات والنصوص",
      },
    ],
  },
  {
    label: {
      en: "Preview, publish and test",
      fr: "Aperçu, publication et test",
      ar: "المعاينة والنشر والاختبار",
    },
    pages: [
      { slug: "/manifest", en: "The manifest", fr: "Le manifeste", ar: "البيان" },
      { slug: "/ai", en: "Make it clear to AI", fr: "Le rendre clair pour l'IA", ar: "اجعله واضحًا للذكاء الاصطناعي" },
      { slug: "/preview", en: "Preview", fr: "Aperçu", ar: "المعاينة" },
      { slug: "/images", en: "Images", fr: "Images", ar: "الصور" },
      { slug: "/testing", en: "Testing a theme", fr: "Tester un thème", ar: "اختبار قالب" },
      {
        slug: "/production",
        en: "Production and upgrades",
        fr: "Production et mises à niveau",
        ar: "الإنتاج والترقية",
      },
    ],
  },
  {
    label: {
      en: "Reference and API",
      fr: "Référence et API",
      ar: "المرجع وAPI",
    },
    pages: [
      {
        slug: "/api",
        en: "Public API surface",
        fr: "Surface d'API publique",
        ar: "واجهة API العامة",
      },
      {
        slug: "/troubleshooting",
        en: "Issues and fixes",
        fr: "Problèmes et solutions",
        ar: "المشكلات والحلول",
      },
    ],
  },
];

const extensionsGroups: Group[] = [
  {
    label: { en: "Start here", fr: "Commencer ici", ar: "ابدأ من هنا" },
    pages: [
      { slug: "", en: "Overview", fr: "Vue d'ensemble", ar: "نظرة عامة" },
      { slug: "/quickstart", en: "Quick start", fr: "Démarrage rapide", ar: "البدء السريع" },
      { slug: "/starter", en: "The starter, file by file", fr: "Le starter, fichier par fichier", ar: "القالب الأساسي ملفًا ملفًا" },
    ],
  },
  {
    label: { en: "Build", fr: "Construire", ar: "البناء" },
    pages: [
      { slug: "/passport", en: "The passport", fr: "Le passeport", ar: "جواز الإضافة" },
      { slug: "/routes", en: "Routes and ctx", fr: "Routes et ctx", ar: "المسارات وctx" },
      { slug: "/storage", en: "Its own data", fr: "Ses propres données", ar: "بياناتها الخاصة" },
      { slug: "/store-data", en: "The store's data and images", fr: "Données et images de la boutique", ar: "بيانات المتجر وصوره" },
      { slug: "/outside", en: "Outside services and secrets", fr: "Services externes et secrets", ar: "الخدمات الخارجية والأسرار" },
      { slug: "/settings", en: "Settings", fr: "Réglages", ar: "الإعدادات" },
      { slug: "/background", en: "Events and schedules", fr: "Événements et tâches planifiées", ar: "الأحداث والمهام المجدولة" },
      { slug: "/dashboard", en: "Dashboard pages and boxes", fr: "Pages et encadrés du tableau de bord", ar: "صفحات لوحة التحكم ومربعاتها" },
      { slug: "/storefront", en: "Blocks on the storefront", fr: "Blocs de la boutique en ligne", ar: "عناصر واجهة المتجر" },
      { slug: "/tools", en: "Tools for AI agents", fr: "Outils pour les agents IA", ar: "أدوات لوكلاء الذكاء الاصطناعي" },
    ],
  },
  {
    label: { en: "Test and ship", fr: "Tester et livrer", ar: "الاختبار والإطلاق" },
    pages: [
      { slug: "/testing", en: "Test it", fr: "La tester", ar: "اختبارها" },
      { slug: "/install", en: "Add it to a store", fr: "L'ajouter à une boutique", ar: "إضافتها إلى متجر" },
      { slug: "/owner", en: "What the owner sees", fr: "Ce que voit le propriétaire", ar: "ما يراه صاحب المتجر" },
    ],
  },
  {
    label: { en: "Studio", fr: "Studio", ar: "Studio" },
    pages: [{ slug: "/studio", en: "Studio, the theme editor", fr: "Studio, l'éditeur de thème", ar: "Studio، محرر القوالب" }],
  },
  {
    label: { en: "Reference", fr: "Référence", ar: "المرجع" },
    pages: [{ slug: "/limits", en: "Limits and rules", fr: "Limites et règles", ar: "الحدود والقواعد" }],
  },
];

const referenceLabel: Label = {
  en: "API reference",
  fr: "Référence API (en anglais)",
  ar: "مرجع API (بالإنجليزية)",
};

/**
 * Sections written in English first: their French and Arabic pages are
 * translated from the English once it settles. Until then every locale reads
 * the English pages, and `check:i18n` exempts them from parity.
 */
export const englishOnlySections = ["/sdk/storefront", "/sdk/theme", "/extensions"];

const allPages: Array<{ base: string; pages: Page[] }> = [
  { base: "", pages: corePages },
  { base: "/sdk/storefront", pages: storefrontGroups.flatMap((group) => group.pages) },
  { base: "/sdk/theme", pages: themeGroups.flatMap((group) => group.pages) },
  { base: "/extensions", pages: extensionsGroups.flatMap((group) => group.pages) },
].filter((section) => !englishOnlySections.includes(section.base));

const translatedSlugs = new Set<string>(["/"]);

for (const section of allPages) {
  for (const page of section.pages) {
    translatedSlugs.add(`${section.base}${page.slug}` || "/");
  }
}

function pathFor(locale: LocaleCode, base: string, slug: string): string {
  return locale === "en" ? `${base}${slug}` || "/" : `/${locale}${base}${slug}`;
}

function fileFor(locale: LocaleCode, base: string, slug: string): string {
  const clean = `${base}${slug}`.replace(/^\//, "");
  return locale === "en" ? clean : `${locale}/${clean}`;
}

function englishOnlyNav(locale: LocaleCode): NavigationItem[] {
  return englishOnlyGroups.map(
    (group): NavigationItem => ({
      type: "category",
      label: group.label[locale],
      items: group.pages.map(
        (page): NavigationItem => ({ type: "doc", file: page.slug.replace(/^\//, ""), path: page.slug, label: page[locale] }),
      ),
    }),
  );
}

function navForGroups(
  locale: LocaleCode,
  base: string,
  groups: Group[],
  reference?: string,
): NavigationItem[] {
  const items = groups.flatMap((group) => {
    const pages = group.pages.map(
      (page): NavigationItem => ({
        type: "doc",
        file: fileFor(locale, base, page.slug),
        path: pathFor(locale, base, page.slug),
        label: page[locale],
      }),
    );

    return pages.length > 0
      ? [
          {
            type: "category",
            label: group.label[locale],
            items: pages,
          } as NavigationItem,
        ]
      : [];
  });

  if (reference) {
    items.push({ type: "link", label: referenceLabel[locale], to: reference });
  }

  return items;
}

export function localizedNavigation(pathname: string): NavigationItem[] {
  const locale = localeOf(pathname);
  const path = stripLocale(pathname).replace(/\/$/, "") || "/";

  if (englishOnlySlugs.has(path)) {
    return [...navForGroups("en", "", [coreGroup], "/api"), ...englishOnlyNav("en")];
  }

  const section = englishOnlySections.find((base) => path === base || path.startsWith(`${base}/`));
  if (section === "/sdk/storefront") return navForGroups("en", section, storefrontGroups, "/sdk/storefront/reference/README");
  if (section === "/sdk/theme") return navForGroups("en", section, themeGroups, "/sdk/theme/reference/README");
  if (section === "/extensions") return navForGroups("en", section, extensionsGroups);

  if (path === "/" || !translatedSlugs.has(path)) return [];

  if (corePages.some((page) => page.slug === path)) {
    return [...navForGroups(locale, "", [coreGroup], "/api"), ...englishOnlyNav(locale)];
  }

  return [];
}

export function isTranslated(pathname: string): boolean {
  const path = stripLocale(pathname).replace(/\/$/, "") || "/";
  return translatedSlugs.has(path);
}

export function localizeHref(href: string, locale: LocaleCode): string | undefined {
  if (locale === "en") return undefined;
  if (!href.startsWith("/") || href.startsWith("//")) return undefined;

  const url = new URL(href, "http://localhost");
  const path = url.pathname.replace(/\/$/, "") || "/";
  if (path === `/${locale}` || path.startsWith(`/${locale}/`)) return undefined;
  if (path !== "/" && !translatedSlugs.has(path)) return undefined;

  return `/${locale}${path === "/" ? "" : path}${url.search}${url.hash}`;
}
