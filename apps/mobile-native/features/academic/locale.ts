import { createContext, useContext } from "react";

export type AcademicLocale = "id" | "en";
export type AcademicCopy = (indonesian: string, english: string) => string;

export const AcademicLocaleContext = createContext<AcademicLocale>("id");

const copy: Record<AcademicLocale, AcademicCopy> = {
  en: (_, english) => english,
  id: (indonesian) => indonesian,
};

export function useAcademicLocale() {
  return useContext(AcademicLocaleContext);
}

export function useAcademicCopy() {
  return getAcademicCopy(useAcademicLocale());
}

export function getAcademicCopy(locale: AcademicLocale) {
  return copy[locale];
}

export function academicFormatLocale(locale: AcademicLocale) {
  return locale === "en" ? "en-GB" : "id-ID";
}

export function academicDateFormat(options: Intl.DateTimeFormatOptions) {
  const formats = {
    en: new Intl.DateTimeFormat("en-GB", options),
    id: new Intl.DateTimeFormat("id-ID", options),
  };
  return (locale: AcademicLocale) => formats[locale];
}
