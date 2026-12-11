"use client";

import { Skeleton } from "@/components/ui/skeleton";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { useQueryAccountId } from "@/hooks/use-query-account";
import { requestJson } from "@/lib/query/http";
import { queryKeys } from "@/lib/query/keys";
import { toast } from "@/components/ui/toast";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { FormattedDate } from "@/components/ui/formatted-date";
import { AdminEmptyState, AdminErrorState } from "@/components/admin/state-panels";
import { QRCodeSVG } from "qrcode.react";
import { Link as LinkIcon, QrCode, Copy } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { useTranslations } from "@/lib/i18n/client";

const shortLinkSchema = z.object({
  id: z.string(),
  slug: z.string(),
  url: z.string(),
  title: z.string().nullable(),
  userId: z.string().nullable().optional(),
  clicks: z.number(),
  createdAt: z.union([z.string(), z.number()]),
});

const shortLinksResponseSchema = z.array(shortLinkSchema);

type ShortLink = z.infer<typeof shortLinkSchema>;

export default function ShortLinksPage() {
  const t = useTranslations("adminOps");
  const accountId = useQueryAccountId();
  const queryClient = useQueryClient();
  const shortLinksQueryKey = accountId
    ? ([...queryKeys.admin.all(accountId), "short-links"] as const)
    : (["zyx", "session", "admin", "short-links"] as const);
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");

  const shortLinksQuery = useQuery({
    queryKey: shortLinksQueryKey,
    queryFn: ({ signal }) => requestJson("/api/admin/short-links", shortLinksResponseSchema, { signal }),
  });

  const links = shortLinksQuery.data ?? [];
  const loading = shortLinksQuery.isPending;
  const loadError = shortLinksQuery.isError;

  const createShortLinkMutation = useMutation({
    mutationKey: queryKeys.admin.mutation("short-links", "create", accountId),
    mutationFn: async (variables: { url: string; slug: string; title: string | null }) =>
      requestJson("/api/admin/short-links", shortLinkSchema, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: variables.url, slug: variables.slug, title: variables.title }),
      }),
    retry: false,
    networkMode: "always",
    onSuccess: (newLink) => {
      queryClient.setQueryData<ShortLink[]>(shortLinksQueryKey, (current) =>
        current ? [newLink, ...current] : [newLink],
      );
      void queryClient.invalidateQueries({ queryKey: shortLinksQueryKey });
    },
  });
  const submitting = createShortLinkMutation.isPending;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createShortLinkMutation.mutateAsync({
        url,
        slug,
        title: title.trim() || null,
      });
      setUrl("");
      setTitle("");
      setSlug("");
      toast.success(t("shortLinksUI.created"));
    } catch (error) {
      console.error(error);
      toast.error(t("shortLinksUI.createFailed"));
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    toast.success(t("shortLinksUI.copied"));
  };

  const getFullUrl = (slug: string) => {
    if (typeof window !== "undefined") {
      return `${window.location.origin}/s/${slug}`;
    }
    return `/s/${slug}`;
  };

  return (
    <div className="space-y-4">
      <PageHeader icon={LinkIcon} title={t("shortLinks.title")} />

      <form onSubmit={handleSubmit} className="flex flex-wrap items-end gap-2">
        <div className="min-w-[140px] flex-[2_1_240px] space-y-1.5">
          <Label htmlFor="url" className="text-body-sm font-semibold">
            {t("shortLinksUI.destination")}
          </Label>
          <Input
            id="url"
            type="url"
            placeholder="https://..."
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            required
          />
        </div>
        <div className="min-w-[140px] flex-1 space-y-1.5">
          <Label htmlFor="title" className="text-body-sm font-semibold">
            {t("shortLinksUI.title")}
          </Label>
          <Input
            id="title"
            type="text"
            placeholder={t("shortLinksUI.titlePlaceholder")}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
        <div className="min-w-[140px] flex-1 space-y-1.5">
          <Label htmlFor="slug" className="text-body-sm font-semibold">
            {t("shortLinksUI.customSlug")}
          </Label>
          <Input
            id="slug"
            type="text"
            placeholder={t("shortLinksUI.slugPlaceholder")}
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
          />
        </div>
        <Button type="submit" className="shrink-0" disabled={submitting}>
          {submitting ? t("shortLinksUI.creating") : t("shortLinksUI.create")}
        </Button>
      </form>

      <TooltipProvider>
        <div className="border-y border-border">
          {loading ? (
            <div role="status" aria-label={t("shortLinksUI.loading")} className="divide-y divide-border">{[0, 1, 2, 3].map((row) => <div key={row} className="flex items-center justify-between gap-3 p-3 sm:p-3.5"><div className="min-w-0 flex-1 space-y-1.5"><Skeleton className="h-4 w-40 max-w-full" /><Skeleton className="h-3 w-3/4" /><Skeleton className="h-3 w-24" /></div><div className="flex gap-1"><Skeleton className="size-8" /><Skeleton className="size-8" /></div></div>)}</div>
          ) : loadError ? (
            <AdminErrorState message={<span className="text-foreground">{t("shortLinksUI.loadFailed")}</span>} onRetry={() => void shortLinksQuery.refetch()} />
          ) : links.length === 0 ? (
            <AdminEmptyState compact title={t("shortLinksUI.empty")} />
          ) : (
            <div className="divide-y divide-border">
              {links.map((link) => (
                <div
                  key={link.id}
                  className="p-3 sm:p-3.5 flex flex-wrap items-start justify-between gap-3 transition-colors hover:bg-muted/30"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex min-w-0 flex-wrap items-start gap-x-1.5 gap-y-0.5">
                      <LinkIcon className="size-3.5 text-primary shrink-0" />
                      <span className="min-w-0 flex-1 break-words font-medium text-body-sm text-foreground" title={link.title || `/s/${link.slug}`}>
                        {link.title || `/s/${link.slug}`}
                      </span>
                      {link.title && (
                        <span className="basis-full break-all text-body-xs text-muted-foreground" title={`/s/${link.slug}`}>/s/{link.slug}</span>
                      )}
                    </div>
                    <p className="truncate text-body-xs text-muted-foreground" title={link.url}>
                      {link.url}
                    </p>
                    <div className="text-body-xs text-muted-foreground flex items-center gap-1.5">
                      <span>{t("shortLinksUI.clickCount", { count: link.clicks })},</span>
                      <FormattedDate
                        date={link.createdAt}
                        options={{ day: "numeric", month: "short", year: "numeric" }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="outline"
                          size="icon-sm"
                          onClick={() => copyToClipboard(getFullUrl(link.slug))}
                          aria-label={t("shortLinksUI.copy")}
                        >
                          <Copy className="size-3.5" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>{t("shortLinksUI.copy")}</TooltipContent>
                    </Tooltip>

                    <Dialog>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <DialogTrigger asChild>
                            <Button variant="outline" size="icon-sm" aria-label={t("shortLinksUI.qr")}>
                              <QrCode className="size-3.5" />
                            </Button>
                          </DialogTrigger>
                        </TooltipTrigger>
                        <TooltipContent>{t("shortLinksUI.qr")}</TooltipContent>
                      </Tooltip>
                      <DialogContent className="sm:max-w-md">
                        <DialogHeader>
                          <DialogTitle>{t("shortLinksUI.qrFor", { slug: link.slug })}</DialogTitle>
                        </DialogHeader>
                        <div className="flex flex-col items-center gap-(--related-gap)">
                          <div className="rounded-md bg-white p-1">
                            <QRCodeSVG
                              id={`qr-${link.slug}`}
                              value={getFullUrl(link.slug)}
                              size={200}
                              level={"H"}
                              includeMargin={true}
                            />
                          </div>
                          <Button
                            variant="secondary"
                            className="min-h-9 self-end"
                            onClick={() => {
                              const svg = document.getElementById(`qr-${link.slug}`);
                              if (!svg) return;
                              const svgData = new XMLSerializer().serializeToString(svg);
                              const canvas = document.createElement("canvas");
                              const ctx = canvas.getContext("2d");
                              const img = new Image();
                              img.onload = () => {
                                canvas.width = img.width;
                                canvas.height = img.height;
                                ctx?.drawImage(img, 0, 0);
                                const pngFile = canvas.toDataURL("image/png");
                                const downloadLink = document.createElement("a");
                                downloadLink.download = `qrcode-${link.slug}.png`;
                                downloadLink.href = `${pngFile}`;
                                downloadLink.click();
                              };
                              img.src = "data:image/svg+xml;base64," + btoa(svgData);
                            }}
                          >
                            {t("shortLinksUI.downloadPng")}
                          </Button>
                        </div>
                      </DialogContent>
                    </Dialog>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </TooltipProvider>
    </div>
  );
}
