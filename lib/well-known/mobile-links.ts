/**
 * lib/well-known/mobile-links.ts
 *
 * Pure builders for Android Digital Asset Links (`/.well-known/assetlinks.json`)
 * and Apple App Site Association (`/.well-known/apple-app-site-association`).
 */

import expoStagingAppLinks from "../../packages/native-session/expo-staging-app-links.json";
import { ANDROID_NIGHTLY_PACKAGE, ANDROID_STABLE_PACKAGE, androidPackageForSite } from "../native/android-app-registration";

const CAPACITOR_NIGHTLY_ORIGIN = "https://staging.zyxacademy.com";
const CAPACITOR_LMS_NIGHTLY_ORIGIN = "https://app-staging.zyxacademy.com";
const CAPACITOR_NIGHTLY_ORIGINS = new Set([CAPACITOR_NIGHTLY_ORIGIN, CAPACITOR_LMS_NIGHTLY_ORIGIN]);
// Official 0.1.0-alpha.26 Nightly APK (528107a) signing certificate, not the APK digest.
const RELEASED_CAPACITOR_NIGHTLY_FINGERPRINT =
  "4A:7C:28:A4:21:6C:F5:B1:6C:BC:BE:54:25:30:06:4B:71:74:1C:2A:A3:A6:75:90:DA:20:4A:CE:E7:5C:09:4B";

const SHA256_FINGERPRINT_RE = /^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/;
const APPLE_TEAM_ID_RE = /^[A-Z0-9]{10}$/;
const APPLE_APP_ID_RE = /^[A-Z0-9]{10}\.[A-Za-z0-9.-]+$/;

export { ANDROID_NIGHTLY_PACKAGE, ANDROID_STABLE_PACKAGE };

export const IOS_STABLE_BUNDLE_ID = "com.zyx.academy";
export const IOS_NIGHTLY_BUNDLE_ID = "com.zyx.academy.nightly";

export function getRelatedAndroidApplication(input: {
  requestOrigin: string;
  configuredOrigin: string;
  environment?: string;
  stableFingerprints?: string;
  nightlyFingerprints?: string;
}): { platform: "play"; id: string } | undefined {
  const id = androidPackageForSite(input.requestOrigin);
  const expectedEnvironment = id === ANDROID_NIGHTLY_PACKAGE ? "staging" : "production";
  if (!id || id !== androidPackageForSite(input.configuredOrigin) ||
    (input.environment !== undefined && input.environment !== expectedEnvironment)) return undefined;
  // The related-app manifest must match the exact package we actually publish
  // in Digital Asset Links; host matching alone does not verify an association.
  const matchingStatement = buildAndroidAssetLinks(input).some(statement => (
    statement.target.package_name === id && statement.target.sha256_cert_fingerprints.length > 0
  ));
  return matchingStatement ? { platform: "play", id } : undefined;
}

export interface AndroidAssetLinkStatement {
  relation: string[];
  target: {
    namespace: "android_app";
    package_name: string;
    sha256_cert_fingerprints: string[];
  };
}

export interface AppleAppSiteAssociationComponent {
  "/"?: string;
  exclude?: boolean;
  comment?: string;
}

export interface AppleAppSiteAssociation {
  applinks: {
    details: Array<{
      appIDs: string[];
      components: AppleAppSiteAssociationComponent[];
    }>;
  };
}

export function parseSha256Fingerprints(raw: string | undefined): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(",")) {
    const normalized = part.trim().toUpperCase();
    if (!SHA256_FINGERPRINT_RE.test(normalized) || seen.has(normalized)) continue;
    seen.add(normalized);
    out.push(normalized);
  }
  return out;
}

export function resolveForwardedRequestOrigin(
  fallbackOrigin: string,
  forwardedProto: string | null | undefined,
  forwardedHost: string | null | undefined,
): string {
  const proto = forwardedProto?.split(",")[0]?.trim().toLowerCase();
  const host = forwardedHost?.split(",")[0]?.trim();
  if ((proto === "https" || proto === "http") && host && !/[\s/@\\]/.test(host)) {
    try {
      const parsed = new URL(`${proto}://${host}`);
      if (parsed.protocol === `${proto}:` && parsed.host === host) {
        return parsed.origin;
      }
    } catch {
      // Fall back to the raw request origin when forwarded headers are malformed.
    }
  }
  return fallbackOrigin;
}

