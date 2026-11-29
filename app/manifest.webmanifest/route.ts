import type { MetadataRoute } from "next";
import { resolveAuthBaseUrl } from "@/lib/auth-site-url";
import { getRelatedAndroidApplication, resolveForwardedRequestOrigin } from "@/lib/well-known/mobile-links";
import { getAppLocale, getTranslations } from "@/lib/i18n/server";
import { APP_MANIFEST_ID, APP_MANIFEST_SCOPE, getLocalizedManifestStartUrl } from "@/lib/i18n/manifest";

export async function GET(request: Request) {
  const requestOrigin = resolveForwardedRequestOrigin(
    new URL(request.url).origin,
    request.headers.get("x-forwarded-proto"),
    request.headers.get("x-forwarded-host"),
  );
  const relatedAndroid = getRelatedAndroidApplication({
    requestOrigin,
    configuredOrigin: resolveAuthBaseUrl(),
    environment: process.env.ZYX_ENVIRONMENT,
  });
  const [locale, t] = await Promise.all([getAppLocale(), getTranslations("core")]);
  // Next's Manifest type requires a store URL; Android Chrome needs only the
  // verified Play package identifier, including for sideloaded nightly builds.
  const manifest: Omit<MetadataRoute.Manifest, "related_applications"> & {
    related_applications?: Array<NonNullable<typeof relatedAndroid>>;
  } = {
    name: "Zyx Academy",
    short_name: "Zyx",
    description: t("site.description"),
    lang: locale,
    id: APP_MANIFEST_ID,
    scope: APP_MANIFEST_SCOPE,
    start_url: getLocalizedManifestStartUrl(locale),
    display: "standalone",
    ...(relatedAndroid ? { related_applications: [relatedAndroid] } : {}),
    background_color: "#ffffff",
    theme_color: "#1a2744",
    icons: [
      {
        src: "/brand/zyx-app-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/brand/zyx-app-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/zyx-maskable-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/icons/zyx-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
  return Response.json(manifest, { headers: { "Content-Type": "application/manifest+json" } });
}
