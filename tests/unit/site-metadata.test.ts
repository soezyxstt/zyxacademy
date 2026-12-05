import { describe, expect, it } from "bun:test";
import { createMetadata, pageTitle, siteName, siteDescription, siteOgImage } from "@/lib/site";
import {
  buildBlogPostingJsonLd,
  buildBreadcrumbJsonLd,
  buildFaqJsonLd,
  buildOrganizationJsonLd,
  buildTutoringServiceJsonLd,
  buildWebsiteJsonLd,
  serializeJsonLd,
} from "@/lib/seo-jsonld";
import robots from "@/app/robots";

describe("Site Metadata & OpenGraph", () => {
  it("formats pageTitle correctly without duplicating brand", () => {
    expect(pageTitle()).toBe(siteName);
    expect(pageTitle("")).toBe(siteName);
    expect(pageTitle("Pendaftaran Form")).toBe(`Pendaftaran Form · ${siteName}`);
    expect(pageTitle(`Pendaftaran Form · ${siteName}`)).toBe(`Pendaftaran Form · ${siteName}`);
  });

  it("creates metadata with full openGraph and twitter cards for social unfurling", () => {
    const meta = createMetadata({
      title: "Registrasi Tutor",
      description: "Formulir pendaftaran tutor Zyx Academy semester ganjil.",
      path: "/f/registrasi-tutor",
    });

    expect(meta.title).toBe(`Registrasi Tutor · ${siteName}`);
    expect(meta.description).toBe("Formulir pendaftaran tutor Zyx Academy semester ganjil.");

    // OpenGraph assertions (critical for WhatsApp & LINE preview cards)
    const og = meta.openGraph as any;
    expect(og).toBeDefined();
    expect(og.title).toBe(`Registrasi Tutor · ${siteName}`);
    expect(og.description).toBe("Formulir pendaftaran tutor Zyx Academy semester ganjil.");
    expect(og.siteName).toBe(siteName);
    expect(og.locale).toBe("id_ID");
    expect(og.url).toContain("/f/registrasi-tutor");
    expect(og.images[0].url).toContain(siteOgImage);

    // Twitter assertions
    const twitter = meta.twitter as any;
    expect(twitter).toBeDefined();
    expect(twitter.card).toBe("summary_large_image");
    expect(twitter.title).toBe(`Registrasi Tutor · ${siteName}`);
    expect(twitter.description).toBe("Formulir pendaftaran tutor Zyx Academy semester ganjil.");
  });

  it("sets hreflang id, en, and x-default pointing to Indonesian for translated public routes", () => {
    const meta = createMetadata({
      title: "Les TPB ITB & Tutorial Kuliah ITB",
      description: "Les TPB ITB bersama tutor ITB.",
      path: "/plans",
      locale: "id",
      translated: true,
    });
    const languages = meta.alternates?.languages as Record<string, string> | undefined;
    expect(languages?.id).toContain("/id/plans");
    expect(languages?.en).toContain("/en/plans");
    expect(languages?.["x-default"]).toBe(languages?.id);
    expect((meta.openGraph as any)?.alternateLocale).toEqual(["en_US"]);
  });

  it("applies noIndex robots directive when requested", () => {
    const meta = createMetadata({ title: "Sign in", path: "/sign-in", noIndex: true });
    expect(meta.robots).toEqual({ index: false, follow: false });
  });

  it("handles fallback default metadata when no options passed", () => {
    const meta = createMetadata();
    expect(meta.title).toBe(siteName);
    expect(meta.description).toBe(siteDescription);
    const og = meta.openGraph as any;
    expect(og.title).toBe(siteName);
    expect(og.description).toBe(siteDescription);
    expect(og.images[0].url).toContain(siteOgImage);
  });
});

describe("SEO JSON-LD & Robots", () => {
  it("builds EducationalOrganization, WebSite, Service, FAQ, Breadcrumb, and BlogPosting JSON-LD safely", () => {
    const org = buildOrganizationJsonLd("id");
    expect(org["@type"]).toBe("EducationalOrganization");
    expect(org.knowsAbout).toContain("Les TPB ITB");

    const site = buildWebsiteJsonLd("id");
    expect(site["@type"]).toBe("WebSite");
    expect(site.inLanguage).toBe("id-ID");

    const service = buildTutoringServiceJsonLd("id", "/plans");
    expect(service["@type"]).toBe("Service");
    expect((service.url as string)).toContain("/id/plans");

    const faq = buildFaqJsonLd([{ question: "Q1?", answer: "A1" }]);
    expect(faq["@type"]).toBe("FAQPage");
    expect((faq.mainEntity as unknown[]).length).toBe(1);

    const breadcrumb = buildBreadcrumbJsonLd("id", [
      { name: "Beranda", path: "/" },
      { name: "Paket belajar", path: "/plans" },
    ]);
    expect(breadcrumb["@type"]).toBe("BreadcrumbList");

    const blog = buildBlogPostingJsonLd({
      slug: "tips-tpb-itb",
      title: "Tips TPB <ITB>",
      description: "Panduan TPB ITB.",
      authorName: "Zyx Academy",
      publishedAt: new Date("2026-08-01T00:00:00Z"),
      tags: ["tpb itb", "kalkulus"],
      locale: "id",
    });
    expect(blog["@type"]).toBe("BlogPosting");
    expect(serializeJsonLd(blog)).not.toContain("<ITB>");
  });

  it("disallows private and auth routes in robots.txt while allowing public routes", () => {
    const config = robots();
    const rules = Array.isArray(config.rules) ? config.rules[0] : config.rules;
    const disallow = Array.isArray(rules.disallow) ? rules.disallow : [];
    expect(rules.allow).toBe("/");
    expect(disallow).toContain("/admin");
    expect(disallow).toContain("/courses");
    expect(disallow).toContain("/sign-in");
    expect(disallow).not.toContain("/plans");
    expect(config.sitemap).toContain("/sitemap.xml");
  });
});
