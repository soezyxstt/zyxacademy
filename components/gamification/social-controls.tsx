"use client";
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useTranslations } from "@/lib/i18n/client";
import { queryKeys } from "@/lib/query/keys";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { SelectField } from "@/components/ui/select-field";
import { followStudentAction, unfollowStudentAction, blockStudentAction, reportStudentAction } from "@/lib/gamification/social-actions";

export function SocialControls({ publicId, following, canFollow, english }: { publicId: string; following: boolean; canFollow: boolean; english: boolean }) {
 const t = useTranslations("student");
 const [message, setMessage] = useState(""); const [blockOpen, setBlockOpen] = useState(false); const [reportOpen, setReportOpen] = useState(false); const [reason, setReason] = useState("other"); const router = useRouter();
 const followMutation = useMutation({ mutationKey: queryKeys.social.mutation("follow"), mutationFn: followStudentAction, retry: false, networkMode: "always" });
 const unfollowMutation = useMutation({ mutationKey: queryKeys.social.mutation("unfollow"), mutationFn: unfollowStudentAction, retry: false, networkMode: "always" });
 const blockMutation = useMutation({ mutationKey: queryKeys.social.mutation("block"), mutationFn: blockStudentAction, retry: false, networkMode: "always" });
 const reportMutation = useMutation({ mutationKey: queryKeys.social.mutation("report"), mutationFn: ({ id, reportReason }: { id: string; reportReason: string }) => reportStudentAction(id, reportReason), retry: false, networkMode: "always" });
 const pending = followMutation.isPending || unfollowMutation.isPending || blockMutation.isPending || reportMutation.isPending;
 const run = (action: () => Promise<unknown>, success?: string) => { void (async () => { try { await action(); setMessage(success ?? ""); setBlockOpen(false); setReportOpen(false); router.refresh(); } catch { setMessage(english ? "Could not complete action. Try again." : "Tindakan belum berhasil. Coba lagi."); } })(); };
 return <div className="space-y-2"><div className="flex flex-wrap gap-2">
 {(canFollow || following) && <Button disabled={pending} onClick={() => run(() => following ? unfollowMutation.mutateAsync(publicId) : followMutation.mutateAsync(publicId))}>{t(following ? "profileCustomization.unfollow" : "profileCustomization.follow")}</Button>}
 <Dialog open={blockOpen} onOpenChange={setBlockOpen}><DialogTrigger asChild><Button variant="outline">{english ? "Block" : "Blokir"}</Button></DialogTrigger><DialogContent><DialogHeader><DialogTitle>{english ? "Block student?" : "Blokir siswa?"}</DialogTitle></DialogHeader><p className="text-body-sm">{english ? "Blocking removes follows in both directions." : "Pemblokiran menghapus hubungan mengikuti kedua arah."}</p><Button variant="destructive" disabled={pending} onClick={() => run(() => blockMutation.mutateAsync(publicId))}>{english ? "Block" : "Blokir"}</Button></DialogContent></Dialog>
 <Dialog open={reportOpen} onOpenChange={setReportOpen}><DialogTrigger asChild><Button variant="outline">{english ? "Report" : "Laporkan"}</Button></DialogTrigger><DialogContent><DialogHeader><DialogTitle>{english ? "Report student" : "Laporkan siswa"}</DialogTitle></DialogHeader><SelectField label={english ? "Reason" : "Alasan"} value={reason} onValueChange={setReason} options={[{value:"harassment",label:english ? "Harassment" : "Pelecehan"},{value:"impersonation",label:english ? "Impersonation" : "Penyamaran"},{value:"inappropriate",label:english ? "Inappropriate content" : "Konten tidak pantas"},{value:"other",label:english ? "Other" : "Lainnya"}]} /><Button disabled={pending} onClick={() => run(() => reportMutation.mutateAsync({ id: publicId, reportReason: reason }), english ? "Report sent" : "Laporan terkirim")}>{english ? "Send report" : "Kirim laporan"}</Button></DialogContent></Dialog>
 </div>{message && <p role="status" className="text-body-xs">{message}</p>}</div>;
}
