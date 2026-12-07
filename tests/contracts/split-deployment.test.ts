import { afterEach, describe, expect, mock, test } from "bun:test";
import { NextRequest } from "next/server";

mock.module("server-only", () => ({}));

const KEYS = [
  "NEXT_PUBLIC_MARKETING_URL",
  "NEXT_PUBLIC_LMS_URL",
  "NEXT_PUBLIC_APP_URL",
  "NEXT_PUBLIC_RELEASE_CHANNEL",
  "BETTER_AUTH_URL",
  "ZYX_ENVIRONMENT",
  "ZYX_MCP_ENVIRONMENT",
] as const;
const original = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));

afterEach(() => {
  for (const key of KEYS) {
    if (original[key] === undefined) delete process.env[key];
    else process.env[key] = original[key];
  }
});

const { proxy } = await import("@/proxy");
const robots = (await import("@/app/robots")).default;
const { getLmsBaseUrl, getMarketingBaseUrl, getSiteBaseUrl, isSplitSiteDeployment } = await import("@/lib/site");
const { isAllowlistedStagingResource } = await import("@/lib/staging/staging-guard");
const { resolveQueueRelayOrigin } = await import("@/lib/queue/cloud-tasks");
const { getDownloadChannel } = await import("@/lib/native/published-release");
const { androidPackageForSite } = await import("@/lib/native/android-app-registration");
const { desktopStagingDeepLink } = await import("@/lib/native/desktop-web-handoff");
const { parseInstalledAppMetaFromUa } = await import("@/lib/native/updates");
const { normalizeCalendarLinkScheme, EXPO_LMS_STAGING_ORIGIN } = await import("@/lib/native/expo-auth-config");

function configureSplit() {
  process.env.NEXT_PUBLIC_APP_URL = "https://app-staging.zyxacademy.com";
  process.env.NEXT_PUBLIC_MARKETING_URL = "https://staging.zyxacademy.com";
  delete process.env.BETTER_AUTH_URL;
}

describe("split site helpers", () => {
  test("falls back to the site origin when split env vars are unset", () => {
    delete process.env.NEXT_PUBLIC_MARKETING_URL;
    delete process.env.NEXT_PUBLIC_LMS_URL;
    process.env.NEXT_PUBLIC_APP_URL = "https://www.zyxacademy.com";
    expect(getMarketingBaseUrl()).toBe(getSiteBaseUrl());
    expect(getLmsBaseUrl()).toBe(getSiteBaseUrl());
    expect(isSplitSiteDeployment()).toBe(false);
  });

  test("uses configured marketing and LMS origins", () => {
    configureSplit();
    process.env.NEXT_PUBLIC_LMS_URL = "https://app-staging.zyxacademy.com";
    expect(getMarketingBaseUrl()).toBe("https://staging.zyxacademy.com");
    expect(getLmsBaseUrl()).toBe("https://app-staging.zyxacademy.com");
    expect(isSplitSiteDeployment()).toBe(true);
  });
});

describe("split proxy routing", () => {
  test("redirects marketing routes from the LMS host to marketing", () => {
    configureSplit();
    const plans = proxy(new NextRequest("https://app-staging.zyxacademy.com/plans?people=2"));
    expect(plans.status).toBe(307);
    expect(plans.headers.get("location")).toBe("https://staging.zyxacademy.com/plans?people=2");

    const localized = proxy(new NextRequest("https://app-staging.zyxacademy.com/en/about"));
    expect(localized.headers.get("location")).toBe("https://staging.zyxacademy.com/en/about");
  });

  test("sends the LMS root to sign-in without a session and to entry redirect with one", () => {
    configureSplit();
    const anon = proxy(new NextRequest("https://app-staging.zyxacademy.com/"));
    expect(anon.headers.get("location")).toBe("https://app-staging.zyxacademy.com/sign-in");

    const authed = proxy(new NextRequest("https://app-staging.zyxacademy.com/", {
      headers: { cookie: "better-auth.session_token=active-token" },
    }));
    expect(authed.headers.get("location")).toBe(
      "https://app-staging.zyxacademy.com/api/entry-redirect?returnTo=%2F",
    );
  });

  test("keeps app, auth, blog, and demo routes on the LMS host", () => {
    configureSplit();
    for (const path of ["/sign-in", "/blog", "/demo", "/dashboard", "/api/pricing"]) {
      const response = proxy(new NextRequest(`https://app-staging.zyxacademy.com${path}`, {
        headers: { cookie: "better-auth.session_token=active-token" },
      }));
      expect(response.headers.get("location")).toBeNull();
    }
  });

  test("preserves single origin behavior when marketing URL is unset or same origin", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://app-staging.zyxacademy.com";
    delete process.env.NEXT_PUBLIC_MARKETING_URL;
    const unset = proxy(new NextRequest("https://app-staging.zyxacademy.com/plans"));
    expect(unset.headers.get("location")).toBeNull();

    process.env.NEXT_PUBLIC_MARKETING_URL = "https://staging.zyxacademy.com";
    const sameOrigin = proxy(new NextRequest("https://staging.zyxacademy.com/plans"));
    expect(sameOrigin.headers.get("location")).toBeNull();
  });
});

