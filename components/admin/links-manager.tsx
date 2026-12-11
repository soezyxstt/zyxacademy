"use client";

import { PublicLinksSkeleton } from "@/components/admin/content-loading-skeletons";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { useTranslations } from "@/lib/i18n/client";
import { useQueryAccountId } from "@/hooks/use-query-account";
import { ApiError, ApiResponseError, requestJson } from "@/lib/query/http";
import { queryKeys } from "@/lib/query/keys";
import {
  ArrowDown,
  ArrowUp,
  ExternalLink,
  Eye,
  EyeOff,
  GripVertical,
  Link as LinkIcon,
  Pencil,
  Plus,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { MiddleTruncate } from "@/components/ui/middle-truncate";
import { AdminIconAction } from "@/components/admin/icon-action";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  CourseBadge,
  StatusBadge,
} from "@/components/admin/status-badges";
import {
  AdminEmptyState,
  AdminErrorState,
} from "@/components/admin/state-panels";
import { AdminConfirmDialog } from "@/components/admin/confirm-dialog";
import {
  DEFAULT_ICON,
  EMOJI_OPTIONS,
  LINK_CATEGORY_SUGGESTIONS,
  LINK_COLORS,
  isValidHttpUrl,
  linkColor,
} from "@/lib/links";
const linkRowSchema = z.object({
  id: z.string(),
  title: z.string(),
  url: z.string(),
  description: z.string().nullable().optional(),
  translations: z
    .object({
      en: z
        .object({
          title: z.string().nullable().optional(),
          description: z.string().nullable().optional(),
        })
        .optional(),
    })
    .nullable()
    .optional(),
  icon: z.string().nullable().optional(),
  category: z.string().nullable().optional(),
  color: z.string().nullable().optional(),
  sortOrder: z.number(),
  isActive: z.boolean(),
  createdById: z.string().nullable().optional(),
  createdAt: z.union([z.string(), z.number()]).nullable().optional(),
  updatedAt: z.union([z.string(), z.number()]).nullable().optional(),
});

const linksListResponseSchema = z.object({
  success: z.literal(true),
  links: z.array(linkRowSchema),
});

const linkMutationResponseSchema = z.object({
  success: z.boolean(),
  link: linkRowSchema.optional(),
  message: z.string().optional(),
});

type LinksListResponse = z.infer<typeof linksListResponseSchema>;

export type LinkRow = z.infer<typeof linkRowSchema>;

type LinkForm = {
  title: string;
  url: string;
  description: string;
  englishTitle: string;
  englishDescription: string;
  category: string;
  icon: string;
  color: string;
  isActive: boolean;
};

const EMPTY_FORM: LinkForm = {
  title: "",
  url: "",
  description: "",
  englishTitle: "",
  englishDescription: "",
  category: "",
  icon: DEFAULT_ICON,
  color: "neutral",
  isActive: true,
};

function displayUrl(url: string): string {
  return url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
}

