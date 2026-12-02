import { db } from "@/db";
import {
  courses,
  chapters,
  knowledgeObjects,
  masterTeachingDocuments,
  flashcardSets,
  flashcards,
} from "@/db/schema";
import { generateContentWithFallback } from "@/lib/gemini";
import { USE_CASES } from "@/lib/ai-router";
import { eq, and } from "drizzle-orm";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { parseCompleteJson } from "@/lib/ai/complete-json";
import { validStudyMarkdownTranslation } from "@/lib/study/presentation";
import { validateKaTeXInString } from "@/lib/question-validator";


// ==========================================
// ZOD SCHEMAS FOR GEMINI VALIDATION
// ==========================================

const FLASHCARD_GENERATION_VERSION = "2.0";
const flashcardText = z.string().trim().min(1).max(10_000);
const flashcardExplanation = z.string().trim().min(1).max(20_000).optional();

export const GeneratedFlashcardSchema = z.object({
  koId: z.string().trim().min(1),
  front: flashcardText,
  back: flashcardText,
  explanation: flashcardExplanation,
  translations: z.object({
    en: z.object({ front: flashcardText, back: flashcardText, explanation: flashcardExplanation }),
  }),
  cardType: z.enum([
    "definition",
    "formula",
    "parameter_recognition",
    "derivation",
    "cloze",
    "misconception",
    "engineering_application",
  ]),
  /** EIF E4: intrinsic recall difficulty 1 (easy) .. 5 (hard). Defaults from KO difficulty. */
  recallDifficulty: z.number().int().min(1).max(5).optional(),
}).superRefine((card, context) => {
  for (const field of ["front", "back", "explanation"] as const) {
    const canonical = card[field];
    const english = card.translations.en[field];
    if (canonical === undefined && english === undefined) continue;
    if (!canonical || !english || !validStudyMarkdownTranslation(canonical, english)) {
      context.addIssue({ code: "custom", path: ["translations", "en", field], message: "Provide matching bilingual content with the same Markdown destinations" });
      continue;
    }
    for (const text of [canonical, english]) {
      for (const message of validateKaTeXInString(text)) {
        context.addIssue({ code: "custom", path: [field], message });
      }
    }
  }
});

/** EIF E4: prior recall difficulty seeded from a KO's authoring difficulty. */
export function difficultyPriorFromKO(koDifficulty: "easy" | "medium" | "hard" | undefined): number {
  if (koDifficulty === "easy") return 2;
  if (koDifficulty === "hard") return 4;
  return 3;
}

export const GeneratedFlashcardListSchema = z.array(GeneratedFlashcardSchema).min(1);
export type GeneratedFlashcard = z.infer<typeof GeneratedFlashcardSchema>;

export const generatedFlashcardResponseSchema = {
  type: "ARRAY",
  items: {
    type: "OBJECT",
    properties: {
      koId: { type: "STRING" },
      front: { type: "STRING" },
      back: { type: "STRING" },
      explanation: { type: "STRING" },
      translations: {
        type: "OBJECT",
        properties: {
          en: {
            type: "OBJECT",
            properties: {
              front: { type: "STRING" },
              back: { type: "STRING" },
              explanation: { type: "STRING" },
            },
            required: ["front", "back"],
          },
        },
        required: ["en"],
      },
      cardType: { type: "STRING", enum: GeneratedFlashcardSchema.shape.cardType.options },
      recallDifficulty: { type: "INTEGER", minimum: 1, maximum: 5 },
    },
    required: ["koId", "front", "back", "translations", "cardType"],
  },
};

// ==========================================
// GEMINI PROMPT BUILDER
// ==========================================

