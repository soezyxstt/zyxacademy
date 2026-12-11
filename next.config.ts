import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import { existsSync, readFileSync } from "node:fs";

const webRuntimePath = `${process.cwd()}/artifacts/authoring-verification/web-runtime.json`;

const INTERACTIVE_DOCUMENT_PNG_INCLUDES = [
  "./lib/materials/interactive-document-png-worker.cjs",
  "./node_modules/pngjs/**",
];

const V4_RUNTIME_TRACE_INCLUDES = [
  ...INTERACTIVE_DOCUMENT_PNG_INCLUDES,
  "./node_modules/pyodide/{pyodide.js,pyodide.mjs,pyodide.asm.mjs,pyodide.asm.wasm,python_stdlib.zip,pyodide-lock.json,package.json}",
  "./node_modules/@codemirror/*/package.json",
  "./node_modules/katex/dist/**",
  "./node_modules/katex/package.json",
  "./node_modules/pdfjs-dist/{package.json,standard_fonts/**}", "./node_modules/@napi-rs/canvas*/**",
  "./lib/{authoring,materials,math,bundle,compute,articles,zyra,ide,sumber,assessment-ui-sdk}/**/*.ts",
  "./lib/bundle/product-import-id.mjs",
  "./lib/query/{client,http,keys,invalidation}.ts", "./lib/{activity-signal,auth-client}.ts",
  "./hooks/{use-article-reading-progress,use-query-account,use-reader-toc}.ts",
  "./lib/study/presentation.ts", "./lib/i18n/{client,locale,server,catalogs,shared,preferences}.ts", "./components/i18n/translated-text.tsx", "./components/providers/locale-provider.tsx",
  "./messages/{id,en}/{learning,studentCourse,ui}.json",
  "./lib/question-authoring-contract.ts", "./lib/authoring/playbooks/**/*",
  "./lib/tutor/visual-contracts.ts", "./lib/flowchart.ts",
  "./lib/markdown-compiler.ts", "./lib/ast-validator.ts",
  "./next.config.ts", "./scripts/authoring/prepare-web-verification.ts", "./scripts/authoring/local-v4-bundle.ts",
  "./components/coding/**/*", "./lib/coding/**/*", "./public/coding/worker.js",
  "./components/course/**/*.tsx", "./components/course/assessment-ui-sdk/legacy-scene-3d.ts",
  "./components/ui/{button,checkbox,slider,scientific-input,tooltip}.tsx", "./components/ui-sdk/*.tsx",
  "./app/globals.css", "./app/layout.tsx", "./app/authoring-verification/page.tsx", "./app/authoring-verification/layout.tsx",
  "./components/providers/{telemetry-boundary,query-provider}.tsx", "./lib/env.ts",
  "./app/api/courses/**/source-figures/**/route.ts", "./jobs/product-verification.ts", "./scripts/authoring/{verification-renderer,build-local-verification-renderer}.ts",
  "./node_modules/{react,react-dom,next,jsxgraph,zod,mathjs,planck,recharts,sharp,pngjs,tailwindcss,playwright-core}/package.json",
  "./node_modules/@tanstack/{react-query,query-core}/package.json",
  "./node_modules/{@ui-sdk,@json-render}/{core,react}/package.json",
  "./node_modules/playwright-core/browsers.json", "./node_modules/@tailwindcss/postcss/package.json", "./node_modules/@playwright/test/package.json",
  "./node_modules/jsxgraph/distrib/**",
];

