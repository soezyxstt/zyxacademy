import { notFound } from "next/navigation";
import { CourseSummaryFixture } from "./fixture-client";
import { LocaleProvider } from "@/components/providers/locale-provider";
import { loadMessages } from "@/lib/i18n/catalogs";

export default async function CourseSummaryFixturePage({ searchParams }: { searchParams: Promise<{ locale?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  const { locale } = await searchParams;
  const resolvedLocale = locale === "en" ? "en" : "id";
  return (
    <LocaleProvider initialLocale={resolvedLocale} initialMessages={await loadMessages(resolvedLocale)}>
      <CourseSummaryFixture />
    </LocaleProvider>
  );
}
