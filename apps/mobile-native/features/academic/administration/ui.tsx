import { usePageTitle } from "../../../routing/visible-navbar-title";
import { useContext, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { NativeCompactShell, NativeStatusPanel } from "../../shared-ui";
import { Checkbox } from "../../../components/Checkbox";
import { CourseTheme, Action, CourseDialog, Field, Ink, layout } from "../courses/ui";
import { administrationCourses, type RecordIdentity } from "../../../../../packages/native-parity/academic/administration/fixtures";
import type { AdministrationPattern } from "../../../../../packages/native-parity/academic/administration/routes";
import { type AdministrationCommand, type AdministrationStore } from "../../../../../packages/native-parity/academic/administration/store";
import type { ReactNode } from "react";
import { getAcademicCopy, academicDateFormat, type AcademicLocale, useAcademicCopy, useAcademicLocale } from "../locale";

export { Action, CourseDialog, CourseStatus, DataRow, Field, Ink, layout, Metrics, Panel, Picker, SearchBox, Tabs } from "../courses/ui";

const administrationTitles = {
  "/admin/authoring-context": "Authoring context",
  "/admin/bundles/idea": "Idea Bundle",
  "/admin/bundles/product": "Product Bundle",
  "/admin/groups": "Study groups",
  "/admin/materials": "Materials",
  "/admin/materials/manual": "Write materials",
  "/admin/materials/review": "Material review",
  "/admin/materials/review/idea/[slug]": "Review Idea Bundle",
  "/admin/materials/review/product/[slug]": "Review Product Bundle",
  "/admin/notifications": "Notifications",
  "/admin/schedules": "Academic schedule",
  "/admin/tokens": "Enrolment tokens",
  "/admin/tutorial-pka": "PKA tutorials",
  "/admin/tutorial-pka/announcements": "PKA announcements",
  "/admin/tutorial-pka/registrations": "PKA registrations",
  "/admin/tutorial-pka/schedules": "PKA schedule",
  "/admin/users": "Users",
  "/admin/courses/[slug]/review/idea/[bundleId]": "Review Idea Bundle",
  "/admin/courses/[slug]/review/product/[bundleId]": "Review Product Bundle",
} satisfies Record<AdministrationPattern, string>;

export function useAdministrationTitle(route?: { title: string; pattern: AdministrationPattern } | null) {
  const locale = useAcademicLocale();
  if (!route) return locale === "en" ? "Academic administration" : "Administrasi akademik";
  return locale === "en" ? administrationTitles[route.pattern] : route.title;
}

export const courseOptions = administrationCourses.map((course) => ({ id: course.id, label: course.title }));
export const courseName = (id: string, locale: AcademicLocale) => administrationCourses.find((course) => course.id === id)?.title ?? getAcademicCopy(locale)("Semua mata kuliah", "All courses");
export const courseNames = (ids: string[], locale: AcademicLocale) => ids.length ? ids.map((id) => courseName(id, locale)).join(", ") : getAcademicCopy(locale)("Belum ada mata kuliah", "No courses yet");
export const numberValue = (value: string) => value.trim() ? Number(value) : NaN;
export const normalSearch = (value: string) => value.toLocaleLowerCase("id-ID").trim();
export const matchWords = (query: string, words: (string | undefined)[]) => !query || words.some((word) => word && normalSearch(word).includes(query));
export const idAndRevision = (record?: RecordIdentity) => record ? { id: record.id, revision: record.revision } : {};
const changeSelection = <T extends string>(options: readonly T[], value: T) => options.includes(value) ? options.filter((entry) => entry !== value) : [...options, value];
const jakartaDate = academicDateFormat({ timeZone: "Asia/Jakarta", day: "numeric", month: "short", year: "numeric" });
const jakartaDateTime = academicDateFormat({ timeZone: "Asia/Jakarta", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
export const dateLabel = (value: string, locale: AcademicLocale) => value ? jakartaDate(locale).format(new Date(value)) : getAcademicCopy(locale)("Tanggal belum tersedia", "Date unavailable");
export const dateTimeLabel = (value: string, locale: AcademicLocale) => value ? `${jakartaDateTime(locale).format(new Date(value))} WIB` : getAcademicCopy(locale)("Waktu belum tersedia", "Time unavailable");

export function splitDateTime(value: string) {
  if (!value) return { date: "", time: "" };
  const jakarta = new Date(Date.parse(value) + 7 * 60 * 60 * 1000).toISOString();
  return { date: jakarta.slice(0, 10), time: jakarta.slice(11, 16) };
}

export function combineDateTime(date: string, time: string) {
  if (!date && !time) return "";
  return `${date.trim()}T${time.trim()}:00+07:00`;
}

export function TimeFields({ label, date, time, setDate, setTime }: {
  label: string; date: string; time: string; setDate(value: string): void; setTime(value: string): void;
}) {
  const localize = useAcademicCopy();
  return (
    <View style={[layout.row, { alignItems: "flex-start" }]}>
      <View style={{ flex: 1, minWidth: 120 }}><Field label={localize(`Tanggal ${label}`, `Date ${label}`)} placeholder="2026-11-26" value={date} onChangeText={setDate} autoCorrect={false} maxLength={10} /></View>
      <View style={{ flex: 1, minWidth: 120 }}><Field label={localize(`Jam ${label} (WIB)`, `Time ${label} (WIB)`)} placeholder="13:30" value={time} onChangeText={setTime} autoCorrect={false} maxLength={5} /></View>
    </View>
  );
}

export function AdministrationPage({ title, back, backLabel, children }: {
  title: string; back(): void; backLabel?: string; children: ReactNode;
}) {
  const localize = useAcademicCopy();
  const pageTitle = usePageTitle(title);
  const theme = useContext(CourseTheme);
  return <NativeCompactShell navigationTitle={pageTitle} back={{ label: backLabel ?? localize("Kembali", "Back"), onPress: back }} theme={theme} edges={[]}>
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 16, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  </NativeCompactShell>;
}

export function MultiChoice<T extends string>({ label, options, chosen, change, disabled }: {
  label: string; options: readonly { id: T; label: string }[]; chosen: readonly T[]; change(next: T[]): void; disabled?: boolean;
}) {
  const theme = useContext(CourseTheme);
  return <View style={layout.compact}>
    <Ink kind="strong">{label}</Ink>
    {options.map((option) => <Pressable key={option.id} style={[layout.row, { minHeight: 44 }]} accessibilityLabel={option.label} testID={`academic-admin-choice-${option.id}`}
      accessibilityRole="checkbox" accessibilityState={{ checked: chosen.includes(option.id), disabled }}
      disabled={disabled} onPress={() => change(changeSelection(chosen, option.id))}>
      <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <Checkbox checked={chosen.includes(option.id)} theme={theme} disabled={disabled} />
      </View>
      <Ink kind="strong">{option.label}</Ink>
    </Pressable>)}
  </View>;
}

export function RecordsEmpty({ filtered = false, label }: { filtered?: boolean; label: string }) {
  const localize = useAcademicCopy();
  const theme = useContext(CourseTheme);
  return <NativeStatusPanel title={filtered ? localize("Tidak ada hasil yang cocok.", "No matching results.") : label} theme={theme} />;
}

export function PagedRows<T extends { id: string }>({ rows, empty, filtered, render }: {
  rows: readonly T[]; empty: string; filtered?: boolean; render(row: T): ReactNode;
}) {
  const localize = useAcademicCopy();
  const [page, setPage] = useState(0);
  if (!rows.length) return <RecordsEmpty filtered={filtered} label={empty} />;
  const lastPage = Math.ceil(rows.length / 10) - 1;
  const current = Math.min(lastPage, page);
  return <View>
    {rows.slice(current * 10, current * 10 + 10).map(render)}
    {lastPage > 0 ? <View style={layout.row}>
      <Action label={localize("Sebelumnya", "Previous")} onPress={() => setPage(current - 1)} disabled={current === 0} />
      <Ink kind="meta">{localize(`Halaman ${current + 1} dari ${lastPage + 1}`, `Page ${current + 1} of ${lastPage + 1}`)}</Ink>
      <Action label={localize("Berikutnya", "Next")} onPress={() => setPage(current + 1)} disabled={current === lastPage} />
    </View> : null}
  </View>;
}

export function Subheading({ title, action, children }: { title: string; action?: ReactNode; children?: ReactNode }) {
  return <View style={layout.group}>
    <View style={layout.split}><Ink kind="heading">{title}</Ink>{action}</View>
    {children}
  </View>;
}

export function SaveButtons({ onSave, onCancel, saveLabel, busy }: {
  onSave(): void; onCancel(): void; saveLabel?: string; busy?: boolean;
}) {
  const localize = useAcademicCopy();
  return <View style={layout.row}>
    <Action label={saveLabel ?? localize("Simpan", "Save")} onPress={onSave} variation="default" testID="academic-admin-save" disabled={busy} />
    <Action label={localize("Batal", "Cancel")} onPress={onCancel} disabled={busy} />
  </View>;
}

type MutationDetails = {
  title?: string; description?: string; confirmLabel?: string; destructive?: boolean;
  success: string; after?(): void; review?: () => ReactNode;
};
type Pending = { command: AdministrationCommand; details: MutationDetails; requestId: string };
type Issue = { kind: "error" | "conflict" | "uncertain"; pending: Pending; message: string; revision?: number; reviewed?: boolean };

export function useAdministrationMutation(store: AdministrationStore) {
  const localize = useAcademicCopy();
  const [confirmation, setConfirmation] = useState<Pending>();
  const [issue, setIssue] = useState<Issue>();
  const [success, setSuccess] = useState("");
  const unresolvedDelivery = store.getSnapshot().pendingDelivery;
  function complete(pending: Pending) {
    setIssue(undefined);
    setConfirmation(undefined);
    setSuccess(pending.details.success);
    pending.details.after?.();
  }
  function apply(pending: Pending) {
    setConfirmation(undefined);
    const result = store.commit(pending.requestId, pending.command);
    if (result.status === "saved") return complete(pending);
    if (result.status === "conflict") setIssue({ kind: "conflict", pending, message: result.message, revision: result.revision });
    else if (result.status === "uncertain") setIssue({ kind: "uncertain", pending, message: result.message });
    else setIssue({ kind: "error", pending, message: result.message });
  }
  return {
    run(command: AdministrationCommand, details: MutationDetails) {
      if (issue?.kind === "uncertain") return;
      setIssue(undefined);
      setSuccess("");
      const pending = { command, details, requestId: store.requestId() };
      if (details.title) setConfirmation(pending);
      else apply(pending);
    },
    blocked: Boolean(unresolvedDelivery),
    feedback: <>
      {success ? <View accessibilityLiveRegion="polite" testID="academic-admin-saved"><Ink>{success}</Ink></View> : null}
      {issue?.kind === "error" ? <View accessibilityLiveRegion="assertive" testID="academic-admin-validation"><Ink tone="error">{issue.message}</Ink></View> : null}
      {confirmation ? <CourseDialog title={confirmation.details.title!} onClose={() => setConfirmation(undefined)}>
        {confirmation.details.description ? <Ink>{confirmation.details.description}</Ink> : null}
        <View style={layout.row}>
          <Action label={confirmation.details.confirmLabel ?? localize("Lanjutkan", "Continue")} variation={confirmation.details.destructive ? "destructive" : "default"}
            onPress={() => apply(confirmation)} testID="academic-admin-confirm" />
          <Action label={localize("Batal", "Cancel")} onPress={() => setConfirmation(undefined)} />
        </View>
      </CourseDialog> : null}
      {issue?.kind === "conflict" ? <CourseDialog title={localize("Konflik revisi", "Revision conflict")} onClose={() => setIssue(undefined)}>
        <Ink tone="error">{issue.message}</Ink>
        {issue.reviewed ? <>
          <Ink kind="strong">{localize(`Revisi saat ini ${issue.revision}`, `Current revision ${issue.revision}`)}</Ink>
          {issue.pending.details.review?.()}
          <View style={layout.row}>
            <Action label={localize("Coba simpan lagi", "Try saving again")} variation="default" testID="academic-admin-conflict-retry" onPress={() => {
              const command = { ...issue.pending.command, revision: issue.revision } as AdministrationCommand;
              apply({ ...issue.pending, command });
            }} />
            <Action label={localize("Batal", "Cancel")} onPress={() => setIssue(undefined)} />
          </View>
        </> : <Action label={localize("Lihat revisi terbaru", "View latest revision")} onPress={() => setIssue({ ...issue, reviewed: true })} testID="academic-admin-conflict-refresh" />}
      </CourseDialog> : null}
      {issue?.kind === "uncertain" ? <View style={layout.group} accessibilityLiveRegion="assertive">
        <Ink tone="error">{issue.message}</Ink>
        <Action label={localize("Periksa hasil pengiriman", "Check delivery status")} testID="academic-admin-delivery-status" onPress={() => {
          if (store.confirmDelivery(issue.pending.requestId)) complete(issue.pending);
          else apply(issue.pending);
        }} />
      </View> : null}
      {unresolvedDelivery && issue?.kind !== "uncertain" ? <View style={layout.group} accessibilityLiveRegion="assertive">
        <Ink tone="error">{localize("Ada pengiriman yang belum dikonfirmasi.", "A submission has yet to be confirmed.")}</Ink>
        <Action label={localize("Periksa hasil pengiriman", "Check delivery status")} onPress={() => {
          if (store.confirmDelivery(unresolvedDelivery)) setSuccess(localize("Pengiriman tercatat di riwayat.", "The submission is in the history."));
        }} />
      </View> : null}
    </>,
  };
}
