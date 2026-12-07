"use client";

import { useState, useEffect, useRef } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Plus, Zap, RefreshCw } from "lucide-react";
import { toast } from "@/components/ui/toast";
import { StatusBadge } from "@/components/admin/status-badges";
import { AdminSectionTitle } from "@/components/admin/section-title";
import { AdminEmptyState } from "@/components/admin/state-panels";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

type JobStatus = "pending" | "processing" | "completed" | "failed";

interface Job {
 id: string;
 courseId: string;
 tutorId: string;
 status: JobStatus;
 promptParameters: unknown;
 targetCount: number;
 generatedCount: number;
 tokenUsage: number;
 errorMessage: string | null;
 createdAt: Date;
 updatedAt: Date;
}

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
 const [showForm, setShowForm] = useState(false);
 const [submitting, setSubmitting] = useState(false);
 const [localJobs, setLocalJobs] = useState(jobs);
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
 setSubmitting(true);
 try {
 const res = await fetch("/api/admin/generation-jobs", {
 method: "POST",
 headers: { "Content-Type": "application/json" },
 body: JSON.stringify(form),
 });
 const data = await res.json();
 if (!res.ok) {
 toast.error(t("createFailed"));
 return;
 }

 const targetCount = data.targetCount ?? (form.koId === "all" ? filteredKOs.length : 1);
 toast.success(t("jobCreatedWithId", { id: data.jobId }));
 setShowForm(false);

 // Optimistically add job to list
 setLocalJobs((prev) => [
 {
 id: data.jobId,
 courseId: form.courseId,
 tutorId: "",
 status: "pending" as JobStatus,
 promptParameters: {
 chapterId: form.chapterId,
 koId: form.koId,
 logs: [`[${new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" }).format(new Date())}] ${t("jobCreated")}`]
 },
 targetCount,
 generatedCount: 0,
 tokenUsage: 0,
 errorMessage: null,
 createdAt: new Date(),
 updatedAt: new Date(),
 },
 ...prev,
 ]);
  } catch {
 toast.error(t("networkError"));
 } finally {
 setSubmitting(false);
 }
 }

 const inFlightRef = useRef<Set<string>>(new Set());

 async function refreshJob(jobId: string) {
 if (inFlightRef.current.has(jobId)) return;
 inFlightRef.current.add(jobId);
 try {
 const res = await fetch(`/api/admin/generation-jobs/${jobId}`);
 if (!res.ok) return;
 const updated = await res.json();
 setLocalJobs((prev) => prev.map((j) => {
 if (j.id !== jobId) return j;
 const currentTime = j.updatedAt ? new Date(j.updatedAt).getTime() : NaN;
 const incomingTime = updated?.updatedAt ? new Date(updated.updatedAt).getTime() : NaN;
 if (!Number.isNaN(currentTime) && !Number.isNaN(incomingTime) && incomingTime < currentTime) return j;
 return updated;
 }));
 } catch {
 return;
 } finally {
 inFlightRef.current.delete(jobId);
 }
 }

 // Auto-poll any in-flight job so status/logs update live without a manual click.
 const activeIds = localJobs
 .filter((j) => j.status === "pending" || j.status === "processing")
 .map((j) => j.id);
 const activeKey = activeIds.join(",");
 const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

 useEffect(() => {
 if (activeIds.length === 0) {
 if (pollRef.current) {
 clearInterval(pollRef.current);
 pollRef.current = null;
 }
 return;
 }
 const interval = setInterval(() => {
 activeKey.split(",").forEach((id) => {
 if (id) refreshJob(id);
 });
 }, 3000);
 pollRef.current = interval;
 return () => clearInterval(interval);
 // eslint-disable-next-line react-hooks/exhaustive-deps
 }, [activeKey]);

 return (
 <div>
 <div className="mb-(--compact-gap) flex flex-wrap items-center justify-between gap-2">
 <p className="text-body-sm text-muted-foreground">{localJobs.length} {t("latest")}</p>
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

 {localJobs.length === 0 ? (
 <AdminEmptyState icon={Zap} className="py-8" title={t("empty")} />
 ) : (
 <div className="divide-y divide-border">
 {localJobs.map((job) => {
 const params = job.promptParameters as Record<string, any> || {};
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
 {params?.logs && Array.isArray(params.logs) && params.logs.length > 0 && (
 <div className="mt-2.5 rounded-lg border border-border bg-muted/20 p-3 text-body-xs font-mono space-y-1 text-muted-foreground max-h-36 overflow-y-auto">
 <p className="font-sans font-bold text-body-xs text-muted-foreground mb-1">{t("progressDetails")}</p>
 {params.logs.map((log: string, idx: number) => (
 <div key={idx} className="leading-relaxed">
 {log}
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
 onClick={() => refreshJob(job.id)}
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

