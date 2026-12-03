import { notFound } from "next/navigation";
import { ArticleParts } from "@/components/course/article-parts";
import { engineeringBaselineScenes } from "@/tests/fixtures/engineering-3d-scenes";

export default function Engineering3dFixture() {
  if (process.env.NODE_ENV !== "development") notFound();

  return (
    <main id="main-content" className="mx-auto w-full max-w-3xl space-y-8 p-4">
      <h1 className="font-heading text-h5">Visual 3D rekayasa</h1>
      {engineeringBaselineScenes.map(({ id, visual }) => (
        <section key={id} id={`fixture-${id}`} aria-label={visual.label}>
          <ArticleParts visuals={[visual]} parts={[{ kind: "visual_ref", id: `${id}-part`, visualId: visual.id }]} />
        </section>
      ))}
    </main>
  );
}
