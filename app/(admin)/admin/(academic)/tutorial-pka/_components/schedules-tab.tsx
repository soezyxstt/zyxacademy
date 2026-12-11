"use client";

import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import {
  Plus,
  CalendarDays,
  Video,
  Trash2,
  Pencil,
  CheckCircle2,
  Clock,
  MoreHorizontal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { AdminIconAction } from "@/components/admin/icon-action";
import { AdminConfirmDialog } from "@/components/admin/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/components/ui/toast";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { AdminEmptyState } from "@/components/admin/state-panels";
import { AdminTable } from "@/components/admin/table";
import { cn } from "@/lib/utils";
import {
  createPkaScheduleAction,
  updatePkaScheduleAction,
  deletePkaScheduleAction,
  type PkaScheduleRow,
} from "../actions";
import { formatDatetimeLocal } from "@/lib/date-utils";
import { queryKeys } from "@/lib/query/keys";
import { useTranslations, useAppLocale } from "@/lib/i18n/client";

export function SchedulesTab({ schedules }: { schedules: PkaScheduleRow[] }) {
  const t = useTranslations("adminOps");
  const { locale } = useAppLocale();
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editItem, setEditItem] = useState<PkaScheduleRow | null>(null);
  const [deleteItem, setDeleteItem] = useState<PkaScheduleRow | null>(null);

  const [title, setTitle] = useState("");
  const [sessionAt, setSessionAt] = useState("");
  const [meetLink, setMeetLink] = useState("");

  const router = useRouter();

  const createScheduleMutation = useMutation({
    mutationKey: [...queryKeys.pka.schedules(), "mutation", "create"],
    mutationFn: (variables: { formData: FormData }) => createPkaScheduleAction({}, variables.formData),
    retry: false,
    networkMode: "always",
  });
  const updateScheduleMutation = useMutation({
    mutationKey: [...queryKeys.pka.schedules(), "mutation", "update"],
    mutationFn: (variables: { id: string; formData: FormData }) => updatePkaScheduleAction(variables.id, variables.formData),
    retry: false,
    networkMode: "always",
  });
  const deleteScheduleMutation = useMutation({
    mutationKey: [...queryKeys.pka.schedules(), "mutation", "delete"],
    mutationFn: (variables: { id: string }) => deletePkaScheduleAction(variables.id),
    retry: false,
    networkMode: "always",
  });
  const isPending = createScheduleMutation.isPending || updateScheduleMutation.isPending || deleteScheduleMutation.isPending;

  // Snapshot once on mount; the linter forbids impure calls during render.
  const [now] = useState(() => Date.now());
  const upcomingCount = schedules.filter((s) => new Date(s.sessionAt).getTime() > now).length;

  const resetForm = () => {
    setTitle("");
    setSessionAt("");
    setMeetLink("");
    setEditItem(null);
    setIsFormOpen(false);
  };

  const handleOpenCreate = () => {
    resetForm();
    setIsFormOpen(true);
  };

  const handleOpenEdit = (item: PkaScheduleRow) => {
    setTitle(item.title);
    setSessionAt(formatDatetimeLocal(item.sessionAt));
    setMeetLink(item.meetLink || "");
    setEditItem(item);
    setIsFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    const parsed = new Date(sessionAt);
    if (Number.isNaN(parsed.getTime())) {
      toast.error(t("pkaScheduleUI.invalidTime"));
      return;
    }

    const formData = new FormData();
    formData.set("title", title);
    // Send a full ISO timestamp so the server does not re-interpret the wall
    // time in its own timezone.
    formData.set("sessionAt", parsed.toISOString());
    if (meetLink) formData.set("meetLink", meetLink);

    if (editItem) {
      const res = await updateScheduleMutation.mutateAsync({ id: editItem.id, formData });
      if (!res.success) {
        toast.error(t("pkaScheduleUI.saveFailure"), { description: res.error });
        return;
      }
      toast.success(t("pkaScheduleUI.saveSuccess"));
    } else {
      const res = await createScheduleMutation.mutateAsync({ formData });
      if (res.error) {
        toast.error(t("pkaScheduleUI.createFailure"), { description: res.error });
        return;
      }
      if (res.result?.broadcasted) {
        toast.success(t("pkaScheduleUI.broadcastSuccess", { count: res.result.recipientCount }));
      } else {
        toast.success(t("pkaScheduleUI.pastSuccess"), {
          description: t("pkaScheduleUI.pastNote"),
        });
      }
    }
    resetForm();
    router.refresh();
  };

  const handleDelete = async () => {
    if (!deleteItem) return;

    const res = await deleteScheduleMutation.mutateAsync({ id: deleteItem.id });
    if (!res.success) {
      toast.error(t("pkaScheduleUI.deleteFailure"), { description: res.error });
    } else {
      toast.success(t("pkaScheduleUI.deleteSuccess"));
      setDeleteItem(null);
      router.refresh();
    }
  };

  return (
    <div className="space-y-(--compact-gap)">
      <div className="flex items-center justify-between gap-2">
        <p className="text-body-xs text-muted-foreground">
          {t("pkaScheduleUI.totalUpcoming", { total: schedules.length, upcoming: upcomingCount })}
        </p>
        <AdminIconAction label={t("pkaScheduleUI.add")} onClick={handleOpenCreate}>
          <Plus className="size-4" />
        </AdminIconAction>
      </div>

      {schedules.length === 0 ? (
        <AdminEmptyState compact icon={CalendarDays} title={t("pkaScheduleUI.empty")} />
      ) : (
        <>
          {/* Mobile stacked rows */}
          <ul className="divide-y divide-border/60 border-y border-border/60 lg:hidden">
            {schedules.map((row) => {
              const sessionDate = new Date(row.sessionAt);
              const isPast = sessionDate.getTime() < now;
              return (
                <li key={row.id} className="space-y-2 py-(--row-padding)">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className={cn("wrap-anywhere text-body-sm font-semibold", isPast ? "text-muted-foreground" : "text-foreground")}>
                        {row.title}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1.5 text-body-xs text-muted-foreground">
                        <CalendarDays className="size-3.5 shrink-0" />
                        <span>
                          {sessionDate.toLocaleString(locale === "id" ? "id-ID" : "en-US", {
                            dateStyle: "medium",
                            timeStyle: "short",
                          })}
                        </span>
                      </p>
                    </div>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={t("pkaScheduleUI.actions")}
                          className="h-8 w-8 shrink-0 rounded-lg text-muted-foreground hover:text-foreground"
                        >
                          <MoreHorizontal className="size-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-40">
                        <DropdownMenuItem onSelect={() => handleOpenEdit(row)}>
                          <Pencil className="size-4 text-muted-foreground" />
                          <span>{t("pkaScheduleUI.edit")}</span>
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          onSelect={() => setDeleteItem(row)}
                          className="text-status-error focus:text-status-error"
                        >
                          <Trash2 className="size-4" />
                          <span>{t("pkaScheduleUI.delete")}</span>
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {isPast ? (
                      <span className="flex items-center gap-1 text-body-xs text-muted-foreground">
                        <CheckCircle2 className="size-3.5" />
                        {t("pkaScheduleUI.finished")}
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 text-body-xs text-status-success">
                        <Clock className="size-3.5" />
                        {t("pkaScheduleUI.upcoming")}
                      </span>
                    )}

                    {row.meetLink ? (
                      <a
                        href={row.meetLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-8 items-center gap-1.5 rounded-md px-2 text-body-sm font-medium text-foreground transition-colors hover:bg-muted"
                      >
                        <Video className="size-3.5" />
                        {t("pkaScheduleUI.openMeet")}
                      </a>
                    ) : (
                      <span className="text-body-xs text-muted-foreground">
                        {t("pkaScheduleUI.noLink")}
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>

          {/* Desktop table */}
          <AdminTable className="hidden lg:block">
            <div className="grid grid-cols-[minmax(0,1fr)_7rem_7rem_3.25rem] gap-4 border-b border-border/60 py-2">
              <span className="text-body-xs font-semibold text-muted-foreground">{t("pkaScheduleUI.session")}</span>
              <span className="text-body-xs font-semibold text-muted-foreground">{t("pkaScheduleUI.status")}</span>
              <span className="text-body-xs font-semibold text-muted-foreground">{t("pkaScheduleUI.meetLink")}</span>
              <span className="text-body-xs font-semibold text-muted-foreground text-right">{t("pkaScheduleUI.actions")}</span>
            </div>
            <ul className="divide-y divide-border/60">
              {schedules.map((row) => {
                const sessionDate = new Date(row.sessionAt);
                const isPast = sessionDate.getTime() < now;
                return (
                  <li
                    key={row.id}
                    className="grid grid-cols-[minmax(0,1fr)_7rem_7rem_3.25rem] items-center gap-4 py-(--row-padding) transition-colors hover:bg-muted/25"
                  >
                    <div className="min-w-0">
                      <p className={cn("wrap-anywhere text-body-sm font-semibold", isPast ? "text-muted-foreground" : "text-foreground")}>
                        {row.title}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1.5 text-body-xs text-muted-foreground">
                        <CalendarDays className="size-3.5 shrink-0" />
                        {sessionDate.toLocaleString(locale === "id" ? "id-ID" : "en-US", { dateStyle: "full", timeStyle: "short" })}
                      </p>
                    </div>

                    <div className="flex items-center">
                      {isPast ? (
                        <span className="flex items-center gap-1 text-body-xs text-muted-foreground">
                          <CheckCircle2 className="size-3.5" />
                          {t("pkaScheduleUI.finished")}
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 text-body-xs text-status-success">
                          <Clock className="size-3.5" />
                          {t("pkaScheduleUI.upcoming")}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center">
                      {row.meetLink ? (
                        <a
                          href={row.meetLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-8 items-center gap-1.5 rounded-md px-2 text-body-sm font-medium text-foreground transition-colors hover:bg-muted"
                        >
                          <Video className="size-3.5" />
                          {t("pkaScheduleUI.openMeet")}
                        </a>
                      ) : (
                        <span className="text-body-xs text-muted-foreground">
                          {t("pkaScheduleUI.noLink")}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-end">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={t("pkaScheduleUI.actions")}
                            className="h-8 w-8 rounded-lg text-muted-foreground hover:text-foreground"
                          >
                            <MoreHorizontal className="size-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-40">
                          <DropdownMenuItem onSelect={() => handleOpenEdit(row)}>
                            <Pencil className="size-4 text-muted-foreground" />
                            <span>{t("pkaScheduleUI.edit")}</span>
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            onSelect={() => setDeleteItem(row)}
                            className="text-status-error focus:text-status-error"
                          >
                            <Trash2 className="size-4" />
                            <span>{t("pkaScheduleUI.delete")}</span>
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </li>
                );
              })}
            </ul>
          </AdminTable>
        </>
      )}

      {/* Create / edit dialog */}
      <Dialog open={isFormOpen} onOpenChange={(open) => (open ? setIsFormOpen(true) : resetForm())}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleSave} className="space-y-(--related-gap)">
            <DialogHeader>
              <DialogTitle>{editItem ? t("pkaScheduleUI.editTitle") : t("pkaScheduleUI.createTitle")}</DialogTitle>
              <DialogDescription>
                {editItem
                  ? t("pkaScheduleUI.editNote")
                  : t("pkaScheduleUI.createNote")}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-(--compact-gap)">
              <div className="space-y-1.5">
                <Label htmlFor="pka-sched-title" className="text-body-sm font-medium text-foreground">
                  {t("pkaScheduleUI.titleTopic")}
                </Label>
                <Input
                  id="pka-sched-title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={t("pkaScheduleUI.titlePlaceholder")}
                  required
                  className="rounded-md"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pka-sched-at" className="text-body-sm font-medium text-foreground">
                  {t("pkaScheduleUI.time")}
                </Label>
                <Input
                  id="pka-sched-at"
                  type="datetime-local"
                  value={sessionAt}
                  onChange={(e) => setSessionAt(e.target.value)}
                  required
                  className="rounded-md"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pka-sched-link" className="text-body-sm font-medium text-foreground">
                  {t("pkaScheduleUI.meetLink")} <span className="font-normal text-muted-foreground">({t("pkaScheduleUI.optional")})</span>
                </Label>
                <Input
                  id="pka-sched-link"
                  type="url"
                  value={meetLink}
                  onChange={(e) => setMeetLink(e.target.value)}
                  placeholder="https://meet.google.com/..."
                  className="rounded-md"
                />
                <p className="text-body-xs text-muted-foreground">
                  {t("pkaScheduleUI.meetHelp")}
                </p>
              </div>
            </div>

            <DialogFooter className="flex-row flex-wrap justify-end">
              <Button type="button" variant="ghost" onClick={resetForm} disabled={isPending}>
                {t("pkaScheduleUI.cancel")}
              </Button>
              <Button type="submit" isLoading={isPending} className="gap-2">
                {t("pkaScheduleUI.save")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete confirmation */}
      <AdminConfirmDialog
        open={!!deleteItem}
        onOpenChange={(open) => { if (!open) setDeleteItem(null); }}
        title={t("pkaScheduleUI.deleteTitle")}
        description={t("pkaScheduleUI.deleteDescription", { title: deleteItem?.title ?? "" })}
        cancelLabel={t("pkaScheduleUI.cancel")}
        confirmLabel={t("pkaScheduleUI.confirmDelete")}
        onConfirm={handleDelete}
        loading={isPending}
      />
    </div>
  );
}
