import type { Metadata, Viewport } from "next";
import { Inter, Lexend } from "next/font/google";
import "./globals.css";
import "./appearance-preferences.css";
import { AppearancePreferencesRuntime } from "@/components/appearance-preferences";
import { NativeAuthListener } from "@/components/native/native-auth-listener";
import { DialogHistoryRuntime } from "@/components/ui/dialog-history-runtime";
import { OfflineShellRegister } from "@/components/offline/offline-shell-register";
import { appearanceBootstrapScript } from "@/lib/appearance-preferences";
import { AppToaster } from "@/components/app-toaster";
import { getSiteBaseUrl, pageTitle, siteOgImage } from "@/lib/site";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { QueryProvider } from "@/components/providers/query-provider";
import { TelemetryBoundary } from "@/components/providers/telemetry-boundary";
import { ThemeProvider } from "next-themes";
import Script from "next/script";
import NextTopLoader from "nextjs-toploader";
import { LocaleProvider } from "@/components/providers/locale-provider";
import { ROOT_NOTIFICATION_SECTIONS, ROOT_SHARED_NAMESPACES, pickCatalogSections } from "@/lib/i18n/catalogs";
import { getAppLocaleResolution, getAppMessages, getTranslations } from "@/lib/i18n/server";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#1d1d1d" },
  ],
};

export async function generateMetadata(): Promise<Metadata> {
  const [{ locale }, t] = await Promise.all([
    getAppLocaleResolution(),
    getTranslations("core"),
  ]);
  const title = pageTitle(t("site.title"));
  const description = t("site.description");
  const siteName = t("site.name");
  const baseUrl = getSiteBaseUrl();
  return {
    metadataBase: new URL(baseUrl),
    title,
    description,
    openGraph: {
      title,
      description,
      url: baseUrl,
      siteName,
      locale: locale === "en" ? "en_US" : "id_ID",
      type: "website",
      images: [{ url: siteOgImage, width: 1200, height: 630, alt: siteName }],
    },
    twitter: { card: "summary_large_image", title, description, images: [siteOgImage] },
    icons: {
      icon: [
        { url: "/brand/zyx-favicon-16.png", sizes: "16x16", type: "image/png" },
        { url: "/brand/zyx-favicon-32.png", sizes: "32x32", type: "image/png" },
        { url: "/brand/zyx-favicon-48.png", sizes: "48x48", type: "image/png" },
      ],
      apple: [{ url: "/brand/zyx-app-180.png", sizes: "180x180", type: "image/png" }],
    },
  };
}

const inter = Inter({
 subsets: ["latin"],
 variable: "--font-inter",
});

const lexend = Lexend({
 subsets: ["latin"],
 variable: "--font-lexend",
});

export default async function RootLayout({
 children,
}: Readonly<{
 children: React.ReactNode;
}>) {
 const { locale, accountPreference } = await getAppLocaleResolution();
 const [rootMessages, t] = await Promise.all([
   getAppMessages(locale, ROOT_SHARED_NAMESPACES),
   getTranslations("core"),
 ]);
 const messages = {
   ...rootMessages,
   notifications: pickCatalogSections(rootMessages.notifications, ROOT_NOTIFICATION_SECTIONS),
 };
 return (
 <html lang={locale} suppressHydrationWarning className={`${inter.variable} ${lexend.variable} overflow-x-clip`}>
 <head>
   <script dangerouslySetInnerHTML={{ __html: appearanceBootstrapScript }} />
   <link rel="manifest" href="/manifest.webmanifest" crossOrigin="use-credentials" />
 </head>
  <body className="font-sans min-h-svh flex flex-col overflow-x-clip">
    <QueryProvider>
      <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <LocaleProvider initialLocale={locale} initialMessages={messages} accountPreference={accountPreference}>
      <NextTopLoader color="var(--primary)" showSpinner={false} shadow="0 0 10px var(--primary), 0 0 5px var(--primary)" />
      {process.env.NODE_ENV === "production" && (
        <TelemetryBoundary>
          <Script
            src="https://www.googletagmanager.com/gtag/js?id=G-ENY8EJ44WD"
            strategy="lazyOnload"
          />
          <Script id="google-analytics" strategy="lazyOnload">
            {`
            window.dataLayer = window.dataLayer || [];
            function gtag(){dataLayer.push(arguments);}
            gtag('js', new Date());
            gtag('config', 'G-ENY8EJ44WD');
            `}
          </Script>
        </TelemetryBoundary>
      )}
      <a
      href="#main-content"
      className="bg-background text-foreground focus:ring-ring sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-100 focus:rounded-md focus:px-4 focus:py-2 focus:ring-2"
      >
      {t("skipToMain")}
      </a>
      {children}
      <AppearancePreferencesRuntime />
      <OfflineShellRegister />
      <NativeAuthListener />
      <DialogHistoryRuntime />
      <AppToaster />
      {process.env.NODE_ENV === "production" && process.env.VERCEL === "1" && (
        <TelemetryBoundary>
          <SpeedInsights />
        </TelemetryBoundary>
      )}
      </LocaleProvider>
      </ThemeProvider>
    </QueryProvider>
  </body>
 </html>
 );
}
