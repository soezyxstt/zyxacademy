import React from "react";
import { createRoot } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { LearningCanvasRenderer } from "@/components/course/learning-canvas/learning-canvas-renderer";
import { CanvasSpecSchema } from "@/lib/zyra/canvas";
import studentCourse from "@/messages/id/studentCourse.json";
import "katex/dist/katex.min.css";

const spec = CanvasSpecSchema.parse({
  version: "zyra-learning-canvas-v1",
  type: "function_plot",
  title: "Jarak angkat lapisan",
  purpose: "Bandingkan jarak dari awal dan akhir rentang.",
  domain: { min: 0, max: 1, unit: "m" },
  variables: [{ id: "h", label: "Posisi irisan", unit: "m", min: 0, max: 1, defaultValue: 0.5 }],
  controls: [{ variableId: "h", label: "Posisi irisan", min: 0, max: 1, step: 0.25, presets: [0, 0.5, 1] }],
  series: [
    { id: "distance", label: "Jarak angkat", unit: "m", expression: "2.5-x" },
    { id: "selected", label: "Irisan terpilih", unit: "m", expression: "2.5-h", lineStyle: "dashed", role: "reference" },
  ],
  altText: "Jarak angkat berkurang ketika tinggi irisan bertambah.",
  fallback: { summary: "Tinggi awal dan jarak angkat.", columns: [{ id: "height", label: "Tinggi" }, { id: "distance", label: "Jarak" }], rows: [["0", "2.5"], ["1", "1.5"]] },
});

createRoot(document.getElementById("root")!).render(
  <NextIntlClientProvider locale="id" timeZone="UTC" messages={{ studentCourse }}>
    <main className="mx-auto max-w-3xl min-w-0 p-8">
      <LearningCanvasRenderer spec={spec} embedded />
    </main>
  </NextIntlClientProvider>,
);
