/**
 * public/sw.js
 *
 * Standalone offline shell service worker for Zyx Academy.
 * Registered independently at app startup so offline reading works even when
 * push notification permission is denied, ignored, or unsupported.
 */

const OFFLINE_SHELL_CACHE = "zyx-offline-shell-v4";
const OFFLINE_PAGE_URL = "/offline";
const OFFLINE_LOCALES = ["id", "en"];
const OFFLINE_PREFERENCES_CACHE = "zyx-offline-preferences";
const OFFLINE_LOCALE_KEY = "/offline-active-locale";
const OFFLINE_CHROME_ASSETS = [
  "/brand/zyx-logo-symbol-color.svg",
  "/brand/zyx-logo-symbol-reversed.svg",
];

function offlinePageUrl(locale) {
  return new URL(`${OFFLINE_PAGE_URL}?locale=${locale}`, self.location.origin).href;
}

function anonymousRequest(url) {
  return new Request(new URL(url, self.location.origin), {
    credentials: "omit",
    redirect: "error",
  });
}

function extractStaticAssetUrls(text) {
  const matches = text.match(/\/_next\/static\/[^"'\s<>)]+/g) || [];
  return Array.from(new Set(matches));
}

function extractCssStaticAssetUrls(cssText, cssAssetUrl) {
  const urls = new Set(extractStaticAssetUrls(cssText));
  let baseUrl;
  try {
    baseUrl = new URL(cssAssetUrl, self.location.origin);
  } catch {
    return Array.from(urls);
  }
  const urlPattern = /url\(\s*(?:(["'])([^"']+)\1|([^)\s"']+))\s*\)/gi;
  let match;
  while ((match = urlPattern.exec(cssText)) !== null) {
    const rawRef = (match[2] || match[3] || "").trim();
    if (!rawRef || rawRef.startsWith("data:")) continue;
    try {
      const resolved = new URL(rawRef, baseUrl);
      if (
        resolved.origin === self.location.origin &&
        resolved.pathname.startsWith("/_next/static/")
      ) {
        urls.add(resolved.pathname + resolved.search);
      }
    } catch {
      // Ignore malformed CSS url() references
    }
  }
  return Array.from(urls);
}

function isCssAssetUrl(assetUrl) {
  try {
    return new URL(assetUrl, self.location.origin).pathname.endsWith(".css");
  } catch {
    return false;
  }
}

function isCacheableStaticAsset(response) {
  return response.ok && !response.redirected && !response.headers.get("Content-Type")?.includes("text/html");
}

async function cacheOfflinePage(cache, locale) {
  const url = offlinePageUrl(locale);
  const response = await fetch(anonymousRequest(url), { cache: "reload" });
  if (!response.ok || response.redirected || !response.headers.get("Content-Type")?.includes("text/html")) return [];

  const html = await response.clone().text();
  const language = html.match(/<html\b[^>]*\slang="(id|en)"/i)?.[1];
  if (language !== locale) return [];

  await cache.put(url, response);
  return extractStaticAssetUrls(html).slice(0, 80);
}

async function precacheOfflineShell(cache, locales) {
  const pageAssets = await Promise.all(locales.map((locale) =>
    cacheOfflinePage(cache, locale).catch(() => [])
  ));
  const initialAssets = new Set([...OFFLINE_CHROME_ASSETS, ...pageAssets.flat()]);

  const nestedAssets = new Set();
  await Promise.all(
    Array.from(initialAssets, async (assetUrl) => {
      try {
        if (await cache.match(assetUrl)) return;
        const assetResponse = await fetch(anonymousRequest(assetUrl));
        if (!isCacheableStaticAsset(assetResponse)) return;
        await cache.put(assetUrl, assetResponse.clone());
        // Pre-cache KaTeX and webfont assets referenced inside cached CSS bundles.
        if (isCssAssetUrl(assetUrl)) {
          const cssText = await assetResponse.text();
          for (const url of extractCssStaticAssetUrls(cssText, assetUrl)) {
            nestedAssets.add(url);
          }
        }
      } catch {
        // Best-effort precache
      }
    })
  );

  if (nestedAssets.size > 0) {
    const fontAndMediaAssets = Array.from(nestedAssets).slice(0, 80);
    await Promise.all(
      fontAndMediaAssets.map(async (assetUrl) => {
        try {
          const response = await fetch(anonymousRequest(assetUrl));
          if (isCacheableStaticAsset(response)) await cache.put(assetUrl, response);
        } catch {
          // Best-effort precache
        }
      })
    );
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(OFFLINE_SHELL_CACHE)
      .then((cache) => precacheOfflineShell(cache, OFFLINE_LOCALES))
      .catch(() => undefined)
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("zyx-offline-shell-") && key !== OFFLINE_SHELL_CACHE)
            .map((key) => caches.delete(key))
        )
      )
      .catch(() => undefined)
      .then(() => self.clients.claim())
  );
});

let activeLocale;
let localeWrite = Promise.resolve();

self.addEventListener("message", (event) => {
  const { type, locale } = event.data || {};
  if (type !== "zyx-offline-locale" || !OFFLINE_LOCALES.includes(locale)) return;

  activeLocale = locale;
  localeWrite = localeWrite.then(async () => {
    const preferences = await caches.open(OFFLINE_PREFERENCES_CACHE);
    await preferences.put(OFFLINE_LOCALE_KEY, new Response(locale));
  }).catch(() => undefined);
  event.waitUntil(localeWrite.then(async () => {
    const cache = await caches.open(OFFLINE_SHELL_CACHE);
    if (!await cache.match(offlinePageUrl(locale))) {
      await precacheOfflineShell(cache, [locale]);
    }
  }).catch(() => undefined));
});

async function offlineFallback(url) {
  const explicit = url.pathname === OFFLINE_PAGE_URL ? url.searchParams.get("locale") : null;
  let locale = OFFLINE_LOCALES.includes(explicit) ? explicit : activeLocale;

  try {
    if (!locale) {
      const preferences = await caches.open(OFFLINE_PREFERENCES_CACHE);
      const remembered = await (await preferences.match(OFFLINE_LOCALE_KEY))?.text();
      locale = activeLocale ?? (OFFLINE_LOCALES.includes(remembered) ? remembered : "id");
    }
    const cache = await caches.open(OFFLINE_SHELL_CACHE);
    const page = await cache.match(offlinePageUrl(locale));
    if (page) return page;
  } catch {
    // Cache Storage can be unavailable.
  }

  return new Response(locale === "en" ? "You are offline." : "Anda sedang offline.", {
    status: 503,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Language": locale ?? "id",
    },
  });
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // Never cache API routes or auth endpoints.
  if (url.pathname.startsWith("/api/")) return;

  // Cache immutable Next.js static bundles and fonts so /offline renders cleanly without network.
  if (url.pathname.startsWith("/_next/static/") || OFFLINE_CHROME_ASSETS.includes(url.pathname)) {
    event.respondWith(
      caches.open(OFFLINE_SHELL_CACHE).then((cache) =>
        cache.match(request).then((cached) => {
          if (cached) return cached;
          return fetch(request).then((response) => {
            if (isCacheableStaticAsset(response)) {
              cache.put(request, response.clone()).catch(() => undefined);
            }
            return response;
          });
        })
      )
    );
    return;
  }

  // Only the anonymous, fixed-locale precache can supply navigation HTML.
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(() => offlineFallback(url)));
  }
});
