import { notFound } from "next/navigation";
import { ArticleParts } from "@/components/course/article-parts";
import { sceneVisual } from "@/tests/fixtures/engineering-3d-scenes";
import { prescribedFluidScene } from "@/tests/visual/engineering-advanced/fluids-native-baseline";

export default function FluidsBaselineFixture() {
  if (process.env.NODE_ENV !== "development") notFound();
  const visual = sceneVisual("prescribed-fluid-path", "Lintasan dengan posisi yang diketahui", prescribedFluidScene);
  return (
    <main id="main-content" className="mx-auto w-full max-w-3xl space-y-5 p-4">
      <h1 className="font-heading text-h5">Lintasan dari rumus posisi</h1>
      <ArticleParts visuals={[visual]} parts={[{ id: "prescribed-fluid-part", kind: "visual_ref", visualId: visual.id }]} />
    </main>
  );
}
