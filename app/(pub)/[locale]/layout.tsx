import "@/app/globals.css";
import type { Metadata, Viewport } from "next";
import { Inter, Outfit, Roboto } from "next/font/google";
import { ScrollToTopOnPathname } from "@/components/ScrollToTopOnPathname";
import { AppLoadingListener } from "@/components/AppLoadingListener";
import { ConditionalSiteHeader } from "@/components/marketing/ConditionalSiteHeader";
import { StorefrontGlobalBackLink } from "@/components/store/StorefrontGlobalBackLink";
import { ConditionalSiteFooter } from "@/components/marketing/ConditionalSiteFooter";
import { HomeBackToTopButton } from "@/components/marketing/HomeBackToTopButton";
import { I18nProvider } from "@/components/i18n/I18nProvider";
import { LoginSuccessToast } from "@/components/auth/LoginSuccessToast";
import { CartAddedToast } from "@/components/store/CartAddedToast";
import { StoreChatWidget } from "@/components/store/StoreChatWidget";
import { CompareTray } from "@/components/store/CompareTray";
import { PendingCheckoutReconciler } from "@/components/store/PendingCheckoutReconciler";
import { PublicNavigationGuard } from "@/components/errors/PublicNavigationGuard";
import { NotFoundView } from "@/components/marketing/NotFoundView";
import { getNavigationData } from "@/modules/navigation/navigation.service";
import { hasStorefrontOffers } from "@/modules/catalog/storefront-catalog.service";
import { getPublicSiteContact } from "@/lib/site-contact.server";
import { SITE_URL } from "@/lib/site-url";
import { localBusinessJsonLd, socialMetadata } from "@/lib/seo";
import { JsonLd } from "@/components/seo/JsonLd";
import { MetaPixelTracker } from "@/components/analytics/MetaPixelTracker";
import { OpenAiConversionTracker } from "@/components/analytics/OpenAiConversionTracker";
import { UtmAttributionCapture } from "@/components/analytics/UtmAttributionCapture";
import Script from "next/script";
import {
  SUPPORTED_LOCALES,
  type Locale,
} from "@/components/i18n/translations";
import { type ReactNode } from "react";
import { ToastContainer } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";

/**
 * Layout raíz del escaparate PÚBLICO cacheable (proyecto de caché de
 * borde, 2026-12-12). Es el gemelo del layout de `app/(main)`, con tres
 * diferencias que son la razón de ser del árbol:
 * - el idioma sale del segmento `[locale]` (lo fija el proxy), nunca de
 *   `cookies()`/`headers()`: nada aquí convierte la ruta en dinámica;
 * - no hay sesión: el header nace con `user={null}` (las peticiones con
 *   cookie de sesión nunca llegan a este árbol, las excluye el proxy);
 * - los menús se resuelven en el servidor igual que en `(main)`
 *   (getNavigationData ya usa la caché de datos de 60 s).
 * Todo lo demás (fuentes, componentes cliente, JSON-LD, avisos) es
 * idéntico al layout dinámico para que el escaparate se vea igual.
 */

const fontSans = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const fontDisplay = Outfit({
  subsets: ["latin"],
  variable: "--font-display",
  display: "swap",
});

const fontRoboto = Roboto({
  subsets: ["latin"],
  weight: ["500", "700"],
  variable: "--font-roboto",
  display: "swap",
});

export const viewport: Viewport = {
  themeColor: "#357fd2",
};

/**
 * SIN `generateStaticParams` a propósito (hallazgo de la Etapa 2,
 * 2026-12-12): con los params `[locale]` enumerados, el build
 * prerenderiza las rutas de segmento estático (home, /products,
 * featured, offers) y el prerender choca con el `useSearchParams()` de
 * los componentes de listado (bailout CSR sin frontera Suspense). Sin
 * enumerar, las páginas se generan ISR bajo demanda en su primera
 * visita — que es el régimen previsto en el diseño (§3.4) — y quedan
 * cacheadas igual.
 */

type LayoutProps = {
  children: ReactNode;
  params: Promise<{ locale: string }>;
};

/**
 * Un segmento raíz que no es un locale válido (p. ej. un enlace roto de
 * un solo segmento, /pagina-que-no-existe) NO debe lanzar notFound()
 * desde el propio layout: al ser un layout raíz no hay frontera
 * not-found por encima y Next caía al 404 de fábrica sin marca
 * (hallazgo crítico de la revisión UI 2026-12-14). En su lugar el
 * layout renderiza la vista 404 con marca dentro de la carcasa del
 * sitio (ver el <main> más abajo). Nota: la respuesta sale con estado
 * 200 (soft 404) en vez de 404; es el precio de mantener la marca en
 * este caso límite sin enumerar rutas en el proxy.
 */
function isSupportedLocale(value: string): boolean {
  return (SUPPORTED_LOCALES as string[]).includes(value);
}

