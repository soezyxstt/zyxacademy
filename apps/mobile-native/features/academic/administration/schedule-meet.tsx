import { randomUUID } from "expo-crypto";
import { useEffect, useRef, useState } from "react";
import type { AcademicTransport } from "../client";
import { Action, CourseDialog, Ink } from "./ui";
import { provisionScheduledMeets, type MeetProgress } from "./schedule-meet-client";
import { useAcademicCopy } from "../locale";

export function ScheduleMeet({ transport, refresh }: { transport: AcademicTransport; refresh(): void }) {
  const localize = useAcademicCopy();
  const [open, setOpen] = useState(false);
  const [running, setRunning] = useState(false);
  const [counts, setCounts] = useState<MeetProgress>();
  const [error, setError] = useState("");
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => { pending.current?.abort(); pending.current = null; }, [transport]);
  function close() {
    pending.current?.abort();
    pending.current = null;
    setRunning(false); setOpen(false);
    if (counts || error) refresh();
  }
  async function create() {
    if (pending.current) return;
    const task = new AbortController();
    pending.current = task;
    setRunning(true); setError("");
    try {
      const result = await provisionScheduledMeets(transport, task.signal, randomUUID, setCounts);
      if (!task.signal.aborted) setCounts(result);
    } catch (cause) {
      if (!task.signal.aborted) setError(cause instanceof Error && cause.message === "FORBIDDEN" ? localize("Akses Admin diperlukan.", "Admin access is required.") : localize("Proses terputus. Periksa kembali jadwal yang masih memerlukan tautan.", "The process was interrupted. Check which sessions still need links."));
    } finally {
      if (pending.current === task) { pending.current = null; setRunning(false); }
    }
  }
  return <>
    <Action label={localize("Buat tautan Meet", "Create Meet links")} onPress={() => { setCounts(undefined); setError(""); setOpen(true); }} />
    {open && <CourseDialog title={localize("Buat tautan Meet", "Create Meet links")} onClose={close}>
      {!counts && !error && <Ink>{running ? localize("Memeriksa jadwal tutorial daring.", "Checking online tutorial sessions.") : localize("Buat tautan untuk semua sesi tutorial daring terjadwal yang belum memiliki tautan?", "Create links for all scheduled online tutorials that need one?")}</Ink>}
      {counts && <>
        <Ink>{localize(`${counts.ready} tautan siap · ${counts.changed} jadwal berubah`, `${counts.ready} links ready · ${counts.changed} sessions changed`)}</Ink>
        {counts.rejected > 0 && <Ink tone="error">{localize(`${counts.rejected} permintaan ditolak Google. Periksa akses akun Meet sebelum mencoba lagi.`, `Google rejected ${counts.rejected} requests. Check Meet account access before trying again.`)}</Ink>}
        {counts.uncertain > 0 && <Ink tone="error">{localize(`${counts.uncertain} hasil belum pasti. Periksa riwayat Meet sebelum membuat ruang lain.`, `${counts.uncertain} outcomes are unconfirmed. Check Meet history before creating more rooms.`)}</Ink>}
      </>}
      {error ? <Ink tone="error">{error}</Ink> : null}
      {!counts && !running && !error && <Action label={localize("Buat tautan", "Create links")} variation="default" onPress={create} />}
      <Action label={running ? localize("Hentikan setelah sesi ini", "Stop after this session") : localize("Tutup", "Close")} onPress={close} />
    </CourseDialog>}
  </>;
}
