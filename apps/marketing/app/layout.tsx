import type { Metadata, Viewport } from "next";
import { Inter, Lexend } from "next/font/google";
import "./globals.css";
import { AppearancePreferencesRuntime } from "@zyx/components/appearance-preferences";
import { appearanceBootstrapScript } from "@zyx/lib/appearance-preferences";
import { AppToaster } from "@zyx/components/app-toaster";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { ThemeProvider } from "next-themes";
import Script from "next/script";
import NextTopLoader from "nextjs-toploader";
import { LocaleProvider } from "../components/locale-provider";
import { MarketingNavbar } from "../components/marketing-navbar";
import { Footer } from "../components/footer";
import { SiteMain } from "@zyx/components/site-main";
import { ROOT_SHARED_NAMESPACES, MARKETING_NAMESPACES } from "@zyx/lib/i18n/catalogs";
import { getAppLocaleResolution, getAppMessages, getTranslations } from "../lib/i18n-server";
import { getSiteBaseUrl, pageTitle, siteOgImage } from "../lib/site";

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
  const [{ locale }, t] = await Promise.all([getAppLocaleResolution(), getTranslations("core")]);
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

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const lexend = Lexend({ subsets: ["latin"], variable: "--font-lexend" });

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const { locale, accountPreference } = await getAppLocaleResolution();
  const [messages, t] = await Promise.all([
    getAppMessages(locale, [...ROOT_SHARED_NAMESPACES, ...MARKETING_NAMESPACES]),
    getTranslations("core"),
  ]);
  return (
    <html lang={locale} suppressHydrationWarning className={`${inter.variable} ${lexend.variable} overflow-x-clip`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: appearanceBootstrapScript }} />
      </head>
      <body className="font-sans min-h-svh flex flex-col overflow-x-clip">
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
          <LocaleProvider initialLocale={locale} initialMessages={messages} accountPreference={accountPreference}>
            <NextTopLoader color="var(--primary)" showSpinner={false} shadow="0 0 10px var(--primary), 0 0 5px var(--primary)" />
            {process.env.NODE_ENV === "production" && (
              <>
                <Script src="https://www.googletagmanager.com/gtag/js?id=G-ENY8EJ44WD" strategy="afterInteractive" />
                <Script id="google-analytics" strategy="afterInteractive">
                  {`
            window.dataLayer = window.dataLayer || [];
            function gtag(){dataLayer.push(arguments);}
            gtag('js', new Date());
            gtag('config', 'G-ENY8EJ44WD');
            `}
                </Script>
              </>
            )}
            <a
              href="#main-content"
              className="bg-background text-foreground focus:ring-ring sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-100 focus:rounded-md focus:px-4 focus:py-2 focus:ring-2"
            >
              {t("skipToMain")}
            </a>
            <div className="contents [--marketing-navbar-height:calc(3.5rem_+_env(safe-area-inset-top,0px))] md:[--marketing-navbar-height:calc(4rem_+_env(safe-area-inset-top,0px))]">
              <MarketingNavbar />
              <SiteMain>{children}</SiteMain>
              <Footer />
            </div>
            <AppearancePreferencesRuntime />
            <AppToaster />
            {process.env.NODE_ENV === "production" && process.env.VERCEL === "1" && <SpeedInsights />}
          </LocaleProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
