import { useState } from "react";
import { View } from "react-native";
import type { AdminEntityDeleteDraft, CourseWriteTarget } from "../../../../../packages/native-parity/academic/courses/edit-contract";
import { useCourseWrite } from "./live-write";
import { Action, CourseDialog, CourseStatus, Ink, layout } from "./ui";
import { type AcademicCopy, useAcademicCopy } from "../locale";

type Props = {
  label: string;
  name: string;
  dependencyError?: string;
  detail?: string;
  revision: string;
  refresh(): void;
  target: CourseWriteTarget<AdminEntityDeleteDraft>;
};

export function LiveCourseDelete(props: Props) {
  const localize = useAcademicCopy();
  const [open, setOpen] = useState(false);
  return <>
    <Action label={props.target.pending() ? localize("Periksa penghapusan", "Check deletion") : props.label} onPress={() => setOpen(true)} />
    {open ? <CourseDeleteDialog {...props} close={() => setOpen(false)} /> : null}
  </>;
}

const errors = (localize: AcademicCopy) => ({
  invalid: localize("Permintaan penghapusan tidak valid.", "Invalid deletion request."),
  denied: localize("Akses ditolak.", "Access denied."),
  missing: localize("Item sudah tidak tersedia.", "The item is no longer available."),
  conflict: localize("Isi sudah berubah. Muat ulang sebelum menghapus.", "The content has changed. Reload it before deleting."),
  dependencies: localize("Ada isi terkait yang perlu diperiksa dahulu.", "Check the related content first."),
  retry: localize("Status penghapusan belum diketahui. Periksa hasil sebelum melanjutkan.", "Deletion has yet to be confirmed. Check the result before continuing."),
});

export function CourseDeleteDialog({ label, name, detail, dependencyError, revision, refresh, target, close }: Props & { close(): void }) {
  const localize = useAcademicCopy();
  const reload = () => { close(); refresh(); };
  const mutation = useCourseWrite(target, reload);
  const { status } = mutation;
  const error = status === "dependencies" && dependencyError ? dependencyError : status && status in errors(localize) ? errors(localize)[status as keyof ReturnType<typeof errors>] : null;
  return <CourseDialog title={label} onClose={close} dismissDisabled={mutation.busy}>
    <Ink kind="heading">{name}</Ink>
    {detail ? <Ink>{detail}</Ink> : null}
    {error ? <CourseStatus error label={mutation.confirmed ? localize("Penghapusan sudah tersimpan.", "Deletion saved.") : error}
      retry={status === "retry" ? mutation.retry : undefined} /> : null}
    {mutation.stale || status === "dependencies" ? <Action label={localize("Muat versi terbaru", "Load latest version")} onPress={reload} /> : null}
    {mutation.busy ? <CourseStatus label={localize("Menghapus…", "Deleting…")} /> : null}
    <View style={layout.row}>
      <Action label={label} variation="destructive" disabled={!mutation.editable}
        onPress={() => mutation.submit({ expectedRevision: revision, confirmed: true })} />
      <Action label={localize("Batal", "Cancel")} variation="ghost" disabled={mutation.busy} onPress={close} />
    </View>
  </CourseDialog>;
}
