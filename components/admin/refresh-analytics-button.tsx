"use client";

import { useRouter } from "next/navigation";
import { useMutation } from "@tanstack/react-query";
import { z } from "zod";
import { AdminIconAction } from "@/components/admin/icon-action";
import { useTranslations } from "@/lib/i18n/client";
import { toast } from "@/components/ui/toast";
import { hapticLight } from "@/lib/native/haptics";
import { requestJson } from "@/lib/query/http";
import { queryKeys } from "@/lib/query/keys";
import { RefreshCcw } from "lucide-react";

const analyticsSyncResponseSchema = z.object({
  success: z.boolean(),
  count: z.number().optional(),
  message: z.string().optional(),
});

export function RefreshAnalyticsButton({
  variant = "ghost",
  className,
}: {
  variant?: "ghost" | "outline";
  className?: string;
} = {}) {
  const t = useTranslations("adminOps");
  const router = useRouter();

  const syncMutation = useMutation({
    mutationKey: queryKeys.admin.mutation("analytics", "sync"),
    mutationFn: async () => {
      const data = await requestJson("/api/admin/analytics/sync", analyticsSyncResponseSchema, {
        method: "POST",
      });
      if (!data.success) throw new Error("sync_failed");
      return data;
    },
    retry: false,
    networkMode: "always",
  });

  const handleRefresh = async () => {
    void hapticLight();
    try {
      const data = await syncMutation.mutateAsync();
      toast.success(t("analyticsSync.success", { count: data.count ?? 0 }));
      router.refresh();
    } catch {
      toast.error(t("analyticsSync.failed"));
    }
  };

  return (
    <AdminIconAction
      label={t("opsUI.refresh")}
      variant={variant}
      onClick={handleRefresh}
      isLoading={syncMutation.isPending}
      className={className}
    >
      <RefreshCcw className="size-4" />
    </AdminIconAction>
  );
}
