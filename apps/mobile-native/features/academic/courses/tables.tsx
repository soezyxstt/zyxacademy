import { useContext, useState } from "react";
import { Pressable, StyleSheet } from "react-native";
import { nativeRadii } from "../../../../../packages/design-tokens/native-colors";
import { adminCoursePath } from "../../../../../packages/native-parity/academic/courses/model";
import type { CourseQuizRow } from "../../../../../packages/native-parity/academic/courses/sections";
import { ResponsiveTable, type ResponsiveTableColumn } from "../../shared-ui/data-layout";
import { CourseStatus, CourseTheme, Ink, useCourseColors } from "./ui";
import { type AcademicCopy, useAcademicCopy } from "../locale";

export function CourseTableLink({ title, description, onPress, testID }: {
  title: string; description?: string;
  onPress(): void;
  testID?: string;
}) {
  const color = useCourseColors();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable accessibilityRole="link" onPress={onPress} testID={testID}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      style={({ pressed }) => [
        tableLink,
        pressed && { backgroundColor: color.muted },
        focused && { outlineColor: color.accent, outlineOffset: 2, outlineWidth: 2 },
      ]}>
      <Ink kind="strong">{title}</Ink>
      {description ? <Ink kind="meta" tone="muted">{description}</Ink> : null}
    </Pressable>
  );
}

const tableLink = StyleSheet.create({ root: { minHeight: 44, justifyContent: "center", gap: 3, borderRadius: nativeRadii.sm } }).root;

const quizStatus = (localize: AcademicCopy): Record<string, string> => ({
  published: localize("Terbit", "Published"),
  draft: localize("Draf", "Draft"),
});

export function QuizResultsTable({ rows, slug, navigate }: {
  rows: readonly CourseQuizRow[];
  slug: string;
  navigate(path: string): void;
}) {
  const localize = useAcademicCopy();
  const theme = useContext(CourseTheme);
  const columns: readonly ResponsiveTableColumn<CourseQuizRow>[] = [
    {
      id: "quiz", label: localize("Kuis", "Quiz"), weight: 3,
      renderCell: (row) => <CourseTableLink title={row.title}
        description={[row.category, quizStatus(localize)[row.status] ?? row.status, row.hasInsight ? localize("Analisis tersedia", "Analysis available") : null].filter(Boolean).join(" · ")}
        testID={`course-analytics-quiz-${row.id}`} onPress={() => navigate(adminCoursePath(slug, "analytics", row.id))} />,
    },
    { id: "attempts", label: localize("Pengerjaan selesai", "Completed attempts"), align: "end", renderCell: (row) => row.totalAttempts },
    { id: "score", label: localize("Rata-rata skor", "Average score"), align: "end", renderCell: (row) => row.totalAttempts ? row.avgScore : "-" },
    { id: "pass", label: localize("Kelulusan", "Pass rate"), align: "end", renderCell: (row) => row.totalAttempts ? `${row.passRate}%` : "-" },
  ];
  return <ResponsiveTable theme={theme} columns={columns} rows={rows} getRowKey={(row) => row.id} testID="course-analytics-results"
    empty={<CourseStatus label={localize("Tidak ada kuis pada pilihan ini.", "No quizzes match your selection.")} />} />;
}

export type AttemptRow = {
  id: string;
  name: string;
  status: string;
  dateLabel: string;
  score: number | null;
  duration: number | null;
};

export function formatDuration(seconds: number, localize: AcademicCopy) {
  const minutes = Math.floor(seconds / 60);
  return minutes ? localize(`${minutes} mnt ${seconds % 60} dtk`, `${minutes} min ${seconds % 60} sec`)
    : localize(`${seconds} dtk`, `${seconds} sec`);
}

const attemptColumns = (localize: AcademicCopy): readonly ResponsiveTableColumn<AttemptRow>[] => [
  { id: "name", label: localize("Peserta", "Participant"), weight: 2, renderCell: (row) => row.name },
  { id: "date", label: localize("Tanggal", "Date"), renderCell: (row) => row.dateLabel },
  { id: "status", label: "Status", renderCell: (row) => row.status },
  { id: "duration", label: localize("Durasi", "Duration"), align: "end", renderCell: (row) => row.duration === null ? "-" : formatDuration(row.duration, localize) },
  { id: "score", label: localize("Skor", "Score"), align: "end", renderCell: (row) => row.score ?? "-" },
];

export function QuizAttemptsTable({ rows }: { rows: readonly AttemptRow[] }) {
  const localize = useAcademicCopy();
  const theme = useContext(CourseTheme);
  return <ResponsiveTable theme={theme} columns={attemptColumns(localize)} rows={rows} getRowKey={(row) => row.id}
    testID="course-analytics-attempts" empty={<CourseStatus label={localize("Tidak ada pengerjaan pada pilihan ini.", "No attempts match your selection.")} />} />;
}
