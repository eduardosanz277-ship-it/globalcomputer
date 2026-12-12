import type { Metadata } from "next";
import { ImageSearchClient } from "@/components/store/ImageSearchClient";
import { getServerLocale } from "@/lib/i18n/server-locale";
import { translate } from "@/lib/i18n/get-translation";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale();
  return {
    title: translate(locale, "storefront.imageSearch.pageTitle"),
    description: translate(locale, "storefront.imageSearch.pageSubtitle"),
    alternates: { canonical: "/image-search" },
  };
}

export default async function ImageSearchPage() {
  const locale = await getServerLocale();
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:py-12">
      <h1 className="text-2xl font-bold text-foreground sm:text-3xl">
        {translate(locale, "storefront.imageSearch.pageTitle")}
      </h1>
      <p className="mt-2 max-w-2xl text-sm text-muted-foreground sm:text-base">
        {translate(locale, "storefront.imageSearch.pageSubtitle")}
      </p>
      <div className="mt-6">
        <ImageSearchClient />
      </div>
    </div>
  );
}
