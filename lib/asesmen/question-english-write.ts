import { desc, eq } from "drizzle-orm";
import type { db } from "@/db";
import { aiQuestionBank, auditMutasi, pembahasanSoal, soal } from "@/db/schema";
import { revisionOf } from "@/lib/admin-mcp/revision";
import { publicQuizOptionTexts } from "./question-options";
import { lockCanonicalQuestionRows } from "@/lib/question-row-locks";
import { resolveQuestionEnglish, type QuestionEnglish } from "./english";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export function assessmentQuestionEnglishRevision({ prompt, options, explanation, english }: {
  prompt: string; options: unknown; explanation: string; english?: QuestionEnglish | null;
}) {
  return revisionOf({ prompt, options: publicQuizOptionTexts(options), explanation, english: english ?? null });
}

/** Change display text on the existing question and current solution version. */
export async function updateAssessmentQuestionEnglish(tx: Tx, id: string, actorId: string, input: QuestionEnglish | null, expectedRevision: string) {
  const [canonical] = await lockCanonicalQuestionRows(tx, [id], "update");
  const [compatibility] = await tx.select().from(aiQuestionBank).where(eq(aiQuestionBank.id, id)).limit(1).for("update");
  if (!canonical && !compatibility) return null;
  const [solution] = canonical
    ? await tx.select({ id: pembahasanSoal.id, content: pembahasanSoal.content })
      .from(pembahasanSoal).where(eq(pembahasanSoal.soalId, id)).orderBy(desc(pembahasanSoal.version)).limit(1).for("update")
    : [];
  const canonicalBase = canonical && {
    prompt: canonical.prompt,
    explanation: solution?.content ?? compatibility?.explanation ?? "",
    options: canonical.optionsSnapshot.length ? canonical.optionsSnapshot : compatibility?.options ?? [],
    english: canonical.english,
  };
  const base = canonicalBase ?? compatibility;
  if (!base) return null;
  if (assessmentQuestionEnglishRevision(base) !== expectedRevision) throw new Error("ASSESSMENT_ENGLISH_REVISION_CONFLICT");
  const english = resolveQuestionEnglish(input, base);
  const now = new Date();
  if (canonical) {
    await tx.update(soal).set({ english, updatedAt: now }).where(eq(soal.id, id));
    if (solution) {
      await tx.update(pembahasanSoal)
        .set({ english: english?.explanation ? { explanation: english.explanation } : null, updatedAt: now })
        .where(eq(pembahasanSoal.id, solution.id));
    }
  }
  if (compatibility) {
    const compatibleEnglish = canonicalBase ? resolveQuestionEnglish(undefined, compatibility, { ...canonicalBase, english }) : english;
    await tx.update(aiQuestionBank).set({ english: compatibleEnglish }).where(eq(aiQuestionBank.id, id));
  }
  await tx.insert(auditMutasi).values({
    id: `audit-question-english-${crypto.randomUUID()}`,
    entityType: "question",
    entityId: id,
    actorId,
    action: "english_translation_updated",
    beforeSnapshot: { english: base.english },
    afterSnapshot: { english },
    correlationId: id,
    createdAt: now,
  });
  return { id, english };
}
