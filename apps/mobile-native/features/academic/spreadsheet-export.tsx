import { randomUUID } from "expo-crypto";
import { openBrowserAsync } from "expo-web-browser";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import type { SpreadsheetExportPayload } from "../../../../lib/export-spreadsheet-client";
import { validFormSheetUrl } from "../../../../packages/native-parity/operations/form-sheets";
import { useProtectedInteraction } from "../../routing/protected-interaction";
import type { AcademicTransport } from "./client";
import { Action, CourseDialog, Ink, layout } from "./courses/ui";
import { type AcademicCopy, useAcademicCopy } from "./locale";

const endpoint = "/api/admin/export-spreadsheet";
const conflictText = (localize: AcademicCopy): Record<string, string> => ({ block_modified: localize("Isi ekspor telah diedit.", "The exported data has been edited."), manual_rows: localize("Ada baris tambahan.", "There are extra rows."), manual_columns: localize("Ada kolom tambahan.", "There are extra columns.") });
type Pending = { payload: SpreadsheetExportPayload; revision?: string; issues?: string[] };

export function NativeSpreadsheetExport({ transport, entityType, entityId, count, filtered, build }: {
  transport: AcademicTransport; entityType: "quiz" | "pka"; entityId: string;
  count: number; filtered: boolean; build(signal: AbortSignal): SpreadsheetExportPayload | Promise<SpreadsheetExportPayload>;
}) {
  const localize = useAcademicCopy();
  const { canInteract, suspended } = useProtectedInteraction();
  const [pending, setPending] = useState<Pending>();
  const [url, setUrl] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [lookup, setLookup] = useState(0);
  const flight = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ entityType, entityId });
    void transport.get(endpoint + "?" + query, controller.signal).then(async response => {
      const data = response.ok ? await response.json() as { spreadsheetUrl: unknown } : null;
      if (!controller.signal.aborted) setUrl(validFormSheetUrl(data?.spreadsheetUrl));
    }).catch(() => {});
    return () => { controller.abort(); };
  }, [transport, entityType, entityId, lookup]);
  useEffect(() => () => { flight.current?.abort(); flight.current = null; }, [transport, entityType, entityId]);

  async function submit(confirmed: Pending) {
    if (!canInteract() || !transport.command || flight.current || confirmed.payload.entityId !== entityId ||
      confirmed.payload.entityType !== entityType) return;
    const task = new AbortController();
    flight.current = task;
    setPending(undefined);
    setBusy(true);
    setNotice("");
    try {
      const body = confirmed.revision ? { ...confirmed.payload, confirmedRevision: confirmed.revision } : confirmed.payload;
      const response = await transport.command(endpoint, { method: "POST", body, requestId: randomUUID() }, task.signal);
      const result = await response.json() as { success?: boolean; needsConfirmation?: boolean; revision?: string;
        conflicts?: { code: string }[]; spreadsheetUrl?: string; isNew?: boolean; sharingIncomplete?: boolean; code?: string };
      if (task.signal.aborted || !canInteract()) return;
      if (response.ok && result.success && validFormSheetUrl(result.spreadsheetUrl)) {
        setUrl(validFormSheetUrl(result.spreadsheetUrl));
        setNotice(result.sharingIncomplete ? localize("Spreadsheet tersimpan. Sebagian akses editor belum dibagikan.", "Spreadsheet saved. Some editors still need access.") : result.isNew ? localize("Spreadsheet dibuat.", "Spreadsheet created.") : localize("Spreadsheet diperbarui.", "Spreadsheet updated."));
      } else if (response.ok && result.needsConfirmation && typeof result.revision === "string" && /^[a-f0-9]{64}$/.test(result.revision) &&
        Array.isArray(result.conflicts) && result.conflicts.length && result.conflicts.every(c => Object.hasOwn(conflictText(localize), c.code))) {
        setPending({ payload: confirmed.payload, revision: result.revision, issues: result.conflicts.map(c => conflictText(localize)[c.code]) });
      } else if (response.status === 401 || response.status === 403) setNotice(localize("Akses Admin diperlukan.", "Admin access is required."));
      else if (result.code === "credentials" || result.code === "apiDisabled" || result.code === "permission") setNotice(localize("Periksa koneksi Google Sheets dan izin akun Admin.", "Check the Google Sheets connection and admin account permissions."));
      else throw new Error("Sheet export unconfirmed");
    } catch {
      if (!task.signal.aborted && canInteract()) { setNotice(localize("Ekspor belum terkonfirmasi. Periksa spreadsheet sebelum mencoba lagi.", "The export has yet to be confirmed. Check the spreadsheet before trying again.")); setLookup(n => n + 1); }
    } finally { if (flight.current === task) { flight.current = null; setBusy(false); } }
  }
  async function prepare() {
    if (!canInteract() || flight.current) return;
    const task = new AbortController();
    flight.current = task;
    setNotice("");
    setBusy(true);
    let payload: SpreadsheetExportPayload;
    try {
      payload = await build(task.signal);
      if (task.signal.aborted || !canInteract()) return;
      if (!payload.rows.length) { setNotice(localize("Tidak ada data untuk diekspor.", "No data to export.")); return; }
    } catch {
      if (!task.signal.aborted && canInteract()) setNotice(localize("Data ekspor gagal dimuat. Coba lagi.", "Could not load export data. Try again."));
      return;
    } finally { if (flight.current === task) { flight.current = null; setBusy(false); } }
    if (filtered) setPending({ payload });
    else await submit({ payload });
  }
  return <View style={layout.group}>
    <View style={layout.row}>
      {url && <Action label={localize("Buka Google Sheets", "Open Google Sheets")} disabled={suspended || busy} onPress={() => { if (canInteract()) void openBrowserAsync(url).catch(() => setNotice(localize("Spreadsheet tidak dapat dibuka.", "Could not open the spreadsheet."))); }} />}
      <Action label={busy ? localize("Mengekspor…", "Exporting…") : url ? localize("Perbarui spreadsheet", "Update spreadsheet") : localize("Ekspor ke Google Sheets", "Export to Google Sheets")} disabled={busy || !count || suspended || !transport.command}
        onPress={() => void prepare()} />
    </View>
    {notice ? <Ink kind="meta">{notice}</Ink> : null}
    {pending ? <CourseDialog title={pending.revision ? localize("Timpa perubahan spreadsheet?", "Overwrite spreadsheet changes?") : localize("Ekspor hasil filter?", "Export filtered results?")} onClose={() => setPending(undefined)}>
      <Ink>{pending.payload.title} · {pending.payload.rows.length} {localize("baris", "lines")}</Ink>
      {pending.issues?.map(issue => <Ink key={issue}>{issue}</Ink>)}
      <Action label={pending.revision ? localize("Timpa dan ekspor", "Overwrite and export") : localize("Ekspor hasil filter", "Export filtered results")} disabled={suspended || busy} onPress={() => void submit(pending)} />
    </CourseDialog> : null}
  </View>;
}
