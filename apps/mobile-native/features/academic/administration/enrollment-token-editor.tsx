import { randomUUID } from "expo-crypto";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import {
  validateEnrollmentTokenIssue, type EnrollmentTokenDetails, type EnrollmentTokenEditor, type EnrollmentTokenWrite,
} from "../../../../../packages/academic/enrollment-token-admin";
import type { AcademicTransport } from "../client";
import { AdministrationReadError } from "./live-client";
import { enrollmentTokenUnavailable, readEnrollmentTokenEditor, saveEnrollmentToken, type EnrollmentTokenUnavailable } from "./enrollment-token-client";
import {
  Action, CourseDialog, CourseStatus, Field, Ink, MultiChoice, Picker, SaveButtons, SearchBox, dateTimeLabel,
  layout, normalSearch, numberValue,
} from "./ui";
import { useAcademicLocale, useAcademicCopy, type AcademicCopy } from "../locale";

type Pending = { command: EnrollmentTokenWrite; requestId: string };
const pendingTokens = new WeakMap<AcademicTransport, Map<string, Pending>>();
const presets = (localize: AcademicCopy) => [
  { id: "reguler", label: localize("Reguler", "Regular"), quota: 15 },
  { id: "intensif", label: localize("Intensif", "Intensive"), quota: 30 },
  { id: "super", label: localize("Super intensif", "Super intensive"), quota: 45 },
  { id: "custom", label: localize("Kustom", "Custom"), quota: undefined },
] as const;

type TokenEditorCallbacks = {
  cancel(): void;
  saved(): void;
  unavailable(status: EnrollmentTokenUnavailable): void;
};

export function LiveEnrollmentTokenEditor({ id, reference, transport, cancel, saved, unavailable }: TokenEditorCallbacks & {
  id?: string; reference?: string; transport: AcademicTransport;
}) {
  const localize = useAcademicCopy();
  const [state, setState] = useState<{ data?: EnrollmentTokenEditor; error?: string; retry?: boolean }>({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    readEnrollmentTokenEditor(transport, id, controller.signal).then((data) => {
      if (!controller.signal.aborted) setState({ data });
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      const status = error instanceof AdministrationReadError ? enrollmentTokenUnavailable(error.status) : undefined;
      if (status) return unavailable(status);
      setState({ error: localize("Data token gagal dimuat.", "Could not load token data."), retry: true });
    });
    return () => controller.abort();
  }, [id, transport, attempt, unavailable]);

  if (state.data) return <TokenForm data={state.data} reference={reference} transport={transport} cancel={cancel} saved={saved} unavailable={unavailable} />;
  return <CourseDialog title={id ? localize("Cabut token", "Revoke token") : localize("Buat token", "Create token")} onClose={cancel}>
    {state.error ? <CourseStatus label={state.error} error retry={state.retry ? () => {
      setState({});
      setAttempt(attempt + 1);
    } : undefined} /> : <CourseStatus label={localize("Memuat data token…", "Loading token data…")} />}
  </CourseDialog>;
}

