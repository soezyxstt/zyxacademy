import { expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { aiQuestionBank, auditMutasi, courses, mataKuliah, pembahasanSoal, pengguna, soal, user } from "@/db/schema";
import { assessmentQuestionEnglishRevision, updateAssessmentQuestionEnglish } from "@/lib/asesmen/question-english-write";
import { asAppTestTransaction, createPostgresTestDb } from "../helpers/postgres";

test("translates a reference question and its existing solution without changing the source or grading identity", async () => {
  const { client, testDb } = await createPostgresTestDb();
  const actorId = "english-editor";
  const courseId = "english-course";
  const id = "published-source-question";
  const solutionId = "published-source-solution";
  const base = { prompt: "Pilih air.", options: ["Air", "Minyak"], explanation: "Air adalah jawaban yang benar." };
  const optionSnapshot = base.options.map((text, index) => ({ id: `option-${index}`, text, isCorrect: index === 0 }));
  const english = { prompt: "Select water.", options: ["Water", null], explanation: "Water is the correct answer." };
  try {
    await testDb.insert(user).values({ id: actorId, name: "Editor", email: "editor@example.test" });
    await testDb.insert(pengguna).values({ id: actorId });
    await testDb.insert(courses).values({ id: courseId, title: "Kimia", category: "Kimia" });
    await testDb.insert(mataKuliah).values({ id: "english-canonical-course", code: "ENG", title: "Kimia", legacyCourseId: courseId });
    await testDb.insert(soal).values({
      id, mataKuliahId: "english-canonical-course", questionType: "multiple_choice",
      prompt: base.prompt, optionsSnapshot: optionSnapshot, difficulty: "easy", cognitiveLevel: "remember",
      reasoningPattern: "identify", origin: "historical_reference", status: "published", generationHash: "source-hash",
      creatorId: actorId, version: 2,
    });
    await testDb.insert(aiQuestionBank).values({ id, courseId, ...base, correctIndices: [0], reviewStatus: "published", origin: "historical_reference" });
    await testDb.insert(pembahasanSoal).values({
      id: solutionId, soalId: id, version: 4, content: base.explanation,
      creatorId: actorId, generationHash: "solution-hash", status: "published",
    });

    const original = assessmentQuestionEnglishRevision(base);
    const saved = await testDb.transaction((tx) => updateAssessmentQuestionEnglish(asAppTestTransaction(tx), id, actorId, english, original));
    expect(saved).toEqual({ id, english });
    const [canonical] = await testDb.select().from(soal).where(eq(soal.id, id));
    const [compatibility] = await testDb.select().from(aiQuestionBank).where(eq(aiQuestionBank.id, id));
    const [solution] = await testDb.select().from(pembahasanSoal).where(eq(pembahasanSoal.id, solutionId));
    expect(canonical).toMatchObject({ id, version: 2, prompt: base.prompt, optionsSnapshot: optionSnapshot, generationHash: "source-hash", status: "published", english });
    expect(compatibility).toMatchObject({ id, ...base, correctIndices: [0], origin: "historical_reference", english });
    expect(solution).toMatchObject({ id: solutionId, version: 4, content: base.explanation, generationHash: "solution-hash", english: { explanation: english.explanation } });
    expect(await testDb.select().from(auditMutasi).where(eq(auditMutasi.entityId, id))).toHaveLength(1);

    await expect(testDb.transaction((tx) => updateAssessmentQuestionEnglish(asAppTestTransaction(tx), id, actorId, null, original)))
      .rejects.toThrow("ASSESSMENT_ENGLISH_REVISION_CONFLICT");
    const revised = assessmentQuestionEnglishRevision({ ...base, english });
    expect(await testDb.transaction((tx) => updateAssessmentQuestionEnglish(asAppTestTransaction(tx), id, actorId, null, revised)))
      .toEqual({ id, english: null });
    const [cleared] = await testDb.select({ id: soal.id, english: soal.english }).from(soal).where(eq(soal.id, id));
    expect(cleared).toEqual({ id, english: null });
  } finally {
    await client.close();
  }
}, 60_000);
