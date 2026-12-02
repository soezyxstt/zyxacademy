import { questionEnglishSchema, resolveQuestionEnglish } from "@/lib/asesmen/english";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import type { db } from "@/db";
import { aiQuestionBank, pembahasanSoal, soal } from "@/db/schema";
import { revisionOf } from "@/lib/admin-mcp/revision";
import { publicQuizOptionTexts } from "@/lib/asesmen/question-options";
import { lockCanonicalQuestionRows } from "@/lib/question-row-locks";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type BankRow = typeof aiQuestionBank.$inferSelect;

export const questionBankInputSchema = z
  .object({
    prompt: z.string().min(1).max(4000),
    options: z.array(z.string().max(2000)),
    correctIndices: z.array(z.number().int()),
    acceptableAnswers: z.array(z.string().max(2000)).optional(),
    difficulty: z.enum(["easy", "medium", "hard"]),
    questionType: z.enum(["multiple_choice", "multiple_choices", "short_answer", "essay"]),
    explanation: z.string().max(8000),
    english: questionEnglishSchema,
    tags: z.array(z.string().max(64)).max(50),
  })
  .superRefine((val, ctx) => {
    if (val.english?.options && val.english.options.length !== val.options.length) {
      ctx.addIssue({ code: "custom", path: ["english", "options"], message: "Jumlah pilihan terjemahan harus sama dengan soal asli." });
    }
    const isChoiceType =
      val.questionType === "multiple_choice" || val.questionType === "multiple_choices";
    if (isChoiceType) {
      if (val.options.length < 2 || val.options.some((o) => !o.trim())) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["options"],
          message: "Pilihan jawaban wajib diisi minimal dua opsi.",
        });
      }
      if (val.correctIndices.length < 1) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["correctIndices"],
          message: "Minimal satu kunci jawaban wajib dipilih.",
        });
      }
    }
    if (val.questionType === "short_answer") {
      const accepted = val.acceptableAnswers ?? [];
      if (accepted.length < 1 || accepted.some((a) => !a.trim())) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["acceptableAnswers"],
          message: "Minimal satu kunci jawaban diterima wajib diisi.",
        });
      }
    }
  });

export type QuestionBankFields = z.infer<typeof questionBankInputSchema>;

export class QuestionBankWriteError extends Error {
  constructor(readonly code: "QUESTION_BANK_NOT_FOUND" | "QUESTION_BANK_WRONG_COURSE" | "HISTORICAL_QUESTION_IMMUTABLE" | "REVISION_CONFLICT") {
    super(code);
  }
}

export function questionBankRevision(row: BankRow) {
  const { useCount: _uses, qualityScore: _quality, english, ...content } = row;
  return revisionOf(english ? { ...content, english } : content);
}

export async function writeQuestionBankRecord(tx: Tx, scope: { id: string; courseId: string; allowedCourseIds?: readonly string[]; expectedRevision?: string },
  mutation: { kind: "create" | "update"; data: QuestionBankFields } | { kind: "delete" }) {
  // Canonical question edits and reward reads acquire the canonical lock first.
  const [canonical] = mutation.kind === "update" && mutation.data.english !== undefined
    ? await lockCanonicalQuestionRows(tx, [scope.id], "update")
    : [];
  let previous: BankRow | null = null;
  if (mutation.kind !== "create") {
    const [row] = await tx.select().from(aiQuestionBank).where(eq(aiQuestionBank.id, scope.id)).limit(1).for("update");
    if (!row) throw new QuestionBankWriteError("QUESTION_BANK_NOT_FOUND");
    if (scope.allowedCourseIds && !scope.allowedCourseIds.includes(row.courseId)) throw new QuestionBankWriteError("QUESTION_BANK_WRONG_COURSE");
    if (row.origin !== "zyx_original") throw new QuestionBankWriteError("HISTORICAL_QUESTION_IMMUTABLE");
    if (scope.expectedRevision !== undefined && questionBankRevision(row) !== scope.expectedRevision) throw new QuestionBankWriteError("REVISION_CONFLICT");
    previous = row;
  }

  if (mutation.kind === "delete") {
    await tx.delete(aiQuestionBank).where(eq(aiQuestionBank.id, scope.id));
    return { previous, current: null };
  }
  const { data } = mutation;
  const values = {
    prompt: data.prompt, options: data.options, correctIndices: data.correctIndices,
    acceptableAnswers: data.acceptableAnswers ?? [], difficulty: data.difficulty,
    questionType: data.questionType, explanation: data.explanation, tags: data.tags,
    english: resolveQuestionEnglish(data.english, data, previous),
  };
  const [current] = mutation.kind === "update"
    ? await tx.update(aiQuestionBank).set(values).where(eq(aiQuestionBank.id, scope.id)).returning()
    : await tx.insert(aiQuestionBank).values({ ...values, id: scope.id, courseId: scope.courseId, status: "active", reviewStatus: "published" }).returning();
  if (!current) throw new QuestionBankWriteError("QUESTION_BANK_NOT_FOUND");
  if (canonical && canonical.origin === "zyx_original" && (!scope.allowedCourseIds || scope.allowedCourseIds.includes(canonical.mataKuliahId))) {
    const [solution] = await tx.select({ id: pembahasanSoal.id, content: pembahasanSoal.content })
      .from(pembahasanSoal).where(eq(pembahasanSoal.soalId, scope.id)).orderBy(desc(pembahasanSoal.version)).limit(1).for("update");
    const sameBase = canonical.prompt === current.prompt
      && (solution?.content ?? previous?.explanation ?? "") === current.explanation
      && JSON.stringify(publicQuizOptionTexts(canonical.optionsSnapshot)) === JSON.stringify(publicQuizOptionTexts(current.options));
    if (sameBase && revisionOf(current.english) !== revisionOf(canonical.english)) {
      await tx.update(soal).set({ english: current.english }).where(eq(soal.id, scope.id));
      if (solution) {
        const explanation = current.english?.explanation;
        await tx.update(pembahasanSoal).set({ english: explanation ? { explanation } : null })
          .where(eq(pembahasanSoal.id, solution.id));
      }
    }
  }
  return { previous, current };
}
