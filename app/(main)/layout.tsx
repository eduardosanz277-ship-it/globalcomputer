import "@/app/globals.css";
import type { Metadata, Viewport } from "next";
import "@/app/globals.css";
import { Inter, Outfit, Roboto } from "next/font/google";
import { ScrollToTopOnPathname } from "@/components/ScrollToTopOnPathname";
import { AppLoadingListener } from "@/components/AppLoadingListener";
import { ConditionalSiteHeader } from "@/components/marketing/ConditionalSiteHeader";
import { ActAsBanner } from "@/components/staff/ActAsBanner";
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
import { getServerLocale } from "@/lib/i18n/server-locale";
import { getCurrentUserService } from "@/modules/auth/auth.service";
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
import { type ReactNode } from "react";
import { ToastContainer } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";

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
// theme-color global (vuelta SEO 5): el primario de marca del sitio
// (#357fd2, tailwind.config) para la barra del navegador móvil. Ninguna
// página lo declaraba; el set de iconos ya era coherente (favicon-48 +
// apple-touch-icon en generateMetadata).
export const viewport: Viewport = {
  themeColor: "#357fd2",
};

export async function generateMetadata(): Promise<Metadata> {
  // Metadata por defecto localizada (auditoría SEO ronda 2, 2026-12-10):
  // la versión que indexa Google se sirve en inglés (cookie → Accept-Language
  // → en), así que los textos por defecto salen en el idioma servido; en
  // español quedan idénticos a los históricos.
  const locale = await getServerLocale();
  const en = locale === "en";
  return {
  // Base oficial: las canónicas relativas de cada página se resuelven aquí.
  metadataBase: new URL(SITE_URL),
  title: {
    default: "Global Computers USA",
    template: "%s | Global Computers USA",
  },
  description: en
    ? "Security Cameras, Alarms and Access Control"
    : "Cámaras de Seguridad, Alarmas y Control de Acceso",
  // Open Graph / Twitter por defecto de todo el sitio (auditoría SEO
  // 2026-12-09: ninguna página emitía estas etiquetas). Cada página que
  // define las suyas las sustituye; las demás heredan estas.
  ...socialMetadata({
    title: "Global Computers USA",
    description: en
      ? "Security cameras, alarms and access control. Sales across the US and installation in Florida."
      : "Cámaras de seguridad, alarmas y control de acceso. Venta a todo EE. UU. e instalación en Florida.",
    path: "/",
  }),
  // Iconos pequeños dedicados: el navegador descarga el favicon en cada visita.
  icons: {
    icon: "/logos/favicon-48.png",
    shortcut: "/logos/favicon-48.png",
    apple: "/logos/apple-touch-icon.png",
  },
  // Protección global contra el traductor automático del navegador (orden de
  // Jose, 2026-11-30): Chrome Translate reescribe los nodos de texto que
  // React administra y rompía el catálogo al re-renderizar listados. El sitio
  // tiene su propio selector ES/EN, así que nadie pierde idioma. Se emite
  // <meta name="google" content="notranslate"> en el <head> de todo el sitio;
  // se suman el translate="no" del <html> y las protecciones puntuales ya
  // existentes (nombre de marca y listados del catálogo).
  other: {
    google: "notranslate",
  },
  };
}

export default async function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  const [user, contact, locale, navData, hasOffers] = await Promise.all([
    getCurrentUserService(),
    getPublicSiteContact(),
    getServerLocale(),
    // Menús del header (Categorías, Ver marcas, Servicios) resueltos en el
    // servidor: el desplegable no puede depender de un fetch en cliente que
    // se cuelgue y deje el «Cargando» eterno (reporte de Jose, 2026-12-12).
    // Si falla, el header cae a su carga en cliente con reintentos.
    getNavigationData().catch((error) => {
      console.error("[layout] No se pudo precargar la navegación", error);
      return null;
    }),
    // ¿Hay productos en oferta? Sin ofertas el pie no enlaza la
    // sección (auditoría 2026-12-13). Si la consulta falla, se deja
    // el enlace como estaba.
    hasStorefrontOffers().catch((error) => {
      console.error("[layout] No se pudo comprobar si hay ofertas", error);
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
          {user?.actingAs ? (
            <ActAsBanner
              clientName={user.fullName ?? ""}
              clientEmail={user.email}
            />
          ) : null}
          <ConditionalSiteHeader user={user} initialNavData={navData} />
          <StorefrontGlobalBackLink />
          <main
            id="contenido-principal"
            tabIndex={-1}
            className="relative isolate z-0 flex-1"
          >
            <PublicNavigationGuard>{children}</PublicNavigationGuard>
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
