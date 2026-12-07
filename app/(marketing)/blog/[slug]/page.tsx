import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { readPublishedBlogArticle, readRelatedPublishedBlogArticles, readStaffBlogArticle } from "@/lib/blog/marketing-repository";
import { auth } from "@/lib/auth";
import { hasAnyPeran } from "@/lib/auth/request-cache";
import { MarkdownRenderer } from "@/components/course/markdown-renderer";
import Image from "next/image";
import { Calendar, Clock, User, Share2 } from "lucide-react";
import { ShareDialog, ShareBlock } from "@/components/blog/share-widget";
import { getAppLocale, getTranslations } from "@/lib/i18n/server";
import { LocalizedPublicLink } from "@/components/localized-public-link";
import { LocalizedAuthLink } from "@/components/localized-auth-link";
import { Button } from "@/components/ui/button";
import { MiddleTruncate } from "@/components/ui/middle-truncate";
import { buildBlogPostingJsonLd, buildBreadcrumbJsonLd, serializeJsonLd } from "@/lib/seo-jsonld";
import { storage } from "@/lib/storage";

import { createMetadata, siteOgImage } from "@/lib/site";
import type { Metadata } from "next";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const locale = await getAppLocale();
  const t = await getTranslations("marketing");
  const { slug } = await params;
  const article = await readPublishedBlogArticle(slug, locale);
  if (!article) {
    return createMetadata({
      title: t("blog.articleNotFoundTitle"),
      description: t("blog.articleNotFoundDescription"),
      path: `/blog/${slug}`,
      locale,
    });
  }

  return createMetadata({
    title: article.title,
    description: article.summary || t("blog.articleMetaDescription", { title: article.title }),
    keywords: article.tags?.length ? article.tags : undefined,
    path: `/blog/${article.slug}`,
    image: article.thumbnailUrl?.startsWith("http") ? storage.getUrl(article.thumbnailUrl) : article.thumbnailUrl || siteOgImage,
    type: "article",
    locale,
  });
}


