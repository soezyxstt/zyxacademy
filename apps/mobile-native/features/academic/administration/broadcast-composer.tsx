import { randomUUID } from "expo-crypto";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import {
  broadcastBodyLimit, broadcastLinkLimit, broadcastTargets, broadcastTitleLimit,
  type BroadcastComposeData, type BroadcastDraft, type BroadcastReceipt,
} from "../../../../../packages/academic/admin-broadcast";
import type { AcademicTransport } from "../client";
import { readBroadcast, submitBroadcast, type BroadcastCommand } from "./broadcast-client";
import { Action, CourseDialog, Field, Ink, Picker, layout } from "./ui";
import { useAcademicCopy, type AcademicCopy } from "../locale";

const initialDraft: BroadcastDraft = { title: "", body: "", link: "", target: "all", targetId: "" };
const targetOptions = (localize: AcademicCopy) => [
  { id: "all", label: localize("Semua pengguna", "All users") }, { id: "course", label: localize("Mata kuliah", "Course") }, { id: "user", label: localize("Pengguna tertentu", "Specific user") },
];
const statusLabels = (localize: AcademicCopy) => ({
  prepared: localize("Periksa pesan sebelum mengirim.", "Check the message before sending."),
  queued: localize("Notifikasi masuk antrean.", "Notification queued."),
  running: localize("Notifikasi sedang diproses.", "Notification is being processed."),
  succeeded: localize("Pengiriman selesai.", "Delivery complete."),
  failed: localize("Pengiriman batal sebelum dimulai.", "Delivery was cancelled before it started."),
  unknown: localize("Hasil pengiriman belum diketahui. Periksa riwayat sebelum membuat pengiriman baru.", "Delivery has yet to be confirmed. Check the history before sending again."),
  cancelled: localize("Tinjauan dibatalkan.", "Review cancelled."),
} satisfies Record<BroadcastReceipt["status"], string>);
const issueLabels = (localize: AcademicCopy) => ({
  audience_changed: localize("Daftar penerima berubah. Tinjau ulang sebelum mengirim.", "The recipient list changed. Review it again before sending."),
  preview_expired: localize("Tinjauan kedaluwarsa. Tinjau ulang sebelum mengirim.", "The review expired. Review the message again before sending."),
  authorization_expired: localize("Sesi Admin berakhir sebelum pengiriman dimulai.", "The admin session ended before delivery started."),
  partial: localize("Sebagian pengiriman bermasalah. Periksa riwayat.", "Some deliveries failed. Check the history."),
  delivery_uncertain: statusLabels(localize).unknown,
} satisfies Record<NonNullable<BroadcastReceipt["issue"]>, string>);

type Pending = { command: BroadcastCommand; requestId: string };
const pendingCommands = new WeakMap<AcademicTransport, Pending>();

