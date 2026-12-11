import { db } from "@/db";
import { relational } from "@/db/relational";
import { blogArticles } from "@/db/schema";
import { desc } from "drizzle-orm";
import { AdminIconAction } from "@/components/admin/icon-action";
import { Plus, PenLine } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/admin/status-badges";
import { BlogRowActions } from "../_components/blog-row-actions";
import { AdminPageHeader } from "@/components/admin/page-header";
import { AdminTable, AdminTableHead } from "@/components/admin/table";
import { getTranslations } from "@/lib/i18n/server";
import { TranslatedText } from "@/components/i18n/translated-text";
import { pageTitle } from "@/lib/site";
import { MiddleTruncate } from "@/components/ui/middle-truncate";

export async function generateMetadata() {
  const t = await getTranslations("adminOps");
  return { title: pageTitle(t("blog.title")), description: t("blog.description") };
}

export default async function AdminBlogDashboard() {
  const t = await getTranslations("adminOps");
  const articles = await relational(db).query.blogArticles.findMany({
    orderBy: [desc(blogArticles.createdAt)],
    with: {
      author: true,
    }
  });

  return (
    <div className="space-y-5">
      <AdminPageHeader
        icon={PenLine}
        title={<TranslatedText namespace="adminOps" messageKey="blog.title" />}
      />

      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 text-body-sm text-muted-foreground tabular-nums">
          {t("blog.title")} <span aria-hidden>{`·`}</span> {articles.length}
        </p>
        <AdminIconAction asChild label={t("blogList.write")} className="shrink-0">
          <Link href="/admin/blog/new">
            <Plus className="size-4" />
          </Link>
        </AdminIconAction>
      </div>

      {/* Mobile stacked rows */}
      <div className="divide-y divide-border/60 border-y border-border md:hidden">
        {articles.length === 0 ? (
          <p className="px-4 py-8 text-center text-body-sm text-muted-foreground">
            {t("blogList.empty")}
          </p>
        ) : (
          articles.map((article) => (
            <div key={article.id} className="space-y-2 py-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1 space-y-1">
                  <Link
                    href={`/admin/blog/${article.id}/edit`}
                    className="block break-words text-body-sm font-semibold text-foreground hover:text-primary"
                  >
                    {article.title}
                  </Link>
                  <p className="truncate text-body-xs text-muted-foreground">
                    {article.author?.name || t("blogList.anonymous")}
                  </p>
                </div>
                <div className="shrink-0">
                  <BlogRowActions
                    articleId={article.id}
                    slug={article.slug}
                    title={article.title}
                    summary={article.summary || ""}
                    labels={{
                      actions: t("blogList.actions"),
                      edit: t("blogList.edit"),
                      view: t("blogList.view"),
                      share: t("blogList.share"),
                    }}
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <StatusBadge tone={article.status === "published" ? "success" : "muted"}>
                  {t(`blogList.${article.status === "published" ? "published" : "draft"}`)}
                </StatusBadge>
                <Badge variant="outline" className="rounded-md capitalize">
                  {t(`blogList.categories.${article.category}`)}
                </Badge>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Desktop table */}
      <AdminTable className="hidden md:block">
        <table className="w-full text-left text-body-sm">
          <AdminTableHead>
            <tr>
              <th className="px-4 py-3 font-semibold text-foreground">{t("blogList.articleTitle")}</th>
              <th className="px-4 py-3 font-semibold text-foreground">{t("blogList.category")}</th>
              <th className="px-4 py-3 font-semibold text-foreground">{t("blogList.status")}</th>
              <th className="px-4 py-3 font-semibold text-foreground">{t("blogList.author")}</th>
              <th className="px-4 py-3 font-semibold text-foreground text-right">{t("blogList.actions")}</th>
            </tr>
          </AdminTableHead>
          <tbody className="divide-y divide-border/40">
            {articles.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-6 py-8 text-center text-muted-foreground">
                  {t("blogList.empty")}
                </td>
              </tr>
            ) : (
              articles.map((article) => (
                <tr key={article.id} className="hover:bg-muted/30 transition-colors">
                  <td className="px-4 py-3 font-medium text-foreground max-w-[280px] md:max-w-xs">
                    <Link href={`/admin/blog/${article.id}/edit`} className="block min-w-0 hover:text-primary">
                      <MiddleTruncate text={article.title} className="max-w-full" />
                    </Link>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <Badge variant="outline" className="rounded-md capitalize">
                      {t(`blogList.categories.${article.category}`)}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <StatusBadge tone={article.status === "published" ? "success" : "muted"}>
                      {t(`blogList.${article.status === "published" ? "published" : "draft"}`)}
                    </StatusBadge>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">
                    {article.author?.name || t("blogList.anonymous")}
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <BlogRowActions
                      articleId={article.id}
                      slug={article.slug}
                      title={article.title}
                      summary={article.summary || ""}
                      labels={{
                        actions: t("blogList.actions"),
                        edit: t("blogList.edit"),
                        view: t("blogList.view"),
                        share: t("blogList.share"),
                      }}
                    />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </AdminTable>
    </div>
  );
}
