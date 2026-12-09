import { BrowserWindow, Button, Head, LandingPage, Link } from "zudoku/components";
import {
  ArrowRightIcon,
  BlocksIcon,
  BotIcon,
  BracesIcon,
  KeyRoundIcon,
  PackageIcon,
  PaletteIcon,
  ServerIcon,
} from "zudoku/icons";
import { localizeHref } from "./i18n/navigation";

type Locale = "en" | "fr" | "ar";

type Card = {
  icon: React.ReactNode;
  title: string;
  description: string;
  href: string;
  hint: string;
  cta: string;
};

type Copy = {
  eyebrow: string;
  title: React.ReactNode;
  description: string;
  getStarted: string;
  apiReference: string;
  stats: { value: string; label: string }[];
  waysEyebrow: string;
  waysTitle: string;
  waysBody: string;
  cards: Card[];
  quickstart: string;
  quickstartTitle: string;
  quickstartBody: string;
  steps: string[];
  readGuide: string;
  authentication: string;
  keysTitle: string;
  keysNote: string;
  keys: { label: string; detail: string; command: string }[];
  asideUrl: string;
  asideNote: string;
  ctaTitle: string;
  ctaBody: string;
  ctaPrimary: string;
  ctaSecondary: string;
  pageTitle: string;
  pageDescription: string;
};