export function buildFlashcardPrompt(
  courseTitle: string,
  chapterTitle: string,
  kos: (typeof knowledgeObjects.$inferSelect)[]
): string {
  const formattedKOs = kos
    .map(
      ko => `KO ID: ${ko.id}
Type: ${ko.type}
Title: ${ko.title}
Concept Name: ${ko.conceptName}
Content: ${ko.content}`
    )
    .join("\n\n-----------------\n\n");

  return `You are an expert curriculum editor in physics and engineering. Generate active recall flashcards from the following list of Knowledge Objects (KOs) matching the Course and Chapter details:

COURSE: ${courseTitle}
CHAPTER: ${chapterTitle}

INPUT KNOWLEDGE OBJECTS:
${formattedKOs}

Extract flashcards matching the following types:
1. "definition": Explain key terms.
2. "formula": State the math equation and parameter details.
3. "parameter_recognition": Ask to identify a specific variable symbol, units, and name inside a formula.
4. "derivation": Explain the steps to derive a math relationship.
5. "cloze": Fill-in-the-blank statements targeting physical principles.
6. "misconception": Prompt to confront a misconception myth and explain why it is wrong.
7. "engineering_application": Detail real-world components or systems using this concept.

Output a JSON array containing objects matching this schema:
[
  {
    "koId": "[Exact KO ID associated with this content]",
    "front": "[Front side text prompt]",
    "back": "[Back side text answer containing details/formulas]",
    "explanation": "[Optional Indonesian hint or summary context]",
    "translations": {
      "en": { "front": "[English question]", "back": "[English answer]", "explanation": "[English hint, if included in Indonesian]" }
    },
    "cardType": "[one of: definition, formula, parameter_recognition, derivation, cloze, misconception, engineering_application]",
    "recallDifficulty": "[integer 1..5: how hard this card is to recall, 1 trivial, 5 very hard]"
  }
]

Format instructions:
- Return 1 to 3 cards for each input KO. Keep each card focused on one recall target.
- Write the top-level front, back and optional explanation in Indonesian. Write all translations.en text in English.
- Use the same facts, numbers, formulas, units, and formatting in both languages. Supply the explanation in both languages or omit it from both.
- Ensure all LaTeX expressions are centered or wrapped using standard delimiters ($ for inline, $$ for blocks).
- Every card must link back to its correct input "koId".
- Do not output markdown code fences (like \`\`\`json). Output raw, parseable JSON text only.`;
}

export function validateGeneratedFlashcardBatch(output: unknown, koIds: string[]): GeneratedFlashcard[] {
  const cards = GeneratedFlashcardListSchema.parse(output);
  const counts = new Map(koIds.map(id => [id, 0]));
  for (const { koId } of cards) {
    const count = counts.get(koId);
    if (count === undefined) throw new Error("Flashcard references an out-of-batch Knowledge Object");
    counts.set(koId, count + 1);
  }
  if ([...counts.values()].some(count => count < 1 || count > 3)) {
    throw new Error("Flashcard batch must include 1 to 3 cards for every input Knowledge Object");
  }
  return cards;
}

export function buildMockGeneratedFlashcards(ko: Pick<typeof knowledgeObjects.$inferSelect, "id" | "type">): GeneratedFlashcard[] {
  function card(cardType: GeneratedFlashcard["cardType"], front: string, back: string, frontEn: string, backEn: string): GeneratedFlashcard {
    return { koId: ko.id, cardType, front, back, translations: { en: { front: frontEn, back: backEn } } };
  }

  switch (ko.type) {
    case "definition":
      return [
        card("definition", "Apa yang dimaksud dengan massa jenis?", "Massa per satuan volume.", "What is density?", "Mass per unit volume."),
        card("cloze", "Massa per satuan volume disebut ___.", "Massa jenis.", "Mass per unit volume is called ___.", "Density."),
      ];
    case "formula":
      return [
        card("formula", "Apa rumus massa jenis?", "$\\rho = \\frac{m}{V}$", "What is the formula for density?", "$\\rho = \\frac{m}{V}$"),
        card("parameter_recognition", "Apa satuan SI untuk massa jenis?", "$\\mathrm{kg/m^3}$", "What is the SI unit of density?", "$\\mathrm{kg/m^3}$"),
        card("derivation", "Bagaimana cara memperoleh massa dari massa jenis?", "Kalikan massa jenis dengan volume.", "How do you find mass from density?", "Multiply the density by the volume."),
      ];
    case "misconception":
      return [card("misconception", "Apakah benda yang lebih berat selalu lebih rapat?", "Tidak. Massa jenis bergantung pada massa dan volume.", "Is a heavier object always denser?", "No. Density depends on both mass and volume.")];
    default:
      return [card("engineering_application", "Mengapa massa jenis penting saat memilih bahan rangka?", "Massa jenis menentukan massa komponen pada volume yang sama.", "Why does density matter when selecting a frame material?", "Density determines component mass at a given volume.")];
  }
}

// ==========================================
// PIPELINE GENERATOR SERVICE
// ==========================================

