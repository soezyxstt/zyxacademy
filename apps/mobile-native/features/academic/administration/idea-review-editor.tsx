import { randomUUID } from "expo-crypto";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { ideaReviewNoteLimit, ideaReviewStatuses, isIdeaReviewTarget, type IdeaReviewDraft, type IdeaReviewStatus, type IdeaReviewTarget } from "../../../../../packages/academic/idea-item-review";
import { ADMINISTRATION_API_PREFIX } from "../../../../../packages/native-parity/academic/administration/live";
import { CourseMarkdown } from "../../student/CourseMarkdown";
import type { AcademicTransport } from "../client";
import { Action, CourseDialog, CourseStatus, Field, Ink, Picker, SaveButtons, layout } from "./ui";
import { useAcademicCopy } from "../locale";

type Pending = { draft: IdeaReviewDraft; requestId: string };
const statusOptions = Object.entries(ideaReviewStatuses).map(([id, label]) => ({ id, label }));
const pendingReviews = new WeakMap<AcademicTransport, Map<string, Pending>>();

type Props = {
  slug: string; importId: string; ideaId: string; expectedRevision?: string; transport: AcademicTransport;
  close(): void; unavailable(status: "denied" | "missing"): void; saved(): void;
};

export function IdeaReviewEditor({ slug, importId, ideaId, expectedRevision, transport, close, unavailable, saved }: Props) {
  const localize = useAcademicCopy();
  const path = ADMINISTRATION_API_PREFIX + ["bundle", "idea", slug, importId, "item", ideaId].map(encodeURIComponent).join("/");
  const [load, setLoad] = useState(0);
  const [sourceIndex, setSourceIndex] = useState(0);
  const [target, setTarget] = useState<IdeaReviewTarget>();
  const [draft, setDraft] = useState<IdeaReviewDraft>();
  const [issue, setIssue] = useState<"failed" | "conflict" | "invalid">();
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState<Pending>();
  const activeWrite = useRef<AbortController | null>(null);
  const callbacks = useRef({ unavailable, saved });
  callbacks.current = { unavailable, saved };

  useEffect(() => {
    const controller = new AbortController();
    setTarget(undefined);
    setDraft(undefined);
    setIssue(undefined);
    setUncertain(undefined);
    void transport.get(path, controller.signal).then(async (response) => {
      if (controller.signal.aborted) return;
      if ([401, 403, 404].includes(response.status)) {
        pendingReviews.get(transport)?.delete(path);
        callbacks.current.unavailable(response.status === 404 ? "missing" : "denied");
        return;
      }
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok || !isIdeaReviewTarget(data) || data.importId !== importId || data.ideaId !== ideaId) {
        setIssue(response.status === 409 ? "conflict" : "failed");
        return;
      }
      if (expectedRevision && data.review.expectedRevision !== expectedRevision) {
        setIssue("conflict");
        return;
      }
      const pending = pendingReviews.get(transport)?.get(path);
      if (pending && pending.draft.expectedRevision !== data.review.expectedRevision) {
        pendingReviews.get(transport)?.delete(path);
      }
      const recovered = pendingReviews.get(transport)?.get(path);
      setSourceIndex(0);
      setTarget(data);
      setDraft(recovered?.draft ?? data.review);
      setUncertain(recovered);
    }).catch(() => { if (!controller.signal.aborted) setIssue("failed"); });
    return () => {
      controller.abort();
      activeWrite.current?.abort();
      activeWrite.current = null;
    };
  }, [ideaId, importId, expectedRevision, path, transport, load]);

  async function save(pending: Pending) {
    if (!transport.command || activeWrite.current || !target ||
      (!target.editable && pendingReviews.get(transport)?.get(path) !== pending)) return;
    const controller = new AbortController();
    activeWrite.current = controller;
    const requests = pendingReviews.get(transport) ?? new Map<string, Pending>();
    pendingReviews.set(transport, requests);
    requests.set(path, pending);
    setIssue(undefined);
    setBusy(true);
    try {
      const response = await transport.command(path, { method: "PATCH", requestId: pending.requestId, body: pending.draft }, controller.signal);
      if (controller.signal.aborted) return;
      if (response.status >= 500 || response.status === 429) { setUncertain(pending); return; }
      if ([401, 403, 404].includes(response.status)) {
        requests.delete(path);
        callbacks.current.unavailable(response.status === 404 ? "missing" : "denied");
        return;
      }
      if (!response.ok) {
        requests.delete(path);
        setUncertain(undefined);
        setIssue(response.status === 409 ? "conflict" : "invalid");
        return;
      }
      const receipt = await response.json();
      if (controller.signal.aborted) return;
      if (!receipt || typeof receipt !== "object" || !("requestId" in receipt) || receipt.requestId !== pending.requestId ||
        !("importId" in receipt) || receipt.importId !== importId || !("ideaId" in receipt) || receipt.ideaId !== ideaId ||
        !("status" in receipt) || receipt.status !== pending.draft.status) {
        setUncertain(pending);
        return;
      }
      requests.delete(path);
      callbacks.current.saved();
    } catch {
      if (!controller.signal.aborted) setUncertain(pending);
    } finally {
      if (activeWrite.current === controller) activeWrite.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function start() {
    if (!draft || draft.notes.includes("\0")) { setIssue("invalid"); return; }
    void save({ requestId: randomUUID(), draft: { ...draft, notes: draft.notes.trim() } });
  }

  const editable = Boolean(target?.editable && transport.command);
  const source = target?.sources[sourceIndex];
  const markdown = (value: string) => <CourseMarkdown source={value} allowLinks={false} services={{ session: transport }} />;
  return <CourseDialog title={localize("Tinjau Idea", "Review Idea")} onClose={close} dismissDisabled={busy}>
    {target && draft ? <>
      <Ink kind="heading">{target.code}</Ink>
      {markdown(target.statement)}
      {markdown(target.explanation)}
      {target.translations ? <View style={layout.compact}>
        <Ink kind="meta">{localize("Bahasa Inggris", "English")}</Ink>
        {target.translations.en.canonicalStatement ? markdown(target.translations.en.canonicalStatement) : null}
        {target.translations.en.conciseExplanation ? markdown(target.translations.en.conciseExplanation) : null}
      </View> : null}
      {target.latex ? markdown(`$$\n${target.latex}\n$$`) : null}
      {source ? <View style={layout.compact}>
        <Ink kind="strong">{source.title}</Ink>
        {source.locator ? <Ink kind="meta" tone="muted">{source.locator}</Ink> : null}
        {markdown(source.excerpt)}
        {target.sources.length > 1 ? <View style={layout.row}>
          <Action label={localize("Sumber sebelumnya", "Previous source")} disabled={sourceIndex === 0} onPress={() => setSourceIndex(sourceIndex - 1)} />
          <Ink kind="meta">{`${sourceIndex + 1} / ${target.sources.length}`}</Ink>
          <Action label={localize("Sumber berikutnya", "Next source")} disabled={sourceIndex + 1 === target.sources.length} onPress={() => setSourceIndex(sourceIndex + 1)} />
        </View> : null}
      </View> : null}
      {busy || uncertain || issue === "conflict" || !editable ? <Ink>{ideaReviewStatuses[draft.status]}</Ink>
        : <Picker label={localize("Keputusan", "Decision")} options={statusOptions} selected={draft.status}
          onSelect={(id) => setDraft({ ...draft, status: id as IdeaReviewStatus })} />}
      <Field label={localize("Catatan review", "Review notes")} value={draft.notes} multiline maxLength={ideaReviewNoteLimit} testID="academic-idea-review-notes"
        editable={editable && !busy && !uncertain && issue !== "conflict"} onChangeText={(notes) => setDraft({ ...draft, notes })} />
    </> : !issue ? <CourseStatus label={localize("Memuat Idea…", "Loading Idea…")} /> : null}
    {issue === "conflict" || issue === "failed" ? <CourseStatus error
      label={issue === "conflict" ? localize("Idea atau keputusan review telah berubah.", "The Idea or review decision has changed.") : localize("Detail Idea gagal dimuat.", "Could not load Idea details.")}
      retry={() => setLoad((value) => value + 1)} /> : null}
    {issue === "invalid" ? <CourseStatus label={localize("Periksa keputusan dan catatan review.", "Check the review decision and notes.")} error /> : null}
    {uncertain ? <View style={layout.row}>
      <Action label={localize("Periksa dengan percobaan ulang", "Retry to check status")} testID="academic-idea-review-retry" disabled={busy} onPress={() => void save(uncertain)} />
      <Action label={localize("Tutup", "Close")} disabled={busy} onPress={close} />
    </View> : editable && issue !== "conflict" ? <SaveButtons onSave={start} onCancel={close} busy={busy} /> : null}
  </CourseDialog>;
}
