import { afterEach, expect, mock, spyOn, test } from "bun:test";
import { db } from "@/db";
import {
  aiQuestionBank, chapters, coursePolicies, courses, distractorProvenance,
  flashcards, flashcardSets, knowledgeObjects, masterTeachingDocuments, questionGenerationRuns,
} from "@/db/schema";
import * as provider from "@/lib/gemini";
import * as vectorSync from "@/lib/vector-sync-dispatch";
import { buildMockGeneratedQuestion, generateQuestionsForKO, generatedQuestionResponseSchema } from "@/lib/question-generator";
import { buildMockGeneratedFlashcards, generateFlashcardsForChapter, generatedFlashcardResponseSchema } from "@/lib/flashcard-generator";
import { parseCompleteJson } from "@/lib/ai/complete-json";
import { localizeAssessmentQuestion } from "@/lib/asesmen/english";
import { presentFlashcard } from "@/lib/study/presentation";

const originalMock = process.env.MOCK_GEMINI;
afterEach(() => {
  mock.restore();
  if (originalMock === undefined) delete process.env.MOCK_GEMINI;
  else process.env.MOCK_GEMINI = originalMock;
});

const ko = {
  id: "ko-density", title: "Massa jenis", conceptName: "Massa jenis", content: "Massa per volume.",
  type: "formula", difficulty: "medium", bloomLevel: "apply", status: "active",
  courseId: "course", chapterId: "chapter", mtdId: "mtd",
} as const;

type FixtureKO = Omit<typeof ko, "id"> & { id: string };

function setupDatabase(kos: readonly FixtureKO[] = [ko]) {
  const data = new Map<unknown, readonly unknown[]>([
    [knowledgeObjects, kos], [courses, [{ id: ko.courseId, title: "Fisika" }]],
    [chapters, [{ id: ko.chapterId, courseId: ko.courseId, title: "Fluida", translations: { en: { title: "Fluids" } } }]],
    [masterTeachingDocuments, [{ id: ko.mtdId, version: 7 }]],
    [coursePolicies, []], [flashcardSets, [{ id: "existing-set" }]],
  ]);
  const writes: Array<{ table: unknown; value: Record<string, unknown> }> = [];

  const select = () => ({ from: (table: unknown) => ({
    where: () => Object.assign(Promise.resolve(data.get(table) ?? []), { for: () => Promise.resolve(data.get(table) ?? []) }),
  }) });
  const insert = (table: unknown) => ({ values: async (value: Record<string, unknown>) => { writes.push({ table, value }); } });
  const update = (table: unknown) => ({ set: (value: Record<string, unknown>) => ({ where: async () => { writes.push({ table, value }); } }) });
  const del = () => ({ where: async () => {} });
  const tx = { select, insert, update, delete: del } as unknown as Parameters<Parameters<typeof db.transaction>[0]>[0];

  spyOn(db, "select").mockImplementation(select as unknown as typeof db.select);
  spyOn(db, "insert").mockImplementation(insert as unknown as typeof db.insert);
  spyOn(db, "update").mockImplementation(update as unknown as typeof db.update);
  const transaction = spyOn(db, "transaction").mockImplementation(async (run) => run(tx));
  spyOn(vectorSync, "dispatchVectorSync").mockResolvedValue();
  return { writes, transaction };
}

const slot = { cognitiveProcess: "apply", reasoningPattern: "direct_computation" } as const;
const bilingualQuestion = buildMockGeneratedQuestion(slot);

