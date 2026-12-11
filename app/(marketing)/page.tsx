import type { Metadata } from "next";
import {
  LandingClosingCta,
  LandingCoursePreview,
  LandingDemoFlashcards,
  LandingDemoPath,
  LandingDemoQuiz,
  LandingDemoTutor,
  LandingForTutors,
  LandingHero,
  LandingLearningLoop,
  LandingMajorSupport,
  LandingFaq,
  LandingProof,
  LandingPricingPreview,
  LandingTutorSupport,
} from "@/components/landing";
import { landingFaqKeys } from "@/components/landing/landing-faq";
import { LocaleMessagesScope } from "@/components/providers/locale-provider";
import { MARKETING_HOME_SECTIONS, MARKETING_NAMESPACES, buildScopedMessages } from "@/lib/i18n/catalogs";
import { getAppLocale, getAppMessages, getTranslations } from "@/lib/i18n/server";
import { getPricingDiscounts } from "@/lib/pricing-settings";
import {
  buildFaqJsonLd,
  buildOrganizationJsonLd,
  buildTutoringServiceJsonLd,
  buildWebsiteJsonLd,
  serializeJsonLd,
} from "@/lib/seo-jsonld";
import { createLocalizedMetadata } from "@/lib/site-metadata";

export async function generateMetadata(): Promise<Metadata> {
  return createLocalizedMetadata({
    path: "/",
    titleKey: "meta.home.title",
    descriptionKey: "meta.home.description",
    keywords: [
      "les tpb itb",
      "les itb",
      "bimbel tpb itb",
      "tutorial tpb itb",
      "les kalkulus itb",
      "les fisika dasar itb",
      "les kimia dasar itb",
      "zyx academy",
    ],
  });
}

export default async function Home() {
  const locale = await getAppLocale();
  const [t, catalogs, initialPricing] = await Promise.all([
    getTranslations("marketing"),
    getAppMessages(locale, MARKETING_NAMESPACES),
    getPricingDiscounts().catch(() => undefined),
  ]);
  const messages = buildScopedMessages(catalogs, { marketing: MARKETING_HOME_SECTIONS });
  const faqEntries = landingFaqKeys.map((key) => ({
    question: t(`${key}.question`),
    answer: t(`${key}.answer`),
  }));
  const structuredData = [
    buildWebsiteJsonLd(locale),
    buildOrganizationJsonLd(locale),
    buildTutoringServiceJsonLd(locale, "/"),
    buildFaqJsonLd(faqEntries),
  ];

  return (
    <LocaleMessagesScope initialLocale={locale} messages={messages}>
    <div className="flex flex-col">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(structuredData) }}
      />
      <LandingHero />
      <LandingCoursePreview />
      <LandingMajorSupport />
      <LandingTutorSupport />
      <LandingLearningLoop />
      <LandingDemoQuiz />
      <LandingDemoTutor />
      <LandingDemoFlashcards />
      <LandingDemoPath />
      <LandingForTutors />
      <LandingProof />
      <LandingPricingPreview initialPricing={initialPricing} />
      <LandingFaq />
      <LandingClosingCta />
    </div>
    </LocaleMessagesScope>
  );
}
