import { AdminCoursePdfPreview } from "../courses/admin-pdf-preview";
import { randomUUID } from "expo-crypto";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import {
  canReplayDiktatPdfRequest, isAuthorizedDiktatPdfTarget, isDiktatPdfRequest, type DiktatPdfRequest, type DiktatPdfTarget,
} from "../../../../../packages/native-parity/academic/administration/live";
import type { AcademicTransport } from "../client";
import type { AcademicScreenProps } from "../contracts";
import { checkDiktatPdfEvidence, checkDiktatPdfRequest, requestDiktatPdf } from "./diktat-client";
import { AdministrationReadError } from "./live-client";
import { Action, CourseDialog, Ink, layout } from "./ui";
import { type AcademicCopy, useAcademicCopy } from "../locale";

type PdfState = "unknown" | "processing" | "pending" | "ready" | "failed" | "stale" | "rejected" | "denied" | "evidence_unavailable";
const pdfLabel = (localize: AcademicCopy): Record<PdfState, string> => ({
  unknown: localize("Status permintaan belum diketahui.", "The request status has yet to be confirmed."),
  processing: localize("Server sedang mencatat permintaan.", "The server is recording the request."),
  pending: localize("Permintaan diterima. PDF sedang disiapkan.", "Request accepted. The PDF is being prepared."),
  ready: localize("Bukti PDF siap untuk revisi ini.", "PDF evidence is ready for this revision."),
  failed: localize("Pembuatan PDF gagal.", "Could not generate the PDF."),
  evidence_unavailable: localize("Permintaan tercatat. Status bukti PDF belum tersedia.", "Request recorded. PDF evidence status is unavailable."),
  stale: localize("Revisi atau percobaan PDF telah berubah.", "The revision or PDF attempt has changed."),
  rejected: localize("Permintaan PDF ditolak.", "The PDF request was declined."),
  denied: localize("Akses PDF ditolak. Periksa sesi admin.", "PDF access denied. Check the admin session."),
});

type DiktatProps = Pick<AcademicScreenProps, "path" | "query" | "params" | "replace"> & {
  transport: AcademicTransport;
  courseId?: string;
  target?: DiktatPdfTarget;
  authorized: readonly DiktatPdfTarget[];
  title?: string;
  closeConfirmation(): void;
  refresh(): void;
};

export function readDiktatScope(query: AcademicScreenProps["query"], importId: string) {
  const value = { importId, requestId: query.pdfRequest, productId: query.pdfProduct, expectedRevision: query.pdfRevision };
  return isDiktatPdfRequest(value) ? value : undefined;
}

