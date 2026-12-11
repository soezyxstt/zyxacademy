"use client";

import { getAppScrollBehavior } from "@/components/appearance-preferences";
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { Send, History, Megaphone, CheckCircle2, XCircle, Users, Pin, Edit2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AdminEmptyState } from "@/components/admin/state-panels";
import { AdminTable } from "@/components/admin/table";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/ui/toast";
import { MarkdownRenderer } from "@/components/course/markdown-renderer";
import { cn } from "@/lib/utils";
import { MiddleTruncate } from "@/components/ui/middle-truncate";
import { normalizeDate } from "@/lib/date-utils";
import { useLocale } from "next-intl";
import { useTranslations } from "@/lib/i18n/client";
import { pkaAnnouncementBodyLimit, pkaAnnouncementTitleLimit, pkaAnnouncementTranslationDraft, presentPkaAnnouncement } from "@/packages/academic/pka-announcement-edit";
import { queryKeys } from "@/lib/query/keys";
import {
  createAndSendPkaAnnouncementAction,
  archivePkaAnnouncementAction,
  togglePinPkaAnnouncementAction,
  editPkaAnnouncementAction,
  type PkaAnnouncementRow,
} from "../actions";

function formatRelative(date: Date, t: ReturnType<typeof useTranslations<"adminOps">>): string {
  const normalized = normalizeDate(date);
  const diff = Date.now() - normalized.getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return t("pkaAnnouncementUI.justNow");
  if (mins < 60) return t("pkaAnnouncementUI.minutes", { count: mins });
  const hours = Math.floor(mins / 60);
  if (hours < 24) return t("pkaAnnouncementUI.hours", { count: hours });
  const days = Math.floor(hours / 24);
  return t("pkaAnnouncementUI.days", { count: days });
}


