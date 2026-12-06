import { Suspense } from "react";
import { MarkdownEditor } from "@/components/admin/markdown-editor";
import { BlogEditorLoading } from "@/components/admin/blog-editor-loading";
import { db } from "@/db";
import { relational } from "@/db/relational";
import { blogArticles } from "@/db/schema";
import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { AdminPageHeader } from "@/components/admin/page-header";
import { PenLine } from "lucide-react";
import { TranslatedText } from "@/components/i18n/translated-text";
import { blogRevision } from "@/lib/blog/service";

async function EditArticleContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const article = await relational(db).query.blogArticles.findFirst({
    where: eq(blogArticles.id, id)
  });

  if (!article) notFound();

  return <MarkdownEditor initialData={article} initialRevision={blogRevision(article)} />;
}

export default function EditArticlePage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <div className="space-y-5">
      <AdminPageHeader
        icon={PenLine}
        title={<TranslatedText namespace="adminOps" messageKey="blogList.edit" />}
        backHref="/admin/blog"
      />
      <Suspense fallback={<BlogEditorLoading />}>
        <EditArticleContent params={params} />
      </Suspense>
    </div>
  );
}