const copy: Record<Locale, Copy> = {
  en: {
    eyebrow: "Wocart developer platform",
    title: (
      <>
        Build on Wocart, <span className="text-primary">from API to storefront.</span>
      </>
    ),
    description:
      "Wocart is the open-source cash-on-delivery commerce platform for Algeria: orders, carriers, catalog, reviews and themes. These docs cover its REST API, its SDKs, extensions, the MCP server and running your own store.",
    getStarted: "Get started",
    apiReference: "API reference",
    stats: [
      { value: "OpenAPI 3.1", label: "Generated reference" },
      { value: "69", label: "Wilayas, 1,541 communes" },
      { value: "4", label: "Carrier adapters" },
      { value: "ar · fr · en", label: "Languages, RTL included" },
    ],
    waysEyebrow: "Choose where to start",
    waysTitle: "Six ways to build on Wocart.",
    waysBody:
      "Each path has its own guide. Start with the one that matches what you are building; they share the same keys and the same API.",
    cards: [
      {
        icon: <BracesIcon />,
        title: "Platform API",
        description: "Orders, shipments, catalog, customers and store settings behind one typed REST API.",
        href: "/api",
        hint: "GET /api/orders",
        cta: "Explore the API",
      },
      {
        icon: <PackageIcon />,
        title: "Storefront SDK",
        description: "The commerce engine of a storefront: store config, catalog, basket, checkout, delivery and reviews.",
        href: "/sdk/storefront",
        hint: "npm i @wocart/storefront",
        cta: "Read the guide",
      },
      {
        icon: <PaletteIcon />,
        title: "Theme SDK",
        description: "Astro themes merchants edit in Studio. The starter creates a complete theme to make your own.",
        href: "/sdk/theme",
        hint: "npm create wocart-theme@latest",
        cta: "Build a theme",
      },
      {
        icon: <BlocksIcon />,
        title: "Extensions",
        description: "Add routes, dashboard pages, permissions and data of your own to a store, through a declared passport.",
        href: "/extensions",
        hint: "npm create wocart-extension@latest",
        cta: "Write an extension",
      },
      {
        icon: <BotIcon />,
        title: "MCP server",
        description: "Let AI clients read and act on a store, signed in through OAuth with the member's own permissions.",
        href: "/mcp",
        hint: "https://api.yourstore.com/mcp",
        cta: "Connect a client",
      },
      {
        icon: <ServerIcon />,
        title: "Self-hosting",
        description: "Run the API, the dashboard and a storefront locally, then deploy them to your own Cloudflare account.",
        href: "/self-hosting/local",
        hint: "git clone github.com/bighadj22/Wocart",
        cta: "Run it locally",
      },
    ],
    quickstart: "Quick start",
    quickstartTitle: "Your first request in three steps.",
    quickstartBody:
      "Two keys exist, and they never mix: a merchant key calls /api with its member's permissions, a store key calls /store for what a storefront shows.",
    steps: [
      "Create a merchant API key on the dashboard's Team page.",
      "Send your first request with the X-API-Key header.",
      "Try every endpoint in the API reference's playground.",
    ],
    readGuide: "Getting started",
    authentication: "Authentication",
    keysTitle: "Two keys, one rule each",
    keysNote: "Keep both keys on the server. Never put them in a browser script, a storefront bundle or a git repository.",
    keys: [
      { label: "Merchant API", detail: "/api/*, with its member's permissions", command: "X-API-Key: $COD_API_KEY" },
      { label: "Storefront API", detail: "/store/*, what a storefront reads", command: "X-Store-API-Key: $STORE_API_KEY" },
      { label: "Typed client", detail: "Server only, one per request", command: "npm i @wocart/storefront" },
    ],
    asideUrl: "api.yourstore.com/store/config",
    asideNote: "The storefront's config, shortened",
    ctaTitle: "Ship the storefront you want.",
    ctaBody:
      "The theme starter gives you a complete Astro storefront on both SDKs: every page a store has, three languages, Studio editing and its tests.",
    ctaPrimary: "Theme quick start",
    ctaSecondary: "Storefront SDK",
    pageTitle: "Wocart Developers: API, SDK and extension docs",
    pageDescription:
      "API reference, SDK guides, extensions, the MCP server and self-hosting for Wocart, the cash-on-delivery commerce platform for Algeria.",
  },
  fr: {
    eyebrow: "Plateforme développeurs Wocart",
    title: (
      <>
        Construire sur Wocart, <span className="text-primary">de l'API à la vitrine.</span>
      </>
    ),
    description:
      "Wocart est la plateforme open source de commerce en paiement à la livraison pour l'Algérie : commandes, transporteurs, catalogue, avis et thèmes. Cette documentation couvre son API REST, ses SDK, les extensions, le serveur MCP et l'hébergement de votre propre boutique.",
    getStarted: "Démarrer",
    apiReference: "Référence API",
    stats: [
      { value: "OpenAPI 3.1", label: "Référence générée" },
      { value: "69", label: "Wilayas, 1 541 communes" },
      { value: "4", label: "Adaptateurs transporteurs" },
      { value: "ar · fr · en", label: "Langues, RTL compris" },
    ],
    waysEyebrow: "Choisissez par où commencer",
    waysTitle: "Six façons de construire sur Wocart.",
    waysBody:
      "Chaque parcours a son guide. Commencez par celui qui correspond à ce que vous construisez ; ils partagent les mêmes clés et la même API. Les guides marqués (en anglais) ne sont pas encore traduits.",
    cards: [
      {
        icon: <BracesIcon />,
        title: "API de la plateforme",
        description: "Commandes, expéditions, catalogue, clients et réglages de boutique derrière une API REST typée.",
        href: "/api",
        hint: "GET /api/orders",
        cta: "Explorer l'API",
      },
      {
        icon: <PackageIcon />,
        title: "SDK Storefront",
        description: "Le moteur commerce d'une vitrine : configuration, catalogue, panier, commande, livraison et avis.",
        href: "/sdk/storefront",
        hint: "npm i @wocart/storefront",
        cta: "Lire le guide (en anglais)",
      },
      {
        icon: <PaletteIcon />,
        title: "SDK Theme",
        description: "Des thèmes Astro que les marchands éditent dans Studio. Le starter crée un thème complet à personnaliser.",
        href: "/sdk/theme",
        hint: "npm create wocart-theme@latest",
        cta: "Construire un thème (en anglais)",
      },
      {
        icon: <BlocksIcon />,
        title: "Extensions",
        description: "Ajoutez vos propres routes, pages du tableau de bord, permissions et données à une boutique, via un passeport déclaré.",
        href: "/extensions",
        hint: "npm create wocart-extension@latest",
        cta: "Écrire une extension (en anglais)",
      },
      {
        icon: <BotIcon />,
        title: "Serveur MCP",
        description: "Laissez les clients IA lire et agir sur une boutique, connectés par OAuth avec les permissions du membre.",
        href: "/mcp",
        hint: "https://api.yourstore.com/mcp",
        cta: "Connecter un client",
      },
      {
        icon: <ServerIcon />,
        title: "Auto-hébergement",
        description: "Lancez l'API, le tableau de bord et une vitrine en local, puis déployez-les sur votre propre compte Cloudflare.",
        href: "/self-hosting/local",
        hint: "git clone github.com/bighadj22/Wocart",
        cta: "Lancer en local (en anglais)",
      },
    ],
    quickstart: "Démarrage rapide",
    quickstartTitle: "Votre première requête en trois étapes.",
    quickstartBody:
      "Il existe deux clés, qui ne se mélangent jamais : une clé marchand appelle /api avec les permissions de son membre, une clé store appelle /store pour ce qu'une vitrine affiche.",
    steps: [
      "Créez une clé API marchand sur la page Équipe du tableau de bord.",
      "Envoyez votre première requête avec l'en-tête X-API-Key.",
      "Essayez chaque endpoint dans le playground de la référence API.",
    ],
    readGuide: "Démarrage",
    authentication: "Authentification",
    keysTitle: "Deux clés, une règle chacune",
    keysNote: "Gardez les deux clés côté serveur. Jamais dans un script navigateur, un bundle de vitrine ou un dépôt git.",
    keys: [
      { label: "API marchand", detail: "/api/*, avec les permissions de son membre", command: "X-API-Key: $COD_API_KEY" },
      { label: "API vitrine", detail: "/store/*, ce qu'une vitrine lit", command: "X-Store-API-Key: $STORE_API_KEY" },
      { label: "Client typé", detail: "Côté serveur, un par requête", command: "npm i @wocart/storefront" },
    ],
    asideUrl: "api.yourstore.com/store/config",
    asideNote: "La configuration de la vitrine, abrégée",
    ctaTitle: "Livrez la vitrine que vous voulez.",
    ctaBody:
      "Le starter de thème vous donne une vitrine Astro complète sur les deux SDK : chaque page d'une boutique, trois langues, l'édition dans Studio et ses tests.",
    ctaPrimary: "Démarrage du thème",
    ctaSecondary: "SDK Storefront",
    pageTitle: "Wocart Developers : API, SDK et extensions",
    pageDescription:
      "Référence API, guides des SDK, extensions, serveur MCP et auto-hébergement pour Wocart, la plateforme de commerce en paiement à la livraison pour l'Algérie.",
  },
  ar: {
    eyebrow: "منصة Wocart للمطوّرين",
    title: (
      <>
        ابنِ على Wocart، <span className="text-primary">من API إلى واجهة المتجر.</span>
      </>
    ),
    description:
      "Wocart منصة تجارة مفتوحة المصدر للدفع عند الاستلام في الجزائر: الطلبات وشركات التوصيل والكتالوج والمراجعات والقوالب. يغطي هذا التوثيق واجهة REST API وحزم SDK والإضافات وخادم MCP وتشغيل متجرك بنفسك.",
    getStarted: "ابدأ الآن",
    apiReference: "مرجع API",
    stats: [
      { value: "OpenAPI 3.1", label: "مرجع مُولَّد" },
      { value: "69", label: "ولاية، 1541 بلدية" },
      { value: "4", label: "مهايئات شركات التوصيل" },
      { value: "ar · fr · en", label: "لغات، مع الكتابة من اليمين" },
    ],
    waysEyebrow: "اختر من أين تبدأ",
    waysTitle: "ست طرق للبناء على Wocart.",
    waysBody:
      "لكل مسار دليله. ابدأ بالذي يناسب ما تبنيه؛ فكلها تتشارك المفاتيح نفسها وواجهة API نفسها. الأدلة المعلَّمة (بالإنجليزية) لم تُترجم بعد.",
    cards: [
      {
        icon: <BracesIcon />,
        title: "API المنصة",
        description: "الطلبات والشحنات والكتالوج والعملاء وإعدادات المتجر خلف واجهة REST API واحدة مُعرّفة الأنواع.",
        href: "/api",
        hint: "GET /api/orders",
        cta: "استكشف API",
      },
      {
        icon: <PackageIcon />,
        title: "SDK واجهة المتجر",
        description: "محرك التجارة لواجهة المتجر: الإعداد والكتالوج والسلة وإتمام الطلب والتوصيل والمراجعات.",
        href: "/sdk/storefront",
        hint: "npm i @wocart/storefront",
        cta: "اقرأ الدليل (بالإنجليزية)",
      },
      {
        icon: <PaletteIcon />,
        title: "SDK القوالب",
        description: "قوالب Astro يحرّرها التجار في Studio. ينشئ القالب الأساسي قالبًا كاملًا تجعله قالبك.",
        href: "/sdk/theme",
        hint: "npm create wocart-theme@latest",
        cta: "ابنِ قالبًا (بالإنجليزية)",
      },
      {
        icon: <BlocksIcon />,
        title: "الإضافات",
        description: "أضف إلى المتجر مساراتك وصفحات لوحة التحكم والصلاحيات والبيانات الخاصة بك، عبر جواز مُعلَن.",
        href: "/extensions",
        hint: "npm create wocart-extension@latest",
        cta: "اكتب إضافة (بالإنجليزية)",
      },
      {
        icon: <BotIcon />,
        title: "خادم MCP",
        description: "دع عملاء الذكاء الاصطناعي يقرؤون متجرًا ويتصرفون فيه، بتسجيل دخول OAuth وبصلاحيات العضو نفسه.",
        href: "/mcp",
        hint: "https://api.yourstore.com/mcp",
        cta: "اربط عميلًا",
      },
      {
        icon: <ServerIcon />,
        title: "الاستضافة الذاتية",
        description: "شغّل الـ API ولوحة التحكم وواجهة متجر على جهازك، ثم انشرها على حساب Cloudflare الخاص بك.",
        href: "/self-hosting/local",
        hint: "git clone github.com/bighadj22/Wocart",
        cta: "شغّله محليًا (بالإنجليزية)",
      },
    ],
    quickstart: "البدء السريع",
    quickstartTitle: "أول طلب لك في ثلاث خطوات.",
    quickstartBody:
      "هناك مفتاحان لا يختلطان: مفتاح التاجر يستدعي ‎/api بصلاحيات عضوه، ومفتاح المتجر يستدعي ‎/store لما تعرضه واجهة المتجر.",
    steps: [
      "أنشئ مفتاح API للتاجر من صفحة الفريق في لوحة التحكم.",
      "أرسل أول طلب مع ترويسة X-API-Key.",
      "جرّب كل نقطة نهاية في ساحة التجربة بمرجع API.",
    ],
    readGuide: "البدء",
    authentication: "المصادقة",
    keysTitle: "مفتاحان، لكلٍّ قاعدته",
    keysNote: "احفظ المفتاحين على الخادم. لا تضعهما أبدًا في سكربت متصفح أو حزمة واجهة متجر أو مستودع git.",
    keys: [
      { label: "API التاجر", detail: "‎/api/*‎، بصلاحيات عضوه", command: "X-API-Key: $COD_API_KEY" },
      { label: "API واجهة المتجر", detail: "‎/store/*‎، ما تقرؤه واجهة المتجر", command: "X-Store-API-Key: $STORE_API_KEY" },
      { label: "عميل مُعرّف الأنواع", detail: "على الخادم فقط، واحد لكل طلب", command: "npm i @wocart/storefront" },
    ],
    asideUrl: "api.yourstore.com/store/config",
    asideNote: "إعداد واجهة المتجر، مختصرًا",
    ctaTitle: "أطلق واجهة المتجر التي تريدها.",
    ctaBody:
      "يمنحك القالب الأساسي واجهة متجر Astro كاملة على الحزمتين: كل صفحات المتجر، وثلاث لغات، والتحرير في Studio، واختباراتها.",
    ctaPrimary: "البدء بالقالب",
    ctaSecondary: "SDK واجهة المتجر",
    pageTitle: "Wocart Developers: توثيق API وSDK والإضافات",
    pageDescription:
      "مرجع API وأدلة SDK والإضافات وخادم MCP والاستضافة الذاتية لمنصة Wocart للدفع عند الاستلام في الجزائر.",
  },
};

