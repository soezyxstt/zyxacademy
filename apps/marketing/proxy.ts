import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { stripPublicLocalePrefix } from "../../lib/public-locale-routes";

function getLmsUrl(): string {
  return (process.env.NEXT_PUBLIC_LMS_URL || process.env.NEXT_PUBLIC_APP_URL || "https://app.zyxacademy.com").replace(/\/+$/, "");
}

// Mirrors the LMS proxy native shell detection, kept local so this app never
// imports account code.
function isNativeUserAgent(userAgent: string | null | undefined): boolean {
  if (!userAgent) return false;
  return /\bZyx(?:Mobile|Desktop)App\//i.test(userAgent);
}

const NATIVE_MARKETING_EXACT_PATHS = new Set(["/", "/about", "/download", "/plans", "/testimonial", "/blog", "/demo"]);

// First segments owned by the LMS app, mirroring the redirect routes in
// next.config.ts. A locale-prefixed hit on the marketing host (for example
// /en/sign-in) redirects into the LMS instead of falling through to a 404,
// because the finite public locale map only strips marketing routes.
const LMS_FIRST_SEGMENTS = new Set([
  "sign-in",
  "sign-up",
  "sign-out",
  "unsubscribe",
  "dashboard",
  "courses",
  "admin",
  "tutor",
  "calendar",
  "discussions",
  "profile",
  "settings",
  "mcp",
  "offline",
  "coding",
  "tautan",
]);

function isNativeMarketingRedirectPath(pathname: string): boolean {
  const trimmed = pathname.length > 1 ? pathname.replace(/\/+$/, "") || "/" : pathname;
  const normalized = trimmed.replace(/^\/(?:id|en)(?=\/|$)/, "") || "/";
  if (NATIVE_MARKETING_EXACT_PATHS.has(normalized)) return true;
  return normalized.startsWith("/blog/") || normalized.startsWith("/demo/");
}

function isDocumentGetNavigation(request: NextRequest): boolean {
  if (request.method !== "GET") return false;
  if (request.headers.get("rsc")) return false;
  if (request.headers.get("next-router-prefetch")) return false;
  const purpose = request.headers.get("purpose") ?? request.headers.get("sec-purpose");
  if (purpose?.toLowerCase().includes("prefetch")) return false;
  return true;
}

export function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const requestHeaders = new Headers(request.headers);
  requestHeaders.delete("x-app-locale");

  const localePrefix = stripPublicLocalePrefix(pathname);
  const strippedPath = localePrefix?.path ?? pathname;

  // Native shells never land on marketing; send them into the LMS app entry.
  if (isNativeUserAgent(request.headers.get("user-agent")) && isNativeMarketingRedirectPath(pathname) && isDocumentGetNavigation(request)) {
    const destination = new URL(`${getLmsUrl()}/api/entry-redirect`);
    destination.searchParams.set("native", "1");
    return NextResponse.redirect(destination, 307);
  }

  // The interactive demo lives on the LMS origin.
  if (strippedPath === "/demo" || strippedPath.startsWith("/demo/")) {
    const suffix = strippedPath.slice("/demo".length);
    const destination = new URL(`${getLmsUrl()}/demo${suffix}`);
    destination.search = request.nextUrl.search;
    return NextResponse.redirect(destination, 307);
  }

  // Locale-prefixed LMS routes have no public locale strip result, so send
  // them to the LMS origin with the prefix removed.
  if (!localePrefix) {
    const prefixed = pathname.match(/^\/(id|en)(\/.*)?$/);
    const remainder = prefixed?.[2] ?? "";
    const firstSegment = remainder.split("/").filter(Boolean)[0];
    if (prefixed && firstSegment && LMS_FIRST_SEGMENTS.has(firstSegment)) {
      const destination = new URL(`${getLmsUrl()}${remainder}`);
      destination.search = request.nextUrl.search;
      if (
        (firstSegment === "sign-in" || firstSegment === "sign-up") &&
        !destination.searchParams.has("locale")
      ) {
        destination.searchParams.set("locale", prefixed[1]);
      }
      return NextResponse.redirect(destination, 307);
    }
  }

  if (localePrefix) {
    requestHeaders.set("x-app-locale", localePrefix.locale);
    const destination = new URL(request.url);
    destination.pathname = localePrefix.path;
    return NextResponse.rewrite(destination, { request: { headers: requestHeaders } });
  }

  return NextResponse.next({ request: { headers: requestHeaders } });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|map)$).*)"],
};
