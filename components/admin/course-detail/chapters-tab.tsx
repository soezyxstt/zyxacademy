"use client";

import type { StudyTranslations } from "@/lib/study/presentation";
import { useState, useEffect, useRef } from "react";
import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useTranslations } from "@/lib/i18n/client";
import { queryKeys } from "@/lib/query/keys";
import { toast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { AdminTable, AdminTableHead } from "@/components/admin/table";
import { AdminConfirmDialog } from "@/components/admin/confirm-dialog";
import { AdminEmptyState } from "@/components/admin/state-panels";
import { AdminIconAction } from "@/components/admin/icon-action";
import {
  saveChapter,
  deleteChapter,
  reorderChapters,
} from "@/app/(admin)/admin/(academic)/courses/actions";
import {
  Layers,
  Plus,
  Edit2,
  Trash2,
  ArrowUp,
  ArrowDown,
  BookOpen,
  FileText,
  Library,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from "@/components/ui/dialog";

type Chapter = {
  id: string;
  courseId: string;
  title: string;
  translations?: StudyTranslations<"title" | "description"> | null;
  orderIndex: number;
  description?: string | null;
  status?: string | null;
};

type UploadedMaterial = {
  id: string;
  chapterIds: any;
};

type QuestionItem = {
  id: string;
  chapterId?: string | null;
};

type Props = {
  courseId: string;
  courseTitle: string;
  initialChapters: Chapter[];
  materials?: UploadedMaterial[];
  questions?: QuestionItem[];
};

export function ChaptersTab({
  courseId,
  courseTitle: _courseTitle,
  initialChapters,
  materials = [],
  questions = [],
}: Props) {
  const t = useTranslations("adminAcademic");
  const router = useRouter();
  const [chapters, setChapters] = useState<Chapter[]>(initialChapters);
  const reorderingRef = useRef(false);

  const saveChapterMutation = useMutation({
    mutationKey: queryKeys.admin.mutation("chapters", "saveChapter"),
    mutationFn: (input: {
      id: string | null;
      courseId: string;
      title: string;
      orderIndex: number;
      description: string | null;
      translations?: StudyTranslations<"title" | "description"> | null;
    }) => saveChapter(input.id, input.courseId, input.title, input.orderIndex, input.description, input.translations),
    retry: false,
    networkMode: "always",
  });

  const deleteChapterMutation = useMutation({
    mutationKey: queryKeys.admin.mutation("chapters", "deleteChapter"),
    mutationFn: (id: string) => deleteChapter(id),
    retry: false,
    networkMode: "always",
  });

  const reorderChaptersMutation = useMutation({
    mutationKey: queryKeys.admin.mutation("chapters", "reorderChapters"),
    scope: { id: "admin-chapters-reorder" },
    mutationFn: (input: { courseId: string; chapterIds: string[]; movedId: string }) =>
      reorderChapters(input.courseId, input.chapterIds),
    retry: false,
    networkMode: "always",
  });

  const addingChapter =
    saveChapterMutation.isPending && saveChapterMutation.variables?.id === null;
  const loading =
    deleteChapterMutation.isPending ||
    (saveChapterMutation.isPending && saveChapterMutation.variables?.id !== null);
  const reordering = reorderChaptersMutation.isPending;
  const actionLoadingId = reorderChaptersMutation.isPending
    ? reorderChaptersMutation.variables?.movedId ?? null
    : null;

  useEffect(() => {
    setChapters(initialChapters);
  }, [initialChapters]);

  // New Chapter Form
  const [newTitle, setNewTitle] = useState("");
  const [newDescription, setNewDescription] = useState("");

  // Edit Chapter Modal
  const [editingChapter, setEditingChapter] = useState<Chapter | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editOrder, setEditOrder] = useState(1);
  const [editEnglishTitle, setEditEnglishTitle] = useState("");
  const [editEnglishDescription, setEditEnglishDescription] = useState("");
  const [editDescription, setEditDescription] = useState("");

  // Delete Confirmation
  const [deletingChapter, setDeletingChapter] = useState<Chapter | null>(null);

  const handleAddChapter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) {
      toast.error(t("courseDetail.chapters.validation.title"));
      return;
    }

    const res = await saveChapterMutation.mutateAsync({
      id: null,
      courseId,
      title: newTitle.trim(),
      orderIndex: 0,
      description: newDescription.trim() || null,
    });

    if (res.success) {
      toast.success(t("courseDetail.chapters.success.create"));
      setNewTitle("");
      setNewDescription("");
      router.refresh();
    } else {
      toast.error(t(res.code === "CHAPTER_DESCRIPTION_UNAVAILABLE" ? "courseDetail.chapters.errors.descriptionUnavailable" : "courseDetail.chapters.errors.create"));
    }
  };

  const startEditChapter = (ch: Chapter) => {
    setEditingChapter(ch);
    setEditTitle(ch.title);
    setEditOrder(ch.orderIndex);
    setEditDescription(ch.description || "");
    setEditEnglishTitle(ch.translations?.en.title ?? "");
    setEditEnglishDescription(ch.translations?.en.description ?? "");
  };

  const handleSaveEdit = async () => {
    if (!editingChapter || !editTitle.trim()) {
      toast.error(t("courseDetail.chapters.validation.title"));
      return;
    }

    const en = { title: editEnglishTitle.trim() || undefined, description: editEnglishDescription.trim() || undefined };
    const res = await saveChapterMutation.mutateAsync({
      id: editingChapter.id,
      courseId,
      title: editTitle.trim(),
      orderIndex: editOrder,
      description: editDescription.trim() || null,
      translations: en.title || en.description ? { en } : null,
    });

    if (res.success) {
      toast.success(t("courseDetail.chapters.success.update"));
      setEditingChapter(null);
      router.refresh();
    } else {
      toast.error(t(res.code === "CHAPTER_DESCRIPTION_UNAVAILABLE" ? "courseDetail.chapters.errors.descriptionUnavailable" : "courseDetail.chapters.errors.update"));
    }
  };

  const handleDeleteChapter = async () => {
    if (!deletingChapter) return;
    const res = await deleteChapterMutation.mutateAsync(deletingChapter.id);
    setDeletingChapter(null);

    if (res.success) {
      toast.success(t("courseDetail.chapters.success.delete"));
      router.refresh();
    } else {
      toast.error(t("courseDetail.chapters.errors.delete"));
    }
  };

  const handleMove = async (index: number, direction: "up" | "down") => {
    if (reordering || reorderingRef.current) return;
    const targetIndex = direction === "up" ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= chapters.length) return;

    reorderingRef.current = true;
    const previousChapters = chapters;
    const newOrder = [...chapters];
    const [moved] = newOrder.splice(index, 1);
    newOrder.splice(targetIndex, 0, moved);

    setChapters(newOrder);

    try {
      const reorderRes = await reorderChaptersMutation.mutateAsync({
        courseId,
        chapterIds: newOrder.map((c) => c.id),
        movedId: moved.id,
      });

      if (reorderRes.success) {
        toast.success(t("courseDetail.chapters.success.reorder"));
        router.refresh();
      } else {
        toast.error(t("courseDetail.chapters.errors.reorder"));
        setChapters(previousChapters);
      }
    } catch {
      toast.error(t("courseDetail.chapters.errors.reorder"));
      setChapters(previousChapters);
    } finally {
      reorderingRef.current = false;
    }
  };

  return (
    <div className="space-y-(--related-gap)">
      {/* Add New Chapter Inline Form */}
      <form onSubmit={handleAddChapter} className="flex flex-wrap items-center gap-2">
        <Input
          aria-label={t("courseDetail.chapters.newTitle")}
          placeholder={t("courseDetail.chapters.newTitle")}
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
          disabled={addingChapter}
          className="h-9 min-w-32 flex-1 rounded-lg sm:max-w-72"
        />
        <Input
          aria-label={t("courseDetail.chapters.descriptionOptional")}
          placeholder={t("courseDetail.chapters.descriptionOptional")}
          value={newDescription}
          onChange={(e) => setNewDescription(e.target.value)}
          disabled={addingChapter}
          className="h-9 min-w-32 flex-1 rounded-lg"
        />
        <AdminIconAction
          type="submit"
          label={t("courseDetail.chapters.add")}
          disabled={addingChapter || !newTitle.trim()}
          isLoading={addingChapter}
          className="ml-auto"
        >
          <Plus className="size-4" aria-hidden />
        </AdminIconAction>
      </form>

      {/* Chapters List */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 font-heading text-body-base font-bold text-foreground">
            <Layers className="size-4 text-muted-foreground" aria-hidden />
            {t("courseDetail.chapters.count", { count: chapters.length })}
          </h2>
        </div>

        {chapters.length === 0 ? (
          <AdminEmptyState compact icon={BookOpen} title={t("courseDetail.chapters.empty.title")} description={t("courseDetail.chapters.empty.description")} />
        ) : (
          <>
            {/* Mobile stacked rows */}
            <div className="divide-y divide-border/60 border-y border-border/60 md:hidden">
              {chapters.map((ch, idx) => {
                const linkedMaterials = materials.filter((m) => {
                  const ids = Array.isArray(m.chapterIds)
                    ? m.chapterIds
                    : typeof m.chapterIds === "string"
                    ? JSON.parse(m.chapterIds || "[]")
                    : [];
                  return ids.includes(ch.id);
                }).length;

                const linkedQuestions = questions.filter((q) => q.chapterId === ch.id).length;

                return (
                  <div key={ch.id} className="space-y-1 py-(--row-padding)">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-start gap-2">
                          <Badge
                            variant="outline"
                            className="shrink-0 rounded-md bg-muted/40 px-1.5 py-0.5 font-mono text-body-xs font-bold"
                          >
                            {t("courseDetail.chapters.orderWithNumber", { number: ch.orderIndex })}
                          </Badge>
                          <p className="min-w-0 wrap-anywhere text-body-sm font-semibold text-foreground">
                            {ch.title}
                          </p>
                        </div>
                        {ch.description && (
                          <p className="line-clamp-2 text-body-xs text-muted-foreground">
                            {ch.description}
                          </p>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-0.5">
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="size-8 rounded-md"
                          onClick={() => startEditChapter(ch)}
                          aria-label={t("courseDetail.chapters.edit")}
                          title={t("courseDetail.chapters.edit")}
                        >
                          <Edit2 className="size-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="size-8 rounded-md text-destructive hover:bg-destructive/10 hover:text-destructive"
                          onClick={() => setDeletingChapter(ch)}
                          aria-label={t("courseDetail.chapters.delete")}
                          title={t("courseDetail.chapters.delete")}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        {linkedMaterials > 0 && (
                          <Badge
                            variant="secondary"
                            className="gap-1 rounded-md px-1.5 py-0.5 text-body-2xs font-medium"
                          >
                            <FileText className="size-3 text-brand-secondary" />
                            <span>{t("courseDetail.chapters.documentsWithCount", { count: linkedMaterials })}</span>
                          </Badge>
                        )}
                        {linkedQuestions > 0 && (
                          <Badge
                            variant="secondary"
                            className="gap-1 rounded-md px-1.5 py-0.5 text-body-2xs font-medium"
                          >
                            <Library className="size-3 text-brand-primary" />
                            <span>{t("courseDetail.chapters.questionsWithCount", { count: linkedQuestions })}</span>
                          </Badge>
                        )}
                        {linkedMaterials === 0 && linkedQuestions === 0 && (
                          <span className="text-body-xs text-muted-foreground/70">
                            {t("courseDetail.chapters.noRelatedContent")}
                          </span>
                        )}
                      </div>

                      <div className="inline-flex shrink-0 items-center gap-0.5">
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="size-7 rounded"
                          disabled={idx === 0 || actionLoadingId === ch.id || reordering}
                          onClick={() => handleMove(idx, "up")}
                          aria-label={t("courseDetail.chapters.moveUp")}
                          title={t("courseDetail.chapters.moveUp")}
                        >
                          <ArrowUp className="size-3.5" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="size-7 rounded"
                          disabled={idx === chapters.length - 1 || actionLoadingId === ch.id || reordering}
                          onClick={() => handleMove(idx, "down")}
                          aria-label={t("courseDetail.chapters.moveDown")}
                          title={t("courseDetail.chapters.moveDown")}
                        >
                          <ArrowDown className="size-3.5" />
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop table */}
            <AdminTable className="hidden md:block">
              <table className="w-full text-left text-body-xs">
                <AdminTableHead>
                  <tr>
                    <th className="px-3.5 py-2 w-20 text-center">{t("courseDetail.chapters.order")}</th>
                    <th className="px-3.5 py-2">{t("courseDetail.chapters.title")}</th>
                    <th className="px-3.5 py-2 w-56">{t("courseDetail.chapters.relatedContent")}</th>
                    <th className="px-3.5 py-2 w-24 text-center">{t("courseDetail.chapters.position")}</th>
                    <th className="px-3.5 py-2 w-20 text-right">{t("courseDetail.chapters.actions")}</th>
                  </tr>
                </AdminTableHead>
                <tbody className="divide-y divide-border/50">
                  {chapters.map((ch, idx) => {
                    const linkedMaterials = materials.filter((m) => {
                      const ids = Array.isArray(m.chapterIds)
                        ? m.chapterIds
                        : typeof m.chapterIds === "string"
                        ? JSON.parse(m.chapterIds || "[]")
                        : [];
                      return ids.includes(ch.id);
                    }).length;

                    const linkedQuestions = questions.filter((q) => q.chapterId === ch.id).length;

                    return (
                      <tr key={ch.id} className="hover:bg-muted/20 transition-colors">
                        <td className="px-3.5 py-2.5 text-center">
                          <Badge
                            variant="outline"
                            className="font-mono font-bold text-body-xs px-2 py-0.5 rounded-md bg-muted/40"
                          >
                            {t("courseDetail.chapters.orderWithNumber", { number: ch.orderIndex })}
                          </Badge>
                        </td>
                        <td className="px-3.5 py-2.5">
                          <div className="space-y-0.5">
                            <p className="font-semibold text-foreground text-body-sm">
                              {ch.title}
                            </p>
                            {ch.description && (
                              <p className="text-body-xs text-muted-foreground line-clamp-1">
                                {ch.description}
                              </p>
                            )}
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {linkedMaterials > 0 && (
                              <Badge
                                variant="secondary"
                                className="text-[10px] gap-1 px-1.5 py-0.5 rounded-md font-medium"
                              >
                                <FileText className="size-3 text-brand-secondary" />
                                <span>{t("courseDetail.chapters.documentsWithCount", { count: linkedMaterials })}</span>
                              </Badge>
                            )}
                            {linkedQuestions > 0 && (
                              <Badge
                                variant="secondary"
                                className="text-[10px] gap-1 px-1.5 py-0.5 rounded-md font-medium"
                              >
                                <Library className="size-3 text-brand-primary" />
                                <span>{t("courseDetail.chapters.questionsWithCount", { count: linkedQuestions })}</span>
                              </Badge>
                            )}
                            {linkedMaterials === 0 && linkedQuestions === 0 && (
                              <span className="text-muted-foreground/60 text-body-xs">
                                {t("courseDetail.chapters.noRelatedContent")}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5 text-center">
                          <div className="inline-flex items-center gap-0.5 bg-muted/40 p-0.5 rounded-md border border-border/40">
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="size-6 rounded"
                              disabled={idx === 0 || actionLoadingId === ch.id || reordering}
                              onClick={() => handleMove(idx, "up")}
                              title={t("courseDetail.chapters.moveUp")}
                            >
                              <ArrowUp className="size-3" />
                            </Button>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="size-6 rounded"
                              disabled={idx === chapters.length - 1 || actionLoadingId === ch.id || reordering}
                              onClick={() => handleMove(idx, "down")}
                              title={t("courseDetail.chapters.moveDown")}
                            >
                              <ArrowDown className="size-3" />
                            </Button>
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5 text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="size-7 rounded-md hover:bg-muted"
                              onClick={() => startEditChapter(ch)}
                              title={t("courseDetail.chapters.edit")}
                            >
                              <Edit2 className="size-3" />
                            </Button>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="size-7 rounded-md text-destructive hover:text-destructive hover:bg-destructive/10"
                              onClick={() => setDeletingChapter(ch)}
                              title={t("courseDetail.chapters.delete")}
                            >
                              <Trash2 className="size-3" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </AdminTable>
          </>
        )}
      </div>

      {/* Edit Chapter Modal */}
      <Dialog open={!!editingChapter} onOpenChange={(open) => !open && setEditingChapter(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t("courseDetail.chapters.edit")}</DialogTitle>
            <DialogDescription>
              {t("courseDetail.chapters.editDescription")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1">
              <Label className="text-body-sm font-semibold text-foreground">{t("courseDetail.chapters.title")}</Label>
              <Input
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                disabled={loading}
                className="rounded-lg"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-body-sm font-semibold text-foreground">{t("courseDetail.chapters.orderNumber")}</Label>
              <Input
                type="number"
                min={1}
                value={editOrder}
                onChange={(e) => setEditOrder(parseInt(e.target.value) || 1)}
                disabled={loading}
                className="rounded-lg"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-body-sm font-semibold text-foreground">{t("courseDetail.chapters.descriptionOptional")}</Label>
              <Textarea
                rows={3}
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
                disabled={loading}
                className="rounded-lg"
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="chapter-title-en">{t("englishContent.title")}</Label>
            <Input id="chapter-title-en" value={editEnglishTitle} onChange={(event) => setEditEnglishTitle(event.target.value)} disabled={loading} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="chapter-description-en">{t("englishContent.description")}</Label>
            <Textarea id="chapter-description-en" value={editEnglishDescription} onChange={(event) => setEditEnglishDescription(event.target.value)} disabled={loading} rows={2} />
          </div>
          <DialogFooter className="flex-row flex-wrap justify-end">
            <DialogClose asChild>
              <Button variant="outline" size="sm" disabled={loading} className="rounded-lg">
                {t("common.cancel")}
              </Button>
            </DialogClose>
            <Button
              size="sm"
              onClick={handleSaveEdit}
              disabled={loading || !editTitle.trim()}
              isLoading={loading}
              className="rounded-lg"
            >
              {t("common.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Chapter Dialog */}
      <AdminConfirmDialog
        open={!!deletingChapter}
        onOpenChange={(open) => { if (!open) setDeletingChapter(null); }}
        title={t("courseDetail.chapters.deleteTitle")}
        description={t.rich("courseDetail.chapters.deleteDescription", {
          title: deletingChapter?.title ?? "",
          strong: (chunks) => <strong>{chunks}</strong>,
        })}
        confirmLabel={t("courseDetail.chapters.delete")}
        cancelLabel={t("common.cancel")}
        onConfirm={handleDeleteChapter}
        loading={loading}
      />
    </div>
  );
}
