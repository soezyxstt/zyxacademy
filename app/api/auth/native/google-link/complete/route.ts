import { NextRequest, NextResponse } from "next/server";
import { getSafeRedirectPath } from "@/lib/auth-redirect";
import { isMobileAuthScheme, resolveNativeRequestOrigin } from "@/lib/native/auth-handoff";
import { getNativeGoogleLinkMessages } from "@/lib/native/google-link-locale";
import { EXPO_STAGING_SCHEME, normalizeCalendarLinkScheme, prefersExpoAndroidReturnPage } from "@/lib/native/expo-auth-config";
import { studentCalendarPath } from "@/packages/student-community/calendar-link";

export const dynamic = "force-dynamic";

const ALLOWED_CALLBACK_PARAMS = new Set(["calendarSync"]);
const ALLOWED_RETURN_PATHS = new Set([
  "/calendar",
  "/dashboard/schedule",
  "/tutor/schedule",
]);

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

type LinkMessages = Awaited<ReturnType<typeof getNativeGoogleLinkMessages>>;

function buildHandoffHtml(deepLink: string, succeeded: boolean, automatic: boolean, messages: LinkMessages): string {
  const { locale, copy, openApp, returnTitle } = messages;
  const escapedHref = escapeHtml(deepLink);
  const serializedUrl = JSON.stringify(deepLink).replace(/</g, "\\u003c");
  const heading = succeeded ? copy.connected : copy.failed;
  const subtitle = succeeded
    ? automatic ? copy.reopening : copy.checkConnection
    : copy.retry;

  return `<!doctype html>
<html lang="${locale}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(returnTitle)}</title>
    <style>
      body {
        margin: 0;
        min-height: 100vh;
        display: flex;
        align-items: center;
        justify-content: center;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        background: #ffffff;
        color: #111827;
        padding: 24px;
      }
      @media (prefers-color-scheme: dark) {
        body { background: #111111; color: #f9fafb; }
        .card { background: #1a1a1a; border-color: #2e2e2e; }
        .muted { color: #a1a1aa; }
      }
      .card {
        max-width: 400px;
        width: 100%;
        padding: 24px;
        border: 1px solid #e5e7eb;
        border-radius: 12px;
        text-align: center;
      }
      h1 { font-size: 18px; margin: 0 0 8px; }
      .muted { font-size: 14px; color: #4b5563; margin: 0 0 20px; }
      .btn {
        display: inline-block;
        padding: 10px 18px;
        border-radius: 8px;
        background: #2a3c6a;
        color: #ffffff;
        text-decoration: none;
        font-size: 14px;
        font-weight: 600;
      }
    </style>
  </head>
  <body>
    <div class="card">
      <h1>${escapeHtml(heading)}</h1>
      <p class="muted">${escapeHtml(subtitle)}</p>
      <a class="btn" href="${escapedHref}">${escapeHtml(openApp)}</a>
    </div>
    ${automatic ? `<script>window.location.href = ${serializedUrl};</script>` : ""}
  </body>
</html>`;
}

export async function GET(request: NextRequest) {
  const linkState = request.nextUrl.searchParams.get("linkState");
  const { origin } = resolveNativeRequestOrigin(request);
  const scheme = normalizeCalendarLinkScheme(request.nextUrl.searchParams.get("scheme"), linkState, origin);
  const expo = scheme === EXPO_STAGING_SCHEME;
  const rawNext = request.nextUrl.searchParams.get("next") ?? "/calendar";
  const safeNext = getSafeRedirectPath(rawNext);
  const rawParam = request.nextUrl.searchParams.get("param") ?? "calendarSync";
  const paramKey = ALLOWED_CALLBACK_PARAMS.has(rawParam) ? rawParam : "calendarSync";

  if (!scheme || (expo && (!studentCalendarPath(rawNext) || request.nextUrl.searchParams.getAll("linkState").length !== 1))) {
    return NextResponse.json({ error: "Invalid native calendar callback" }, { status: 400 });
  }

  const nextPathOnly = (safeNext.split(/[?#]/)[0] ?? "/calendar").replace(/\/+$/, "") || "/";
  const targetPath = ALLOWED_RETURN_PATHS.has(nextPathOnly) ? nextPathOnly : "/calendar";

  const hasProviderError = Boolean(request.nextUrl.searchParams.get("error"));
  const succeeded = !hasProviderError && request.nextUrl.searchParams.get("status") !== "error";
  const query = new URLSearchParams({ [paramKey]: succeeded ? "1" : "error" });
  if (expo && linkState) query.set("linkState", linkState);
  const deepLink = `${scheme}://${targetPath.replace(/^\/+/, "")}?${query.toString()}`;

  if (expo ? !prefersExpoAndroidReturnPage(request.headers) : isMobileAuthScheme(scheme)) {
    return new NextResponse(null, {
      status: 302,
      headers: {
        Location: deepLink,
        "Cache-Control": "no-store",
      },
    });
  }

  const messages = await getNativeGoogleLinkMessages(request);
  return new NextResponse(buildHandoffHtml(deepLink, succeeded, !expo, messages), {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Language": messages.locale,
      "Cache-Control": "no-store",
      ...(expo && {
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
      }),
    },
  });
}
