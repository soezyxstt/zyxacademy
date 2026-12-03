"use client";

import { useState } from "react";
import { FormativeCheckEndpointProvider } from "@/components/course/formative-check-endpoint-context";
import { StructuredArticleReader } from "@/components/course/structured-article-reader";
import { TutorProvider } from "@/components/course/tutor-drawer";
import type { PublicArticleReadModel } from "@/lib/articles/structured-read-model";

export function PipeArticleReader({ article }: { article: PublicArticleReadModel }) {
  const [completed, setCompleted] = useState(false);
  return (
    <TutorProvider>
      <FormativeCheckEndpointProvider endpointBase="/visual-fixtures/engineering-3d/pipe-article/check">
        <StructuredArticleReader
          article={article}
          course={{ title: "Mekanika fluida" }}
          adapter={{ completed, ready: true, onComplete: () => setCompleted(true) }}
        />
      </FormativeCheckEndpointProvider>
    </TutorProvider>
  );
}
