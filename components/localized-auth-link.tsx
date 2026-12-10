"use client";

import Link, { type LinkProps } from "next/link";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { useAppLocale } from "@/lib/i18n/client";
import { withAuthLocale } from "@/lib/i18n/auth-locale-url";
import { normalizeOriginUrl, resolveConfiguredLmsBaseUrl } from "@/lib/public-origin";

type Props = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> &
  Pick<LinkProps, "replace" | "scroll" | "prefetch"> & {
    href: string;
    children: ReactNode;
  };

/** Adds a bounded locale hint for the auth screens without saving a preference. */
export function LocalizedAuthLink({ href, children, prefetch = false, ...props }: Props) {
  const { locale } = useAppLocale();
  const localizedHref = withAuthLocale(href, locale);
  const lmsOrigin = resolveConfiguredLmsBaseUrl();
  const currentOrigin =
    (typeof window !== "undefined" ? window.location.origin : undefined) ??
    normalizeOriginUrl(process.env.NEXT_PUBLIC_APP_URL) ??
    "http://localhost:3000";
  const resolvedHref =
    lmsOrigin && lmsOrigin !== currentOrigin && !/^https?:\/\//i.test(localizedHref)
      ? `${lmsOrigin}${localizedHref.startsWith("/") ? localizedHref : `/${localizedHref}`}`
      : localizedHref;
  return (
    <Link href={resolvedHref} prefetch={prefetch} {...props}>
      {children}
    </Link>
  );
}
