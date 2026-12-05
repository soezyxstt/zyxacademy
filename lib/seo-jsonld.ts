import { env } from "@/lib/env";
import type { Locale } from "@/lib/i18n/locale";
import { marketingFounders } from "@/lib/marketing-founders";
import { localizedPublicPath } from "@/lib/public-locale-routes";
import { getSiteBaseUrl, siteName, siteOgImage } from "@/lib/site";

export type JsonLdNode = Record<string, unknown>;

export function serializeJsonLd(payload: JsonLdNode | JsonLdNode[]): string {
  return JSON.stringify(payload).replace(/</g, "\\u003c");
}

function absoluteUrl(pathOrUrl: string): string {
  if (pathOrUrl.startsWith("http://") || pathOrUrl.startsWith("https://")) return pathOrUrl;
  const baseUrl = getSiteBaseUrl();
  return `${baseUrl}${pathOrUrl.startsWith("/") ? "" : "/"}${pathOrUrl}`;
}

export function buildOrganizationJsonLd(locale: Locale): JsonLdNode {
  const baseUrl = getSiteBaseUrl();
  const sameAs = [env.NEXT_PUBLIC_BRAND_INSTAGRAM, env.NEXT_PUBLIC_BRAND_TIKTOK].filter(
    (url): url is string => Boolean(url),
  );
  const description =
    locale === "en"
      ? "Structured TPB and second-year ITB tutoring and study platform built by ITB students and academic assistants."
      : "Layanan les TPB ITB, tutorial tatap muka, dan platform belajar terstruktur untuk mahasiswa ITB tahun pertama dan kedua.";

  return {
    "@context": "https://schema.org",
    "@type": "EducationalOrganization",
    "@id": `${baseUrl}/#organization`,
    name: siteName,
    alternateName: ["Zyx", "Zyx Academy ITB", "Les TPB ITB Zyx Academy"],
    url: baseUrl,
    logo: absoluteUrl("/brand/zyx-app-512.png"),
    image: absoluteUrl(siteOgImage),
    description,
    email: env.NEXT_PUBLIC_BRAND_EMAIL,
    ...(sameAs.length ? { sameAs } : {}),
    address: {
      "@type": "PostalAddress",
      addressLocality: "Bandung",
      addressRegion: "Jawa Barat",
      addressCountry: "ID",
    },
    areaServed: [
      { "@type": "City", name: "Bandung" },
      { "@type": "Country", name: "Indonesia" },
    ],
    audience: {
      "@type": "EducationalAudience",
      educationalRole: "student",
      audienceType: locale === "en" ? "First- and second-year ITB undergraduate students" : "Mahasiswa S1 ITB tahun pertama (TPB) dan tingkat kedua",
    },
    knowsAbout: [
      "TPB ITB",
      "Les TPB ITB",
      "Les ITB",
      "Tutorial TPB ITB",
      "Kalkulus ITB",
      "Matematika IA ITB",
      "Matematika IIA ITB",
      "Fisika Dasar IA ITB",
      "Fisika Dasar IIA ITB",
      "Kimia Dasar IA ITB",
      "Kimia Dasar IIA ITB",
      "Berpikir Komputasional ITB",
      "Aljabar Linear",
      "Matematika Rekayasa",
    ],
    founder: marketingFounders.map((founder) => ({
      "@type": "Person",
      name: founder.name,
      sameAs: [
        "website" in founder.socials ? founder.socials.website : undefined,
        founder.socials.linkedin,
        founder.socials.instagram,
      ].filter(Boolean),
    })),
  };
}

export function buildWebsiteJsonLd(locale: Locale): JsonLdNode {
  const baseUrl = getSiteBaseUrl();
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `${baseUrl}/#website`,
    name: siteName,
    alternateName: ["Zyx", "Zyx Academy", "Les TPB ITB Zyx Academy"],
    url: baseUrl,
    inLanguage: locale === "en" ? "en-US" : "id-ID",
    publisher: { "@id": `${baseUrl}/#organization` },
  };
}

export function buildFaqJsonLd(items: ReadonlyArray<{ question: string; answer: string }>): JsonLdNode {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer,
      },
    })),
  };
}

export function buildBreadcrumbJsonLd(
  locale: Locale,
  items: ReadonlyArray<{ name: string; path: string }>,
): JsonLdNode {
  const baseUrl = getSiteBaseUrl();
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => {
      const localized = localizedPublicPath(locale, item.path) ?? item.path;
      return {
        "@type": "ListItem",
        position: index + 1,
        name: item.name,
        item: `${baseUrl}${localized}`,
      };
    }),
  };
}

