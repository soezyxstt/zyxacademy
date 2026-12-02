import { usePageTitle } from "../../../routing/visible-navbar-title";
import { randomUUID } from "expo-crypto";
import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Checkbox } from "../../../components/Checkbox";
import { Skeleton } from "../../../components/Skeleton";
import { Switch } from "../../../components/Switch";
import { Action, CourseDialog, CourseTheme, Ink, Picker, layout, useCourseColors } from "../courses/ui";
import type { AssessmentCommand, AssessmentContext, AssessmentGateway, AssessmentResult, MutationEffect } from "../../../../../packages/native-parity/academic/assessment";
import { getAcademicCopy, academicDateFormat, type AcademicLocale, useAcademicCopy } from "../locale";

export function AssessmentPage({ title, subtitle, back, backLabel, children }: {
  title: string;
  subtitle?: string;
  back(): void;
  backLabel?: string;
  children: ReactNode;
}) {
  const localize = useAcademicCopy();
  const colors = useCourseColors();
  const pageTitle = usePageTitle(title);
  return (
    <ScrollView testID="academic-assessment" keyboardShouldPersistTaps="handled" style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={layout.page}>
      <View style={[layout.group, styles.header, { borderColor: colors.border }]}>
        <View style={layout.row}><Action label={backLabel ?? localize("Kembali", "Back")} onPress={back} variation="ghost" testID="academic-assessment-back" /></View>
        {(pageTitle || subtitle) && <View style={layout.compact}>
          {pageTitle && <Ink kind="title">{pageTitle}</Ink>}
          {subtitle ? <Ink kind="meta" tone="muted">{subtitle}</Ink> : null}
        </View>}
      </View>
      {children}
    </ScrollView>
  );
}

export function AssessmentNotice({ message, error = false, action }: { message: string; error?: boolean; action?: ReactNode }) {
  return (
    <View accessibilityLiveRegion={error ? "assertive" : "polite"} style={[layout.group, { alignItems: "flex-start" }]}>
      <Ink tone={error ? "error" : "muted"}>{message}</Ink>
      {action}
    </View>
  );
}

export function ReadState<T>({ result, retry, children }: { result: AssessmentResult<T> | null; retry(): void; children(value: T): ReactNode }) {
  const localize = useAcademicCopy();
  const theme = useContext(CourseTheme);
  if (result?.ok) return children(result.value);
  if (result) {
    return <AssessmentNotice error message={result.message} action={result.code === "unavailable"
      ? <Action label={localize("Coba lagi", "Try again")} onPress={retry} testID="academic-assessment-retry" />
      : undefined} />;
  }
  return <View accessible accessibilityLabel={localize("Memuat data penilaian", "Loading assessment data")} accessibilityState={{ busy: true }} style={layout.group}>
    <Skeleton theme={theme} style={{ width: "44%", height: 20 }} />
    <Skeleton theme={theme} style={{ width: "100%", height: 56 }} />
    <Skeleton theme={theme} style={{ width: "100%", height: 56 }} />
  </View>;
}

export function SectionRow({ testID, children }: { testID?: string; children: ReactNode }) {
  const colors = useCourseColors();
  return <View testID={testID} style={[styles.row, { borderColor: colors.border }]}>{children}</View>;
}

export function SelectField<T extends string>({ label, options, value, change, testID, disabled }: {
  label: string;
  options: Partial<Record<T, string>>;
  value: T;
  change(value: T): void;
  testID?: string;
  disabled?: boolean;
}) {
  const values = Object.keys(options) as T[];
  return (
    <View style={layout.compact}>
      <Ink kind="strong">{label}</Ink>
      <Picker label={label} options={values.map((id) => ({ id, label: options[id] ?? id }))}
        selected={value} onSelect={(key) => { if (values.includes(key as T)) change(key as T); }} testID={testID} disabled={disabled} />
    </View>
  );
}

export function FlagField({ label, value, change }: { label: string; value: boolean; change(value: boolean): void }) {
  const theme = useContext(CourseTheme);
  return <View style={styles.switchRow}><Ink>{label}</Ink><Switch theme={theme} checked={value} onCheckedChange={change} accessibilityLabel={label} hitSlop={10} /></View>;
}

export function ChoiceCheck({ label, checked, change, testID, disabled }: { label: string; checked: boolean; change(): void; testID?: string; disabled?: boolean }) {
  const theme = useContext(CourseTheme);
  return <View style={styles.checkRow}>
    <Checkbox theme={theme} checked={checked} onCheckedChange={change} accessibilityLabel={label} hitSlop={12} testID={testID} disabled={disabled} />
    <View style={layout.flex}><Ink>{label}</Ink></View>
  </View>;
}