const CONFIG_RESPONSE = `{
  "success": true,
  "data": {
    "name": "Dar Zina",
    "lang": "ar",
    "locale": "ar",
    "locales": [
      { "code": "ar", "nativeName": "العربية", "direction": "rtl" },
      { "code": "fr", "nativeName": "Français", "direction": "ltr" }
    ],
    "currency": "DZD",
    "currencySymbol": "دج",
    "cartEnabled": false,
    "reviewsEnabled": true,
    "otpEnabled": false
  }
}`;

function ConfigPanel({ t }: { t: Copy }) {
  return (
    <BrowserWindow url={`https://${t.asideUrl}`} className="docs-window w-full max-w-[calc(100vw-2rem)] lg:max-w-none">
      <div className="border-b bg-muted/40 px-4 py-2.5">
        <div className="flex items-center gap-2 font-mono text-[11px]">
          <span className="rounded bg-primary/10 px-1.5 py-0.5 font-semibold text-primary">
            GET
          </span>
          <span className="truncate text-muted-foreground">/store/config</span>
          <span className="ms-auto shrink-0 rounded-full border px-2 py-0.5 text-[10px] text-emerald-600 dark:text-emerald-400">
            200 OK
          </span>
        </div>
      </div>
      <pre className="max-h-[340px] overflow-auto p-4 font-mono text-[11.5px] leading-5 text-foreground">
        <code>{CONFIG_RESPONSE}</code>
      </pre>
      <div className="border-t px-4 py-2 text-[11px] text-muted-foreground">
        {t.asideNote}
      </div>
    </BrowserWindow>
  );
}

