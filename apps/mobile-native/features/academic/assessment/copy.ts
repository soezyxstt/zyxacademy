import { difficulties, questionTypes, quizCategories } from "../../../../../packages/native-parity/academic/assessment";
import { useAcademicLocale, type AcademicLocale } from "../locale";

const labels = {
  id: { difficulties, questionTypes, quizCategories },
  en: {
    difficulties: { easy: "Easy", medium: "Medium", hard: "Hard" },
    questionTypes: { multiple_choice: "Multiple choice", multiple_choices: "Multiple answers", short_answer: "Short answer", essay: "Essay" },
    quizCategories: { daily: "Daily", weekly: "Weekly", chapter: "Chapter", premium: "Premium", simulation: "Simulation" },
  },
} satisfies Record<AcademicLocale, { difficulties: typeof difficulties; questionTypes: typeof questionTypes; quizCategories: typeof quizCategories }>;

export function useAssessmentLabels() {
  return labels[useAcademicLocale()];
}

const validationEnglish: Record<string, string> = {
  "Masukkan tanggal dengan zona waktu.": "Enter a date and time zone.",
  "Waktu tutup harus sesudah waktu buka.": "Closing time must be after opening time.",
  "Judul kuis wajib diisi.": "Enter a quiz title.",
  "Batas percobaan minimal 1.": "Allow at least one attempt.",
  "Durasi kuis harus lebih dari 0.": "Quiz duration must be greater than zero.",
  "Nilai lulus harus antara 0 dan 100.": "The passing score must be between 0 and 100.",
  "Pilih minimal satu soal.": "Select at least one question.",
  "Periksa pilihan soal dari bank soal kursus ini.": "Check the selected questions from this course's question bank.",
  "Masukkan jumlah soal dan pembagian tingkat kesulitan yang valid.": "Enter a valid question count and difficulty distribution.",
  "Jumlah per tingkat kesulitan harus sama dengan jumlah soal.": "The counts by difficulty must add up to the total question count.",
  "Timer soal minimal 1 detik.": "Set the question timer to at least one second.",
  "Pertanyaan wajib diisi.": "Enter the question.",
  "Isi minimal satu jawaban yang diterima.": "Enter at least one accepted answer.",
  "Isi minimal dua opsi jawaban.": "Enter at least two answer options.",
  "Lengkapi opsi yang dipilih sebagai jawaban.": "Fill in each option marked as an answer.",
  "Pilih satu jawaban benar.": "Select one correct answer.",
  "Pilih minimal satu jawaban benar.": "Select at least one correct answer.",
  "Judul tryout wajib diisi dan maksimal 255 karakter.": "Enter a mock exam title of up to 255 characters.",
  "Durasi dan batas percobaan harus berupa bilangan bulat minimal 1.": "Duration and attempt limit must be whole numbers of at least one.",
};

export function assessmentValidationMessage(message: string, locale: AcademicLocale) {
  if (locale === "id") return message;
  const timers = /^Total timer soal \((\d+) detik\) harus sama dengan durasi kuis \((\d+) detik\)\.$/.exec(message);
  return timers ? `The total question time (${timers[1]} sec) must match the quiz duration (${timers[2]} sec).`
    : validationEnglish[message] ?? "Check the fields and try again.";
}
