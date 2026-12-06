import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { DocsArticleView } from "@/components/docs/docs-article-view";
import { TranslatedText } from "@/components/i18n/translated-text";
import { Skeleton } from "@/components/ui/skeleton";
import { getAppLocale, getTranslations } from "@/lib/i18n/server";
import { getTutorDocs } from "@/lib/docs";
import { pageTitle } from "@/lib/site";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const [{ slug }, locale, t] = await Promise.all([
    params,
    getAppLocale(),
    getTranslations("tutor.docs"),
  ]);
  const doc = getTutorDocs(locale).find((item) => item.slug === slug);
  return {
    title: pageTitle(doc ? `${doc.title} | ${t("title")}` : t("title")),
    description: doc?.summary,
  };
}

function TutorDocFallback() {
  return (
    <div role="status" className="max-w-3xl space-y-(--reading-section-gap)">
      <TranslatedText namespace="tutor.quizForm" messageKey="loading" className="sr-only" />
      <div className="space-y-3">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-7 w-80 max-w-full" />
      </div>
      <Skeleton className="h-4 w-4/5" />
      {[0, 1].map((section) => (
        <div key={section} className="space-y-3">
          <Skeleton className="h-5 w-48" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-3/4" />
        </div>
      ))}
    </div>
  );
}

async function TutorDocContent({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const [{ slug }, locale, t] = await Promise.all([
    params,
    getAppLocale(),
    getTranslations("tutor.docs"),
  ]);
  const docs = getTutorDocs(locale);
  const doc = docs.find((item) => item.slug === slug);
  if (!doc) notFound();

  return (
    <DocsArticleView
      doc={doc}
      docs={docs}
      surface="tutor"
      locale={locale}
      allDocsLabel={t("allDocs")}
      previousLabel={t("previous")}
      nextLabel={t("next")}
      quickLinksLabel={t("quickLinks")}
    />
  );
}

export default function TutorDocPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return (
    <Suspense fallback={<TutorDocFallback />}>
      <TutorDocContent params={params} />
    </Suspense>
  );
}
