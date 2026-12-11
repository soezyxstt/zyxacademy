"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { resolveDateDisplay } from "@/lib/date-utils/display";
import { toast } from "@/components/ui/toast";
import { useAppLocale, useTranslations } from "@/lib/i18n/client";
import { useStudentExperience } from "@/components/student-experience-provider";

type DeviceSession = { id: string; label: string; createdAt: string; updatedAt: string; expiresAt: string; current: boolean };
export function AccountSessions() {
 const { locale } = useAppLocale();
 const t = useTranslations("common.deviceSessions");
 const experience = useStudentExperience();
 const [rows, setRows] = useState<DeviceSession[] | null>(null);
 const [failed, setFailed] = useState(false);
 const [confirm, setConfirm] = useState<string | null>(null);
 const [pending, setPending] = useState(false);
 const [revision, refresh] = useState(0);
 useEffect(() => {
  if (experience.mode === "demo") return;
  const abort = new AbortController();
  setFailed(false);
  void fetch("/api/account/sessions", { credentials: "include", cache: "no-store", signal: abort.signal })
   .then(async res => { if (!res.ok) throw Error("SESSION_LIST_FAILED"); const data = await res.json(); if (!abort.signal.aborted) setRows(data.sessions); })
   .catch(() => { if (!abort.signal.aborted) setFailed(true); });
  return () => abort.abort();
 }, [experience.mode, revision]);
 const date = (value: string) => resolveDateDisplay({ date: value, options: { dateStyle: "medium", timeStyle: "short" } }, locale)?.text ?? "";
 async function revoke(id: string) {
  setPending(true);
  try {
   const res = await fetch("/api/account/sessions", { method: "DELETE", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
   if (!res.ok) throw Error("REVOKE_FAILED");
   setRows(previous => previous?.filter(row => row.id !== id) ?? null);
   setConfirm(null);
   toast.success(t("signedOut"));
  } catch { toast.error(t("signOutFailed")); }
  finally { setPending(false); }
 }
 if (experience.mode === "demo") return null;
 return <section className="space-y-3">
  <header className="border-b border-border/40 pb-3 space-y-1">
   <h2 className="font-heading text-body-base font-bold">{t("title")}</h2>
   <p className="text-body-xs text-muted-foreground">{t("description")}</p>
  </header>
  {failed ? <div className="space-y-2"><p role="alert" className="text-body-sm">{t("loadFailed")}</p><Button variant="outline" size="sm" onClick={() => refresh(v => v + 1)}>{t("retry")}</Button></div> :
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