export default async function BlogDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const t = await getTranslations("marketing");
  const locale = await getAppLocale();
  const { slug } = await params;
  let article = await readPublishedBlogArticle(slug, locale);

  if (!article) {
    const h = await headers();
    const session = await auth.api.getSession({ headers: h });
    const userRole = session?.user?.role;
    const isStaff =
      session?.user &&
      ((await hasAnyPeran(session.user.id, ["admin", "tutor"], { allowAdmin: true })) ||
        userRole === "admin" ||
        userRole === "teacher");

    if (!isStaff) notFound();
    article = await readStaffBlogArticle(slug, locale);
    if (!article) notFound();
  }

  const otherArticles = await readRelatedPublishedBlogArticles(article.id, locale);
  const resolvedImage = article.thumbnailUrl?.startsWith("http")
    ? storage.getUrl(article.thumbnailUrl)
    : article.thumbnailUrl || siteOgImage;
  const structuredData = article.status === "published"
    ? [
        buildBlogPostingJsonLd({
          slug: article.slug,
          title: article.title,
          description: article.summary || t("blog.articleMetaDescription", { title: article.title }),
          image: resolvedImage,
          authorName: article.author?.name || t("blog.authorFallback"),
          publishedAt: article.publishedAt ? new Date(article.publishedAt) : null,
          updatedAt: article.updatedAt ? new Date(article.updatedAt) : null,
          tags: article.tags,
          locale,
        }),
        buildBreadcrumbJsonLd(locale, [
          { name: t("nav.home"), path: "/" },
          { name: t("nav.blog"), path: "/blog" },
          { name: article.title, path: `/blog/${article.slug}` },
        ]),
      ]
    : null;

  return (
    <article className="min-h-screen bg-background pb-20">
      {structuredData ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(structuredData) }}
        />
      ) : null}
      {/* Outer Wrapper with tight top padding (SiteMain handles header space) */}
      <div className="max-w-7xl mx-auto px-(--page-gutter) py-6 md:py-8">

        {/* 2-Column Grid on Large Screens */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-(--reading-section-gap) lg:gap-section-sm items-start">

          {/* Left Column: Article content (consistent width!) */}
          <div className="lg:col-span-9 space-y-(--section-gap)">
            <div className="min-w-0 space-y-(--section-gap)">
              {/* Header info */}
              <div className="space-y-(--related-gap)">

                <h1 className="text-h4 md:text-h3 font-heading font-bold text-foreground leading-tight">
                  {article.title}
                </h1>

                <div className="flex flex-wrap items-center gap-(--related-gap) text-metadata text-muted-foreground">
                  <div className="flex items-center">
                    <User className="w-4 h-4 mr-2" />
                    {article.author?.name || t("blog.authorFallback")}
                  </div>
                  {article.publishedAt && (
                    <div className="flex items-center">
                      <Calendar className="w-4 h-4 mr-2" />
                      {new Intl.DateTimeFormat(locale === "en" ? "en-US" : "id-ID", { month: "long", day: "numeric", year: "numeric" }).format(new Date(article.publishedAt))}
                    </div>
                  )}
                  <div className="flex items-center">
                    <Clock className="w-4 h-4 mr-2" />
                    {t("blog.minutes", { count: article.readMinutes })}
                  </div>
                  <div className="flex items-center border-l border-border pl-5">
                    <ShareDialog
                      slug={article.slug}
                      title={article.title}
                      description={article.summary || ""}
                      locale={locale}
                      trigger={
                        <button className="flex items-center hover:text-foreground transition-colors outline-none cursor-pointer">
                          <Share2 className="w-4 h-4 mr-2" />
                          {t("blog.share")}
                        </button>
                      }
                    />
                  </div>
                </div>

                {article.status !== "published" && (
                  <div className="inline-block px-3 py-1 bg-status-warning/20 text-status-warning border border-status-warning/40 rounded-md text-body-sm font-semibold">
                    {t("blog.preview", { status: article.status })}
                  </div>
                )}
              </div>

              {/* Thumbnail Image (fluid width inside left column, matching text width!) */}
              {article.thumbnailUrl && (
                <div className="relative aspect-[16/9] w-full rounded-xl overflow-hidden border border-border shadow-sm">
                  <Image
                    src={article.thumbnailUrl.startsWith("http") ? storage.getUrl(article.thumbnailUrl) : article.thumbnailUrl}
                    alt={article.title}
                    fill
                    className="object-cover"
                  />
                </div>
              )}

              {/* Content Body */}
              <div className="prose prose-zinc dark:prose-invert max-w-[75ch] min-w-0 prose-headings:font-heading">
                <MarkdownRenderer content={article.content} />
              </div>

              <div className="border-t border-border pt-6">
              <ShareBlock
                  slug={article.slug}
                  title={article.title}
                  description={article.summary || ""}
                  inline
                locale={locale}
                />
              </div>

              <section aria-labelledby="blog-article-cta-heading" className="border-y border-border bg-muted/35 px-5 py-6 sm:px-6">
                <h2 id="blog-article-cta-heading" className="font-heading text-body-base font-bold text-foreground">
                  {t("blog.ctaTitle")}
                </h2>
                <p className="mt-2 max-w-2xl text-body-sm text-muted-foreground">
                  {t("blog.ctaDescription")}
                </p>
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <Button asChild variant="marketingPrimary" size="marketing">
                    <LocalizedAuthLink href="/sign-up">{t("blog.ctaFree")}</LocalizedAuthLink>
                  </Button>
                  <Button asChild variant="marketingSecondary" size="marketing" className="bg-background">
                    <LocalizedPublicLink href="/plans">{t("blog.ctaProgram")}</LocalizedPublicLink>
                  </Button>
                </div>
              </section>
            </div>
          </div>

          {/* Right Column: Sidebar (Sticky on desktop) */}
          <aside className="lg:col-span-3 lg:sticky lg:top-24 space-y-6">
            <h3 className="text-body-base font-heading font-bold text-foreground mb-4 border-b border-border pb-2">
              {t("blog.others")}
            </h3>

            {otherArticles.length === 0 ? (
              <p className="text-body-sm text-muted-foreground">{t("blog.noneOthers")}</p>
            ) : (
              <div className="divide-y divide-border">
                {otherArticles.map((other) => (
                  <LocalizedPublicLink
                    key={other.id}
                    href={`/blog/${other.slug}`}
                    className="group flex gap-4 py-3 hover:text-brand-primary transition-colors items-center justify-between"
                  >
                    <div className="space-y-1 min-w-0 flex-1">
                      <MiddleTruncate as="h4" text={other.title} lines={2} className="text-body-sm font-semibold text-foreground group-hover:text-brand-primary transition-colors leading-snug" />
                      <div className="flex items-center gap-2 text-body-xs text-muted-foreground">
                        {other.publishedAt && (
                          <span>
                            {new Intl.DateTimeFormat(locale === "en" ? "en-US" : "id-ID", { month: "short", day: "numeric", year: "numeric" }).format(new Date(other.publishedAt))}
                          </span>
                        )}
                        <span>•</span>
                        <span>{t("blog.minutesShort", { count: other.readMinutes })}</span>
                      </div>
                    </div>
                    {other.thumbnailUrl && (
                      <div className="relative w-14 h-14 rounded-lg overflow-hidden shrink-0 border border-border bg-muted">
                        <Image
                          src={other.thumbnailUrl.startsWith("http") ? storage.getUrl(other.thumbnailUrl) : other.thumbnailUrl}
                          alt={other.title}
                          fill
                          className="object-cover"
                        />
                      </div>
                    )}
                  </LocalizedPublicLink>
                ))}
              </div>
            )}
          </aside>

        </div>
      </div>
    </article>
  );
}
