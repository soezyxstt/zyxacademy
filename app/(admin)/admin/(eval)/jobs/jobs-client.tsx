"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { useLocale, useTranslations } from "next-intl";
import { useQueryAccountId } from "@/hooks/use-query-account";
import { ApiError, ApiResponseError, requestJson } from "@/lib/query/http";
import { queryKeys } from "@/lib/query/keys";
import { Button } from "@/components/ui/button";
import { Plus, Zap, RefreshCw } from "lucide-react";
import { toast } from "@/components/ui/toast";
import { StatusBadge } from "@/components/admin/status-badges";
import { AdminSectionTitle } from "@/components/admin/section-title";
import { AdminEmptyState } from "@/components/admin/state-panels";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const jobStatusSchema = z.enum(["pending", "processing", "completed", "failed"]);

const generationJobSchema = z.object({
 id: z.string(),
 courseId: z.string(),
 tutorId: z.string(),
 status: jobStatusSchema,
 promptParameters: z.unknown(),
 targetCount: z.number(),
 generatedCount: z.number(),
 tokenUsage: z.number(),
 errorMessage: z.string().nullable().optional(),
 createdAt: z.union([z.string(), z.date(), z.number()]),
 updatedAt: z.union([z.string(), z.date(), z.number()]),
});

const generationJobsResponseSchema = z.array(generationJobSchema);

const createJobResponseSchema = z.object({
 jobId: z.string(),
 targetCount: z.number().optional(),
});

type JobStatus = z.infer<typeof jobStatusSchema>;
type Job = z.infer<typeof generationJobSchema>;

interface Course {
 id: string;
 title: string;
}

interface Chapter {
 id: string;
 courseId: string;
 title: string;
 orderIndex: number;
}

interface KnowledgeObject {
 id: string;
 courseId: string;
 chapterId: string;
 title: string;
 conceptName: string;
}

interface Props {
 jobs: Job[];
 courses: Course[];
 chapters: Chapter[];
 knowledgeObjects: KnowledgeObject[];
 courseMap: Record<string, string>;
}

const statusTone: Record<JobStatus, "muted" | "info" | "success" | "error"> = {
  pending: "muted",
  processing: "info",
  completed: "success",
  failed: "error",
};

