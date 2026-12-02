import type { StudyTranslations } from "@/lib/study/presentation";
import { revisionOf } from "@/lib/admin-mcp/revision";

type Card = { translations?: StudyTranslations<"front" | "back" | "explanation"> | null; id: string; front: string; back: string; explanation: string | null; status: string; updatedAt: Date };
type Set = { translations?: StudyTranslations<"title"> | null; id: string; title: string; chapterId: string | null; status: string; updatedAt: Date };

export function legacyFlashcardStatus(value: string) {
  return value === "active" ? "published" as const : "draft" as const;
}

export function legacyFlashcardSetStatus(value: string) {
  return value === "published" ? "published" as const : "draft" as const;
}

export function flashcardRevision({ id, front, back, explanation, status, updatedAt, translations }: Card) {
  return revisionOf({ id, front, back, explanation, status, updatedAt, ...(translations && { translations }) });
}

export function flashcardSetRevision({ id, title, chapterId, status, updatedAt, translations }: Set, cards?: Card[]) {
  return revisionOf({ id, title, chapterId, status, updatedAt, ...(translations && { translations }), cards: cards?.map(flashcardRevision).sort() });
}
