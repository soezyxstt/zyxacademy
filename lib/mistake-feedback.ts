import { createHash, randomUUID } from "node:crypto";
import { db } from "@/db";
import { studentQuizAttempts, aiQuestionBank, knowledgeObjects, websiteMaterials, attemptFeedback, quizTemplates } from "@/db/schema";
import { eq, inArray, and } from "drizzle-orm";
import { kvGet, kvPut } from "@/lib/kv-cache";
import { generateContentWithFallback } from "@/lib/gemini";
import { USE_CASES } from "@/lib/ai-router";
import { validateTutorOutput } from "@/lib/assessment-assistance-policy";

import { parseCompleteJson } from "@/lib/ai/complete-json";
import { questionEnglishSchema } from "@/lib/asesmen/english";
import { optionAnswerIndices } from "@/lib/asesmen/attempt";
import { checkAnswerCorrectness } from "@/lib/gamification/question-grading";
import {
  FEEDBACK_VERSION, fallbackFeedbackText, generatedFeedbackSchema, localizedFeedbackSchema, type LocalizedFeedback,
} from "@/lib/quiz/feedback-presentation";

interface DistractorEntryShape {
 optionIndex: number;
 kind: string;
 misconceptionKoId: string | null;
 label: string;
}

/** First N sentences of a block of text, trimmed for a feedback card. */
function firstSentences(text: string, max = 2): string {
 const clean = text.replace(/\s+/g, " ").trim();
 const parts = clean.split(/(?<=[.!?])\s+/);
 return parts.slice(0, max).join(" ").slice(0, 400);
}

export function normalizeAnswer(indices: number[]): string {
 const sorted = [...indices].sort((a, b) => a - b);
 return JSON.stringify(sorted);
}

export function getAnswerHash(normalized: string): string {
 return createHash("sha256").update(normalized).digest("hex");
}

export async function getReviewHref(courseId: string, conceptName: string | null): Promise<string> {
 if (!conceptName) return `/courses/${courseId}`;
 
 const [row] = await db
 .select({ materialId: websiteMaterials.id })
 .from(websiteMaterials)
 .innerJoin(knowledgeObjects, eq(knowledgeObjects.chapterId, websiteMaterials.chapterId))
 .where(
 and(
 eq(websiteMaterials.courseId, courseId),
 eq(knowledgeObjects.conceptName, conceptName)
 )
 )
 .limit(1);

 if (row?.materialId) {
 return `/courses/${courseId}/material/${row.materialId}`;
 }
 return `/courses/${courseId}`;
}

const providerFeedbackText = {
  type: "OBJECT",
  properties: {
    whyWrong: { type: "STRING" },
    misconceptionName: { type: "STRING", nullable: true },
    correctApproach: { type: "ARRAY", items: { type: "STRING" } },
  },
  required: ["whyWrong", "correctApproach"],
};

