"use client";

import { useLayoutEffect, useSyncExternalStore } from "react";
import type { Locale } from "@/lib/i18n/locale";

export type SeededCourseNav = {
  id: string;
  title: string;
  locale: Locale;
};

let currentSeed: SeededCourseNav | null = null;
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): SeededCourseNav | null {
  return currentSeed;
}

function getServerSnapshot(): SeededCourseNav | null {
  return null;
}

export function setSeededCourseNav(seed: SeededCourseNav | null) {
  if (
    currentSeed?.id === seed?.id &&
    currentSeed?.title === seed?.title &&
    currentSeed?.locale === seed?.locale
  ) {
    return;
  }
  currentSeed = seed;
  notify();
}

export function useSeededCourseNav(
  activeCourseId: string | undefined,
  locale: Locale,
): { id: string; title: string } | undefined {
  const seed = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  if (!activeCourseId || !seed) return undefined;
  if (seed.id !== activeCourseId || seed.locale !== locale) return undefined;
  return { id: seed.id, title: seed.title };
}

export function CourseNavSeed({ id, title, locale }: SeededCourseNav) {
  useLayoutEffect(() => {
    setSeededCourseNav({ id, title, locale });
    return () => {
      if (currentSeed?.id === id && currentSeed?.locale === locale) {
        setSeededCourseNav(null);
      }
    };
  }, [id, title, locale]);

  return null;
}
