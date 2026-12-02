export const DEFAULT_PERSONS = 3;
export const MIN_PERSONS = 1;
export const MAX_PERSONS = 5;

export const DEFAULT_COURSES = 3;
export const MIN_COURSES = 1;
export const MAX_COURSES = 5;

// List of core university courses represented
export const CORE_SUBJECTS = [
  "Matematika I",
  "Fisika I",
  "Kimia I",
  "Matematika II",
  "Fisika II",
  "Kimia II",
  "Berpikir Komputasional",
  "Literasi Data dan Intelegensi Artifisial",
  "Statistika/Sejenisnya",
  "Matematika Rekayasa/Sejenisnya",
  "Mata Kuliah Lain-Lain"
];
import type { Locale } from "./i18n/locale";


const englishSubjectNames: Record<string, string> = {
  "Matematika I": "Mathematics I",
  "Fisika I": "Physics I",
  "Kimia I": "Chemistry I",
  "Matematika II": "Mathematics II",
  "Fisika II": "Physics II",
  "Kimia II": "Chemistry II",
  "Berpikir Komputasional": "Computational thinking",
  "Literasi Data dan Intelegensi Artifisial": "Data literacy and artificial intelligence",
  "Statistika/Sejenisnya": "Statistics and related courses",
  "Matematika Rekayasa/Sejenisnya": "Engineering mathematics and related courses",
  "Mata Kuliah Lain-Lain": "Other courses",
};

export function planSubjectName(subject: string, locale: Locale): string {
  return locale === "en" && Object.hasOwn(englishSubjectNames, subject) ? englishSubjectNames[subject] : subject;
}