export function AnnouncementsTab({ history }: { history: PkaAnnouncementRow[] }) {
  const t = useTranslations("adminOps");
  const locale = useLocale();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [revision, setRevision] = useState<string>();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [titleEn, setTitleEn] = useState("");
  const [bodyEn, setBodyEn] = useState("");
  const [language, setLanguage] = useState<"id" | "en">("id");
  const translations = pkaAnnouncementTranslationDraft(titleEn, bodyEn);
  const preview = presentPkaAnnouncement({ title, body, translations }, language);
  const titleInput = language === "en" ? titleEn : title;
  const bodyInput = language === "en" ? bodyEn : body;
  const [showPreview, setShowPreview] = useState(false);
  const router = useRouter();

  const createAnnouncementMutation = useMutation({
    mutationKey: [...queryKeys.pka.announcements(), "mutation", "create-and-send"],
    mutationFn: (variables: { formData: FormData }) => createAndSendPkaAnnouncementAction({}, variables.formData),
    retry: false,
    networkMode: "always",
  });
  const editAnnouncementMutation = useMutation({
    mutationKey: [...queryKeys.pka.announcements(), "mutation", "edit"],
    mutationFn: (variables: { id: string; title: string; body: string; translations: Parameters<typeof editPkaAnnouncementAction>[3]; revision: string | undefined }) => editPkaAnnouncementAction(variables.id, variables.title, variables.body, variables.translations, variables.revision),
    retry: false,
    networkMode: "always",
  });
  const archiveAnnouncementMutation = useMutation({
    mutationKey: [...queryKeys.pka.announcements(), "mutation", "archive"],
    mutationFn: (variables: { id: string; archive: boolean }) => archivePkaAnnouncementAction(variables.id, variables.archive),
    retry: false,
    networkMode: "always",
  });
  const pinAnnouncementMutation = useMutation({
    mutationKey: [...queryKeys.pka.announcements(), "mutation", "toggle-pin"],
    mutationFn: (variables: { id: string; pin: boolean }) => togglePinPkaAnnouncementAction(variables.id, variables.pin),
    retry: false,
    networkMode: "always",
  });
  const isPending = createAnnouncementMutation.isPending || editAnnouncementMutation.isPending || archiveAnnouncementMutation.isPending || pinAnnouncementMutation.isPending;

  const handleToggleArchive = async (id: string, archive: boolean) => {
    const res = await archiveAnnouncementMutation.mutateAsync({ id, archive });
    if (res.error) {
      toast.error(t("pkaAnnouncementUI.archiveFailure"), { description: res.error });
    } else {
      toast.success(t("pkaAnnouncementUI.archiveSuccess"));
      router.refresh();
    }
  };

  const handleTogglePin = async (id: string, pin: boolean) => {
    const res = await pinAnnouncementMutation.mutateAsync({ id, pin });
    if (res.error) {
      toast.error(t("pkaAnnouncementUI.pinFailure"), { description: res.error });
    } else {
      toast.success(t("pkaAnnouncementUI.pinSuccess"));
      router.refresh();
    }
  };

  const handleEditClick = (row: PkaAnnouncementRow) => {
    setEditingId(row.id);
    setRevision(row.revision);
    setTitle(row.title);
    setBody(row.body);
    setTitleEn(row.translations?.en.title ?? "");
    setBodyEn(row.translations?.en.body ?? "");
    window.scrollTo({ top: 0, behavior: getAppScrollBehavior() });
  };

  const handleCancelEdit = () => {
    setEditingId(null);
    setRevision(undefined);
    setTitle("");
    setBody("");
    setTitleEn("");
    setBodyEn("");
    setLanguage("id");
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!title.trim() || !body.trim()) {
      toast.error(t("pkaAnnouncementUI.required"));
      return;
    }

    if (editingId) {
      const res = await editAnnouncementMutation.mutateAsync({ id: editingId, title, body, translations, revision });
      if (res.error) {
        toast.error(t(res.code === "REVISION_CONFLICT" ? "pkaAnnouncementUI.revisionConflict"
          : res.code === "INVALID_TRANSLATION" ? "pkaAnnouncementUI.invalidTranslation" : "pkaAnnouncementUI.updateFailure"));
      } else {
        toast.success(t("pkaAnnouncementUI.updateSuccess"));
        handleCancelEdit();
        router.refresh();
      }
    } else {
      const formData = new FormData();
      formData.set("title", title);
      formData.set("body", body);
      formData.set("titleEn", titleEn);
      formData.set("bodyEn", bodyEn);

      const res = await createAnnouncementMutation.mutateAsync({ formData });
      if (res.error) {
        toast.error(t(res.code === "INVALID_TRANSLATION" ? "pkaAnnouncementUI.invalidTranslation" : "pkaAnnouncementUI.sendFailure"));
      } else {
        toast.success(t("pkaAnnouncementUI.sentTo", { count: res.result?.recipientCount ?? 0 }), {
          description: t("pkaAnnouncementUI.sendResult", { push: res.result?.notificationsSucceeded ?? 0, email: res.result?.emailsSucceeded ?? 0 }),
        });
        handleCancelEdit();
        router.refresh();
      }
    }
  };

  return (
    <div className="space-y-(--section-gap)">
      <div className={cn("grid min-w-0 items-start gap-(--related-gap)", (preview.title || preview.body) && "lg:grid-cols-2")}>
        {/* Compose */}
        <section className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2">
            <div className="flex items-center gap-2">
              {editingId ? <Edit2 className="size-4 text-muted-foreground" aria-hidden /> : <Megaphone className="size-4 text-muted-foreground" aria-hidden />}
              <h2 className="font-heading text-body-base font-bold text-foreground">
                {editingId ? t("pkaAnnouncementUI.edit") : t("pkaAnnouncementUI.create")}
              </h2>
            </div>
            {editingId && (
              <Button type="button" variant="ghost" onClick={handleCancelEdit}>
                {t("pkaAnnouncementUI.cancelEdit")}
              </Button>
            )}
          </div>
          <form onSubmit={handleSubmit} className="space-y-(--compact-gap) pt-(--compact-gap)">
            <Select value={language} onValueChange={(value: "id" | "en") => setLanguage(value)}>
              <SelectTrigger aria-label={t("pkaAnnouncementUI.contentLanguage")} className="w-fit"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="id">Bahasa Indonesia</SelectItem>
                <SelectItem value="en">English</SelectItem>
              </SelectContent>
            </Select>
            <div className="space-y-1.5">
              <Label htmlFor="pka-ann-title" className="text-body-sm font-medium text-foreground">
                {t("pkaAnnouncementUI.title")} {" "}
                <span className="font-normal text-muted-foreground">
                  ({titleInput.length}/{pkaAnnouncementTitleLimit})
                </span>
              </Label>
              <Input
                id="pka-ann-title"
                lang={language}
                value={titleInput}
                onChange={(e) => (language === "en" ? setTitleEn : setTitle)(e.target.value.slice(0, pkaAnnouncementTitleLimit))}
                placeholder={t("pkaAnnouncementUI.titlePlaceholder")}
                required={language === "id"}
                className="rounded-md"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pka-ann-body" className="text-body-sm font-medium text-foreground">
                {t("pkaAnnouncementUI.message")} {" "}
                <span className="font-normal text-muted-foreground">
                  ({t("pkaAnnouncementUI.markdown")}, {bodyInput.length}/{pkaAnnouncementBodyLimit})
                </span>
              </Label>
              <Textarea
                id="pka-ann-body"
                lang={language}
                value={bodyInput}
                onChange={(e) => (language === "en" ? setBodyEn : setBody)(e.target.value.slice(0, pkaAnnouncementBodyLimit))}
                placeholder={t("pkaAnnouncementUI.bodyPlaceholder")}
                required={language === "id"}
                rows={4}
                className="rounded-md font-mono"
              />
            </div>

            {!editingId && (
              <p id="pka-ann-delivery" className="text-body-xs text-muted-foreground">
                {t("pkaAnnouncementUI.deliveryNote")}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-end gap-2">
              {(preview.title || preview.body) && (
                <Button type="button" variant="ghost" onClick={() => setShowPreview((visible) => !visible)} aria-expanded={showPreview} aria-controls="pka-ann-preview" className="lg:hidden">
                  {t("pkaAnnouncementUI.preview")}
                </Button>
              )}
              <Button type="submit" disabled={!title.trim() || !body.trim()} isLoading={isPending} aria-describedby={editingId ? undefined : "pka-ann-delivery"}>
                <Send className="size-4" aria-hidden />
                {editingId ? t("pkaAnnouncementUI.save") : t("pkaAnnouncementUI.send")}
              </Button>
            </div>
          </form>
        </section>

        {/* Live preview */}
        {(preview.title || preview.body) && (
          <section id="pka-ann-preview" className={cn("min-w-0 space-y-2 border-t border-border/60 pt-2 lg:sticky lg:top-6 lg:block", !showPreview && "hidden")}>
            <h2 className="font-heading text-body-sm font-semibold text-muted-foreground">{t("pkaAnnouncementUI.preview")}</h2>
            {preview.title && <h3 className="wrap-anywhere font-heading text-body-base font-bold text-foreground">{preview.title}</h3>}
            {preview.body && <MarkdownRenderer content={preview.body} />}
          </section>
        )}
      </div>

      {/* History */}
      <section className="space-y-(--compact-gap)">
        <div className="flex items-center gap-2 border-b border-border/60 pb-2">
          <History className="size-4 text-muted-foreground" aria-hidden />
          <h2 className="font-heading text-body-base font-bold text-foreground">{t("pkaAnnouncementUI.history")}</h2>
        </div>

        {history.length === 0 ? (
          <AdminEmptyState compact icon={Megaphone} title={t("pkaAnnouncementUI.empty")} />
        ) : (
          <>
            {/* Mobile stacked rows */}
            <ul className="divide-y divide-border/60 border-y border-border md:hidden">
              {history.map((row) => (
                <li
                  key={row.id}
                  className={cn(
                    "space-y-2 py-3",
                    row.isArchived && "opacity-60"
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="break-words text-body-sm font-medium text-foreground">
                          {row.title}
                        </p>
                        {row.isPinned && (
                          <span className="rounded-md bg-brand-primary/10 px-1.5 py-0.5 text-body-2xs font-semibold uppercase text-brand-primary">
                            {t("pkaAnnouncementUI.pinned")}
                          </span>
                        )}
                        {row.isArchived && (
                          <span className="rounded-md bg-muted px-1.5 py-0.5 text-body-2xs font-semibold uppercase text-muted-foreground">
                            {t("pkaAnnouncementUI.archived")}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-body-xs text-muted-foreground">
                        {row.body}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8 rounded-md"
                        disabled={isPending}
                        onClick={() => handleTogglePin(row.id, !row.isPinned)}
                        aria-label={row.isPinned ? t("pkaAnnouncementUI.unpin") : t("pkaAnnouncementUI.pin")}
                        title={row.isPinned ? t("pkaAnnouncementUI.unpin") : t("pkaAnnouncementUI.pin")}
                      >
                        <Pin className={cn("size-3.5", row.isPinned && "fill-current text-brand-primary")} />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8 rounded-md"
                        disabled={isPending}
                        onClick={() => handleEditClick(row)}
                        aria-label={t("pkaAnnouncementUI.editAnnouncement")}
                        title={t("pkaAnnouncementUI.editAnnouncement")}
                      >
                        <Edit2 className="size-3.5" />
                      </Button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-body-xs">
                    <div className="flex flex-wrap items-center gap-3">
                      {row.sentAt ? (
                        <span className="flex items-center gap-1 text-status-success">
                          <CheckCircle2 className="size-3.5" />
                          {t("pkaAnnouncementUI.sent")}
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 text-status-error">
                          <XCircle className="size-3.5" />
                          {t("pkaAnnouncementUI.failed")}
                        </span>
                      )}
                      <span className="flex items-center gap-1 tabular-nums text-muted-foreground">
                        <Users className="size-3.5" />
                        {row.recipientCount ?? 0}
                      </span>
                      <span
                        className="text-muted-foreground"
                        title={normalizeDate(row.createdAt).toLocaleString(locale)}
                      >
                        {formatRelative(row.createdAt, t)}
                      </span>
                    </div>

                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 rounded-md px-2 text-body-xs font-semibold"
                      disabled={isPending}
                      onClick={() => handleToggleArchive(row.id, !row.isArchived)}
                    >
                      {row.isArchived ? t("pkaAnnouncementUI.unarchive") : t("pkaAnnouncementUI.archive")}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>

            {/* Desktop table */}
            <AdminTable className="hidden md:block">
              <div className="grid grid-cols-[1fr_120px_100px_120px_100px] gap-4 border-b border-border py-3">
                <span className="text-body-xs font-semibold text-muted-foreground">{t("pkaAnnouncementUI.announcement")}</span>
                <span className="text-body-xs font-semibold text-muted-foreground">{t("pkaAnnouncementUI.status")}</span>
                <span className="text-body-xs font-semibold text-muted-foreground">{t("pkaAnnouncementUI.recipients")}</span>
                <span className="text-body-xs font-semibold text-muted-foreground">{t("pkaAnnouncementUI.time")}</span>
                <span className="text-body-xs font-semibold text-muted-foreground text-right">{t("pkaAnnouncementUI.actions")}</span>
              </div>
              <ul className="divide-y divide-border/60">
                {history.map((row) => (
                  <li
                    key={row.id}
                    className={cn(
                      "grid grid-cols-[1fr_120px_100px_120px_100px] items-center gap-4 px-5 py-3.5 transition-colors hover:bg-muted/20",
                      row.isArchived && "opacity-60 bg-muted/5"
                    )}
                  >
                    <div className="min-w-0">
                      <div className="flex min-w-0 items-center gap-2 text-body-sm font-medium text-foreground">
                        <MiddleTruncate text={row.title} className="min-w-0 flex-1" />
                        {row.isPinned && (
                          <span className="shrink-0 rounded-md bg-brand-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-brand-primary uppercase">
                            {t("pkaAnnouncementUI.pinned")}
                          </span>
                        )}
                        {row.isArchived && (
                          <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground uppercase">
                            {t("pkaAnnouncementUI.archived")}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-body-xs text-muted-foreground">{row.body}</p>
                    </div>
                    <div className="flex items-center">
                      {row.sentAt ? (
                        <span className="flex items-center gap-1 text-body-xs text-status-success">
                          <CheckCircle2 className="size-3.5" />
                          {t("pkaAnnouncementUI.sent")}
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 text-body-xs text-status-error">
                          <XCircle className="size-3.5" />
                          {t("pkaAnnouncementUI.failed")}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1 text-body-xs text-muted-foreground">
                      <Users className="size-3.5" />
                      {row.recipientCount ?? 0}
                    </div>
                    <div className="flex items-center">
                      <span
                        className="text-body-xs text-muted-foreground"
                        title={normalizeDate(row.createdAt).toLocaleString(locale)}
                      >
                        {formatRelative(row.createdAt, t)}
                      </span>
                    </div>
                    <div className="flex items-center justify-end gap-1.5">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-7 rounded-md"
                        disabled={isPending}
                        onClick={() => handleTogglePin(row.id, !row.isPinned)}
                        title={row.isPinned ? t("pkaAnnouncementUI.unpin") : t("pkaAnnouncementUI.pin")}
                      >
                        <Pin className={cn("size-3.5", row.isPinned && "fill-current text-brand-primary")} />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-7 rounded-md"
                        disabled={isPending}
                        onClick={() => handleEditClick(row)}
                        title={t("pkaAnnouncementUI.editAnnouncement")}
                      >
                        <Edit2 className="size-3.5" />
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 text-body-xs font-semibold rounded-md"
                        disabled={isPending}
                        onClick={() => handleToggleArchive(row.id, !row.isArchived)}
                      >
                        {row.isArchived ? t("pkaAnnouncementUI.unarchive") : t("pkaAnnouncementUI.archive")}
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </AdminTable>
          </>
        )}
      </section>
    </div>
  );
}