describe("split robots", () => {
  test("disallows indexing on the LMS host only in split deployments", () => {
    configureSplit();
    expect(robots()).toEqual({ rules: { userAgent: "*", disallow: "/" } });

    delete process.env.NEXT_PUBLIC_MARKETING_URL;
    expect(robots().rules).toMatchObject({ userAgent: "*" });
    expect(robots().sitemap).toBe("https://app-staging.zyxacademy.com/sitemap.xml");
  });
});

describe("origin allowlists", () => {
  test("staging guard and queue relay accept the LMS hosts", () => {
    expect(isAllowlistedStagingResource("authUrl", "https://app-staging.zyxacademy.com")).toBe(true);
    expect(resolveQueueRelayOrigin("staging", {})).toBe("https://app-staging.zyxacademy.com");
    expect(resolveQueueRelayOrigin("production", {})).toBe("https://app.zyxacademy.com");
    expect(resolveQueueRelayOrigin("staging", { NEXT_PUBLIC_APP_URL: "https://staging.zyxacademy.com/" })).toBe("https://staging.zyxacademy.com");
  });

  test("download channel prefers release channel and environment over hostname", () => {
    expect(getDownloadChannel({ NEXT_PUBLIC_RELEASE_CHANNEL: "nightly", BETTER_AUTH_URL: "https://app.zyxacademy.com" })).toBe("nightly");
    expect(getDownloadChannel({ NEXT_PUBLIC_RELEASE_CHANNEL: "stable", BETTER_AUTH_URL: "https://app-staging.zyxacademy.com" })).toBe("stable");
    expect(getDownloadChannel({ ZYX_ENVIRONMENT: "staging", BETTER_AUTH_URL: "https://www.zyxacademy.com" })).toBe("nightly");
    expect(getDownloadChannel({ BETTER_AUTH_URL: "https://app-staging.zyxacademy.com" })).toBe("nightly");
    expect(getDownloadChannel({ BETTER_AUTH_URL: "https://app.zyxacademy.com" })).toBe("stable");
  });

  test("native helpers map both staging hosts to nightly and app prod to stable", () => {
    expect(androidPackageForSite("https://app-staging.zyxacademy.com")).toBe("com.zyx.academy.nightly");
    expect(androidPackageForSite("https://app.zyxacademy.com")).toBe("com.zyx.academy");
    expect(desktopStagingDeepLink("https://app-staging.zyxacademy.com", "/courses/MA1101")).toBe("zyxacademy-nightly:///courses/MA1101");
    expect(parseInstalledAppMetaFromUa({
      runtime: "capacitor",
      userAgent: "ZyxMobileApp/1.0.0 build=abc1234",
      hostname: "app-staging.zyxacademy.com",
    }).channel).toBe("nightly");
    expect(normalizeCalendarLinkScheme("zyx-native-parity", "525bfd44-97a7-495e-b1f0-ca84d41d7a0a", EXPO_LMS_STAGING_ORIGIN)).toBe("zyx-native-parity");
  });
});
