"use client";

import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { generateChapterSummary } from "@/lib/materials/client-api";
import { useLocale } from "next-intl";
import { normalizeLocale, type Locale } from "@/lib/i18n/locale";
import { isQueryAccountCurrent } from "@/lib/query/client";
import { ApiError } from "@/lib/query/http";
import { queryKeys } from "@/lib/query/keys";

export function useChapterSummary({ studentId, chapterId, chapterTitle, demo }: {
  studentId?: string;
  chapterId: string;
  chapterTitle: string;
  demo: boolean;
}) {
  const client = useQueryClient();
  const pending = useRef(false);
  const locale = normalizeLocale(useLocale()) ?? "id";
  const [demoLoaded, setDemoLoaded] = useState(false);
  const mutation = useMutation({
    mutationKey: queryKeys.materials.summary(studentId ?? "", chapterId, locale),
    mutationFn: (responseLanguage: Locale) => {
      if (!studentId || !isQueryAccountCurrent(client, studentId)) throw new ApiError(409, "Account changed");
      return generateChapterSummary(studentId, chapterId, responseLanguage);
    },
    retry: false,
    networkMode: "always",
  });
  const current = mutation.variables === locale;
  const demoSummary = demoLoaded ? {
    keyConcepts: [chapterTitle],
    commonMistakes: [locale === "en" ? "Skipping definitions and conditions for applying a concept." : "Melewatkan definisi dan syarat penggunaan konsep."],
    importantFormulas: [],
    practiceRecommendations: [locale === "en" ? "Work through an example, then check each step." : "Kerjakan contoh, lalu periksa setiap langkah."],
  } : null;
  const summary = demo ? demoSummary : current && !mutation.data?.budgetExhausted ? mutation.data?.summary ?? null : null;
  const load = async () => {
    if (summary || pending.current) return;
    if (demo) {
      setDemoLoaded(true);
      return;
    }
    pending.current = true;
    try { await mutation.mutateAsync(locale); }
    catch { /* The sheet presents the error; generating again requires a click. */ }
    finally { pending.current = false; }
  };
  return {
    summary,
    loading: mutation.isPending,
    error: !current ? null : mutation.isError ? "request" as const : mutation.data?.budgetExhausted ? "budget" as const : null,
    load,
  };
}
