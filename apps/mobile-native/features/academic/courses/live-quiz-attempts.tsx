import { useContext, useEffect, useState } from "react";
import { View } from "react-native";
import { courseQuizApi } from "../../../../../packages/academic/quiz-insight";
import { quizAnswerDetail, quizAttemptSheet, readQuizAttempts, type QuizSheetAttempt, type QuizSheetFormat } from "../../../../../packages/academic/quiz-attempt-sheet";
import { useProtectedInteraction } from "../../../routing/protected-interaction";
import { QuizAnswerDetails } from "../assessment/QuizAnswerDetails";
import { NativeSpreadsheetExport } from "../spreadsheet-export";
import { TextDocumentTransport } from "./document-transport";
import { Action, CourseStatus, DataRow, Ink, Panel, Picker, SearchBox, layout } from "./ui";
import { academicFormatLocale, useAcademicLocale, type AcademicCopy, useAcademicCopy } from "../locale";

const statuses = (localize: AcademicCopy): Record<string, string> => ({ completed: localize("Selesai", "Completed"), in_progress: localize("Berlangsung", "In progress"), abandoned: localize("Ditinggalkan", "Abandoned") });
const pageSize = 20;

export function LiveQuizAttempts({ quizId, courseId, title }: { quizId: string; courseId: string; title: string }) {
  const localize = useAcademicCopy();
  const formatLocale = academicFormatLocale(useAcademicLocale());
  const transport = useContext(TextDocumentTransport);
  const { suspended } = useProtectedInteraction();
  const [includeOpen, setIncludeOpen] = useState(true);
  const [attempts, setAttempts] = useState<QuizSheetAttempt[]>();
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(0);
  const [expanded, setExpanded] = useState<string>();
  const [format, setFormat] = useState<QuizSheetFormat>("matrix");

  useEffect(() => {
    const task = new AbortController();
    setAttempts(undefined);
    setError("");
    setExpanded(undefined);
    setPage(0);
    if (transport && !suspended) void (async () => {
      try {
        const response = await transport.get(courseQuizApi(quizId, courseId, "attempts", includeOpen), task.signal);
        if (!response.ok) {
          if (!task.signal.aborted) setError([401, 403, 404].includes(response.status) ? localize("Pengerjaan tidak dapat diakses.", "Attempts are unavailable.") : localize("Pengerjaan gagal dimuat.", "Could not load attempts."));
          return;
        }
        const rows = readQuizAttempts(await response.json(), quizId, courseId);
        if (!task.signal.aborted) setAttempts(rows);
      } catch { if (!task.signal.aborted) setError(localize("Pengerjaan gagal dimuat.", "Could not load attempts.")); }
    })();
    return () => task.abort();
  }, [quizId, courseId, transport, includeOpen, suspended, retry]);

  const query = search.trim().toLocaleLowerCase("id");
  const filtered = attempts?.filter(a => (!status || a.status === status) &&
    [a.studentEmail, a.studentName].some(value => value.toLocaleLowerCase("id").includes(query))) ?? [];
  return <Panel title={localize("Pengerjaan peserta", "Participant attempts")}>
    <SearchBox label={localize("Cari nama atau email peserta", "Search by participant name or email")} value={search} onChange={value => { setSearch(value); setPage(0); }} />
    <Picker label={localize("Pengerjaan yang dimuat", "Loaded attempts")} selected={includeOpen ? "all" : "completed"} onSelect={value => { setIncludeOpen(value === "all"); setStatus(""); }}
      options={[{ id: "all", label: localize("Semua pengerjaan", "All attempts") }, { id: "completed", label: localize("Hanya yang selesai", "Completed only") }]} />
    {includeOpen && <Picker label="Status" selected={status} onSelect={value => { setStatus(value); setPage(0); }}
      options={[{ id: "", label: localize("Semua status", "All statuses") }, ...Object.entries(statuses(localize)).map(([id, label]) => ({ id, label }))]} />}
    {error ? <><CourseStatus label={error} /><Action label={localize("Muat ulang", "Reload")} onPress={() => setRetry(n => n + 1)} /></>
      : !attempts ? <CourseStatus label={localize("Memuat pengerjaan…", "Loading attempts…")} /> : !filtered.length ? <CourseStatus label={localize("Tidak ada pengerjaan pada pilihan ini.", "No attempts match your selection.")} /> : null}
    {filtered.slice(page * pageSize, (page + 1) * pageSize).map(a => <View key={a.id} style={layout.group}>
      <DataRow title={a.studentName} description={[a.studentEmail, statuses(localize)[a.status], a.startedAt && new Date(a.startedAt).toLocaleString(formatLocale, { timeZone: "Asia/Jakarta" })].filter(Boolean).join(" · ")}
        detail={a.status === "completed" ? localize("Skor ", "Score ") + a.score : undefined} expanded={expanded === a.id} onPress={() => setExpanded(expanded === a.id ? undefined : a.id)} />
      {expanded === a.id && <>
        <Ink kind="meta">{localize("Durasi ", "Duration ")}{a.durationSeconds} {localize("detik", "seconds")}{a.submittedAt ? localize(" · Dikumpulkan ", " · Submitted ") + new Date(a.submittedAt).toLocaleString(formatLocale, { timeZone: "Asia/Jakarta" }) : ""}</Ink>
        {a.questionsSnapshot.length ? <QuizAnswerDetails role="admin" questions={a.questionsSnapshot.map(question => quizAnswerDetail(question, a.answersSnapshot[question.id]))} /> : <CourseStatus label={localize("Rincian jawaban tidak tersedia.", "Answer details are unavailable.")} />}
      </>}
    </View>)}
    {filtered.length > pageSize && <View style={layout.row}>
      <Action label={localize("Sebelumnya", "Previous")} disabled={!page} onPress={() => setPage(n => n - 1)} />
      <Ink kind="meta">{page + 1} / {Math.ceil(filtered.length / pageSize)}</Ink>
      <Action label={localize("Berikutnya", "Next")} disabled={(page + 1) * pageSize >= filtered.length} onPress={() => setPage(n => n + 1)} />
    </View>}
    {attempts && transport && <><Picker label={localize("Format ekspor", "Export format")} selected={format} onSelect={value => setFormat(value === "summary" ? "summary" : "matrix")}
      options={[{ id: "matrix", label: localize("Matriks jawaban", "Answer matrix") }, { id: "summary", label: localize("Ringkasan", "Summary") }]} />
      <NativeSpreadsheetExport key={quizId + ":" + format} entityId={quizId + ":" + format} entityType="quiz" transport={transport}
        count={filtered.length} filtered={Boolean(query || status || !includeOpen)} build={() => quizAttemptSheet({ id: quizId, title }, attempts, filtered, format)} />
    </>}
  </Panel>;
}
