import { useState } from "react";
import type { AdminDemoSelection, CourseWriteTarget } from "../../../../../packages/native-parity/academic/courses/edit-contract";
import { useCourseWrite } from "./live-write";
import { Action, CourseDialog, CourseStatus, Ink } from "./ui";
import { useAcademicCopy } from "../locale";

type Props = {
  course: { id: string; title: string }; active: boolean; revision: string;
  selection: { current: { id: string; title: string } | null; eligible: boolean };
  target: CourseWriteTarget<AdminDemoSelection>; refresh(): void;
};

export function LiveDemoSelection(props: Props) {
  const localize = useAcademicCopy();
  const [open, setOpen] = useState(false);
  const pending = props.target.pending();
  const enabled = pending?.draft.enabled ?? !props.active;
  const label = enabled ? localize("Jadikan demo publik", "Use as public demo") : localize("Lepas dari demo publik", "Remove from public demo");
  return <>
    <Action label={pending ? localize("Periksa perubahan demo", "Check demo changes") : label} disabled={!pending && enabled && !props.selection.eligible}
      onPress={() => setOpen(true)} testID="course-demo-selection" />
    {open && <ChooseDemo {...props} enabled={enabled} label={label} close={() => setOpen(false)} />}
  </>;
}

function ChooseDemo({ course, revision, selection, target, refresh, enabled, label, close }: Props & {
  enabled: boolean; label: string; close(): void;
}) {
  const localize = useAcademicCopy();
  const reload = () => { close(); refresh(); };
  const mutation = useCourseWrite(target, reload);
  const messages = {
    denied: localize("Akses ditolak.", "Access denied."), invalid: localize("Periksa kembali kesiapan demo mata kuliah ini.", "Check whether this course is ready for the demo."),
    missing: localize("Mata kuliah tidak ditemukan.", "No courses found."), conflict: localize("Pilihan demo sudah berubah.", "The demo selection has changed."),
    retry: localize("Hasil perubahan belum diketahui. Periksa kembali.", "Changes have yet to be confirmed. Check again."),
  };
  return <CourseDialog title={label} onClose={close} dismissDisabled={mutation.busy}>
    <Ink kind="strong">{course.title}</Ink>
    {enabled && selection.current && selection.current.id !== course.id ? <Ink>{localize("Menggantikan ", "Replaces ")}{selection.current.title} {localize("sebagai demo publik.", "as the public demo.")}</Ink> : null}
    {mutation.status && mutation.status in messages ? <CourseStatus error label={messages[mutation.status as keyof typeof messages]}
      retry={mutation.status === "retry" ? mutation.retry : undefined} /> : null}
    {mutation.stale || mutation.status === "invalid" ? <Action label={localize("Muat versi terbaru", "Load latest version")} onPress={reload} /> : null}
    <Action label={label} variation="default" disabled={!mutation.editable}
      onPress={() => mutation.submit({ enabled, expectedRevision: revision, previousCourseId: selection.current?.id ?? null })} />
    <Action label={localize("Batal", "Cancel")} variation="ghost" disabled={mutation.busy} onPress={close} />
  </CourseDialog>;
}