export function GenerationJobsClient({ jobs, courses, chapters, knowledgeObjects, courseMap }: Props) {
 const t = useTranslations("adminEval.jobs");
 const locale = useLocale();
 const accountId = useQueryAccountId();
 const queryClient = useQueryClient();
 const jobsQueryKey = queryKeys.admin.generationJobs(accountId);
 const [showForm, setShowForm] = useState(false);

 const jobsQuery = useQuery({
  queryKey: jobsQueryKey,
  queryFn: ({ signal }) =>
   requestJson("/api/admin/generation-jobs", generationJobsResponseSchema, { signal }),
  initialData: jobs,
  retry: false,
  refetchInterval: (query) => {
   if (
    query.state.error instanceof ApiError &&
    (query.state.error.status === 401 || query.state.error.status === 403)
   ) {
    return false;
   }
   const current = query.state.data ?? [];
   return current.some((job) => job.status === "pending" || job.status === "processing")
    ? 3000
    : false;
  },
  refetchIntervalInBackground: false,
 });

 const currentJobs = jobsQuery.data;

 const createJobMutation = useMutation({
  mutationKey: queryKeys.admin.mutation("generation-jobs", "createJob", accountId),
  mutationFn: async (input: { courseId: string; chapterId: string; koId: string }) =>
   requestJson("/api/admin/generation-jobs", createJobResponseSchema, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
   }),
  retry: false,
  networkMode: "always",
 });
 const submitting = createJobMutation.isPending;
 const [form, setForm] = useState({
  courseId: "",
  chapterId: "",
  koId: "all",
 });

 const filteredChapters = chapters.filter((c) => c.courseId === form.courseId);
 const filteredKOs = knowledgeObjects.filter((k) => k.chapterId === form.chapterId);

 async function handleCreate(e: React.FormEvent) {
  e.preventDefault();
  if (!form.courseId || !form.chapterId) {
   toast.error(t("courseChapterRequired"));
   return;
  }
  try {
   const data = await createJobMutation.mutateAsync(form);
   const targetCount = data.targetCount ?? (form.koId === "all" ? filteredKOs.length : 1);
   toast.success(t("jobCreatedWithId", { id: data.jobId }));
   setShowForm(false);

   const optimisticJob: Job = {
    id: data.jobId,
    courseId: form.courseId,
    tutorId: "",
    status: "pending",
    promptParameters: {
     chapterId: form.chapterId,
     koId: form.koId,
     logs: [
      `[${new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" }).format(new Date())}] ${t("jobCreated")}`,
     ],
    },
    targetCount,
    generatedCount: 0,
    tokenUsage: 0,
    errorMessage: null,
    createdAt: new Date(),
    updatedAt: new Date(),
   };

   queryClient.setQueryData<Job[]>(jobsQueryKey, (prev) => [
    optimisticJob,
    ...(prev ?? []).filter((job) => job.id !== data.jobId),
   ]);
   void queryClient.invalidateQueries({ queryKey: jobsQueryKey });
  } catch (error) {
   if (error instanceof ApiError || error instanceof ApiResponseError) {
    toast.error(t("createFailed"));
   } else {
    toast.error(t("networkError"));
   }
  }
 }

 return (
 <div>
 <div className="mb-(--compact-gap) flex flex-wrap items-center justify-between gap-2">
 <p className="text-body-sm text-muted-foreground">{currentJobs.length} {t("latest")}</p>
 <Button
 className="min-h-9"
 aria-expanded={showForm}
 onClick={() => setShowForm((v) => !v)}
 variant={showForm ? "outline" : "default"}
 >
 <Plus className="size-4" />
 {showForm ? t("close") : t("createJob")}
 </Button>
 </div>

 {showForm && (
 <form
 onSubmit={handleCreate}
 className="mb-(--related-gap) space-y-(--compact-gap) border-y border-border/60 py-(--row-padding)"
 >
  <AdminSectionTitle size="h6" icon={Zap} iconClassName="text-status-warning" title={t("questionGeneration")} />

  <div className="grid gap-4 sm:grid-cols-2">
  <div>
  <label htmlFor="generation-course" className="mb-1 block text-body-sm font-semibold text-foreground">{t("course")}</label>
  <Select
    value={form.courseId}
    onValueChange={(courseId) => {
      setForm({ courseId, chapterId: "", koId: "all" });
    }}
  >
    <SelectTrigger id="generation-course">
      <SelectValue placeholder={t("selectCourse")} />
    </SelectTrigger>
    <SelectContent>
      {courses.map((c) => (
        <SelectItem key={c.id} value={c.id}>
          {c.title}
        </SelectItem>
      ))}
    </SelectContent>
  </Select>
  </div>

  <div>
  <label htmlFor="generation-chapter" className="mb-1 block text-body-sm font-semibold text-foreground">{t("chapter")}</label>
  <Select
    value={form.chapterId}
    onValueChange={(chapterId) => {
      setForm((f) => ({ ...f, chapterId, koId: "all" }));
    }}
    disabled={!form.courseId}
  >
    <SelectTrigger id="generation-chapter">
      <SelectValue placeholder={t("selectChapter")} />
    </SelectTrigger>
    <SelectContent>
      {filteredChapters.map((c) => (
        <SelectItem key={c.id} value={c.id}>
          {t("chapterNumber", { number: c.orderIndex, title: c.title })}
        </SelectItem>
      ))}
    </SelectContent>
  </Select>
  </div>
  </div>

  <div>
  <label htmlFor="generation-ko" className="mb-1 block text-body-sm font-semibold text-foreground">{t("knowledgeObject")}</label>
  <Select
    value={form.koId}
    onValueChange={(koId) => setForm((f) => ({ ...f, koId }))}
    disabled={!form.chapterId}
  >
    <SelectTrigger id="generation-ko">
      <SelectValue placeholder={t("allKnowledgeObjects")} />
    </SelectTrigger>
    <SelectContent>
      <SelectItem value="all">{t("allKnowledgeObjects")}</SelectItem>
      {filteredKOs.map((k) => (
        <SelectItem key={k.id} value={k.id}>
          [{k.conceptName}] {k.title}
        </SelectItem>
      ))}
    </SelectContent>
  </Select>
  </div>

 {form.chapterId && (
 <p className="text-body-xs text-muted-foreground">
 {form.koId === "all"
 ? t("knowledgeObjectCount", { count: filteredKOs.length })
 : t("oneKnowledgeObject")}
 </p>
 )}

 <div className="flex gap-3 pt-2">
 <Button type="submit" className="rounded-lg" disabled={submitting}>
 {submitting ? t("submitting") : t("run")}
 </Button>
 <Button
 type="button"
 variant="outline"
 className="rounded-lg"
 onClick={() => setShowForm(false)}
 >
 {t("cancel")}
 </Button>
 </div>
 </form>
 )}

 {currentJobs.length === 0 ? (
 <AdminEmptyState icon={Zap} className="py-8" title={t("empty")} />
 ) : (
 <div className="divide-y divide-border">
 {currentJobs.map((job) => {
 const params = (job.promptParameters && typeof job.promptParameters === "object"
  ? job.promptParameters
  : {}) as { chapterId?: string; koId?: string; logs?: unknown };
 const chapter = chapters.find((c) => c.id === params.chapterId);
 const chapterDisplay = chapter ? t("chapterNumber", { number: chapter.orderIndex, title: chapter.title }) : params.chapterId || "";
 const koTitle = params.koId && params.koId !== "all"
 ? knowledgeObjects.find((k) => k.id === params.koId)?.title || params.koId
 : t("allKnowledgeObjects");

 return (
 <div key={job.id} className="py-4 flex items-start gap-4">
 <Zap className="size-5 text-status-warning mt-0.5 shrink-0" />
 <div className="flex-1 min-w-0">
 <div className="flex items-center gap-2 flex-wrap">
 <span className="font-medium text-foreground text-body-sm">
 {chapterDisplay}
 </span>
 <span className="text-muted-foreground text-body-sm">·</span>
 <span className="text-body-sm text-foreground">
 {koTitle}
 </span>
 <span className="text-muted-foreground text-body-sm">·</span>
 <span className="text-body-sm text-muted-foreground">
 {courseMap[job.courseId] ?? job.courseId}
 </span>
 <StatusBadge tone={statusTone[job.status]}>{t(job.status)}</StatusBadge>
 </div>
 <p className="text-body-sm text-muted-foreground mt-1">
 {t("questionsGenerated", { generated: job.generatedCount, target: job.targetCount })} ·{" "}
 {new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(job.createdAt))}
 </p>
 {Array.isArray(params.logs) && params.logs.length > 0 && (
 <div className="mt-2.5 rounded-lg border border-border bg-muted/20 p-3 text-body-xs font-mono space-y-1 text-muted-foreground max-h-36 overflow-y-auto">
 <p className="font-sans font-bold text-body-xs text-muted-foreground mb-1">{t("progressDetails")}</p>
 {params.logs.map((log, idx) => (
 <div key={idx} className="leading-relaxed">
 {String(log)}
 </div>
 ))}
 </div>
 )}
 {job.errorMessage && (
 <p className="text-body-sm text-status-error mt-1.5 font-medium">
 {t("errorDetails")} {job.errorMessage}
 </p>
 )}
 </div>
 {(job.status === "pending" || job.status === "processing") && (
 <Button
 type="button" variant="ghost" size="icon"
 onClick={() => void jobsQuery.refetch()}
 aria-label={t("refreshStatus")}
 >
 <RefreshCw className="size-4" />
 </Button>
 )}
 </div>
 );
 })}
 </div>
 )}
 </div>
 );
}

