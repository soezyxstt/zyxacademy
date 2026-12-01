import { notFound } from "next/navigation";
import { ArticleParts } from "@/components/course/article-parts";
import { renderDiktatStaticVisual } from "@/lib/materials/diktat-static-visual";
import { parseCanonicalDiktatMarkdownToHtml } from "@/lib/bundle/product-diktat-pdf";
import { MarkdownRenderer } from "@/components/course/markdown-renderer";
import { projectDiktatWebMarkdown } from "@/lib/materials/diktat-web-projection";
import { LEARNING_UI_STATICS, LEARNING_UI_3D, LEARNING_UI_DISK, LEARNING_UI_DIKTAT_CANONICAL, LEARNING_UI_DIKTAT_SOURCE } from "./fixture-data";

const visuals = [LEARNING_UI_STATICS, LEARNING_UI_3D];

export default function LearningUiFixture() {
  if (process.env.NODE_ENV !== "development") notFound();
  return (
    <main id="main-content" className="mx-auto w-full max-w-3xl space-y-12 p-4">
      <h1 className="font-heading text-h5">Visual belajar artikel dan diktat</h1>
      <section id="article" className="min-w-0 space-y-6" aria-labelledby="article-heading">
        <h2 id="article-heading" className="font-heading text-h6">Artikel</h2>
        <ArticleParts
          visuals={visuals}
          parts={visuals.map(visual => ({ id: `part-${visual.id}`, kind: "visual_ref", visualId: visual.id }))}
        />
      </section>
      <section id="diktat-web" className="min-w-0 space-y-6" aria-labelledby="diktat-web-heading">
        <h2 id="diktat-web-heading" className="font-heading text-h6">Diktat web</h2>
        <MarkdownRenderer content={projectDiktatWebMarkdown(LEARNING_UI_DIKTAT_CANONICAL, LEARNING_UI_DIKTAT_SOURCE)} />
      </section>
      <section id="disk-reader" className="min-w-0 space-y-6" aria-labelledby="disk-reader-heading">
        <h2 id="disk-reader-heading" className="font-heading text-h6">Partisi cakram</h2>
        <ArticleParts visuals={[LEARNING_UI_DISK]} parts={[{ id: "part-disk", kind: "visual_ref", visualId: LEARNING_UI_DISK.id }]} />
      </section>
      <section id="diktat" className="min-w-0 space-y-6" aria-labelledby="diktat-heading">
        <h2 id="diktat-heading" className="font-heading text-h6">Diktat</h2>
        <p className="text-body-sm text-muted-foreground">Keadaan awal visual dan semua langkah dalam cetakan.</p>
        {visuals.map(visual => (
          <div
            key={visual.id}
            data-diktat-visual={visual.id}
            className="min-w-0 max-w-full overflow-x-auto text-body-sm [&_figcaption]:mb-4 [&_figcaption]:font-semibold [&_h4]:my-3 [&_h4]:font-semibold [&_p]:my-3 [&_section]:my-5 [&_table]:my-4 [&_table]:w-full [&_table]:text-left [&_td]:border-b [&_td]:border-border [&_td]:px-2 [&_td]:py-1.5 [&_th]:border-b [&_th]:border-border [&_th]:px-2 [&_th]:py-1.5"
            dangerouslySetInnerHTML={{ __html: renderDiktatStaticVisual(visual, {}, text => parseCanonicalDiktatMarkdownToHtml(text, "")) }}
          />
        ))}
      </section>
    </main>
  );
}
