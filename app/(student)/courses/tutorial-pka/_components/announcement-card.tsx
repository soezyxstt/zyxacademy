"use client";

import { useRouter } from "next/navigation";
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "@/lib/i18n/client";
import { X, Pin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MarkdownRenderer } from "@/components/course/markdown-renderer";
import { FormattedDate } from "@/components/ui/formatted-date";
import { toast } from "@/components/ui/toast";
import { markPkaAnnouncementReadAction } from "../actions";
import { queryKeys } from "@/lib/query/keys";

interface AnnouncementCardProps {
  id: string;
  title: string;
  body: string;
  createdAt: Date;
  isPinned: boolean;
}

export function AnnouncementCard({ id, title, body, createdAt, isPinned }: AnnouncementCardProps) {
  const router = useRouter();
  const t = useTranslations("studentExtras.pka");
  const markReadMutation = useMutation({
    mutationKey: [...queryKeys.pka.announcements(), "mark-read"],
    mutationFn: (announcementId: string) => markPkaAnnouncementReadAction(announcementId),
    retry: false,
    networkMode: "always",
    onSuccess: (res) => {
      if (res.error) {
        toast.error(t("markReadFailed"));
      } else {
        router.refresh();
      }
    },
  });
  const isPending = markReadMutation.isPending;

  const handleMarkAsRead = () => {
    markReadMutation.mutate(id);
  };

  return (
    <div className="relative p-(--panel-padding) group">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2 pr-8">
        <div className="flex min-w-0 items-start gap-2">
          {isPinned && <Pin className="size-4 shrink-0 text-brand-primary fill-brand-primary/20" aria-label={t("pinned")} />}
          <h3 className="min-w-0 break-words font-heading text-body-base font-bold text-foreground">
            {title}
          </h3>
        </div>
        <span className="text-body-xs text-muted-foreground">
          <FormattedDate date={createdAt} options={{ dateStyle: "long", timeStyle: "short" }} />
        </span>
      </div>
      <div className="prose prose-sm dark:prose-invert max-w-none">
        <MarkdownRenderer content={body} />
      </div>

      {!isPinned && (
        <Button
          variant="ghost"
          size="icon"
          onClick={handleMarkAsRead}
          disabled={isPending}
          className="absolute top-3 right-3 size-8 rounded-md text-muted-foreground hover:text-foreground"
          title={t("markRead")}
          aria-label={t("markRead")}
        >
          <X className="size-4" />
        </Button>
      )}
    </div>
  );
}