test("real KO generator validates the provider shape and keeps English options aligned after critic repair", async () => {
  delete process.env.MOCK_GEMINI;
  const { writes } = setupDatabase();
  const calls: Parameters<typeof provider.generateContentWithFallback>[0][] = [];
  const fake = spyOn(provider, "generateContentWithFallback").mockImplementation(async (params) => {
    calls.push(params);
    let text: string;
    if (calls.length === 1) text = JSON.stringify(bilingualQuestion);
    else {
      const correct = Number(String(params.contents).match(/\[Option (\d)\]: (?:Pernyataan yang menjelaskan makna konsep|A statement that describes what the concept means)/)?.[1]);
      expect(Number.isInteger(correct)).toBe(true);
      text = JSON.stringify({ solvedOptionIndex: calls.length === 2 ? (correct + 1) % 4 : correct, solverConfidence: 0.99, reasoningSummary: "Checked the possible definitions." });
    }
    return { response: { text, finishReason: "STOP" }, modelUsed: "fixture", viaGateway: true };
  });

  const result = await generateQuestionsForKO(ko.id, false, "tutor");
  expect(result).toEqual({ success: true, insertedCount: 1, errors: [] });
  expect(fake).toHaveBeenCalledTimes(4);
  expect(calls[0].config?.responseSchema).toEqual(generatedQuestionResponseSchema);
  expect(calls[3].contents).toContain(bilingualQuestion.english.prompt);
  expect(writes.find(write => write.table === questionGenerationRuns)?.value.promptVersion).toBe("3.0");

  const rows = writes.filter(write => write.table === aiQuestionBank);
  expect(rows).toHaveLength(1);
  expect(rows[0].value.reviewStatus).toBe("generated");
  const record = rows[0].value as { prompt: string; options: string[]; correctIndices: number[]; english: { prompt: string; options: string[]; explanation: string }; explanation: string };
  const english = localizeAssessmentQuestion(record, "en");
  const order = record.options.map(text => bilingualQuestion.options.find(option => option.text === text)!);
  expect(english.options).toEqual(order.map(option => option.englishText));
  expect(english.correctIndices).toEqual([order.findIndex(option => option.isCorrect)]);
  const provenance = writes.filter(write => write.table === distractorProvenance);
  expect(provenance).toHaveLength(3);
  for (const { value } of provenance) {
    expect(value.stableOptionId).toBe(order[Number(value.optionIndex)].id);
  }
});

test.each([false, true])("flags a shuffled English answer mismatch after bounded repair (Indonesian repair: %s)", async (repairBase) => {
  delete process.env.MOCK_GEMINI;
  const { writes } = setupDatabase();
  const [correct, distractor] = bilingualQuestion.options;
  const mistranslated = {
    ...bilingualQuestion,
    options: [
      { ...correct, englishText: distractor.englishText },
      { ...distractor, englishText: correct.englishText },
      ...bilingualQuestion.options.slice(2),
    ],
  };
  let idChecks = 0;
  let enChecks = 0;
  const fake = spyOn(provider, "generateContentWithFallback").mockImplementation(async request => {
    const prompt = String(request.contents);
    let answer: unknown = mistranslated;
    if (prompt.includes("QUESTION STEM:")) {
      const english = prompt.includes(mistranslated.english.prompt);
      expect(prompt).not.toContain(mistranslated.english.explanation);
      expect(prompt).not.toContain(mistranslated.explanation);
      const solvedIndex = Number(prompt.match(/\[Option (\d)\]: (?:Pernyataan yang menjelaskan makna konsep|A statement that describes what the concept means)/)?.[1]);
      expect(Number.isInteger(solvedIndex)).toBe(true);
      if (english) enChecks++;
      else idChecks++;
      const solvedOptionIndex = !english && repairBase && idChecks === 1 ? (solvedIndex + 1) % 4 : solvedIndex;
      answer = { solvedOptionIndex, solverConfidence: 0.99, reasoningSummary: "Checked the possible definitions." };
    }
    return { response: { text: JSON.stringify(answer), finishReason: "STOP" }, modelUsed: "fixture", viaGateway: true };
  });

  expect((await generateQuestionsForKO(ko.id, false, "tutor")).insertedCount).toBe(1);
  expect(fake).toHaveBeenCalledTimes(4);
  expect(idChecks).toBe(repairBase ? 2 : 1);
  expect(enChecks).toBe(repairBase ? 1 : 2);
  expect(writes.find(write => write.table === aiQuestionBank)?.value).toMatchObject({
    reviewStatus: "flagged", qualityScore: 0,
  });
});

test("KO generator mock never dispatches the provider and saves both languages", async () => {
  delete process.env.MOCK_GEMINI;
  const { writes } = setupDatabase();
  const fake = spyOn(provider, "generateContentWithFallback").mockRejectedValue(new Error("unexpected provider call"));
  expect((await generateQuestionsForKO(ko.id, true, "tutor")).insertedCount).toBe(1);
  expect(fake).not.toHaveBeenCalled();
  expect(writes.filter(write => write.table === aiQuestionBank)).toHaveLength(1);
  expect(writes.find(write => write.table === aiQuestionBank)?.value.english).toMatchObject({
    prompt: expect.stringContaining("What is meant"),
    options: expect.arrayContaining(["A statement that describes what the concept means."]),
  });
});

