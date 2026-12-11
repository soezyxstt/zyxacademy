"use client";

import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { queryKeys } from "@/lib/query/keys";
import { AssessmentQuestionEnglishInputs, assessmentEnglishForSave } from "@/components/course/assessment-english-fields";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import type { QuestionEnglish } from "@/lib/asesmen/english";

export type QuestionEnglishDialogSource = {
  id: string;
  prompt: string;
  options: string[];
  explanation: string;
  english?: QuestionEnglish | null;
  englishRevision: string;
};

export function QuestionEnglishDialog({ question, close }: {
  question: QuestionEnglishDialogSource;
  close: () => void;
}) {
  const t = useTranslations("adminEval.assessmentEnglish");
  const router = useRouter();
  const [english, setEnglish] = useState<QuestionEnglish>(question.english ?? {});
  const saveEnglishMutation = useMutation({
    mutationKey: queryKeys.admin.mutation("questions", "updateQuestionEnglish"),
    mutationFn: ({ id, english: englishValue, expectedRevision }: {
      id: string;
      english: QuestionEnglish | null;
      expectedRevision: string;
    }) => fetch(`/api/admin/questions/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        english: englishValue,
        expectedRevision,
      }),
    }),
    retry: false,
    networkMode: "always",
  });
  const saving = saveEnglishMutation.isPending;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    try {
      const response = await saveEnglishMutation.mutateAsync({
        id: question.id,
        english: assessmentEnglishForSave(english, question.options.length),
        expectedRevision: question.englishRevision,
      });
      if (response.status === 409) {
        toast.error(t("conflict"));
        router.refresh();
        return;
      }
      if (!response.ok) throw new Error();
      toast.success(t("saved"));
      close();
      router.refresh();
    } catch {
      toast.error(t("saveFailed"));
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) close(); }}>
      <DialogContent aria-describedby={undefined} className="flex max-h-[85dvh] flex-col">
        <DialogHeader>
          <DialogTitle>{t("edit")}</DialogTitle>
        </DialogHeader>
        <form onSubmit={save} className="flex min-h-0 flex-col gap-4">
          <div className="min-h-0 overflow-y-auto px-1 pb-1">
            <AssessmentQuestionEnglishInputs value={english} optionCount={question.options.length} onChange={setEnglish} source={question} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close} disabled={saving}>{t("cancel")}</Button>
            <Button type="submit" isLoading={saving}>{t("save")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