export function ConfirmAction({ title, message, confirmLabel, confirmTestID, destructive, busy, cancel, confirm, children }: {
  title: string;
  message: string;
  confirmLabel: string;
  confirmTestID?: string;
  destructive?: boolean;
  busy?: boolean;
  cancel(): void;
  confirm(): void;
  children?: ReactNode;
}) {
  const localize = useAcademicCopy();
  return (
    <CourseDialog title={title} onClose={() => { if (!busy) cancel(); }}>
      <Ink>{message}</Ink>
      {children}
      <View style={layout.row}>
        <Action label={confirmLabel} onPress={confirm} disabled={busy} variation={destructive ? "destructive" : "default"} testID={confirmTestID} />
        <Action label={localize("Batal", "Cancel")} onPress={cancel} disabled={busy} variation="ghost" />
      </View>
    </CourseDialog>
  );
}

export function Pagination({ page, count, size, change }: { page: number; count: number; size: number; change(page: number): void }) {
  const localize = useAcademicCopy();
  const pageCount = Math.max(1, Math.ceil(count / size));
  if (pageCount < 2) return null;
  return <View style={layout.split}>
    <Action label={localize("Sebelumnya", "Previous")} onPress={() => change(page - 1)} disabled={page === 0} />
    <Ink kind="meta">{localize("Halaman ", "Page ")}{page + 1} {localize("dari ", "of ")}{pageCount}</Ink>
    <Action label={localize("Berikutnya", "Next")} onPress={() => change(page + 1)} disabled={page + 1 >= pageCount} />
  </View>;
}

export function useRead<T>(load: (signal: AbortSignal) => Promise<AssessmentResult<T>>) {
  const localize = useAcademicCopy();
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<AssessmentResult<T> | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    setResult(null);
    void load(controller.signal).then(
      (next) => { if (!controller.signal.aborted) setResult(next); },
      () => { if (!controller.signal.aborted) setResult({ ok: false, code: "unavailable", message: localize("Data penilaian gagal dimuat.", "Could not load assessment data.") }); },
    );
    return () => controller.abort();
  }, [load, version, localize]);
  return { result, retry: () => { setResult(null); setVersion((value) => value + 1); } };
}

export function useMutation(gateway: AssessmentGateway, context: AssessmentContext) {
  const localize = useAcademicCopy();
  const next = useRef<{ id: string; command: AssessmentCommand; finish(effect: MutationEffect, requestId: string): void } | null>(null);
  const busy = useRef(false);
  const live = useRef(true);
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<Exclude<AssessmentResult<MutationEffect>, { ok: true }> | null>(null);

  useEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);

  async function run() {
    const request = next.current;
    if (!request || busy.current) return;
    busy.current = true;
    setPending(true);
    setProblem(null);
    let outcome: AssessmentResult<MutationEffect>;
    try {
      outcome = await gateway.mutate(context, request.id, request.command);
    } catch {
      outcome = { ok: false, code: "unavailable", message: localize("Hasil penyimpanan belum diketahui. Coba lagi.", "The save has yet to be confirmed. Try again.") };
    } finally {
      busy.current = false;
    }
    if (!live.current) return;
    setPending(false);
    if (outcome.ok) {
      next.current = null;
      request.finish(outcome.value, request.id);
    } else {
      setProblem(outcome);
    }
  }

  return {
    pending,
    problem,
    reset() {
      if (busy.current) return;
      next.current = null;
      setProblem(null);
    },
    send(command: AssessmentCommand, finish: (effect: MutationEffect, requestId: string) => void) {
      if (busy.current) return;
      // A repeated press after a transport failure must reuse the same request.
      if (problem?.code === "unavailable" && next.current && JSON.stringify(next.current.command) === JSON.stringify(command)) {
        void run();
        return;
      }
      next.current = { id: randomUUID(), command, finish };
      void run();
    },
    resume(requestId: string, command: AssessmentCommand, finish: (effect: MutationEffect, requestId: string) => void) {
      if (busy.current) return;
      next.current = { id: requestId, command, finish };
      void run();
    },
    retry: run,
  };
}

export function MutationProblem({ mutation, reload }: { mutation: ReturnType<typeof useMutation>; reload?(): void }) {
  const localize = useAcademicCopy();
  if (!mutation.problem) return null;
  const action = mutation.problem.code === "unavailable"
    ? <Action label={localize("Coba lagi", "Try again")} onPress={() => void mutation.retry()} testID="academic-mutation-retry" />
    : mutation.problem.code === "conflict" && reload
      ? <Action label={localize("Muat versi terbaru", "Load latest version")} onPress={reload} testID="academic-mutation-reload" />
      : undefined;
  return <AssessmentNotice error message={mutation.problem.message} action={action} />;
}

const jakartaDateTime = academicDateFormat({ dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" });

export function dateLabel(iso: string | null, locale: AcademicLocale): string {
  if (!iso) return getAcademicCopy(locale)("Belum dikumpulkan", "Not submitted");
  return jakartaDateTime(locale).format(new Date(iso)) + " WIB";
}

const styles = StyleSheet.create({
  header: { paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  row: { borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 10, gap: 7 },
  switchRow: { minHeight: 44, flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 10 },
  checkRow: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 4 },
});