export function BroadcastComposer({ transport, close, refreshHistory }: {
  transport: AcademicTransport; close(): void; refreshHistory(): void;
}) {
  const localize = useAcademicCopy();
  const [data, setData] = useState<BroadcastComposeData>();
  const [draft, setDraft] = useState(initialDraft);
  const [drafting, setDrafting] = useState(false);
  const [pending, setPending] = useState(() => pendingCommands.get(transport));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | undefined>(undefined);

  function begin() {
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError("");
    return controller;
  }

  function end(controller: AbortController) {
    if (active.current === controller) active.current = undefined;
    if (!controller.signal.aborted) setBusy(false);
  }

  async function reload() {
    if (active.current) return;
    const controller = begin();
    try {
      const result = await readBroadcast(transport, controller.signal);
      if (controller.signal.aborted) return;
      if (result.status === "ready") setData(result.data);
      else if (result.status === "denied") {
        setData(undefined);
        setError(localize("Akses Admin diperlukan. Periksa sesi Anda.", "Admin access is required. Check your session."));
      } else setError(localize("Status pengiriman gagal dimuat.", "Could not load delivery status."));
    } catch {
      if (!controller.signal.aborted) setError(localize("Status pengiriman gagal dimuat.", "Could not load delivery status."));
    } finally {
      end(controller);
    }
  }

  useEffect(() => {
    void reload();
    return () => {
      active.current?.abort();
      active.current = undefined;
    };
  }, [transport]);

  async function submit(next: Pending) {
    if (active.current) return;
    pendingCommands.set(transport, next);
    setPending(next);
    const controller = begin();
    try {
      const result = await submitBroadcast(transport, next.command, next.requestId, controller.signal);
      if (controller.signal.aborted || result.status === "unknown") return;
      pendingCommands.delete(transport);
      setPending(undefined);
      if (result.status === "saved") {
        setData(value => ({ courses: value?.courses ?? [], receipt: result.receipt }));
        setDrafting(next.command.action === "discard" && result.receipt.status === "cancelled" && !result.receipt.issue);
        return;
      }
      if (result.status === "denied" || result.status === "refresh") setData(undefined);
      if (result.status === "denied") setError(localize("Akses Admin diperlukan. Periksa sesi Anda.", "Admin access is required. Check your session."));
      if (result.status === "refresh") setError(localize("Permintaan berubah. Periksa status terbaru.", "The request has changed. Check the latest status."));
      if (result.status === "empty") setError(localize("Tidak ada penerima untuk pilihan ini.", "No recipients match your selection."));
      if (result.status === "invalid") setError(localize("Periksa judul, isi, penerima, dan tautan internal.", "Check the title, message, recipients and internal link."));
    } catch {
      // The same request ID remains available if the response was interrupted.
    } finally {
      end(controller);
    }
  }

  const receipt = drafting ? null : data?.receipt;
  const field = (key: keyof Omit<BroadcastDraft, "target">, value: string) => setDraft(previous => ({ ...previous, [key]: value }));
  const transition = (action: "confirm" | "discard", id: string) => void submit({ command: { action, id }, requestId: id });
  const validDraft = !!draft.title.trim() && !!draft.body.trim() && (draft.target === "all" || !!draft.targetId.trim());
  const status = receipt?.status;
  const terminal = status === "succeeded" || status === "failed" || status === "unknown" || status === "cancelled";

  return <CourseDialog title={localize("Tulis notifikasi", "Write notification")} onClose={close} dismissDisabled={busy} testID="academic-live-broadcast">
    {error ? <View accessibilityLiveRegion="assertive"><Ink tone="error">{error}</Ink></View> : null}
    {!data && !pending ? <>
      <Ink>{busy ? localize("Memuat pengiriman…", "Loading delivery…") : localize("Status belum tersedia.", "Status unavailable.")}</Ink>
      {!busy ? <Action label={localize("Periksa status", "Check status")} onPress={() => void reload()} /> : null}
    </> : null}
    {pending ? <View style={layout.group} accessibilityLiveRegion="polite">
      <Ink>{busy ? localize("Memproses permintaan…", "Processing request…") : localize("Hasil permintaan belum diterima.", "The request outcome is pending.")}</Ink>
      {!busy ? <Action label={localize("Periksa dengan permintaan yang sama", "Check using the same request")} onPress={() => void submit(pending)} /> : null}
    </View> : null}
    {data && !pending && !receipt ? <>
      <Picker label={localize("Penerima", "Recipients")} options={targetOptions(localize)} selected={draft.target} onSelect={(value) => {
        const target = broadcastTargets.find(item => item === value);
        if (target) setDraft(previous => ({ ...previous, target, targetId: "" }));
      }} />
      {draft.target === "course" ? <Picker label={localize("Pilih mata kuliah", "Choose course")} options={data.courses.map(({ id, title }) => ({ id, label: title }))}
        selected={draft.targetId} onSelect={id => field("targetId", id)} /> : null}
      {draft.target === "user" ? <Field label={localize("ID pengguna", "User ID")} value={draft.targetId} maxLength={256} autoCapitalize="none"
        onChangeText={value => field("targetId", value)} /> : null}
      <Field label={localize("Judul notifikasi", "Notification title")} value={draft.title} maxLength={broadcastTitleLimit}
        onChangeText={value => field("title", value)} testID="academic-live-broadcast-title" />
      <Field label={localize("Isi notifikasi", "Notification message")} value={draft.body} maxLength={broadcastBodyLimit} multiline
        onChangeText={value => field("body", value)} testID="academic-live-broadcast-message" />
      <Field label={localize("Tautan internal", "Internal link")} value={draft.link} placeholder="/dashboard" maxLength={broadcastLinkLimit} autoCapitalize="none"
        onChangeText={value => field("link", value)} />
      <Action label={localize("Tinjau penerima", "Review recipients")} variation="default" disabled={!validDraft || busy} testID="academic-live-broadcast-prepare"
        onPress={() => void submit({ command: { action: "prepare", draft }, requestId: randomUUID() })} />
    </> : null}
    {receipt && !pending ? <>
      <Ink kind="strong">{receipt.draft.title}</Ink>
      <Ink>{receipt.draft.body}</Ink>
      <Ink>{localize(`${receipt.audience} · ${receipt.recipientCount} penerima`, `${receipt.audience} · ${receipt.recipientCount} recipients`)}</Ink>
      <Ink kind="meta" tone="muted">{localize(`Kotak masuk dan push · ${receipt.draft.link}`, `Inbox and push · ${receipt.draft.link}`)}</Ink>
      <View accessibilityLiveRegion="polite" style={layout.group}>
        <Ink>{statusLabels(localize)[receipt.status]}</Ink>
        {receipt.issue && receipt.issue !== "delivery_uncertain" ? <Ink tone="error">{issueLabels(localize)[receipt.issue]}</Ink> : null}
        {status === "succeeded" ? <Ink>{localize(`Push berhasil ${receipt.succeeded ?? 0} dari ${receipt.attempted ?? 0} percobaan · ${receipt.failedCount ?? 0} token gagal`, `Push delivered to ${receipt.succeeded ?? 0} of ${receipt.attempted ?? 0} attempts · ${receipt.failedCount ?? 0} failed tokens`)}</Ink> : null}
      </View>
      <View style={layout.row}>
        {status === "prepared" ? <>
          <Action label={localize("Kirim notifikasi", "Send notification")} variation="default" disabled={busy} onPress={() => transition("confirm", receipt.id)} testID="academic-live-broadcast-confirm" />
          <Action label={localize("Ubah pesan", "Edit message")} disabled={busy} onPress={() => {
            setDraft(receipt.draft);
            transition("discard", receipt.id);
          }} />
        </> : null}
        {status === "queued" || status === "running" ? <Action label={localize("Perbarui status", "Refresh status")} disabled={busy} onPress={() => void reload()} /> : null}
        {terminal ? <>
          <Action label={localize("Lihat riwayat", "View history")} onPress={refreshHistory} />
          <Action label={status === "failed" || status === "cancelled" ? localize("Tinjau ulang", "Review again") : localize("Tulis pesan baru", "Write new message")}
            onPress={() => {
              setDraft(status === "failed" || status === "cancelled" ? receipt.draft : initialDraft);
              setDrafting(true);
            }} />
        </> : null}
      </View>
    </> : null}
  </CourseDialog>;
}
