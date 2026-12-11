import { publicMediaUrl } from "@/lib/storage/public-media";
import {
  isSplitMarketingOrigin,
  normalizeOriginUrl,
  resolveConfiguredLmsBaseUrl,
  resolveConfiguredMarketingBaseUrl,
} from "@/lib/public-origin";

export const siteName = "Zyx Academy";

export const siteDescription =
  "Les TPB ITB dan tutorial kuliah tingkat 2 bersama tutor ITB, lengkap dengan modul sesuai silabus, diktat, bank soal, kuis, flashcard, dan AI Zyra.";

export const siteOgImage = publicMediaUrl("siteOgImage");

export function getSiteBaseUrl(): string {
  return (
    process.env.NEXT_PUBLIC_APP_URL ||
    (process.env.NEXT_PUBLIC_VERCEL_URL
      ? `https://${process.env.NEXT_PUBLIC_VERCEL_URL}`
      : "https://www.zyxacademy.com")
  ).replace(/\/+$/, "");
}

/** Marketing origin when NEXT_PUBLIC_MARKETING_URL is set, else the site origin. */
export function getConfiguredMarketingBaseUrl(): string | undefined {
  return resolveConfiguredMarketingBaseUrl();
}

/** LMS origin when NEXT_PUBLIC_LMS_URL is set, else the site origin. */
export function getConfiguredLmsBaseUrl(): string | undefined {
  return resolveConfiguredLmsBaseUrl();
}

export function getMarketingBaseUrl(): string {
  return getConfiguredMarketingBaseUrl() ?? getSiteBaseUrl();
}

export function getLmsBaseUrl(): string {
  return getConfiguredLmsBaseUrl() ?? getSiteBaseUrl();
}

/**
 * True in split deployments where the marketing origin is configured and
 * differs from this app origin. False in single origin deployments.
 */
export function isSplitSiteDeployment(): boolean {
  const appOrigin = normalizeOriginUrl(process.env.NEXT_PUBLIC_APP_URL) ?? getSiteBaseUrl();
  return isSplitMarketingOrigin(appOrigin);
}

export function pageTitle(segment?: string) {
  if (!segment) return siteName;
  const trimmed = segment.trim();
  if (trimmed === siteName) return siteName;
  if (trimmed.endsWith(`· ${siteName}`) || trimmed.endsWith(`- ${siteName}`)) return trimmed;
  return `${trimmed} · ${siteName}`;
}

import type { Metadata } from "next";
import type { Locale } from "@/lib/i18n/locale";
import { PUBLIC_LOCALE_ROUTES, localizedPublicPath } from "@/lib/public-locale-routes";

export interface CreateMetadataOptions {
  title?: string;
  description?: string;
  keywords?: string[];
  path?: string;
  image?: string;
  type?: "website" | "article";
  noIndex?: boolean;
  locale?: Locale;
  translated?: boolean;
}

export function createMetadata({
  title,
  description = siteDescription,
  keywords,
  path,
  image = siteOgImage,
  type = "website",
  noIndex = false,
  locale = "id",
  translated = false,
}: CreateMetadataOptions = {}): Metadata {
  const fullTitle = pageTitle(title);
  const baseUrl = getSiteBaseUrl();
  const localizedPath = path && translated ? localizedPublicPath(locale, path) : null;
  const canonicalPath = localizedPath ?? path;
  const canonicalUrl = canonicalPath
    ? (canonicalPath.startsWith("http") ? canonicalPath : `${baseUrl}${canonicalPath.startsWith("/") ? "" : "/"}${canonicalPath}`)
    : undefined;
  const imageUrl = image.startsWith("http")
    ? image
    : `${baseUrl}${image.startsWith("/") ? "" : "/"}${image}`;
  const isTranslatedPublicRoute = Boolean(
    translated && path && PUBLIC_LOCALE_ROUTES.includes(path as (typeof PUBLIC_LOCALE_ROUTES)[number]),
  );
  const idUrl = isTranslatedPublicRoute && path ? `${baseUrl}${localizedPublicPath("id", path)}` : undefined;
  const enUrl = isTranslatedPublicRoute && path ? `${baseUrl}${localizedPublicPath("en", path)}` : undefined;

  return {
    title: fullTitle,
    description,
    ...(keywords?.length ? { keywords } : {}),
    openGraph: {
      title: fullTitle,
      description,
      siteName,
      locale: locale === "en" ? "en_US" : "id_ID",
      ...(isTranslatedPublicRoute ? { alternateLocale: [locale === "en" ? "id_ID" : "en_US"] } : {}),
      type,
      ...(canonicalUrl ? { url: canonicalUrl } : {}),
      images: [
        {
          url: imageUrl,
          width: 1200,
          height: 630,
          alt: fullTitle,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: fullTitle,
      description,
      images: [imageUrl],
    },
    robots: noIndex
      ? { index: false, follow: false }
      : {
          index: true,
          follow: true,
          googleBot: {
            index: true,
            follow: true,
            "max-video-preview": -1,
            "max-image-preview": "large",
            "max-snippet": -1,
          },
        },
    ...(isTranslatedPublicRoute && idUrl && enUrl
      ? {
          alternates: {
            canonical: canonicalUrl,
            languages: {
              id: idUrl,
              en: enUrl,
              "x-default": idUrl,
            },
          },
        }
      : canonicalUrl
        ? { alternates: { canonical: canonicalUrl } }
        : {}),
  };
}

