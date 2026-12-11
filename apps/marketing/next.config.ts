import type { NextConfig } from "next";
import path from "node:path";

const lmsUrl = (
  process.env.NEXT_PUBLIC_LMS_URL ||
  process.env.NEXT_PUBLIC_APP_URL ||
  "https://app.zyxacademy.com"
).replace(/\/+$/, "");

const LMS_ROUTES = [
  "/sign-in",
  "/sign-up",
  "/sign-out",
  "/unsubscribe",
  "/demo",
  "/dashboard",
  "/courses",
  "/admin",
  "/tutor",
  "/calendar",
  "/discussions",
  "/profile",
  "/settings",
  "/mcp",
  "/offline",
  "/coding",
  "/tautan",
] as const;

const LMS_WILDCARD_ROUTES = [
  "/sign-in",
  "/sign-up",
  "/sign-out",
  "/unsubscribe",
  "/demo",
  "/dashboard",
  "/courses",
  "/admin",
  "/tutor",
  "/calendar",
  "/discussions",
  "/profile",
  "/settings",
  "/mcp",
  "/coding",
  "/tautan",
] as const;

const LMS_PREFIX_ROUTES = [
  "/api/mcp",
  "/api/auth",
  "/.well-known",
  "/f",
  "/forms",
  "/meet",
  "/s",
  "/pka",
] as const;

const nextConfig: NextConfig = {
  output: "standalone",
  skipProxyUrlNormalize: true,
  // This app imports shared modules from the repository root, so both the
  // Turbopack root and the file tracing root stay at the workspace root even
  // when the app directory is apps/marketing (for example on Vercel).
  turbopack: {
    root: path.join(process.cwd(), "../.."),
  },
  outputFileTracingRoot: path.join(process.cwd(), "../.."),
  experimental: {
    optimizePackageImports: ["lucide-react", "date-fns"],
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    formats: ["image/avif", "image/webp"],
    remotePatterns: [
      { protocol: "https", hostname: "images.unsplash.com", pathname: "/**" },
      { protocol: "https", hostname: "lh3.googleusercontent.com", pathname: "/**" },
      { protocol: "https", hostname: "cdn-staging.zyxacademy.com", pathname: "/**" },
      { protocol: "https", hostname: "**.zyxacademy.com", pathname: "/**" },
    ],
  },
  allowedDevOrigins: ["http://localhost:3000", "http://127.0.0.1:3000", "127.0.0.1"],
  async redirects() {
    const exact = LMS_ROUTES.map((route) => ({
      source: route,
      destination: `${lmsUrl}${route}`,
      permanent: false,
    }));
    const wildcard = LMS_WILDCARD_ROUTES.map((route) => ({
      source: `${route}/:path*`,
      destination: `${lmsUrl}${route}/:path*`,
      permanent: false,
    }));
    const prefix = LMS_PREFIX_ROUTES.map((route) => ({
      source: `${route}/:path*`,
      destination: `${lmsUrl}${route}/:path*`,
      permanent: false,
    }));
    return [...exact, ...wildcard, ...prefix];
  },
};

export default nextConfig;
