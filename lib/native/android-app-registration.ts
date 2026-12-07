export const ANDROID_STABLE_PACKAGE = "com.zyx.academy";
export const ANDROID_NIGHTLY_PACKAGE = "com.zyx.academy.nightly";
export type ZyxAndroidPackage = typeof ANDROID_STABLE_PACKAGE | typeof ANDROID_NIGHTLY_PACKAGE;

export function androidPackageForSite(origin: string): ZyxAndroidPackage | null {
  switch (origin) {
    case "https://www.zyxacademy.com":
    case "https://app.zyxacademy.com":
    case "https://zyxacademy.com":
    case "https://zyx.academy":
      return ANDROID_STABLE_PACKAGE;
    case "https://staging.zyxacademy.com":
    case "https://app-staging.zyxacademy.com":
      return ANDROID_NIGHTLY_PACKAGE;
    default:
      return null;
  }
}

/** Staging intentionally keeps a download-only browser UI. */
export function showsInstalledAndroidAppAction(origin: string): boolean {
  return androidPackageForSite(origin) === ANDROID_STABLE_PACKAGE;
}