export function buildTutoringServiceJsonLd(locale: Locale, path: string): JsonLdNode {
  const baseUrl = getSiteBaseUrl();
  const localized = localizedPublicPath(locale, path) ?? path;
  const isEn = locale === "en";
  return {
    "@context": "https://schema.org",
    "@type": "Service",
    name: isEn ? "ITB TPB and Second-Year Tutoring" : "Les TPB ITB dan Tutorial Kuliah Tingkat 2",
    serviceType: isEn ? "University Academic Tutoring" : "Les dan Tutorial Kuliah TPB ITB",
    url: `${baseUrl}${localized}`,
    description: isEn
      ? "Structured TPB and second-year ITB tutoring covering Calculus, Basic Physics, Basic Chemistry, Computational Thinking, and major courses with in-person tutorials and study platform access."
      : "Program les TPB ITB dan tingkat 2 untuk Matematika I/II, Fisika Dasar I/II, Kimia Dasar I/II, Berpikir Komputasional, serta mata kuliah jurusan dengan tutorial tatap muka dan platform belajar.",
    provider: { "@id": `${baseUrl}/#organization` },
    areaServed: [
      { "@type": "City", name: "Bandung" },
      { "@type": "Country", name: "Indonesia" },
    ],
    audience: {
      "@type": "EducationalAudience",
      educationalRole: "student",
      audienceType: isEn ? "ITB undergraduate students" : "Mahasiswa S1 ITB",
    },
    hasOfferCatalog: {
      "@type": "OfferCatalog",
      name: isEn ? "Zyx Academy Study Plans" : "Paket Belajar Zyx Academy",
      itemListElement: [
        {
          "@type": "Offer",
          itemOffered: {
            "@type": "Service",
            name: isEn ? "Free Access" : "Paket Free",
            description: isEn
              ? "First chapter of every course with articles, read-only Diktat, quizzes, flashcards, and 5 Zyra AI questions per day."
              : "Bab pertama di setiap mata kuliah, termasuk Artikel, Diktat baca di situs, kuis, flashcard, dan 5 pertanyaan Zyra per hari.",
          },
          price: "0",
          priceCurrency: "IDR",
        },
        {
          "@type": "Offer",
          itemOffered: {
            "@type": "Service",
            name: isEn ? "Minimal Plan (Self-Study)" : "Paket Minimal (Belajar Mandiri)",
            description: isEn
              ? "Full semester platform access with syllabus-aligned materials, question bank, complete Diktat, daily and weekly quizzes, and exam simulations."
              : "Akses platform penuh satu semester dengan bank materi dan soal, solusi soal, diktat lengkap, kuis harian dan mingguan, serta simulasi ujian.",
          },
        },
        {
          "@type": "Offer",
          itemOffered: {
            "@type": "Service",
            name: isEn ? "Essential Plan (15 In-Person Tutorials)" : "Paket Essential (15 Sesi Tutorial Tatap Muka)",
            description: isEn
              ? "All Minimal platform features plus video explanations and 15 in-person tutorial sessions per semester with ITB tutors."
              : "Semua fitur Minimal ditambah video pembahasan soal dan 15 sesi les tatap muka bersama tutor ITB per semester.",
          },
        },
        {
          "@type": "Offer",
          itemOffered: {
            "@type": "Service",
            name: isEn ? "Premium Plan (30 In-Person Tutorials + Consultation)" : "Paket Premium (30 Sesi Tutorial Tatap Muka + Konsultasi)",
            description: isEn
              ? "All Essential features plus on-demand assignment consultation and 30 total in-person tutorials per semester."
              : "Semua fitur Essential ditambah konsultasi tugas kuliah sesuai kebutuhan dan total 30 sesi tatap muka per semester.",
          },
        },
      ],
    },
  };
}

export function buildBlogPostingJsonLd(params: {
  slug: string;
  title: string;
  description: string;
  image?: string | null;
  authorName: string;
  publishedAt?: Date | null;
  updatedAt?: Date | null;
  tags?: string[] | null;
  locale: Locale;
}): JsonLdNode {
  const baseUrl = getSiteBaseUrl();
  const url = `${baseUrl}/blog/${params.slug}`;
  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: params.title,
    description: params.description,
    url,
    mainEntityOfPage: {
      "@type": "WebPage",
      "@id": url,
    },
    image: [absoluteUrl(params.image || siteOgImage)],
    author: {
      "@type": "Person",
      name: params.authorName,
    },
    publisher: {
      "@type": "Organization",
      "@id": `${baseUrl}/#organization`,
      name: siteName,
      logo: {
        "@type": "ImageObject",
        url: absoluteUrl("/brand/zyx-app-512.png"),
      },
    },
    ...(params.publishedAt ? { datePublished: params.publishedAt.toISOString() } : {}),
    ...(params.updatedAt || params.publishedAt
      ? { dateModified: (params.updatedAt ?? params.publishedAt)!.toISOString() }
      : {}),
    ...(params.tags?.length ? { keywords: params.tags.join(", ") } : {}),
    inLanguage: params.locale === "en" ? "en-US" : "id-ID",
  };
}
