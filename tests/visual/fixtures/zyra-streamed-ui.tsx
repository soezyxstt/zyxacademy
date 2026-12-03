import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { createAgent } from "@ui-sdk/react/agent";
import "katex/dist/katex.min.css";
import { AiMessageRenderer } from "@/components/course/ai-message-renderer";
import { consumeZyraStream } from "@/lib/zyra/stream-consumer";
import type { AssessmentUiSpec } from "@/lib/assessment-ui-sdk/schema";
import { zyraSceneExamples } from "@/prompts/zyra/scene-3d";
import learning from "@/messages/id/learning.json";
import ui from "@/messages/id/ui.json";

const spec = { version: 1, blocks: [
  { id: "method", type: "collapsible", title: "Periksa langkah", blocks: [
    { id: "comparison", type: "formula_card", latex: "a < b", note: "Bandingkan dengan nilai awal." },
  ] },
  { id: "chart", type: "interactive_visual", kind: "chart", title: "Perpindahan benda", spec: {
    chartType: "bar", xLabel: "Waktu (s)", yLabel: "Perpindahan (m)", data: [[0, 0], [1, 2]], summary: "Pengukuran perpindahan per detik",
  } },
  { id: "heat", type: "scene_3d", spec: zyraSceneExamples.heat },
] };

const agent = createAgent();
Object.assign(window, { zyraFixtureAgent: agent });

function Answer() {
  const [content, setContent] = useState("");
  const [uiSpec, setUiSpec] = useState<AssessmentUiSpec>();
  useEffect(() => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({ start(controller) {
      const send = (part: unknown) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(part)}\n\n`));
      send({ type: "text-delta", textDelta: "Bandingkan posisi pada dua waktu." });
      send({ type: "data-ui", uiSpec: spec });
      window.addEventListener("finish-answer", () => {
        send({ type: "text-delta", textDelta: " Benda berpindah 2 meter." });
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        controller.close();
      }, { once: true });
    } });
    void (async () => {
      for await (const part of consumeZyraStream(stream)) {
        if (part.type === "text-delta") setContent(previous => previous + part.textDelta);
        if (part.type === "data-ui") setUiSpec(part.uiSpec);
      }
    })();
  }, []);
  return <AiMessageRenderer content={content} uiSpec={uiSpec} />;
}

createRoot(document.getElementById("root")!).render(
  <NextIntlClientProvider locale="id" messages={{ learning, ui }} timeZone="Asia/Jakarta">
    <main className="mx-auto max-w-3xl px-4 py-6"><Answer /></main>
  </NextIntlClientProvider>,
);
