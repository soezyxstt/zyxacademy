import { isSupportedAppDeepLinkPath } from "./deep-links";
import { getNativeRuntime, isNativeShellUserAgent } from "./runtime";

import { androidPackageForSite, type ZyxAndroidPackage } from "./android-app-registration";

type RelatedApp = { id?: string; platform?: string };
type RelatedAppsNavigator = Navigator & { getInstalledRelatedApps?: () => Promise<RelatedApp[]> };

export function selectInstalledAndroidApp(relatedApps: readonly RelatedApp[], origin: string): ZyxAndroidPackage | null {
  const expected = androidPackageForSite(origin);
  return expected && relatedApps.some(app => app?.platform === "play" && app.id === expected) ? expected : null;
}

function safeBrowserPath(pathname: string): boolean {
  return pathname.startsWith("/") && !pathname.includes("//") && !/[^A-Za-z0-9/_-]/.test(pathname);
}

export function resolveOpenAppPath(pathname: string): string {
  if (!safeBrowserPath(pathname)) return "/dashboard";
  if (isSupportedAppDeepLinkPath(pathname)) return pathname;
  if (pathname.startsWith("/admin/")) return "/admin";
  if (pathname.startsWith("/tutor/")) return "/tutor";
  return "/dashboard";
}

/** Launch only after a user taps the affordance. The fallback keeps the current website open. */
export function buildOpenInstalledAppHref(origin: string, pathname: string, androidPackage: ZyxAndroidPackage): string | null {
  if (androidPackageForSite(origin) !== androidPackage) return null;
  const target = resolveOpenAppPath(pathname);
  const fallback = new URL(safeBrowserPath(pathname) ? pathname : target, origin).href;
  return `intent://${target.slice(1)}#Intent;scheme=${androidPackage};package=${androidPackage};S.browser_fallback_url=${encodeURIComponent(fallback)};end`;
}

export async function detectInstalledZyxAndroidApp(): Promise<ZyxAndroidPackage | null> {
  if (typeof window === "undefined" || window.self !== window.top || !window.isSecureContext
    || getNativeRuntime() !== "web" || isNativeShellUserAgent(navigator.userAgent)) return null;
  if (!androidPackageForSite(location.origin)) return null;
  try {
    const relatedApps = await (navigator as RelatedAppsNavigator).getInstalledRelatedApps?.();
    return Array.isArray(relatedApps) ? selectInstalledAndroidApp(relatedApps, location.origin) : null;
  } catch {
    return null;
  }
}
