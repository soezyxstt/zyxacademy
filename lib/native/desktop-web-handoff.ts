const STAGING_HOST = "https://staging.zyxacademy.com";
const SAFE_PATH = /^\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]*$/;

export function desktopStagingDeepLink(origin: string, pathname: string): string | null {
  if (origin !== STAGING_HOST) return null;
  const selected = SAFE_PATH.test(pathname) && /^\/(?:courses|dashboard|admin|tutor|discussions|calendar|meet)(?:\/|$)/.test(pathname)
    ? pathname.replace(/\/+$/, "") : "/dashboard";
  return `zyxacademy-nightly://${selected}`;
}