function StatStrip({ stats }: { stats: Copy["stats"] }) {
  return (
    <section className="w-full">
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border bg-border sm:grid-cols-4">
        {stats.map((stat) => (
          <div key={stat.label} className="bg-card px-5 py-5">
            <p className="font-mono text-lg font-semibold tracking-tight text-foreground">
              {stat.value}
            </p>
            <p className="mt-1 text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
              {stat.label}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}

function WayCard({ card, href }: { card: Card; href: string }) {
  return (
    <Link to={href} className="docs-way group flex flex-col rounded-2xl border bg-card p-5">
      <span className="grid size-10 place-items-center rounded-xl border border-primary/20 bg-primary/10 text-primary [&>svg]:size-5">
        {card.icon}
      </span>
      <h3 className="mt-4 text-base font-semibold tracking-tight text-foreground">
        {card.title}
      </h3>
      <p className="mt-1.5 flex-1 text-sm leading-6 text-muted-foreground">
        {card.description}
      </p>
      <code className="mt-4 block truncate rounded-lg border bg-muted/40 px-2.5 py-1.5 font-mono text-[11px] text-muted-foreground">
        {card.hint}
      </code>
      <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-primary">
        {card.cta}
        <ArrowRightIcon className="docs-arrow size-3.5" />
      </span>
    </Link>
  );
}

function KeysPanel({ t }: { t: Copy }) {
  return (
    <div className="docs-panel overflow-hidden rounded-2xl border bg-card">
      <div className="flex items-center gap-2 border-b px-4 py-3">
        <KeyRoundIcon className="size-4 text-primary" />
        <span className="text-sm font-medium text-foreground">{t.keysTitle}</span>
      </div>
      <ol className="divide-y">
        {t.keys.map((entry, index) => (
          <li key={entry.label} className="flex items-start gap-3 px-4 py-3.5">
            <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-md bg-muted font-mono text-[10px] text-muted-foreground">
              {index + 1}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-foreground">{entry.label}</p>
              <p className="text-xs text-muted-foreground">{entry.detail}</p>
              <code className="mt-1.5 block truncate font-mono text-[11px] text-primary">
                {entry.command}
              </code>
            </div>
          </li>
        ))}
      </ol>
      <p className="border-t px-4 py-3 text-xs leading-5 text-muted-foreground">
        {t.keysNote}
      </p>
    </div>
  );
}

export function Home({ locale = "en" }: { locale?: Locale }) {
  const t = copy[locale];
  const href = (path: string) => localizeHref(path, locale) ?? path;

  return (
    <LandingPage
      className="docs-home"
      variant="split"
      eyebrow={
        <span className="inline-flex items-center gap-2">
          <span className="size-1.5 rounded-full bg-primary" />
          {t.eyebrow}
        </span>
      }
      title={t.title}
      description={t.description}
      actions={[
        { label: t.getStarted, href: href("/getting-started") },
        { label: t.apiReference, href: "/api", variant: "outline" },
      ]}
      aside={<ConfigPanel t={t} />}
    >
      <Head>
        <title>{t.pageTitle}</title>
        <meta name="description" content={t.pageDescription} />
      </Head>

      <StatStrip stats={t.stats} />

      <section className="w-full pt-6">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">
            {t.waysEyebrow}
          </p>
          <h2 className="mt-3 text-3xl font-semibold tracking-tight text-balance text-foreground">
            {t.waysTitle}
          </h2>
          <p className="mt-3 text-muted-foreground">{t.waysBody}</p>
        </div>
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {t.cards.map((card) => (
            <WayCard key={card.title} card={card} href={href(card.href)} />
          ))}
        </div>
      </section>

      <section className="w-full pt-6">
        <div className="grid items-start gap-10 lg:grid-cols-[1.05fr_0.95fr]">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">
              {t.quickstart}
            </p>
            <h2 className="mt-3 text-3xl font-semibold tracking-tight text-balance text-foreground">
              {t.quickstartTitle}
            </h2>
            <p className="mt-3 max-w-lg text-muted-foreground">{t.quickstartBody}</p>
            <ol className="mt-7 space-y-4">
              {t.steps.map((step, index) => (
                <li key={step} className="flex items-start gap-3 text-sm text-muted-foreground">
                  <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary/10 font-mono text-[11px] font-semibold text-primary">
                    {index + 1}
                  </span>
                  <span className="pt-0.5">{step}</span>
                </li>
              ))}
            </ol>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button asChild>
                <Link to={href("/getting-started")}>
                  {t.readGuide}
                  <ArrowRightIcon className="docs-arrow ms-2 size-4" />
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link to={href("/authentication")}>{t.authentication}</Link>
              </Button>
            </div>
          </div>
          <KeysPanel t={t} />
        </div>
      </section>

      <section className="w-full">
        <div className="docs-cta rounded-3xl border p-8 md:p-12">
          <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
            <div>
              <h2 className="text-2xl font-semibold tracking-tight text-balance text-foreground">
                {t.ctaTitle}
              </h2>
              <p className="mt-2 max-w-xl text-muted-foreground">{t.ctaBody}</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Button asChild>
                <Link to={href("/sdk/theme/starter")}>{t.ctaPrimary}</Link>
              </Button>
              <Button asChild variant="outline">
                <Link to={href("/sdk/storefront")}>{t.ctaSecondary}</Link>
              </Button>
            </div>
          </div>
        </div>
      </section>
    </LandingPage>
  );
}