function TokenForm({ data, reference, transport, cancel, saved, unavailable }: TokenEditorCallbacks & {
  data: EnrollmentTokenEditor; reference?: string; transport: AcademicTransport;
}) {
  const academicLocale = useAcademicLocale();
  const localize = useAcademicCopy();
  const editing = data.type === "token";
  const key = editing ? data.token.id : "issue";
  const recovered = pendingTokens.get(transport)?.get(key);
  const previous = recovered?.command.type === "issue" ? recovered.command.fields : undefined;
  const [current, setCurrent] = useState(editing ? data.token : undefined);
  const [capacity, setCapacity] = useState(previous ? String(previous.capacity) : "");
  const [total, setTotal] = useState(String(previous?.totalQuotaSessions ?? 15));
  const [weekly, setWeekly] = useState(String(previous?.weeklyQuotaSessions ?? 15));
  const [courseIds, setCourseIds] = useState<string[]>(previous?.courseIds ?? []);
  const [query, setQuery] = useState("");
  const [preset, setPreset] = useState(previous ? "custom" : "reguler");
  const [conflict, setConflict] = useState<EnrollmentTokenDetails>();
  const [uncertain, setUncertain] = useState<Pending | undefined>(recovered);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => active.current?.abort(), [transport]);

  const courses = data.type === "issue" ? data.courses : [];
  const chosen = new Set(courseIds);
  const courseChoices = [
    ...courses.filter((course) => chosen.has(course.id)),
    ...courses.filter((course) => !chosen.has(course.id) && normalSearch(course.title).includes(normalSearch(query))).slice(0, 60),
  ].map((course) => ({ id: course.id, label: course.title }));

  function submit(pending: Pending) {
    if (active.current) return;
    let requests = pendingTokens.get(transport);
    if (!requests) {
      requests = new Map();
      pendingTokens.set(transport, requests);
    }
    const scope = requests;
    scope.set(key, pending);
    const controller = new AbortController();
    active.current = controller;
    setError("");
    setBusy(true);
    saveEnrollmentToken(transport, pending.command, pending.requestId, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (result.status === "uncertain") { setUncertain(pending); return; }
      // A denial on retry does not settle whether the earlier request committed.
      if ((result.status !== "denied" || !uncertain) && scope.get(key) === pending) scope.delete(key);
      setUncertain(undefined);
      if (result.status === "saved") saved();
      else if (result.status === "conflict") setConflict(result.token);
      else if (result.status === "error") setError(result.message);
      else unavailable(result.status);
    }).catch(() => {
      if (!controller.signal.aborted) setUncertain(pending);
    }).finally(() => {
      if (active.current === controller) active.current = undefined;
      if (!controller.signal.aborted) setBusy(false);
    });
  }

  function issue() {
    const fields = { courseIds, capacity: numberValue(capacity), totalQuotaSessions: numberValue(total), weeklyQuotaSessions: numberValue(weekly) };
    const validation = validateEnrollmentTokenIssue(fields);
    if (validation) { setError(validation); return; }
    submit({ command: { type: "issue", fields }, requestId: randomUUID() });
  }

  function revoke() {
    if (current?.status !== "active") return;
    submit({ command: { type: "revoke", id: current.id, fields: { expectedRevision: current.revision } }, requestId: randomUUID() });
  }

  const disabled = busy || Boolean(uncertain);
  return <CourseDialog title={current?.status === "active" ? localize("Cabut token pendaftaran?", "Revoke enrolment token?") : editing ? localize("Status token pendaftaran", "Enrolment token status") : localize("Buat token pendaftaran", "Create enrolment token")} onClose={cancel} dismissDisabled={busy}>
    {current ? <>
      {reference ? <Ink kind="strong">{reference}</Ink> : null}
      <Ink>{(conflict ?? current).courses.map((course) => course.title).join(", ") || localize("Belum ada mata kuliah", "No courses yet")}</Ink>
      <Ink>{localize(`${(conflict ?? current).used}/${(conflict ?? current).capacity} terpakai`, `${(conflict ?? current).used}/${(conflict ?? current).capacity} used`)}</Ink>
      <Ink>{localize(`Kedaluwarsa ${dateTimeLabel((conflict ?? current).expiresAt, academicLocale)}`, `Expires ${dateTimeLabel((conflict ?? current).expiresAt, academicLocale)}`)}</Ink>
      <Ink>{(conflict ?? current).status === "active" ? localize("Pendaftaran baru berakhir saat token dicabut.", "Revoking the token stops new enrolments.") : localize("Token sudah kedaluwarsa.", "The token has expired.")}</Ink>
    </> : <>
      <Field label={localize("Kapasitas kelompok", "Group capacity")} value={capacity} onChangeText={setCapacity} keyboardType="number-pad" editable={!disabled} testID="academic-live-token-capacity" />
      <Picker label={localize("Paket", "Package")} options={presets(localize)} selected={preset} onSelect={(id) => {
        if (disabled) return;
        const choice = presets(localize).find((entry) => entry.id === id);
        if (!choice) return;
        setPreset(choice.id);
        if (choice.quota !== undefined) { setTotal(String(choice.quota)); setWeekly(String(choice.quota)); }
      }} />
      {preset === "custom" ? <>
        <Field label={localize("Total kuota sesi", "Total session quota")} value={total} onChangeText={setTotal} keyboardType="number-pad" editable={!disabled} />
        <Field label={localize("Batas sesi per minggu", "Weekly session limit")} value={weekly} onChangeText={setWeekly} keyboardType="number-pad" editable={!disabled} />
      </> : <Ink kind="meta" tone="muted">{localize(`${total} sesi · ${weekly} per minggu`, `${total} sessions · ${weekly} per week`)}</Ink>}
      {courses.length > 8 ? <SearchBox label={localize("Cari mata kuliah", "Explore courses")} value={query} onChange={setQuery} /> : null}
      <MultiChoice label={localize("Mata kuliah", "Course")} options={courseChoices} chosen={courseIds} change={setCourseIds} disabled={disabled} />
      {!courseChoices.length ? <Ink kind="meta" tone="muted">{localize("Mata kuliah aktif tidak ditemukan.", "No active courses found.")}</Ink> : null}
    </>}
    {error ? <View accessibilityLiveRegion="assertive"><Ink tone="error">{error}</Ink></View> : null}
    {conflict ? <View style={layout.group} accessibilityLiveRegion="assertive">
      <Ink tone="error">{localize("Data token berubah. Tinjau data terbaru.", "Token data changed. Review the latest data.")}</Ink>
      <View style={layout.row}>
        <Action label={localize("Gunakan revisi terbaru", "Use latest revision")} onPress={() => { setCurrent(conflict); setConflict(undefined); }} />
        <Action label={localize("Batal", "Cancel")} onPress={cancel} />
      </View>
    </View> : null}
    {uncertain ? <View style={layout.group} accessibilityLiveRegion="assertive">
      <Ink>{localize("Hasil permintaan belum diketahui.", "The request outcome has yet to be confirmed.")}</Ink>
      <View style={layout.row}>
        <Action label={localize("Periksa dengan percobaan ulang", "Retry to check status")} onPress={() => submit(uncertain)} disabled={busy} />
        <Action label={localize("Tutup", "Close")} onPress={cancel} disabled={busy} />
      </View>
    </View> : null}
    {!editing && !uncertain ? <SaveButtons saveLabel={localize("Buat token", "Create token")} onSave={issue} onCancel={cancel} busy={busy} /> : null}
    {editing && !uncertain && !conflict && current?.status === "active" ? <View style={layout.row}>
      <Action label={localize("Cabut token", "Revoke token")} variation="destructive" onPress={revoke} disabled={busy} testID="academic-live-token-revoke-confirm" />
      <Action label={localize("Batal", "Cancel")} onPress={cancel} disabled={busy} />
    </View> : null}
  </CourseDialog>;
}