const nextConfig: NextConfig = {
  // Container packaging only. Vercel builds keep their existing output mode.
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  skipProxyUrlNormalize: true,
  env: { NEXT_PUBLIC_V4_WEB_RUNTIME: existsSync(webRuntimePath) ? readFileSync(webRuntimePath, "utf8") : "" },
  serverExternalPackages: ["pyodide", "@napi-rs/canvas", "pdfjs-dist", "pdf-parse", "pg", "drizzle-orm", "katex"],
  experimental: {
    optimizePackageImports: ["lucide-react", "date-fns", "recharts", "motion", "radix-ui"],
  },
  outputFileTracingExcludes: {
    "/**": ["./tests/**", "./.git/**", "./.env*"],
  },
  outputFileTracingIncludes: {
    "/coding/runtime-frame": ["./lib/coding/frame.html"],
    "/api/coding/**": ["./public/coding/worker.js", "./node_modules/pyodide/**"],
    "/api/materials/interactive-document/**": INTERACTIVE_DOCUMENT_PNG_INCLUDES,
    "/api/admin/bundles/**": V4_RUNTIME_TRACE_INCLUDES,
    "/api/admin/products/**": V4_RUNTIME_TRACE_INCLUDES,
    "/api/authoring/**": V4_RUNTIME_TRACE_INCLUDES,
    "/api/mcp/authoring": [...V4_RUNTIME_TRACE_INCLUDES, "./dist/skills/**/*"],
    "/api/admin/ops-ai": ["./lib/authoring/playbooks/**/*", "./dist/skills/**/*", "./plugins/zyx-authoring-mcp/skills/**/*"],
  },
  typescript: {
    ignoreBuildErrors: true,
  },

  images: {
    formats: ["image/avif", "image/webp"],
    maximumDiskCacheSize: process.env.NEXT_OUTPUT === "standalone" ? 64 * 1024 * 1024 : undefined,
    remotePatterns: [
      {
        protocol: "https",
        hostname: "images.unsplash.com",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "lh3.googleusercontent.com",
        pathname: "/**",
      },
    ],
  },
  allowedDevOrigins: ["http://localhost:3000", "http://127.0.0.1:3000", "127.0.0.1"],
  async headers() {
    return [{
      source: "/coding/worker.js",
      headers: [
        { key: "Access-Control-Allow-Origin", value: "*" },
        { key: "Cross-Origin-Resource-Policy", value: "cross-origin" },
        { key: "Cache-Control", value: "public, max-age=3600, stale-while-revalidate=86400" },
      ],
    }];
  },
  async redirects() {
    // Legacy Tutorial PKA microsite URLs; the campaign now lives at
    // /courses/tutorial-pka inside the regular student course shell.
    // Order matters: the most specific patterns must come first.
    return [
      {
        source: "/pka",
        destination: "/courses/tutorial-pka",
        permanent: true,
      },
      {
        source: "/pka/report",
        destination: "/courses/tutorial-pka/laporan",
        permanent: true,
      },
      {
        source: "/pka/:subject/stage/:stage",
        destination: "/courses/tutorial-pka/simulasi/:subject/:stage",
        permanent: true,
      },
      {
        source: "/pka/:subject",
        destination: "/courses/tutorial-pka/simulasi",
        permanent: true,
      },
    ];
  },
};

const withNextIntl = createNextIntlPlugin("./i18n/request.ts");

const isProduction = process.env.NODE_ENV === "production";
const enableSentryInDev = process.env.ENABLE_SENTRY_DEV === "true";
const shouldEnableSentry = (isProduction || enableSentryInDev) && Boolean(process.env.SENTRY_AUTH_TOKEN);

export default async function config(): Promise<NextConfig> {
  let configWithMonitoring = nextConfig;
  if (shouldEnableSentry) {
    const { withSentryConfig } = await import("@sentry/nextjs");
    configWithMonitoring = withSentryConfig(nextConfig, {
      org: process.env.SENTRY_ORG || "zyx-academy",
      project: process.env.SENTRY_PROJECT || "zyx-academy",
      authToken: process.env.SENTRY_AUTH_TOKEN,

      // Only print logs for uploading source maps in CI
      silent: !process.env.CI,

      // Route browser requests to Sentry through a Next.js rewrite to circumvent ad-blockers.
      tunnelRoute: "/monitoring",

      // Tree shake Sentry logger statements to reduce bundle size
      bundleSizeOptimizations: {
        excludeDebugStatements: true,
      },
    }) as NextConfig;
  }
  return withNextIntl(configWithMonitoring);
}