export async function generateFlashcardsForChapter(chapterId: string, userId?: string): Promise<number> {
  // 1. Fetch chapter
  const [chapterRecord] = await db
    .select()
    .from(chapters)
    .where(eq(chapters.id, chapterId));

  if (!chapterRecord) {
    throw new Error(`Chapter not found with ID: ${chapterId}`);
  }

  // 2. Fetch parent course
  const [courseRecord] = await db
    .select()
    .from(courses)
    .where(eq(courses.id, chapterRecord.courseId));

  if (!courseRecord) {
    throw new Error(`Course not found for chapter ID: ${chapterId}`);
  }

  // 3. Fetch constituent KOs
  const activeKOs = await db
    .select()
    .from(knowledgeObjects)
    .where(
      and(
        eq(knowledgeObjects.chapterId, chapterId),
        eq(knowledgeObjects.status, "active")
      )
    );

  if (activeKOs.length === 0) {
    throw new Error(`No active Knowledge Objects found for Chapter: ${chapterId}`);
  }

  const mtdId = activeKOs[0].mtdId;
  const [mtdRecord] = await db
    .select()
    .from(masterTeachingDocuments)
    .where(eq(masterTeachingDocuments.id, mtdId));

  if (!mtdRecord) {
    throw new Error(`Source MTD not found: ${mtdId}`);
  }

  const mock = process.env.MOCK_GEMINI === "true";
  const activeKOsSorted = [...activeKOs].sort((a, b) => a.id.localeCompare(b.id));
  const generationHash = createHash("sha256").update(JSON.stringify([
    FLASHCARD_GENERATION_VERSION, mock, courseRecord.title, chapterRecord.title, mtdId, mtdRecord.version,
    activeKOsSorted.map(({ id, title, conceptName, type, content, difficulty }) => [id, title, conceptName, type, content, difficulty]),
  ])).digest("hex");

  // Validate each complete batch before opening the set replacement transaction.
  const cardsToInsert: GeneratedFlashcard[] = [];
  const batchSize = 4;
  for (let offset = 0; offset < activeKOsSorted.length; offset += batchSize) {
    const batch = activeKOsSorted.slice(offset, offset + batchSize);
    let output: unknown;
    if (mock) {
      output = batch.flatMap(buildMockGeneratedFlashcards);
    } else {
      const { response } = await generateContentWithFallback({
        userId,
        useCase: USE_CASES.FLASHCARD_GEN,
        contents: buildFlashcardPrompt(courseRecord.title, chapterRecord.title, batch),
        config: {
          responseMimeType: "application/json",
          responseSchema: generatedFlashcardResponseSchema,
          maxOutputTokens: 4096,
        },
      });
      output = parseCompleteJson(response);
    }
    cardsToInsert.push(...validateGeneratedFlashcardBatch(output, batch.map(({ id }) => id)));
  }

  // 5. Commit to database
  return await db.transaction(async tx => {
    await tx.select({ id: chapters.id }).from(chapters).where(eq(chapters.id, chapterId)).for("update");

    // Find or create flashcard set
    const [existingSet] = await tx
      .select()
      .from(flashcardSets)
      .where(eq(flashcardSets.chapterId, chapterId));

    let setId = "";
    if (existingSet) {
      setId = existingSet.id;
      await tx
        .update(flashcardSets)
        .set({
          isStale: false,
          generationHash,
          sourceMtdId: mtdId,
          sourceMtdVersion: mtdRecord.version,
          updatedAt: new Date(),
        })
        .where(eq(flashcardSets.id, setId));
    } else {
      setId = `fc-set-${randomUUID()}`;
      await tx.insert(flashcardSets).values({
        id: setId,
        courseId: chapterRecord.courseId,
        chapterId,
        sourceMtdId: mtdId,
        sourceMtdVersion: mtdRecord.version,
        isStale: false,
        generationHash,
        title: `Kartu belajar: ${chapterRecord.title}`,
        translations: {
          en: { title: `Flashcards: ${chapterRecord.translations?.en.title ?? chapterRecord.title}` },
        },
        status: "draft",
      });
    }

    // Retire superseded cards so existing study history keeps its original references.
    await tx.update(flashcards).set({ status: "retired" })
      .where(and(eq(flashcards.setId, setId), eq(flashcards.status, "active")));

    // E4: map koId -> authoring difficulty for the recall-difficulty prior.
    const koDifficulty = new Map(activeKOs.map((k) => [k.id, k.difficulty]));

    // Insert new cards
    for (const card of cardsToInsert) {
      const recallDifficulty = Math.max(
        1,
        Math.min(5, card.recallDifficulty ?? difficultyPriorFromKO(koDifficulty.get(card.koId))),
      );
      await tx.insert(flashcards).values({
        id: `fc-${randomUUID()}`,
        setId,
        koId: card.koId,
        front: card.front,
        back: card.back,
        explanation: card.explanation,
        translations: card.translations,
        status: "active",
        metadata: { cardType: card.cardType, recallDifficulty },
      });
    }

    return cardsToInsert.length;
  });
}