export function LinksManager() {
  const t = useTranslations("admin.linksManager");
  const accountId = useQueryAccountId();
  const queryClient = useQueryClient();
  const linksQueryKey = queryKeys.admin.links(accountId);
  const [filterCategory, setFilterCategory] = useState<string | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<LinkRow | null>(null);
  const [form, setForm] = useState<LinkForm>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const linksQuery = useQuery({
    queryKey: linksQueryKey,
    queryFn: ({ signal }) => requestJson("/api/admin/links", linksListResponseSchema, { signal }),
  });

  const links = useMemo(() => linksQuery.data?.links ?? [], [linksQuery.data]);
  const loading = linksQuery.isPending || (linksQuery.isError && linksQuery.isFetching);
  const error = linksQuery.isError
    ? linksQuery.error instanceof ApiError || linksQuery.error instanceof ApiResponseError
      ? t("loadFailed")
      : t("networkLoadFailed")
    : null;

  const hasPendingOrderMutation = () =>
    queryClient.isMutating({
      predicate: (mutation) => mutation.options.scope?.id === "admin-links-order",
    }) > 0;

  const saveLinkMutation = useMutation({
    mutationKey: queryKeys.admin.mutation("links", "save", accountId),
    mutationFn: async (variables: {
      editingId: string | null;
      payload: {
        title: string;
        url: string;
        description: string | undefined;
        translations: { en: { title: string | undefined; description: string | undefined } } | null;
        category: string | undefined;
        icon: string;
        color: string;
        isActive: boolean;
      };
    }) =>
      requestJson(
        variables.editingId ? `/api/admin/links/${variables.editingId}` : "/api/admin/links",
        linkMutationResponseSchema,
        {
          method: variables.editingId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(variables.payload),
        }
      ),
    retry: false,
    networkMode: "always",
  });

  const [movingIds, setMovingIds] = useState<Set<string>>(() => new Set());

  const toggleLinkMutation = useMutation({
    mutationKey: queryKeys.admin.mutation("links", "toggle-active", accountId),
    scope: { id: "admin-links-order" },
    mutationFn: async (variables: { link: LinkRow; next: boolean }) =>
      requestJson(`/api/admin/links/${variables.link.id}`, linkMutationResponseSchema, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: variables.next }),
      }),
    onMutate: async (variables) => {
      await queryClient.cancelQueries({ queryKey: linksQueryKey });
      queryClient.setQueryData<LinksListResponse>(linksQueryKey, (prev) =>
        prev
          ? {
              ...prev,
              links: prev.links.map((l) =>
                l.id === variables.link.id ? { ...l, isActive: variables.next } : l
              ),
            }
          : prev
      );
    },
    onSuccess: (data, variables) => {
      if (data.success) {
        if (data.link) {
          const updatedLink = data.link;
          queryClient.setQueryData<LinksListResponse>(linksQueryKey, (prev) =>
            prev
              ? {
                  ...prev,
                  links: prev.links.map((l) => (l.id === updatedLink.id ? updatedLink : l)),
                }
              : prev
          );
        }
        toast.success(variables.next ? t("activated") : t("deactivated"));
      } else {
        queryClient.setQueryData<LinksListResponse>(linksQueryKey, (prev) =>
          prev
            ? {
                ...prev,
                links: prev.links.map((l) =>
                  l.id === variables.link.id ? { ...l, isActive: !variables.next } : l
                ),
              }
            : prev
        );
        toast.error(t("statusFailed"));
      }
    },
    onError: (err, variables) => {
      queryClient.setQueryData<LinksListResponse>(linksQueryKey, (prev) =>
        prev
          ? {
              ...prev,
              links: prev.links.map((l) =>
                l.id === variables.link.id ? { ...l, isActive: !variables.next } : l
              ),
            }
          : prev
      );
      toast.error(
        err instanceof ApiError || err instanceof ApiResponseError
          ? t("statusFailed")
          : t("networkFailed")
      );
    },
    onSettled: () => {
      if (!hasPendingOrderMutation()) {
        void queryClient.invalidateQueries({ queryKey: linksQueryKey });
      }
    },
    retry: false,
    networkMode: "always",
  });

  const moveLinkMutation = useMutation({
    mutationKey: queryKeys.admin.mutation("links", "move", accountId),
    scope: { id: "admin-links-order" },
    mutationFn: async (variables: { link: LinkRow; dir: "up" | "down" }) =>
      requestJson(`/api/admin/links/${variables.link.id}`, linkMutationResponseSchema, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ move: variables.dir }),
      }),
    onMutate: async (variables) => {
      setMovingIds((prev) => {
        const next = new Set(prev);
        next.add(variables.link.id);
        return next;
      });
      await queryClient.cancelQueries({ queryKey: linksQueryKey });
      queryClient.setQueryData<LinksListResponse>(linksQueryKey, (prev) => {
        if (!prev) return prev;
        const index = prev.links.findIndex((l) => l.id === variables.link.id);
        const targetIndex = variables.dir === "up" ? index - 1 : index + 1;
        if (index < 0 || targetIndex < 0 || targetIndex >= prev.links.length) return prev;
        const target = prev.links[targetIndex];
        const nextLinks = [...prev.links];
        nextLinks[index] = target;
        nextLinks[targetIndex] = prev.links[index];
        return { ...prev, links: nextLinks };
      });
    },
    onSuccess: (data) => {
      if (!data.success) {
        toast.error(t("reorderFailed"));
        void queryClient.invalidateQueries({ queryKey: linksQueryKey });
      }
    },
    onError: (err) => {
      toast.error(
        err instanceof ApiError || err instanceof ApiResponseError
          ? t("reorderFailed")
          : t("networkFailed")
      );
      void queryClient.invalidateQueries({ queryKey: linksQueryKey });
    },
    onSettled: (_data, _error, variables) => {
      setMovingIds((prev) => {
        if (!prev.has(variables.link.id)) return prev;
        const next = new Set(prev);
        next.delete(variables.link.id);
        return next;
      });
      if (!hasPendingOrderMutation()) {
        void queryClient.invalidateQueries({ queryKey: linksQueryKey });
      }
    },
    retry: false,
    networkMode: "always",
  });

  const deleteLinkMutation = useMutation({
    mutationKey: queryKeys.admin.mutation("links", "delete", accountId),
    mutationFn: async (variables: { id: string }) =>
      requestJson(`/api/admin/links/${variables.id}`, linkMutationResponseSchema, {
        method: "DELETE",
      }),
    retry: false,
    networkMode: "always",
  });

  const saving = saveLinkMutation.isPending;
  const deletingId = deleteLinkMutation.isPending ? (deleteLinkMutation.variables?.id ?? null) : null;

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const link of links) {
      if (link.category) set.add(link.category);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [links]);

  const categorySuggestions = useMemo(() => {
    const set = new Set<string>(LINK_CATEGORY_SUGGESTIONS);
    for (const link of links) {
      if (link.category) set.add(link.category);
    }
    return Array.from(set);
  }, [links]);

  const getCategoryLabel = (category: string) => {
    const known: Record<string, string> = {
      "Sosial Media": "socialMedia",
      Dokumen: "documents",
      "Materi Belajar": "learningMaterials",
      Komunitas: "community",
      Kontak: "contact",
      "Lainnya": "other",
    };
    return known[category] ? t(`categories.${known[category]}`) : category;
  };

  const filteredLinks = useMemo(() => {
    if (!filterCategory) return links;
    return links.filter((link) => (link.category ?? null) === filterCategory);
  }, [links, filterCategory]);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setDialogOpen(true);
  };

  const openEdit = (link: LinkRow) => {
    setEditing(link);
    setForm({
      title: link.title,
      url: link.url,
      description: link.description ?? "",
      englishTitle: link.translations?.en?.title ?? "",
      englishDescription: link.translations?.en?.description ?? "",
      category: link.category ?? "",
      icon: link.icon || DEFAULT_ICON,
      color: link.color || "neutral",
      isActive: link.isActive,
    });
    setFormError(null);
    setDialogOpen(true);
  };

  const handleSave = async () => {
    if (!form.title.trim()) {
      setFormError(t("titleRequired"));
      return;
    }
    if (!isValidHttpUrl(form.url.trim())) {
      setFormError(t("urlInvalid"));
      return;
    }
    setFormError(null);
    try {
      const en = {
        title: form.englishTitle.trim() || undefined,
        description: form.englishDescription.trim() || undefined,
      };
      const payload = {
        title: form.title.trim(),
        url: form.url.trim(),
        description: form.description.trim() || undefined,
        translations: en.title || en.description ? { en } : null,
        category: form.category.trim() || undefined,
        icon: form.icon.trim(),
        color: form.color,
        isActive: form.isActive,
      };
      const data = await saveLinkMutation.mutateAsync({ editingId: editing?.id ?? null, payload });
      if (data.success) {
        toast.success(editing ? t("updated") : t("created"));
        setDialogOpen(false);
        await queryClient.invalidateQueries({ queryKey: linksQueryKey });
      } else {
        setFormError(t("saveFailed"));
      }
    } catch (err) {
      setFormError(
        err instanceof ApiError || err instanceof ApiResponseError
          ? t("saveFailed")
          : t("networkSaveFailed")
      );
    }
  };

  const toggleActive = (link: LinkRow) => {
    const next = !link.isActive;
    toggleLinkMutation.mutate({ link, next });
  };

  const moveLink = (link: LinkRow, dir: "up" | "down") => {
    const index = links.findIndex((l) => l.id === link.id);
    const targetIndex = dir === "up" ? index - 1 : index + 1;
    if (index < 0 || targetIndex < 0 || targetIndex >= links.length) return;
    moveLinkMutation.mutate({ link, dir });
  };

  const executeDelete = async () => {
    if (!confirmDeleteId) return;
    const id = confirmDeleteId;
    setConfirmDeleteId(null);
    try {
      const data = await deleteLinkMutation.mutateAsync({ id });
      if (data.success) {
        toast.success(t("deleted"));
        queryClient.setQueryData<LinksListResponse>(linksQueryKey, (prev) =>
          prev ? { ...prev, links: prev.links.filter((l) => l.id !== id) } : prev
        );
        void queryClient.invalidateQueries({ queryKey: linksQueryKey });
      } else {
        toast.error(t("deleteFailed"));
      }
    } catch (err) {
      toast.error(
        err instanceof ApiError || err instanceof ApiResponseError
          ? t("deleteFailed")
          : t("networkFailed")
      );
    }
  };

  const renderGrid = () => (
    <div className="divide-y divide-border border-y border-border">
      {filteredLinks.map((link) => {
        const color = linkColor(link.color);
        const index = links.findIndex((l) => l.id === link.id);
        const moving = movingIds.has(link.id);
        return (
          <article
            key={link.id}
            className={cn(
              "flex min-w-0 flex-col gap-2 p-3 transition-colors hover:bg-muted/20",
              moving && "opacity-60"
            )}
          >
            <div className="flex items-start justify-between gap-2.5 min-w-0">
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <span
                  className={cn(
                    "flex size-10 shrink-0 items-center justify-center rounded-lg text-lg",
                    color.tile
                  )}
                >
                  {link.icon || DEFAULT_ICON}
                </span>
                <div className="min-w-0 flex-1">
                    <MiddleTruncate
                    as="h3"
                    text={link.title}
                    className="font-heading text-body-base font-semibold text-foreground"
                  />
                  <a
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={link.url}
                    className="mt-0.5 inline-flex max-w-full items-center gap-1 text-body-xs text-muted-foreground transition-colors hover:text-brand-primary"
                  >
                    <span className="truncate">{displayUrl(link.url)}</span>
                    <ExternalLink className="size-3 shrink-0" aria-hidden />
                  </a>
                </div>
              </div>
              <StatusBadge tone={link.isActive ? "success" : "muted"} className="shrink-0">
                {link.isActive ? t("active") : t("inactive")}
              </StatusBadge>
            </div>

            {link.description && (
              <p className="text-body-sm leading-normal text-muted-foreground line-clamp-2">
                {link.description}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-1.5 mt-auto pt-1">
              {link.category && <CourseBadge>{link.category}</CourseBadge>}
              <span
                className="inline-flex items-center gap-1.5 rounded-md border border-border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground"
                title={t(`colors.${color.key}`)}
              >
                <span className={cn("size-2 rounded-full", color.dot)} aria-hidden />
                {t(`colors.${color.key}`)}
              </span>
              <span className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                <GripVertical className="size-3" aria-hidden />
                {t("order", { order: link.sortOrder })}
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
              <div className="flex items-center gap-1 shrink-0">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  title={t("moveUp")}
                  aria-label={t("moveTitleUp", { title: link.title })}
                  disabled={index <= 0 || moving}
                  onClick={() => moveLink(link, "up")}
                >
                  <ArrowUp className="size-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  title={t("moveDown")}
                  aria-label={t("moveTitleDown", { title: link.title })}
                  disabled={index === -1 || index >= links.length - 1 || moving}
                  onClick={() => moveLink(link, "down")}
                >
                  <ArrowDown className="size-4" />
                </Button>
              </div>

              <div className="flex items-center gap-1 flex-wrap shrink-0">
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 px-2 text-body-xs font-medium"
                  onClick={() => openEdit(link)}
                >
                  <Pencil className="size-3.5" />
                  {t("edit")}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 px-2 text-body-xs font-medium"
                  onClick={() => toggleActive(link)}
                >
                  {link.isActive ? (
                    <EyeOff className="size-3.5" />
                  ) : (
                    <Eye className="size-3.5" />
                  )}
                  {link.isActive ? t("deactivate") : t("activate")}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 px-2 text-body-xs font-medium text-status-error hover:text-status-error hover:bg-status-error/10"
                  onClick={() => setConfirmDeleteId(link.id)}
                >
                  <Trash2 className="size-3.5" />
                  {t("delete")}
                </Button>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );

  return (
    <div className="flex min-w-0 flex-col gap-(--related-gap)">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Select
          value={filterCategory ? `category:${filterCategory}` : "all"}
          onValueChange={(value) => setFilterCategory(value === "all" ? null : value.slice("category:".length))}
        >
          <SelectTrigger variant="inline" aria-label={t("category")} className="max-w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("all", { count: links.length })}</SelectItem>
            {filterCategory && !categories.includes(filterCategory) && (
              <SelectItem value={`category:${filterCategory}`}>{getCategoryLabel(filterCategory)}</SelectItem>
            )}
            {categories.map((category) => (
              <SelectItem key={category} value={`category:${category}`}>{getCategoryLabel(category)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <AdminIconAction label={t("addLink")} onClick={openCreate}>
          <Plus className="size-4" />
        </AdminIconAction>
      </div>

      {loading ? (
        <PublicLinksSkeleton />
      ) : error ? (
        <AdminErrorState message={error} onRetry={() => void linksQuery.refetch()} />
      ) : links.length === 0 ? (
        <AdminEmptyState
          icon={LinkIcon}
          title={t("emptyTitle")}
                    action={
            <Button onClick={openCreate} className="mt-2">
              <Plus className="size-4" />
              {t("addLink")}
            </Button>
          }
        />
      ) : filteredLinks.length === 0 ? (
        <AdminEmptyState
          compact
          title={t("emptyCategory")}
        />
      ) : (
        renderGrid()
      )}

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          if (!saving) {
            setDialogOpen(open);
            if (!open) setFormError(null);
          }
        }}
      >
        <DialogContent aria-describedby={undefined} className="max-w-lg max-h-[85dvh] overflow-y-auto text-left">
          <DialogHeader>
            <DialogTitle className="font-heading text-body-base font-bold">
              {editing ? t("editLink") : t("addLink")}
            </DialogTitle>
          </DialogHeader>

          {formError && (
            <div className="flex items-center gap-2 rounded-lg border border-status-error/30 bg-status-error/10 px-3 py-2 text-body-sm text-status-error">
              <TriangleAlert className="size-4 shrink-0" aria-hidden />
              {formError}
            </div>
          )}

          <div className="grid gap-4">
            <div className="grid gap-1.5">
              <Label
                htmlFor="link-title"
                className="text-body-sm font-semibold text-foreground"
              >
                {t("title")} <span className="text-status-error">*</span>
              </Label>
              <Input
                id="link-title"
                value={form.title}
                onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                placeholder={t("titlePlaceholder")}
              />
            </div>

            <div className="grid gap-1.5">
              <Label
                htmlFor="link-url"
                className="text-body-sm font-semibold text-foreground"
              >
                URL <span className="text-status-error">*</span>
              </Label>
              <Input
                id="link-url"
                value={form.url}
                onChange={(e) => setForm((p) => ({ ...p, url: e.target.value }))}
                placeholder="https://..."
              />
              <p className="text-body-xs text-muted-foreground">
                {t("urlHelp")}
              </p>
            </div>

            <div className="grid gap-1.5">
              <Label
                htmlFor="link-description"
                className="text-body-sm font-semibold text-foreground"
              >
                {t("description")}
              </Label>
              <Textarea
                id="link-description"
                value={form.description}
                onChange={(e) =>
                  setForm((p) => ({ ...p, description: e.target.value }))
                }
                placeholder={t("descriptionPlaceholder")}
                rows={2}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Label className="flex flex-col items-stretch gap-2">
                {t("englishTitle")}
                <Input lang="en" maxLength={500} value={form.englishTitle}
                  onChange={event => setForm(prev => ({ ...prev, englishTitle: event.target.value }))} />
              </Label>
              <Label className="flex flex-col items-stretch gap-2">
                {t("englishDescription")}
                <Textarea lang="en" rows={2} maxLength={2000} value={form.englishDescription}
                  onChange={event => setForm(prev => ({ ...prev, englishDescription: event.target.value }))} />
              </Label>
            </div>

            <div className="grid gap-1.5">
              <Label
                htmlFor="link-category"
                className="text-body-sm font-semibold text-foreground"
              >
                {t("category")}
              </Label>
              <Input
                id="link-category"
                value={form.category}
                onChange={(e) =>
                  setForm((p) => ({ ...p, category: e.target.value }))
                }
                placeholder={t("categoryPlaceholder")}
              />
              <div className="flex flex-wrap gap-1.5">
                {categorySuggestions.map((category) => (
                  <Button
                    variant="outline"
                    size="sm"
                    aria-pressed={form.category === category}
                    key={category}
                    type="button"
                    className={cn(
                      "rounded-md border px-2 py-0.5 text-body-sm font-medium transition-colors cursor-pointer",
                      form.category === category
                        ? "border-brand-primary bg-brand-primary/10 text-brand-primary"
                        : "border-border bg-background text-muted-foreground hover:bg-muted"
                    )}
                    onClick={() => setForm((p) => ({ ...p, category }))}
                  >
                    {getCategoryLabel(category)}
                  </Button>
                ))}
              </div>
            </div>

            <div className="grid gap-1.5">
              <Label className="text-body-sm font-semibold text-foreground">
                {t("icon")}
              </Label>
              <div className="flex items-center gap-2">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-lg">
                  {form.icon || DEFAULT_ICON}
                </span>
                <Input
                  value={form.icon}
                  onChange={(e) => setForm((p) => ({ ...p, icon: e.target.value }))}
                  placeholder={t("iconPlaceholder")}
                  className="flex-1"
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {EMOJI_OPTIONS.map((emoji) => (
                  <Button
                    variant="outline"
                    size="icon"
                    aria-pressed={form.icon === emoji}
                    aria-label={emoji}
                    key={emoji}
                    type="button"
                    className={cn(
                      "flex size-8 items-center justify-center rounded-lg border text-lg transition-colors cursor-pointer",
                      form.icon === emoji
                        ? "border-brand-primary bg-brand-primary/10"
                        : "border-border bg-background hover:bg-muted"
                    )}
                    onClick={() => setForm((p) => ({ ...p, icon: emoji }))}
                    title={emoji}
                  >
                    {emoji}
                  </Button>
                ))}
              </div>
            </div>

            <div className="grid gap-1.5">
              <Label className="text-body-sm font-semibold text-foreground">
                {t("color")}
              </Label>
              <div className="flex flex-wrap gap-2">
                {LINK_COLORS.map((color) => (
                  <Button
                    variant="outline"
                    size="sm"
                    aria-pressed={form.color === color.key}
                    key={color.key}
                    type="button"
                    className={cn(
                      "flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-body-sm font-semibold transition-colors cursor-pointer",
                      form.color === color.key
                        ? "border-brand-primary bg-brand-primary/10 text-foreground"
                        : "border-border bg-background text-muted-foreground hover:bg-muted"
                    )}
                    onClick={() => setForm((p) => ({ ...p, color: color.key }))}
                  >
                    <span
                      className={cn("size-2.5 rounded-full", color.dot)}
                      aria-hidden
                    />
                    {t(`colors.${color.key}`)}
                  </Button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
              <div>
                <Label htmlFor="link-active-status" className="text-body-sm font-semibold text-foreground cursor-pointer">
                  {t("activeStatus")}
                </Label>
                <p className="text-body-xs text-muted-foreground">
                  {t("activeStatusHelp")}
                </p>
              </div>
              <Switch
                id="link-active-status"
                checked={form.isActive}
                onCheckedChange={(checked) =>
                  setForm((p) => ({ ...p, isActive: checked }))
                }
              />
            </div>
          </div>

          <DialogFooter className="flex-row flex-wrap items-center justify-end">
            <Button
              variant="ghost"
              className="min-h-9"
              onClick={() => setDialogOpen(false)}
              disabled={saving}
            >
              {t("cancel")}
            </Button>
            <Button
              className="min-h-9"
              onClick={handleSave}
              disabled={saving}
              isLoading={saving}
            >
              {editing ? t("saveChanges") : t("add")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AdminConfirmDialog
        open={confirmDeleteId !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmDeleteId(null);
        }}
        title={t("deleteTitle")}
        description={t("deleteDescription", { title: links.find((link) => link.id === confirmDeleteId)?.title ?? "" })}
        confirmLabel={t("confirmDelete")}
        loading={deletingId !== null}
        onConfirm={executeDelete}
      />
    </div>
  );
}
