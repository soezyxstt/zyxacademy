"use client";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { resolveDateDisplay } from "@/lib/date-utils/display";
import { toast } from "@/components/ui/toast";
import { useAppLocale, useTranslations } from "@/lib/i18n/client";
import { useStudentExperience } from "@/components/student-experience-provider";
import { useQueryAccountId } from "@/hooks/use-query-account";
import { requestJson } from "@/lib/query/http";
import { queryKeys } from "@/lib/query/keys";

const deviceSessionSchema = z.object({
 id: z.string(),
 label: z.string(),
 createdAt: z.string(),
 updatedAt: z.string(),
 expiresAt: z.string(),
 current: z.boolean(),
});
const accountSessionsResponseSchema = z.object({
 sessions: z.array(deviceSessionSchema),
});
const revokeSessionResponseSchema = z.object({
 success: z.boolean(),
});
type AccountSessionsResponse = z.infer<typeof accountSessionsResponseSchema>;

export function AccountSessions() {
 const { locale } = useAppLocale();
 const t = useTranslations("common.deviceSessions");
 const experience = useStudentExperience();
 const demo = experience.mode === "demo";
 const accountId = useQueryAccountId();
 const queryClient = useQueryClient();
 const sessionsQueryKey = queryKeys.auth.sessions(accountId);
 const [confirm, setConfirm] = useState<string | null>(null);
 const sessionsQuery = useQuery({
  queryKey: sessionsQueryKey,
  queryFn: ({ signal }) => requestJson("/api/account/sessions", accountSessionsResponseSchema, { credentials: "include", signal }),
  enabled: !demo,
 });
 const revokeMutation = useMutation({
  mutationKey: queryKeys.auth.mutation("revoke-session", accountId),
  mutationFn: async (id: string) =>
   requestJson("/api/account/sessions", revokeSessionResponseSchema, {
    method: "DELETE",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id }),
   }),
  retry: false,
  networkMode: "always",
  onSuccess: (_data, id) => {
   queryClient.setQueryData<AccountSessionsResponse>(sessionsQueryKey, previous =>
    previous ? { ...previous, sessions: previous.sessions.filter(row => row.id !== id) } : previous,
   );
   void queryClient.invalidateQueries({ queryKey: sessionsQueryKey });
   setConfirm(null);
   toast.success(t("signedOut"));
  },
  onError: () => { toast.error(t("signOutFailed")); },
 });
 const pending = revokeMutation.isPending;
 const failed = sessionsQuery.isError;
 const rows = sessionsQuery.data?.sessions ?? null;
 const date = (value: string) => resolveDateDisplay({ date: value, options: { dateStyle: "medium", timeStyle: "short" } }, locale)?.text ?? "";
 function revoke(id: string) {
  revokeMutation.mutate(id);
 }
 if (demo) return null;
 return <section className="space-y-3">
  <header className="border-b border-border/40 pb-3 space-y-1">
   <h2 className="font-heading text-body-base font-bold">{t("title")}</h2>
   <p className="text-body-xs text-muted-foreground">{t("description")}</p>
  </header>
  {failed ? <div className="space-y-2"><p role="alert" className="text-body-sm">{t("loadFailed")}</p><Button variant="outline" size="sm" onClick={() => void sessionsQuery.refetch()}>{t("retry")}</Button></div> :
   !rows ? <div className="min-h-[248px] sm:min-h-[168px]"><p role="status" className="sr-only">{t("loading")}</p><div aria-hidden="true" className="divide-y divide-border/25">{[0, 1].map(row => <div key={row} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0 space-y-1"><Skeleton className="h-5 w-40 max-w-full" /><Skeleton className="h-4 w-56 max-w-full" /><Skeleton className="h-4 w-48 max-w-full" /></div><Skeleton className="h-8 w-28 shrink-0" /></div>)}</div></div> :
   <div className="divide-y divide-border/25">{rows.map(row => <div key={row.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
    <div className="min-w-0 space-y-1">
     <p className="font-medium text-body-sm">{row.label || t("unknown")} {row.current && <span className="text-body-xs text-muted-foreground">({t("current")})</span>}</p>
     <p className="text-body-xs text-muted-foreground">{t("signedInAt", { date: date(row.createdAt) })}</p>
     <p className="text-body-xs text-muted-foreground">{t("renewedAt", { date: date(row.updatedAt) })}</p>
    </div>
    {!row.current && (confirm === row.id ? <div className="flex flex-wrap gap-2 items-center"><span className="text-body-xs">{t("confirm")}</span><Button variant="outline" size="sm" disabled={pending} onClick={() => setConfirm(null)}>{t("cancel")}</Button><Button variant="destructive" size="sm" disabled={pending} onClick={() => void revoke(row.id)}>{t("signOut")}</Button></div> : <Button variant="outline" size="sm" disabled={pending} className="self-start" onClick={() => setConfirm(row.id)}>{t("signOutDevice")}</Button>)}
   </div>)}</div>}
 </section>;
}
