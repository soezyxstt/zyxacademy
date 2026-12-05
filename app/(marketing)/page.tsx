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
import { getAppLocale, getTranslations } from "@/lib/i18n/server";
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
  const [locale, t] = await Promise.all([getAppLocale(), getTranslations("marketing")]);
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
      <LandingPricingPreview />
      <LandingFaq />
      <LandingClosingCta />
    </div>
  );
}