export async function generateMistakeFeedback(attemptId: string): Promise<void> {
  const [attempt] = await db
    .select()
    .from(studentQuizAttempts)
    .where(eq(studentQuizAttempts.id, attemptId))
    .limit(1);
  if (!attempt) throw new Error(`Attempt ${attemptId} not found`);
  if (attempt.status !== "completed") return;

  const snapshot = attempt.questionsSnapshot as {
    id: string;
    prompt: string;
    options?: string[] | null;
    correct_indices?: number[];
    stable_option_ids?: string[];
    stableOptionIds?: string[];
    explanation?: string;
    english?: unknown;
  }[];
  const answers = (attempt.answersSnapshot ?? {}) as Record<string, unknown>;
  const existing = await db.select({ index: attemptFeedback.questionIndex }).from(attemptFeedback)
    .where(eq(attemptFeedback.attemptId, attemptId));
  const completed = new Set(existing.map(row => row.index));

  const mistakes = snapshot.flatMap((question, index) => {
    if (completed.has(index) || !Array.isArray(question.options) || !question.correct_indices?.length) return [];
    const { options } = question;
    const answer = answers[question.id];
    if (checkAnswerCorrectness(question, answer)) return [];
    const submitted = optionAnswerIndices(answer, question.stable_option_ids ?? question.stableOptionIds)
      .filter(value => value < options.length);
    return [{ index, id: question.id, prompt: question.prompt, options, correct: question.correct_indices, submitted,
      explanation: question.explanation ?? "", english: questionEnglishSchema.safeParse(question.english).data }];
  });
  if (mistakes.length === 0) return;

  const [template] = await db.select({ courseId: quizTemplates.courseId }).from(quizTemplates)
    .where(eq(quizTemplates.id, attempt.templateId)).limit(1);
  const courseId = template?.courseId ?? "calc-1";
  const bankRows = await db.select({
    id: aiQuestionBank.id,
    options: aiQuestionBank.options,
    distractorMap: aiQuestionBank.distractorMap,
    conceptName: knowledgeObjects.conceptName,
  }).from(aiQuestionBank)
    .leftJoin(knowledgeObjects, eq(aiQuestionBank.knowledgeObjectId, knowledgeObjects.id))
    .where(inArray(aiQuestionBank.id, mistakes.map(({ id }) => id)));
  const bankById = new Map(bankRows.map(row => [row.id, row]));
  const taggedByIndex = new Map(mistakes.flatMap(mistake => {
    const bank = bankById.get(mistake.id);
    if (JSON.stringify(bank?.options) !== JSON.stringify(mistake.options)) return [];
    const distractors = (bank?.distractorMap as DistractorEntryShape[] | null) ?? [];
    const tagged = distractors.find(entry =>
      entry.kind === "misconception" && entry.misconceptionKoId && mistake.submitted.includes(entry.optionIndex));
    return tagged?.misconceptionKoId ? [[mistake.index, { ...tagged, misconceptionKoId: tagged.misconceptionKoId }] as const] : [];
  }));
  const misconceptionIds = [...new Set([...taggedByIndex.values()].map(entry => entry.misconceptionKoId))];
  const misconceptionRows = misconceptionIds.length
    ? await db.select({ id: knowledgeObjects.id, title: knowledgeObjects.title, content: knowledgeObjects.content })
      .from(knowledgeObjects).where(inArray(knowledgeObjects.id, misconceptionIds))
    : [];
  const misconceptions = new Map(misconceptionRows.map(ko => [ko.id, ko]));


  const toInsert: Array<{ index: number; payload: LocalizedFeedback }> = [];
  const pending = [];
  for (const mistake of mistakes) {
    const bank = bankById.get(mistake.id);
    const reviewHref = await getReviewHref(courseId, bank?.conceptName ?? null);
    const fallback: LocalizedFeedback = {
      version: FEEDBACK_VERSION,
      ...fallbackFeedbackText("id"),
      translations: { en: fallbackFeedbackText("en") },
      reviewHref,
    };

    const tagged = taggedByIndex.get(mistake.index);
    if (tagged) {
      const ko = misconceptions.get(tagged.misconceptionKoId);
      const correctId = mistake.correct.map(index => mistake.options[index]).filter(Boolean);
      const englishOptions = mistake.english?.options;
      const correctEn = englishOptions?.length === mistake.options.length
        ? mistake.correct.map(index => englishOptions[index]).filter(Boolean)
        : [];
      toInsert.push({ index: mistake.index, payload: {
        ...fallback,
        whyWrong: ko ? firstSentences(ko.content) || fallback.whyWrong : fallback.whyWrong,
        misconceptionName: ko?.title || tagged.label || null,
        correctApproach: correctId.length ? [`Jawaban yang benar: ${correctId.join(", ")}`] : [],
        translations: { en: {
          ...fallback.translations.en,
          whyWrong: "This choice reflects a common misunderstanding of the concept.",
          correctApproach: correctEn.length === mistake.correct.length ? [`Correct answer: ${correctEn.join(", ")}`] : [],
        } },
      } });
      continue;
    }

    // The cache holds question/choice explanations shared only for identical
    // question content, answer evidence, language contract, and course.
    const input = {
      questionId: mistake.id,
      prompt: mistake.prompt,
      options: mistake.options,
      correctIndices: mistake.correct,
      submittedIndices: JSON.parse(normalizeAnswer(mistake.submitted)) as number[],
      explanation: mistake.explanation,
      concept: bank?.conceptName,
      english: mistake.english,
    };
    const cacheKey = `feedback:v${FEEDBACK_VERSION}:${getAnswerHash(JSON.stringify([courseId, input]))}`;
    const cached = localizedFeedbackSchema.safeParse(await kvGet<unknown>(cacheKey));
    if (cached.success) {
      toInsert.push({ index: mistake.index, payload: { ...cached.data, reviewHref } });
    } else {
      pending.push({ mistake, input, cacheKey, fallback });
    }
  }

  const batchSize = 6;
  for (let offset = 0; offset < pending.length; offset += batchSize) {
    const batch = pending.slice(offset, offset + batchSize);
    try {
      if (process.env.MOCK_GEMINI === "true") {
        toInsert.push(...batch.map(({ mistake, fallback }) => ({ index: mistake.index, payload: fallback })));
        continue;
      }
      const { response } = await generateContentWithFallback({
        userId: attempt.studentId,
        useCase: USE_CASES.MISTAKE_FEEDBACK,
        contents: `You are Zyra, Zyx Academy's study assistant. Explain each choice error constructively.
Return one JSON array item per input question, keyed by questionId.
Write whyWrong, optional misconceptionName and up to 3 correctApproach steps in Indonesian.
Write the same feedback in English under translations.en. Paraphrase any evidence from the other language and preserve the math.
Give hints based on the supplied question. Avoid quoting correct answers or copying the provided explanation.
Input questions: ${JSON.stringify(batch.map(({ input }) => input))}`,
        config: {
          responseMimeType: "application/json",
          maxOutputTokens: 4096,
          responseSchema: {
            type: "ARRAY",
            items: {
              ...providerFeedbackText,
              properties: {
                ...providerFeedbackText.properties,
                questionId: { type: "STRING" },
                translations: { type: "OBJECT", properties: { en: providerFeedbackText }, required: ["en"] },
              },
              required: [...providerFeedbackText.required, "questionId", "translations"],
            },
          },
        },
      });

      const output = generatedFeedbackSchema.array().parse(parseCompleteJson(response));
      const byId = new Map(output.map(item => [item.questionId, item]));
      if (output.length !== batch.length || batch.some(({ mistake }) => !byId.has(mistake.id))) {
        throw new Error("Mistake feedback did not cover the complete question batch");
      }
      for (const { mistake, cacheKey, fallback } of batch) {
        const { whyWrong, misconceptionName, correctApproach, translations } = byId.get(mistake.id)!;
        const correctOptions = mistake.correct.flatMap(index => [mistake.options[index], mistake.english?.options?.[index]])
          .filter((text): text is string => Boolean(text));
        const safeText = (copy: typeof fallback.translations.en, locale: "id" | "en") => {
          const text = [copy.whyWrong, copy.misconceptionName, ...copy.correctApproach].filter(Boolean).join(" ");
          const protectedExplanation = locale === "en" ? mistake.english?.explanation ?? "" : mistake.explanation;
          return validateTutorOutput(text, { correctOptions, explanationText: protectedExplanation }, "socratic_only").valid
            ? copy : fallbackFeedbackText(locale);
        };
        const payload: LocalizedFeedback = {
          ...fallback,
          ...safeText({ whyWrong, misconceptionName, correctApproach }, "id"),
          translations: { en: safeText(translations.en, "en") },
        };
        await kvPut(cacheKey, payload, 30 * 24 * 3600);
        toInsert.push({ index: mistake.index, payload });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (/429|RESOURCE_EXHAUSTED|quota/i.test(message)) throw err;
      console.error("Mistake feedback generation failed:", err);
      toInsert.push(...batch.map(({ mistake, fallback }) => ({ index: mistake.index, payload: fallback })));
    }
  }

  await db.insert(attemptFeedback).values(toInsert.map(({ index, payload }) => ({
    id: randomUUID(), attemptId, questionIndex: index, payload,
  }))).onConflictDoNothing();
}