export function DiktatPdfControls({ path, query, params, replace, transport, courseId, target, authorized, title, closeConfirmation, refresh }: DiktatProps) {
  const localize = useAcademicCopy();
  const persisted = readDiktatScope(query, params.bundleId);
  const [draftState, setDraft] = useState<{ transport: AcademicTransport; scope: DiktatPdfRequest }>();
  const draft = draftState?.transport === transport ? draftState.scope : undefined;
  const [state, setState] = useState<PdfState>("unknown");
  const [busy, setBusy] = useState(false);
  const current = draft ?? persisted;
  const canBegin = Boolean(target && transport.command && !current && isAuthorizedDiktatPdfTarget(target, authorized));
  const canReplay = Boolean(transport.command && canReplayDiktatPdfRequest(draft, authorized));
  const active = useRef<AbortController | undefined>(undefined);
  useEffect(() => {
    setState("unknown");
    setBusy(false);
    return () => {
      active.current?.abort();
      active.current = undefined;
    };
  }, [transport]);

  function updateUrl(scope?: DiktatPdfRequest) {
    const search = new URLSearchParams(query);
    if (scope) {
      search.set("pdfRequest", scope.requestId);
      search.set("pdfProduct", scope.productId);
      search.set("pdfRevision", scope.expectedRevision);
    } else {
      search.delete("pdfRequest");
      search.delete("pdfProduct");
      search.delete("pdfRevision");
    }
    const encoded = search.toString();
    replace(path.split("?")[0] + (encoded ? `?${encoded}` : ""));
  }

  function send(scope: DiktatPdfRequest, mode: "request" | "check") {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    const operation = mode === "request" ? requestDiktatPdf : checkDiktatPdfRequest;
    operation(transport, scope, controller.signal).then(async (outcome): Promise<PdfState> => {
      if (outcome.outcome === "rejected") return outcome.conflict ? "stale" : "rejected";
      if (outcome.outcome !== "accepted") return outcome.outcome;
      if (outcome.superseded) return "stale";
      if (outcome.queueUnavailable) return "evidence_unavailable";
      if (mode === "request") return "pending";
      try {
        const status = await checkDiktatPdfEvidence(transport, params.slug, scope, outcome.attemptId, controller.signal);
        return status === "unavailable" ? "evidence_unavailable" : status;
      } catch (error) {
        if (error instanceof AdministrationReadError && (error.status === 401 || error.status === 403)) return "denied";
        return "evidence_unavailable";
      }
    }).then((status) => {
      if (!controller.signal.aborted) setState(status);
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      if (error instanceof AdministrationReadError && (error.status === 401 || error.status === 403)) setState("denied");
      else setState("unknown");
    }).finally(() => {
      if (active.current === controller) active.current = undefined;
      if (!controller.signal.aborted) setBusy(false);
    });
  }

  function begin() {
    if (!target || !canBegin || active.current) return;
    const scope = { ...target, requestId: randomUUID() };
    setDraft({ transport, scope });
    setState("unknown");
    closeConfirmation();
    updateUrl(scope);
    send(scope, "request");
  }

  const ended = state === "failed" || state === "ready" || state === "rejected" || state === "stale";
  return <>
    {target && canBegin ? <CourseDialog title={localize("Minta pembuatan PDF?", "Request PDF generation?")} onClose={closeConfirmation}>
      <Ink>{title || target.productId}</Ink>
      <Ink kind="meta" tone="muted">{localize("Permintaan masuk antrean untuk revisi draf ini.", "The request will be queued for this draft revision.")}</Ink>
      <View style={layout.row}>
        <Action label={localize("Minta PDF", "Request PDF")} variation="default" onPress={begin} testID="academic-live-diktat-confirm" />
        <Action label={localize("Batal", "Cancel")} onPress={closeConfirmation} />
      </View>
    </CourseDialog> : null}
    {current ? <View style={layout.group} testID="academic-live-diktat-status" accessibilityLiveRegion="polite">
      <Ink kind="heading">{localize("PDF Diktat", "Handbook PDF")}</Ink>
      <Ink kind="meta">{current.productId}</Ink>
      <Ink tone={state === "failed" || state === "rejected" || state === "stale" || state === "denied" ? "error" : "default"}>
        {busy ? localize("Memeriksa permintaan PDF…", "Checking PDF request…") : pdfLabel(localize)[state]}
      </Ink>
      {state === "ready" && courseId && isAuthorizedDiktatPdfTarget(current, authorized) &&
        <AdminCoursePdfPreview key={JSON.stringify([current.importId, current.productId, current.expectedRevision])}
          courseId={courseId} materialId={current.productId} title={title ?? current.productId}
          bundle={{ importId: current.importId, expectedRevision: current.expectedRevision }} />}
      <View style={layout.row}>
        {!ended && state !== "denied" ? <Action label={localize("Periksa status", "Check status")} disabled={busy} onPress={() => send(current, "check")} /> : null}
        {state === "unknown" && draft && canReplay ? <Action label={localize("Coba kirim lagi", "Try sending again")} disabled={busy} onPress={() => send(draft, "request")} /> : null}
        {ended ? <Action label={state === "ready" ? localize("Selesai", "Completed") : localize("Muat revisi terbaru", "Load latest revision")} onPress={() => {
          setDraft(undefined);
          setState("unknown");
          updateUrl();
          refresh();
        }} /> : null}
      </View>
    </View> : null}
  </>;
}
