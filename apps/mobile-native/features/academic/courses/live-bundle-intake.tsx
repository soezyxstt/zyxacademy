import { useRef, useState } from "react";
import { explainBundleError } from "../../../../../lib/bundle/admin-errors";
import { bundleIntakeBytes, bundleIntakePath, type BundleIntakeKind } from "../../../../../packages/native-parity/academic/courses/intake";
import type { DraftDocument } from "../../../device/file-controller";
import { scopedFiles } from "../../../device/files";
import { IntakeFailure, type BundleIntakePreview } from "./intake-client";
import { useIntakeDraft, useVerifiedIntakeSession, type VerifiedIntakeSession } from "./intake-scope";
import { Action, CourseDialog, CourseStatus, DataRow, Ink } from "./ui";
import { useAcademicCopy } from "../locale";

const zipPolicy = { mimeTypes: ["application/zip"], maxBytes: bundleIntakeBytes };

type Props = { courseId: string; kind: BundleIntakeKind; onStaged(id: string): void };

export function LiveBundleIntake(props: Props) {
  const localize = useAcademicCopy();
  const verified = useVerifiedIntakeSession();
  const [open, setOpen] = useState(false);
  if (!verified) return null;
  const label = props.kind === "idea" ? "Idea Bundle" : "Product Bundle";
  return <>
    <Action label={localize(`Unggah ${label}`, `Upload ${label}`)} onPress={() => { if (verified.ready()) setOpen(true); }} testID={`admin-bundle-intake-${props.kind}`} />
    {open ? <BundleIntakeEditor key={props.kind + ":" + props.courseId} {...props} session={verified}
      close={() => setOpen(false)} label={label} /> : null}
  </>;
}

function BundleIntakeEditor({ courseId, kind, onStaged, session, close, label }: Props & {
  session: VerifiedIntakeSession; close(): void; label: string;
}) {
  const localize = useAcademicCopy();
  const openDraft = useIntakeDraft(session, courseId, bundleIntakePath(kind) + "?" + new URLSearchParams({ courseId }), zipPolicy);
  const [selection, setSelection] = useState<{ file: DraftDocument; draft: NonNullable<ReturnType<typeof openDraft>> }>();
  const [stagedId, setStagedId] = useState<string>();
  const [preview, setPreview] = useState<BundleIntakePreview>();
  const [error, setError] = useState("");
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);

  async function run(task: () => Promise<void>) {
    if (busyRef.current || !session.current() || !session.ready()) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (failure) {
      if (!session.current()) return;
      if (failure instanceof IntakeFailure) {
        if (failure.codes.includes("BUNDLE_COURSE_MISMATCH")) setError(localize("Mata kuliah pada ZIP berbeda. Pilih ZIP untuk mata kuliah ini.", "This ZIP belongs to another course. Choose a ZIP for this course."));
        else if (failure.codes.includes("BUNDLE_PREVIEW_CHANGED")) {
          setPreview(undefined);
          setError(localize("Pratinjau kedaluwarsa. Periksa ZIP lagi.", "The preview expired. Check the ZIP again."));
        } else if ([401, 403].includes(failure.status)) setError(localize("Akses ditolak.", "Access denied."));
        else setError(explainBundleError(failure.codes.join(",")));
      } else setError(localize("Koneksi terputus. Coba lagi dengan ZIP yang sama.", "Connection lost. Try again with the same ZIP."));
    } finally { busyRef.current = false; setBusy(false); }
  }

  if (stagedId) return <CourseDialog title={label} onClose={close}>
    <CourseStatus label={localize("Draf tersimpan untuk review.", "Draft saved for review.")} />
    <Action label={localize("Buka review", "Open review")} variation="default" onPress={() => {
      if (!session.ready()) return;
      close();
      onStaged(stagedId);
    }} />
  </CourseDialog>;

  return <CourseDialog title={localize(`Unggah ${label}`, `Upload ${label}`)} onClose={close} dismissDisabled={busy} testID="bundle-intake-dialog">
    <Action label={selection ? localize("Ganti ZIP", "Replace ZIP") : localize("Pilih ZIP", "Choose ZIP")} disabled={busy} onPress={() => void run(async () => {
      const draft = openDraft();
      if (!draft) return;
      const picked = await scopedFiles.pickDocument(draft.draft);
      if (picked.status === "ready") {
        if (!draft.draft.isDraftCurrent() || draft.draft.signal.aborted) { picked.document.release(); return; }
        selection?.file.release();
        setSelection({ file: picked.document, draft });
        setPreview(undefined);
      } else if (picked.status === "error") {
        setError(picked.issue === "size" ? localize("Pilih satu ZIP hingga 32 MB.", "Choose one ZIP up to 32 MB.") : localize("Berkas ZIP tidak dapat dibaca.", "Could not read the ZIP."));
      }
    })} testID="bundle-intake-pick" />
    {selection ? <Ink>{selection.file.name}</Ink> : null}
    {preview ? <>
      <DataRow title={preview.bundleId} description={preview.schemaVersion} detail={`${preview.total} ${kind === "idea" ? "ide" : "produk"}`} />
      {preview.titles.map((title, index) => <Ink key={index} kind="meta">{title}</Ink>)}
    </> : null}
    {error ? <CourseStatus label={error} error /> : null}
    {busy ? <CourseStatus label={preview ? localize("Menyimpan draf...", "Saving draft…") : localize("Memeriksa berkas...", "Checking file…")} /> : null}
    {selection && !preview ? <Action label={localize("Periksa ZIP", "Check ZIP")} variation="default" disabled={busy} onPress={() => void run(async () => {
      setPreview(await selection.draft.client.previewBundle(kind, selection.file));
    })} testID="bundle-intake-preview" /> : null}
    {selection && preview ? <Action label={localize("Simpan untuk review", "Save for review")} variation="default" disabled={busy} onPress={() => void run(async () => {
      const id = await selection.draft.client.stageBundle(kind, selection.file, preview);
      if (!session.current() || selection.draft.draft.signal.aborted) return;
      if (session.ready()) {
        close();
        onStaged(id);
      } else setStagedId(id);
    })} testID="bundle-intake-stage" /> : null}
  </CourseDialog>;
}
