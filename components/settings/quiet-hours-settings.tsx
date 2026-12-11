"use client";
import { useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { useTranslations } from "@/lib/i18n/client";
import { useStudentExperience } from "@/components/student-experience-provider";
import { useQueryAccountId } from "@/hooks/use-query-account";
import { DEFAULT_QUIET_HOURS, quietHoursSchema, type QuietHours } from "@/lib/notifications/quiet-hours";
import { requestJson } from "@/lib/query/http";
import { queryKeys } from "@/lib/query/keys";

const timeText = (minutes: number) => `${String(Math.floor(minutes/60)).padStart(2,"0")}:${String(minutes%60).padStart(2,"0")}`;
const fromTime = (value: string) => { const [h,m] = value.split(":").map(Number); return h*60+m; };

export function QuietHoursSettings() {
 const t = useTranslations("notifications.quietHours");
 const demo = useStudentExperience().mode === "demo";
 const accountId = useQueryAccountId();
 const queryClient = useQueryClient();
 const quietHoursQueryKey = queryKeys.notifications.quietHours(accountId);
 const id = useId();
 const [draft, setDraft] = useState<QuietHours | null>(null);
 const [demoSaved, setDemoSaved] = useState<QuietHours>(DEFAULT_QUIET_HOURS);
 const quietHoursQuery = useQuery({
  queryKey: quietHoursQueryKey,
  queryFn: ({ signal }) => requestJson("/api/notifications/quiet-hours", quietHoursSchema, { credentials: "include", signal }),
  enabled: !demo,
 });
 const saved = demo ? demoSaved : (quietHoursQuery.data ?? null);
 const settings = draft ?? saved;
 const updateSettings = (updater: (current: QuietHours) => QuietHours) => {
  setDraft(previous => {
   const current = previous ?? saved;
   return current ? updater(current) : null;
  });
 };
 const saveMutation = useMutation({
  mutationKey: queryKeys.notifications.mutation("save-quiet-hours", accountId),
  mutationFn: async (value: QuietHours) => {
   if (demo) return value;
   return requestJson("/api/notifications/quiet-hours", quietHoursSchema, {
    method: "PUT",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(value),
   });
  },
  retry: false,
  networkMode: "always",
  onSuccess: savedValue => {
   if (demo) {
    setDemoSaved(savedValue);
   } else {
    queryClient.setQueryData(quietHoursQueryKey, savedValue);
    void queryClient.invalidateQueries({ queryKey: quietHoursQueryKey });
   }
   setDraft(null);
   window.dispatchEvent(new CustomEvent("zyx:quiet-hours-changed"));
   toast.success(t("saved"));
  },
  onError: () => { toast.error(t("saveFailed")); },
 });
 const pending = saveMutation.isPending;
 const failed = !demo && quietHoursQuery.isError;
 function save() {
  if (!settings || pending || !quietHoursSchema.safeParse(settings).success) return;
  saveMutation.mutate(settings);
 }
 const valid = settings ? quietHoursSchema.safeParse(settings).success : false;
 const dirty = JSON.stringify(settings) !== JSON.stringify(saved);
 const currentZone = typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : "Asia/Jakarta";
 const zones = [...new Set(["Asia/Jakarta","Asia/Makassar","Asia/Jayapura",currentZone, settings?.timeZone].filter((v): v is string => Boolean(v)))];
 return <section className="space-y-3" aria-labelledby={id+"-title"}>
  <header className="space-y-1 border-b border-border/40 pb-3">
   <h2 id={id+"-title"} className="font-heading text-body-base font-bold">{t("title")}</h2>
   <p className="text-body-xs text-muted-foreground">{t("description")}</p>
  </header>
  {failed ? <div className="space-y-2"><p role="alert" className="text-body-sm">{t("loadFailed")}</p><Button size="sm" variant="outline" onClick={() => void quietHoursQuery.refetch()}>{t("retry")}</Button></div> :
   !settings ? <div className="min-h-[96px]"><p role="status" className="sr-only">{t("loading")}</p><div aria-hidden="true" className="space-y-3"><div className="flex items-center justify-between gap-4"><div><Skeleton className="h-5 w-32 max-w-full" /><Skeleton className="h-4 w-40 max-w-full" /></div><Skeleton className="h-6 w-11 shrink-0 rounded-full" /></div><div className="flex justify-end border-t border-border/40 pt-(--related-gap)"><Skeleton className="h-8 w-16 rounded-md" /></div></div></div> :
   <>
    <div className="flex justify-between items-center gap-4">
     <div><label htmlFor={id+"-enabled"} className="text-body-sm font-medium">{t("enable")}</label><p className="text-body-xs text-muted-foreground">{t("allDevices")}</p></div>
     <Switch id={id+"-enabled"} checked={settings.enabled} disabled={pending} onCheckedChange={enabled => updateSettings(v => ({...v,enabled}))}/>
    </div>
    {settings.enabled && <div className="space-y-3">
     <div className="grid max-w-md grid-cols-2 gap-3">
      <label className="text-body-xs font-medium space-y-1">{t("from")}<Input type="time" value={timeText(settings.startMinute)} disabled={pending} onChange={e => {const startMinute=fromTime(e.target.value);if(Number.isFinite(startMinute)) updateSettings(v => ({...v,startMinute}));}}/></label>
      <label className="text-body-xs font-medium space-y-1">{t("until")}<Input type="time" value={timeText(settings.endMinute)} disabled={pending} onChange={e => {const endMinute=fromTime(e.target.value);if(Number.isFinite(endMinute)) updateSettings(v => ({...v,endMinute}));}}/></label>
     </div>
     <label className="block max-w-md text-body-xs font-medium space-y-1">{t("timeZone")}<select className="w-full rounded-md border border-input bg-background p-2 text-body-sm" value={settings.timeZone} disabled={pending} onChange={e => updateSettings(v => ({...v,timeZone:e.target.value}))}>{zones.map(zone => <option key={zone} value={zone}>{zone.replaceAll("_"," ")}</option>)}</select></label>
     {!valid && <p role="alert" className="text-body-xs text-destructive">{t("differentTimes")}</p>}
     <p className="text-body-xs text-muted-foreground">{t("exceptions")}</p>
     {settings.startMinute > settings.endMinute && <p className="text-body-xs text-muted-foreground">{t("nextMorning")}</p>}
    </div>}
    <div className="flex justify-end border-t border-border/40 pt-(--related-gap)"><Button size="sm" disabled={!valid || !dirty || pending} onClick={() => void save()}>{pending ? t("saving") : t("save")}</Button></div>
   </>}
 </section>;
}
