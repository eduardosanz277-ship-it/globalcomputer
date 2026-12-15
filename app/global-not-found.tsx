import type { Metadata } from "next";
import { Inter, Outfit, Roboto } from "next/font/google";
import Image from "next/image";
import Link from "next/link";
import "./globals.css";
import { buttonVariants } from "@/components/ui/button-variants";
import { cn } from "@/utils/cn";

/**
 * 404 global con marca (hallazgo crítico de la revisión UI 2026-12-14):
 * las URLs de nivel raíz que no caen en ningún árbol ((main) ni (pub))
 * mostraban el 404 de fábrica de Next («404 | This page could not be
 * found»), sin encabezado, sin pie y sin camino de vuelta. Como este
 * archivo vive fuera de los dos layouts raíz, es autónomo: define su
 * propio <html>/<body>, importa los estilos globales y las fuentes, y
 * no depende del proveedor i18n (por eso el texto va en EN con su línea
 * en ES debajo, sin LocalizedText). La cabecera replica la repisa y la
 * franja azul de navegación del sitio para que el cliente reconozca la
 * tienda y tenga salidas claras.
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
  weight: ["300", "400", "500", "700"],
  variable: "--font-roboto",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Page not found | Global Computers USA",
};

const NAV_LINKS = [
  { href: "/", en: "Home", es: "Inicio" },
  { href: "/products", en: "Catalog", es: "Catálogo" },
  { href: "/services", en: "Services", es: "Servicios" },
  { href: "/contact", en: "Contact", es: "Contacto" },
] as const;

export default function GlobalNotFound() {
  return (
    <html
      lang="en"
      className={cn(fontSans.variable, fontDisplay.variable, fontRoboto.variable)}
    >
      <body className="flex min-h-screen flex-col bg-background font-sans text-foreground antialiased">
        <header className="bg-background">
          <div className="mx-auto flex w-full max-w-7xl items-center gap-3 px-4 py-3 sm:px-6 lg:px-8">
            <Link href="/" className="flex items-center gap-3">
              <Image
                src="/logos/logo.png"
                alt="Global Computers USA"
                width={44}
                height={44}
                className="h-11 w-11 object-contain"
                priority
              />
              <span className="leading-tight">
                <span className="block font-display text-lg font-bold tracking-tight text-foreground">
                  Global Computers USA
                </span>
                <span className="block text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground">
                  Security and surveillance solutions
                </span>
              </span>
            </Link>
          </div>
          <nav aria-label="Main" className="bg-primary">
            <div className="mx-auto flex w-full max-w-7xl items-center gap-1 px-4 sm:px-6 lg:px-8">
              {NAV_LINKS.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="inline-flex h-10 items-center px-3 font-roboto text-[15px] font-light text-primary-foreground transition hover:bg-white/10"
                >
                  {item.en}
                </Link>
              ))}
            </div>
          </nav>
        </header>

        <main className="flex-1">
          <div className="mx-auto flex max-w-3xl flex-col items-center px-4 py-16 text-center sm:px-6 sm:py-24">
            <p className="font-display text-sm font-semibold uppercase tracking-[0.22em] text-primary">
              Global Computers USA
            </p>
            <h1 className="mt-4 font-display text-4xl font-bold tracking-tight text-foreground sm:text-5xl">
              404
            </h1>
            <p className="mt-4 text-pretty text-base leading-relaxed text-muted-foreground sm:text-lg">
              The page you are looking for does not exist or has moved. The
              product may no longer be available, or the link may have a typo.
            </p>
            <p className="mt-2 text-pretty text-sm leading-relaxed text-muted-foreground sm:text-base">
              La página que buscas no existe o se movió. Puede que el producto
              ya no esté disponible o que el enlace tenga un error.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link
                href="/products"
                className={cn(
                  buttonVariants({ size: "lg" }),
                  "rounded-xl px-6 font-semibold",
                )}
              >
                Browse the catalog
              </Link>
              <Link
                href="/"
                className={cn(
                  buttonVariants({ variant: "outline", size: "lg" }),
                  "rounded-xl px-6 font-semibold",
                )}
              >
                Go to the home page
              </Link>
            </div>
            <p className="mt-10 text-sm text-muted-foreground">
              Need help? Call us at (786) 395-1076, Monday to Friday, 8 AM to
              5 PM. · ¿Necesitas ayuda? Llámanos al (786) 395-1076, de lunes a
              viernes de 8 AM a 5 PM.
            </p>
          </div>
        </main>

        <footer className="bg-[#101216] text-sm text-[#b9bdc4]">
          <div className="mx-auto flex w-full max-w-7xl flex-col items-center gap-1 px-4 py-6 text-center sm:px-6 lg:px-8">
            <p>© 2026 Global Computers USA. All rights reserved.</p>
            <p>11629 SW 216th St, Miami, FL 33170 · +1 (786) 395-1076</p>
          </div>
        </footer>
      </body>
    </html>
  );
}
