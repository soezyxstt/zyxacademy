import { useState } from "react";
import { View } from "react-native";
import { draftConflictKey, mergeManagementDraft, type DraftResolution } from "../../../../../packages/native-parity/operations/management-revisions";
import { Action, Choices, Copy, Heading, Section, styles, useManagement } from "./ui";

function formatRevisionValue(path: string[], value: unknown, locale: "id" | "en"): string {
  if (value === undefined || value === null || value === "") return locale === "en" ? "Empty" : "Kosong";
  if (typeof value === "boolean") return value ? (locale === "en" ? "Yes" : "Ya") : (locale === "en" ? "No" : "Tidak");
  if (path.at(-1) === "status") return value === "published" ? (locale === "en" ? "Published" : "Terbit")
    : value === "draft" ? (locale === "en" ? "Draft" : "Draf") : (locale === "en" ? "Scheduled" : "Terjadwal");
  return typeof value === "string" ? value : JSON.stringify(value, null, 2) ?? (locale === "en" ? "Empty" : "Kosong");
}

function RevisionValue({ label, value }: { label: string; value: string }) {
  const { locale } = useManagement();
  const [expanded, setExpanded] = useState(false);
  const long = value.length > 1200;
  return <View style={styles.field}>
    <Copy strong>{label}</Copy>
    <Copy>{long && !expanded ? `${value.slice(0, 1200)}…` : value}</Copy>
    {long && <View style={styles.row}><Action onPress={() => setExpanded(!expanded)}>{expanded ? (locale === "en" ? "Show less" : "Ringkas nilai") : (locale === "en" ? "Show full value" : "Lihat nilai lengkap")}</Action></View>}
  </View>;
}

export function RevisionReview<T extends object>({ baseline, local, saved, onResolve, onClose }: {
  baseline: T; local: T; saved: T; onResolve: (value: T) => void; onClose: () => void;
}) {
  const { locale } = useManagement();
  const labels: Record<string, string> = {
    title: locale === "en" ? "Title" : "Judul", content: locale === "en" ? "Content" : "Konten", summary: locale === "en" ? "Summary" : "Ringkasan", status: locale === "en" ? "Publication status" : "Status publikasi", category: locale === "en" ? "Category" : "Kategori",
    thumbnailUrl: "Thumbnail", tags: "Tag", description: locale === "en" ? "Description" : "Deskripsi", slug: locale === "en" ? "Link slug" : "Slug tautan", questions: locale === "en" ? "Question structure" : "Susunan pertanyaan",
    settings: locale === "en" ? "Settings" : "Pengaturan", acceptingResponses: locale === "en" ? "Accept responses" : "Terima respons", displayMode: locale === "en" ? "Form display" : "Tampilan formulir", collectEmail: locale === "en" ? "Collect email" : "Kumpulkan email",
    openAt: locale === "en" ? "Opening time" : "Jadwal buka", closeAt: locale === "en" ? "Closing time" : "Jadwal tutup", closedMessage: locale === "en" ? "Closed message" : "Pesan saat ditutup", customSuccessMessage: locale === "en" ? "Confirmation message" : "Pesan konfirmasi",
    allowResponseEditing: locale === "en" ? "Allow response editing" : "Izinkan edit respons", limitToOneResponse: locale === "en" ? "Limit to one response" : "Batasi ke satu respons", sendResponseCopy: locale === "en" ? "Response copy" : "Salinan respons",
    maxFileSizeLimit: locale === "en" ? "File size limit" : "Batas ukuran berkas", requireLogin: locale === "en" ? "Sign-in required" : "Wajib masuk", shuffleQuestions: locale === "en" ? "Shuffle questions" : "Acak pertanyaan", showProgressBar: locale === "en" ? "Progress indicator" : "Indikator progres",
  };
  const [resolutions, setResolutions] = useState<Record<string, DraftResolution>>({});
  const { fields, conflicts, ready } = mergeManagementDraft(baseline, local, saved, resolutions);
  return <Section title={locale === "en" ? "Review latest revision" : "Tinjau revisi terbaru"}>
    <Copy>{conflicts.length ? (locale === "en" ? "Choose which version to keep for each field edited in both revisions." : "Pilih versi untuk setiap bidang yang diubah di kedua revisi.") : (locale === "en" ? "Local changes can be merged with the saved revision." : "Perubahan lokal dapat digabungkan dengan revisi tersimpan.")}</Copy>
    {conflicts.map(conflict => {
      const key = draftConflictKey(conflict.path);
      return <Section key={key}>
        <Heading>{conflict.path.map(part => labels[part] ?? part).join(" · ")}</Heading>
        <RevisionValue label={locale === "en" ? "Local changes" : "Perubahan lokal"} value={formatRevisionValue(conflict.path, conflict.local, locale)} />
        <RevisionValue label={locale === "en" ? "Saved revision" : "Revisi tersimpan"} value={formatRevisionValue(conflict.path, conflict.saved, locale)} />
        <Choices current={resolutions[key] ?? ""} values={[["local", locale === "en" ? "Use local" : "Pakai lokal"], ["saved", locale === "en" ? "Use saved" : "Pakai tersimpan"]]} onChange={value => {
          if (value) setResolutions(previous => ({ ...previous, [key]: value }));
        }} />
      </Section>;
    })}
    <View style={styles.row}>
      <Action onPress={onClose}>{locale === "en" ? "Close review" : "Tutup tinjauan"}</Action>
      <Action variant="default" disabled={!ready} onPress={() => onResolve(fields)}>{locale === "en" ? "Apply to draft" : "Terapkan ke draf"}</Action>
    </View>
  </Section>;
}
