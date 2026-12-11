import type { Metadata } from "next";
import { AboutClient } from "./about-client";
import { getAppLocale, getTranslations } from "@/lib/i18n/server";
import { buildBreadcrumbJsonLd, buildOrganizationJsonLd, serializeJsonLd } from "@/lib/seo-jsonld";
import { createLocalizedMetadata } from "@/lib/site-metadata";

export async function generateMetadata(): Promise<Metadata> {
  return createLocalizedMetadata({
    path: "/about",
    titleKey: "meta.about.title",
    descriptionKey: "meta.about.description",
    keywords: ["zyx academy", "tutor tpb itb", "tentang zyx academy", "les tpb itb"],
  });
}

export default async function AboutPage() {
  const [locale, t] = await Promise.all([getAppLocale(), getTranslations("marketing")]);
  const structuredData = [
    buildBreadcrumbJsonLd(locale, [
      { name: t("nav.home"), path: "/" },
      { name: t("nav.about"), path: "/about" },
    ]),
    buildOrganizationJsonLd(locale),
  ];

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(structuredData) }}
      />
      <AboutClient />
    </>
  );
}
