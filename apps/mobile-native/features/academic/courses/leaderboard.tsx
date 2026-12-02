import { useContext, useState } from "react";
import { rankCourseLeaderboard, type CourseLeaderboardAttempt } from "../../../../../packages/native-parity/academic/courses/sections";
import { ResponsiveTable, type ResponsiveTableColumn } from "../../shared-ui/data-layout";
import { CourseTableLink, formatDuration } from "./tables";
import { Action, CourseDialog, CourseStatus, CourseTheme, DataRow, Metrics, Panel, Picker, SearchBox } from "./ui";
import { academicFormatLocale, type AcademicLocale, useAcademicLocale, useAcademicCopy } from "../locale";

export function CourseLeaderboard({ attempts, participants }: { attempts: readonly CourseLeaderboardAttempt[]; participants?: { id: string; email: string }[] }) {
  const academicLocale = useAcademicLocale();
  const localize = useAcademicCopy();
  const theme = useContext(CourseTheme);
  const [type, setType] = useState("");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const { standings, totalAttempts, average, best } = rankCourseLeaderboard(attempts, type, search, participants);
  const participant = standings.find((item) => item.id === selected);
  const columns: readonly ResponsiveTableColumn<(typeof standings)[number]>[] = [
    { id: "name", label: localize("Peserta", "Participant"), weight: 3, renderCell: (item) => (
      <CourseTableLink title={`${item.rank}. ${item.name}`} onPress={() => setSelected(item.id)} />
    ) },
    { id: "score", label: localize("Rata-rata skor", "Average score"), align: "end", renderCell: (item) => item.average },
    { id: "best", label: localize("Skor tertinggi", "Highest score"), align: "end", renderCell: item => item.best },
    { id: "attempts", label: localize("Pengerjaan selesai", "Completed attempts"), align: "end", renderCell: (item) => item.records.length },
    { id: "duration", label: localize("Rata-rata durasi", "Average duration"), align: "end", renderCell: (item) => formatDuration(item.duration, localize) },
  ];
  return (
    <>
      <SearchBox label={localize("Cari peserta", "Search participants")} value={search} onChange={setSearch} />
      <Picker label={localize("Jenis kuis", "Quiz type")} selected={type} onSelect={setType}
        options={[{ id: "", label: localize("Semua jenis", "All types") }, { id: "quiz", label: localize("Kuis", "Quiz") }, { id: "simulation", label: localize("Simulasi", "Simulation") }]} />
      {(search.length > 0 || type) ? <Action label={localize("Hapus filter", "Clear filters")} onPress={() => { setType(""); setSearch(""); }} /> : null}
      <Metrics values={[{ label: localize("Rata-rata skor", "Average score"), value: average + "%" }, { label: localize("Skor tertinggi", "Highest score"), value: best }, { label: localize("Peserta berperingkat", "Ranked participants"), value: standings.length }, { label: localize("Pengerjaan selesai", "Completed attempts"), value: totalAttempts }]} />
      <Panel title={localize("Peringkat peserta", "Participant rankings")}>
        <ResponsiveTable theme={theme} rows={standings} columns={columns} getRowKey={(item) => item.id}
          testID="course-leaderboard" empty={<CourseStatus label={localize("Belum ada peserta pada pilihan ini.", "No participants match your selection.")} />} />
      </Panel>
      {participant ? (
        <CourseDialog title={participant.name} onClose={() => setSelected(null)}>
          {participant.email ? <DataRow title="Email" detail={participant.email} /> : null}
          <Metrics values={[{ label: localize("Peringkat", "Rank"), value: participant.rank }, { label: localize("Rata-rata skor", "Average score"), value: participant.average }]} />
          {participant.records.map((item) => (
            <DataRow key={item.id} title={item.title} detail={localize(`Skor ${item.score}`, `Score ${item.score}`)} description={[({ daily: localize("Harian", "Daily"), weekly: localize("Mingguan", "Weekly"), chapter: localize("Bab", "Chapter"), premium: "Premium", simulation: localize("Simulasi", "Simulation") } as Record<string, string>)[item.category] ?? item.category, formatDuration(item.duration, localize), formatDate(item.submittedAt, academicLocale)].filter(Boolean).join(" · ")} />
          ))}
        </CourseDialog>
      ) : null}
    </>
  );
}

function formatDate(date: string | null, locale: AcademicLocale) {
  return date ? new Intl.DateTimeFormat(academicFormatLocale(locale), { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta" }).format(new Date(date)) : undefined;
}