test("invalid or truncated question responses never touch the question transaction", async () => {
  delete process.env.MOCK_GEMINI;
  const { transaction } = setupDatabase();
  const fake = spyOn(provider, "generateContentWithFallback");
  for (const response of [
    { text: JSON.stringify(bilingualQuestion), finishReason: "MAX_TOKENS" },
    { text: JSON.stringify({ ...bilingualQuestion, english: undefined }), finishReason: "STOP" },
    { text: JSON.stringify({ ...bilingualQuestion, english: { ...bilingualQuestion.english, explanation: "Option A is correct." } }), finishReason: "STOP" },
    { text: JSON.stringify({ ...bilingualQuestion, options: bilingualQuestion.options.map(option => ({ ...option, englishText: "Duplicate" })) }), finishReason: "STOP" },
    { text: JSON.stringify({ ...bilingualQuestion, options: bilingualQuestion.options.map(option => ({ ...option, id: "opt_0" })) }), finishReason: "STOP" },
  ]) {
    fake.mockResolvedValue({ response, modelUsed: "fixture", viaGateway: true });
    expect((await generateQuestionsForKO(ko.id, false, "tutor")).insertedCount).toBe(0);
  }
  expect(transaction).not.toHaveBeenCalled();
});

test("real and mock flashcard generation persist one localized row per card and retire old cards", async () => {
  const { writes } = setupDatabase();
  const cards = buildMockGeneratedFlashcards(ko);
  const fake = spyOn(provider, "generateContentWithFallback").mockResolvedValue({ response: { text: JSON.stringify(cards), finishReason: "STOP" }, modelUsed: "fixture", viaGateway: true });
  delete process.env.MOCK_GEMINI;
  expect(await generateFlashcardsForChapter(ko.chapterId, "tutor")).toBe(cards.length);
  expect(fake).toHaveBeenCalledWith(expect.objectContaining({ config: expect.objectContaining({ responseSchema: generatedFlashcardResponseSchema }) }));
  const inserted = writes.filter(write => write.table === flashcards && write.value.front);
  expect(inserted).toHaveLength(cards.length);
  expect(writes.some(write => write.table === flashcards && write.value.status === "retired")).toBe(true);
  const card = { ...cards[0], explanation: cards[0].explanation ?? null };
  expect(inserted[0].value).toMatchObject({ setId: "existing-set", koId: ko.id, front: card.front, back: card.back, translations: card.translations });
  expect(presentFlashcard(card, "en").front).toBe(card.translations.en.front);

  process.env.MOCK_GEMINI = "true";
  expect(await generateFlashcardsForChapter(ko.chapterId, "tutor")).toBe(cards.length);
  expect(fake).toHaveBeenCalledTimes(1);
});

test("incomplete flashcard payloads leave the existing set untouched", async () => {
  delete process.env.MOCK_GEMINI;
  const { transaction } = setupDatabase();
  const [card] = buildMockGeneratedFlashcards(ko);
  const fake = spyOn(provider, "generateContentWithFallback");
  for (const response of [
    { text: JSON.stringify([card]).slice(0, -1), finishReason: "STOP" },
    { text: JSON.stringify([{ ...card, explanation: "Petunjuk." }]), finishReason: "STOP" },
    { text: JSON.stringify([{ ...card, koId: "another-ko" }]), finishReason: "STOP" },
  ]) {
    fake.mockResolvedValue({ response, modelUsed: "fixture", viaGateway: true });
    await expect(generateFlashcardsForChapter(ko.chapterId, "tutor")).rejects.toThrow();
  }
  expect(transaction).not.toHaveBeenCalled();
  expect(parseCompleteJson({ text: "```json\n[1]\n```", finishReason: "completed" })).toEqual([1]);
});

test("a failed later flashcard batch leaves all prior cards active", async () => {
  delete process.env.MOCK_GEMINI;
  const kos = Array.from({ length: 5 }, (_, index) => ({ ...ko, id: `ko-${index}` }));
  const { transaction } = setupDatabase(kos);
  const fake = spyOn(provider, "generateContentWithFallback")
    .mockResolvedValueOnce({ modelUsed: "fixture", viaGateway: true, response: { text: JSON.stringify(kos.slice(0, 4).flatMap(buildMockGeneratedFlashcards)), finishReason: "STOP" } })
    .mockResolvedValueOnce({ modelUsed: "fixture", viaGateway: true, response: { text: JSON.stringify(buildMockGeneratedFlashcards(kos[4])), finishReason: "MAX_TOKENS" } });
  await expect(generateFlashcardsForChapter(ko.chapterId, "tutor")).rejects.toThrow("did not complete");
  expect(fake).toHaveBeenCalledTimes(2);
  expect(transaction).not.toHaveBeenCalled();
});