export function buildAndroidAssetLinks(envInput: {
  stableFingerprints?: string;
  nightlyFingerprints?: string;
  expoStagingFingerprints?: string;
  configuredOrigin?: string;
  requestOrigin?: string;
  environment?: string;
} = {}): AndroidAssetLinkStatement[] {
  const stable = parseSha256Fingerprints(
    envInput.stableFingerprints ?? process.env.ANDROID_APP_LINKS_SHA256_FINGERPRINTS,
  );
  const isCapacitorStaging = envInput.environment === "staging" &&
    envInput.configuredOrigin !== undefined &&
    envInput.configuredOrigin === envInput.requestOrigin &&
    CAPACITOR_NIGHTLY_ORIGINS.has(envInput.configuredOrigin);
  const nightly = isCapacitorStaging ? parseSha256Fingerprints(
    envInput.nightlyFingerprints ?? process.env.ANDROID_APP_LINKS_NIGHTLY_SHA256_FINGERPRINTS ??
      RELEASED_CAPACITOR_NIGHTLY_FINGERPRINT,
  ) : [];

  const statements: AndroidAssetLinkStatement[] = [];
  if (stable.length > 0) {
    statements.push({
      relation: ["delegate_permission/common.handle_all_urls"],
      target: {
        namespace: "android_app",
        package_name: ANDROID_STABLE_PACKAGE,
        sha256_cert_fingerprints: stable,
      },
    });
  }
  if (nightly.length > 0) {
    statements.push({
      relation: ["delegate_permission/common.handle_all_urls"],
      target: {
        namespace: "android_app",
        package_name: ANDROID_NIGHTLY_PACKAGE,
        sha256_cert_fingerprints: nightly,
      },
    });
  }
  const expoStagingOrigins = new Set([expoStagingAppLinks.origin, CAPACITOR_LMS_NIGHTLY_ORIGIN]);
  if (envInput.configuredOrigin !== undefined &&
    envInput.configuredOrigin === envInput.requestOrigin &&
    expoStagingOrigins.has(envInput.configuredOrigin) &&
    (envInput.environment === undefined || envInput.environment === "staging")) {
    const expo = parseSha256Fingerprints(envInput.expoStagingFingerprints ?? process.env.ANDROID_APP_LINKS_EXPO_STAGING_SHA256_FINGERPRINTS);
    if (expo.length > 0) {
      statements.push({
        relation: ["delegate_permission/common.handle_all_urls"],
        target: {
          namespace: "android_app",
          package_name: expoStagingAppLinks.androidPackage,
          sha256_cert_fingerprints: expo,
        },
      });
    }
  }
  return statements;
}

export const UNIVERSAL_LINK_COMPONENTS: AppleAppSiteAssociationComponent[] = [
  { "/": "/api/*", exclude: true, comment: "Exclude API endpoints" },
  { "/": "/auth/*", exclude: true, comment: "Exclude native auth web handoff" },
  { "/": "/_next/*", exclude: true, comment: "Exclude Next.js internal assets" },
  { "/": "/sign-in*", exclude: true, comment: "Exclude sign-in route" },
  { "/": "/sign-up*", exclude: true, comment: "Exclude sign-up route" },
  { "/": "/sign-out*", exclude: true, comment: "Exclude sign-out route" },
  { "/": "/courses", comment: "Course catalog" },
  { "/": "/courses/*", comment: "Course materials, discussions, and schedules" },
  { "/": "/discussions", comment: "Discussions workspace" },
  { "/": "/discussions/*", comment: "Discussions subroutes" },
  { "/": "/dashboard/discussions", comment: "Student discussions" },
  { "/": "/dashboard/discussions/*", comment: "Student discussions subroutes" },
  { "/": "/calendar", comment: "Student schedule and agenda" },
  { "/": "/calendar/*", comment: "Student schedule subroutes" },
  { "/": "/tutor/discussions", comment: "Tutor discussions" },
  { "/": "/tutor/discussions/*", comment: "Tutor discussions subroutes" },
  { "/": "/tutor/*/discussions", comment: "Tutor course discussions" },
  { "/": "/tutor/schedule", comment: "Tutor schedule" },
  { "/": "/tutor/schedule/*", comment: "Tutor schedule subroutes" },
  { "/": "/admin/discussions", comment: "Admin discussions" },
  { "/": "/admin/discussions/*", comment: "Admin discussions subroutes" },
  { "/": "/admin/schedules", comment: "Admin schedules" },
  { "/": "/admin/schedules/*", comment: "Admin schedules subroutes" },
  { "/": "/meet/*", comment: "Live session links" },
];

export function buildAppleAppSiteAssociation(envInput: {
  teamId?: string;
  appIds?: string;
} = {}): AppleAppSiteAssociation {
  const explicitRaw = envInput.appIds ?? process.env.APPLE_APP_SITE_ASSOCIATION_APP_IDS;
  const appIDs: string[] = [];
  const seen = new Set<string>();

  if (explicitRaw) {
    for (const part of explicitRaw.split(",")) {
      const candidate = part.trim();
      if (APPLE_APP_ID_RE.test(candidate) && !seen.has(candidate)) {
        seen.add(candidate);
        appIDs.push(candidate);
      }
    }
  } else {
    const teamId = (envInput.teamId ?? process.env.APPLE_APP_SITE_ASSOCIATION_TEAM_ID ?? "")
      .trim()
      .toUpperCase();
    if (APPLE_TEAM_ID_RE.test(teamId)) {
      appIDs.push(`${teamId}.${IOS_STABLE_BUNDLE_ID}`);
      appIDs.push(`${teamId}.${IOS_NIGHTLY_BUNDLE_ID}`);
    }
  }

  return {
    applinks: {
      details:
        appIDs.length > 0
          ? [
              {
                appIDs,
                components: UNIVERSAL_LINK_COMPONENTS,
              },
            ]
          : [],
    },
  };
}
