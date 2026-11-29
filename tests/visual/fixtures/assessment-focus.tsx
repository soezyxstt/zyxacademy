import { useState } from "react";
import { createRoot } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { StudentApplicationShell } from "@/components/student-application-shell";
import { QuizPlayer } from "@/components/course/quiz-player";
import { TryoutForm } from "@/components/course/tryout-form";
import learning from "@/messages/id/learning.json";
import studentCourse from "@/messages/id/studentCourse.json";
import ui from "@/messages/id/ui.json";

const exam = {
  id: "exam", courseId: "fixture", title: "Kuis Stoikiometri", type: "tryout" as const, status: "published" as const,
  settings: { timeLimitSeconds: 600, timeLimitMinutes: 10 },
  questions: [{ id: "mass", order: 1, type: "essay" as const, prompt: "Berapa massa satu mol air? Jelaskan perhitunganmu.", acceptsFile: true, options: [] }],
};
function Fixture() {
  const [phase, setPhase] = useState("gateway");
  const done = async () => { setPhase("review"); };
  return <StudentApplicationShell showLive={false} overlays={<span>Pengingat aplikasi</span>}>
    <div className="mx-auto max-w-5xl p-4">
      {phase === "gateway" && <button onClick={() => setPhase("active")}>Mulai ujian</button>}
      {phase === "active" && (location.search === "?quiz"
        ? <QuizPlayer courseId="fixture" attemptId="quiz-attempt" exam={exam} transport={{ submit: done }} />
        : <TryoutForm courseId="fixture" exam={exam} transport={{ submit: done }} />)}
      {phase === "review" && <h1>Hasil ujian</h1>}
    </div>
  </StudentApplicationShell>;
}
createRoot(document.getElementById("root")!).render(<NextIntlClientProvider locale="id" timeZone="Asia/Jakarta" messages={{ learning, studentCourse, ui }}><Fixture /></NextIntlClientProvider>);
