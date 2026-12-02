import { useState, useSyncExternalStore } from "react";
import { View } from "react-native";
import { tutorLiveQuestions, type TutorFixtureRepository } from "../../../../../packages/native-parity/academic/tutor/fixture-interactions";
import { Button } from "../../../components/Button";
import type { AcademicScreenProps } from "../contracts";
import { Empty, Heading, Label, Row, TutorPage, tutorLayout } from "./ui";
import { useAcademicCopy } from "../locale";

type Props = Pick<AcademicScreenProps, "theme" | "navigate" | "back"> & { courseTitle: string; populated: boolean };

export function TutorMaterials({ theme, back, courseTitle, populated }: Props) {
  const localize = useAcademicCopy();
  return <TutorPage title={localize("Dokumen", "Documents")} subtitle={courseTitle} theme={theme} onBack={back}>
    <Heading theme={theme} title={localize("Materi pengajaran", "Teaching materials")} count={populated ? "2 dokumen" : "0 dokumen"} />
    {populated ? <View>
      <Row theme={theme} title={localize("Struktur dan fungsi sel", "Cell structure and function")} subtitle={localize("Organel, membran sel, dan mekanisme perpindahan zat.", "Organelles, membranes and mechanisms of transport.")} />
      <Row theme={theme} title={localize("Dasar genetika", "Genetics basics")} subtitle={localize("Pewarisan sifat dan persilangan monohibrid.", "Inheritance and monohybrid crosses.")} />
    </View> : <Empty theme={theme} title={localize("Belum ada materi", "No materials yet")} />}
  </TutorPage>;
}

export function TutorVideos({ theme, back, courseTitle, populated }: Props) {
  const localize = useAcademicCopy();
  const [expanded, setExpanded] = useState(false);
  return <TutorPage title="Video" subtitle={courseTitle} theme={theme} onBack={back}>
    <Heading theme={theme} title="Playlist" count={populated ? "1 playlist" : "0 playlist"} />
    {populated ? <View>
      <Button theme={theme} variant="outline" style={tutorLayout.action} accessibilityState={{ expanded }} onPress={() => setExpanded((value) => !value)}>
        {localize("Struktur dan fungsi sel · 2 video", "Cell structure and function · 2 videos")}
      </Button>
      {expanded ? <>
        <Row theme={theme} title={localize("Pengenalan organel", "Introduction to organelles")} meta="08:24" />
        <Row theme={theme} title={localize("Difusi dan osmosis", "Diffusion and osmosis")} meta="05:12" />
      </> : null}
    </View> : <Empty theme={theme} title={localize("Belum ada playlist", "No playlists yet")} />}
  </TutorPage>;
}

export function TutorLive({ theme, back, navigate, courseTitle, populated, courseId, repository }: Props & { courseId: string; repository: TutorFixtureRepository }) {
  const localize = useAcademicCopy();
  const [selected, setSelected] = useState(false);
  const { live } = useSyncExternalStore(repository.subscribe, repository.getSnapshot, repository.getSnapshot);
  const { phase, currentQuestion } = populated ? live : { phase: "setup", currentQuestion: 0 };
  const quizPath = `/tutor/${encodeURIComponent(courseId)}/quizzes`;

  return <TutorPage title={localize("Kuis langsung", "Live quiz")} subtitle={courseTitle} theme={theme} onBack={back}>
    {phase === "setup" ? <>
      <Heading theme={theme} title={localize("Siapkan kuis langsung", "Set up live quiz")} />
      {populated ? <>
        <Button theme={theme} variant="outline" style={tutorLayout.action} accessibilityState={{ selected }} onPress={() => setSelected((value) => !value)}>
          {selected ? localize("✓ Kuis struktur dan fungsi sel", "Cell structure and function quiz (selected)") : localize("Kuis struktur dan fungsi sel", "Cell structure and function quiz")}
        </Button>
        <Button theme={theme} style={tutorLayout.action} disabled={!selected} onPress={() => repository.updateLive(courseId, "open")}>
          {localize("Buka ruang tunggu", "Open lobby")}
        </Button>
      </> : <>
        <Empty theme={theme} title={localize("Belum ada kuis terbit", "No published quizzes yet")} />
        <Button theme={theme} variant="outline" style={tutorLayout.action} onPress={() => navigate(quizPath)}>{localize("Kelola kuis", "Manage quizzes")}</Button>
      </>}
    </> : null}
    {phase === "lobby" ? <>
      <Heading theme={theme} title={localize("Ruang tunggu", "Lobby")} count="0 peserta" />
      <Row theme={theme} title={localize("Kode gabung", "Join code")} meta="BIO101" />
      <Button theme={theme} style={tutorLayout.action} onPress={() => repository.updateLive(courseId, "start")}>{localize("Mulai kuis", "Start quiz")}</Button>
      <Button theme={theme} variant="outline" style={tutorLayout.action} onPress={() => repository.updateLive(courseId, "close")}>{localize("Tutup ruang tunggu", "Close lobby")}</Button>
    </> : null}
    {phase === "question" ? <>
      <Heading theme={theme} title={localize(`Soal ${currentQuestion + 1}/${tutorLiveQuestions.length}`, `Question ${currentQuestion + 1}/${tutorLiveQuestions.length}`)} count="0 jawaban" />
      <Label theme={theme}>{tutorLiveQuestions[currentQuestion]}</Label>
      <Button theme={theme} style={tutorLayout.action} onPress={() => repository.updateLive(courseId, "next")}>
        {currentQuestion === tutorLiveQuestions.length - 1 ? localize("Akhiri kuis", "End quiz") : localize("Soal berikutnya", "Next question")}
      </Button>
    </> : null}
    {phase === "result" ? <>
      <Heading theme={theme} title={localize("Hasil kuis", "Quiz results")} />
      <Empty theme={theme} title={localize("Tidak ada jawaban peserta", "No participant answers")} />
      <Button theme={theme} variant="outline" style={tutorLayout.action} onPress={() => repository.updateLive(courseId, "close")}>{localize("Kembali ke persiapan", "Back to setup")}</Button>
    </> : null}
  </TutorPage>;
}
