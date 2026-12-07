/**
 * Marketing-only environment shim.
 *
 * The standalone marketing app has zero database, auth, and storage secrets.
 * Shared root components import `@/lib/env`; the marketing tsconfig maps that
 * specifier here so no server secret validation ever runs in this app.
 * Only public brand and origin values are read, with the same defaults the
 * LMS app uses for brand links.
 */
export interface MarketingEnv {
  [key: string]: string | undefined;
  NEXT_PUBLIC_BRAND_EMAIL: string;
  NEXT_PUBLIC_BRAND_INSTAGRAM: string;
  NEXT_PUBLIC_BRAND_TIKTOK: string;
}

export const env: MarketingEnv = {
  NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_SITE_URL || "",
  NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || "",
  NEXT_PUBLIC_LMS_URL: process.env.NEXT_PUBLIC_LMS_URL || "",
  NEXT_PUBLIC_SENTRY_DSN: process.env.NEXT_PUBLIC_SENTRY_DSN,
  NEXT_PUBLIC_DESMOS_API_KEY: process.env.NEXT_PUBLIC_DESMOS_API_KEY,
  NEXT_PUBLIC_WHATSAPP_NUMBER: process.env.NEXT_PUBLIC_WHATSAPP_NUMBER,
  WHATSAPP_ADMIN_NUMBER: process.env.WHATSAPP_ADMIN_NUMBER,
  NEXT_PUBLIC_BRAND_EMAIL: process.env.NEXT_PUBLIC_BRAND_EMAIL || "contact@zyxacademy.com",
  NEXT_PUBLIC_BRAND_INSTAGRAM: process.env.NEXT_PUBLIC_BRAND_INSTAGRAM || "https://instagram.com/zyx_academy",
  NEXT_PUBLIC_BRAND_TIKTOK: process.env.NEXT_PUBLIC_BRAND_TIKTOK || "https://tiktok.com/@zyx_academy",
  NEXT_PUBLIC_STAGING_MEDIA_ORIGIN: process.env.NEXT_PUBLIC_STAGING_MEDIA_ORIGIN,
  NEXT_PUBLIC_RELEASE_CHANNEL: process.env.NEXT_PUBLIC_RELEASE_CHANNEL,
  NEXT_PUBLIC_REALTIME_URL: process.env.NEXT_PUBLIC_REALTIME_URL,
  CODING_BROWSER_PROVIDER: process.env.CODING_BROWSER_PROVIDER,
  FLY_BROWSER_URL: process.env.FLY_BROWSER_URL,
  CF_ACCOUNT_ID: process.env.CF_ACCOUNT_ID,
  ZYX_ENVIRONMENT: process.env.ZYX_ENVIRONMENT,
};

export function getLmsUrl(): string {
  return (process.env.NEXT_PUBLIC_LMS_URL || process.env.NEXT_PUBLIC_APP_URL || "https://app.zyxacademy.com").replace(/\/+$/, "");
}

export function getMarketingSiteUrl(): string {
  return (
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    (process.env.NEXT_PUBLIC_VERCEL_URL ? `https://${process.env.NEXT_PUBLIC_VERCEL_URL}` : "https://www.zyxacademy.com")
  ).replace(/\/+$/, "");
}