export async function generateMetadata({
  params,
}: LayoutProps): Promise<Metadata> {
  const { locale: rawLocale } = await params;
  const locale = (SUPPORTED_LOCALES as string[]).includes(rawLocale)
    ? (rawLocale as Locale)
    : "en";
  const en = locale === "en";
  return {
    metadataBase: new URL(SITE_URL),
    title: {
      default: "Global Computers USA",
      template: "%s | Global Computers USA",
    },
    description: en
      ? "Security Cameras, Alarms and Access Control"
      : "Cámaras de Seguridad, Alarmas y Control de Acceso",
    ...socialMetadata({
      title: "Global Computers USA",
      description: en
        ? "Security cameras, alarms and access control. Sales across the US and installation in Florida."
        : "Cámaras de seguridad, alarmas y control de acceso. Venta a todo EE. UU. e instalación en Florida.",
      path: "/",
    }),
    icons: {
      icon: "/logos/favicon-48.png",
      shortcut: "/logos/favicon-48.png",
      apple: "/logos/apple-touch-icon.png",
    },
    other: {
      google: "notranslate",
    },
  };
}

export default async function PublicRootLayout({
  children,
  params,
}: LayoutProps) {
  const { locale: rawLocale } = await params;
  const validLocale = isSupportedLocale(rawLocale);
  const locale: Locale = validLocale ? (rawLocale as Locale) : "en";
  const [contact, navData, hasOffers] = await Promise.all([
    getPublicSiteContact(),
    getNavigationData().catch((error) => {
      console.error("[pub-layout] No se pudo precargar la navegación", error);
      return null;
    }),
    // ¿Hay productos en oferta? Sin ofertas el pie no enlaza la
    // sección (auditoría 2026-12-13). Si la consulta falla, se deja
    // el enlace como estaba.
    hasStorefrontOffers().catch((error) => {
      console.error("[pub-layout] No se pudo comprobar si hay ofertas", error);
      return true;
    }),
  ]);

  return (
    <html
      lang={locale}
      translate="no"
      className={`${fontSans.variable} ${fontDisplay.variable} ${fontRoboto.variable}`}
      suppressHydrationWarning
    >
      <body className="min-h-screen bg-background font-sans text-foreground antialiased">
        {/* Píxel de conversiones de OpenAI Ads (ChatGPT Ads): código exacto
            generado por la plataforma, sin modificar. beforeInteractive lo
            coloca en el <head> del HTML servido. */}
        <Script id="openai-ads-pixel" strategy="beforeInteractive">
          {`!function(w,d,s,u){if(w.oaiq)return;var q=function(){q.q.push(arguments)};q.q=[];w.oaiq=q;var j=d.createElement(s);j.async=1;j.src=u;var f=d.getElementsByTagName(s)[0];f.parentNode.insertBefore(j,f);}(window,document,"script","https://bzrcdn.openai.com/sdk/oaiq.min.js");oaiq("init",{pixelId:"KLdaJGrL8niFTkuUj1njuJ",debug:true});`}
        </Script>
        {/* Píxel de Meta (Facebook/Instagram Ads): código estándar de la
            plataforma para el dataset «Global Computers Usa»
            (1234973911411885). beforeInteractive lo coloca en el <head>
            del HTML servido; dispara init + PageView inicial. */}
        <Script id="meta-pixel" strategy="beforeInteractive">
          {`!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','1234973911411885');fbq('track','PageView');`}
        </Script>
        <noscript>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            height="1"
            width="1"
            style={{ display: "none" }}
            src="https://www.facebook.com/tr?id=1234973911411885&ev=PageView&noscript=1"
            alt=""
          />
        </noscript>
        <MetaPixelTracker />
        <OpenAiConversionTracker />
        <UtmAttributionCapture />
        <JsonLd data={localBusinessJsonLd(contact, locale)} />
        <I18nProvider initialLocale={locale}>
          <a
            href="#contenido-principal"
            className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[10001] focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:font-medium focus:text-primary-foreground"
          >
            {locale === "en" ? "Skip to content" : "Saltar al contenido"}
          </a>
          <AppLoadingListener />
          <PendingCheckoutReconciler />
          <ScrollToTopOnPathname />
          <ConditionalSiteHeader user={null} initialNavData={navData} staticSearch />
          <StorefrontGlobalBackLink />
          <main
            id="contenido-principal"
            tabIndex={-1}
            className="relative isolate z-0 flex-1"
          >
            {validLocale ? (
              <PublicNavigationGuard>{children}</PublicNavigationGuard>
            ) : (
              <NotFoundView />
            )}
          </main>
          <ConditionalSiteFooter contact={contact} hasOffers={hasOffers} />
          <HomeBackToTopButton />
          <ToastContainer
            position="top-right"
            autoClose={3000}
            pauseOnHover
            pauseOnFocusLoss
            newestOnTop
            closeOnClick
            draggable
            style={{ zIndex: 10000 }}
            toastClassName="pointer-events-auto"
          />
          <LoginSuccessToast />
          <CartAddedToast />
          <CompareTray />
          <StoreChatWidget />
        </I18nProvider>
      </body>
    </html>
  );
}
