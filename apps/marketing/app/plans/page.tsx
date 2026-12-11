import type { Metadata } from "next";
import { getAppLocale, getTranslations } from "@/lib/i18n/server";
import { buildBreadcrumbJsonLd, buildTutoringServiceJsonLd, serializeJsonLd } from "@/lib/seo-jsonld";
import { createLocalizedMetadata } from "@/lib/site-metadata";
import PlansClient from "./plans-client";

export async function generateMetadata(): Promise<Metadata> {
  return createLocalizedMetadata({
    path: "/plans",
    titleKey: "meta.plans.title",
    descriptionKey: "meta.plans.description",
    keywords: [
      "harga les tpb itb",
      "biaya les tpb itb",
      "paket les itb",
      "tutorial tpb itb",
      "zyx academy plans",
    ],
  });
}

export default async function PlansPage() {
  const [locale, t] = await Promise.all([getAppLocale(), getTranslations("marketing")]);
  const structuredData = [
    buildBreadcrumbJsonLd(locale, [
      { name: t("nav.home"), path: "/" },
      { name: t("plans.title"), path: "/plans" },
    ]),
    buildTutoringServiceJsonLd(locale, "/plans"),
  ];

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(structuredData) }}
      />
      <PlansClient />
    </>
  );
}
