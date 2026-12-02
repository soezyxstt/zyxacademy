import { expect, test } from "bun:test";
import { documentTranslationsSchema, presentFlashcard, studyMarkdown, studyText, validStudyMarkdownTranslation } from "@/lib/study/presentation";

test("the language projection falls back per field and keeps review identity", () => {
  const card = {
    id: "card-1", version: 2, front: "Apa satuannya?", back: "Newton.", explanation: null,
    translations: { en: { front: "What is the unit?", explanation: "The SI unit of force." } },
  };
  expect(presentFlashcard(card, "en")).toEqual({
    id: "card-1", version: 2, front: "What is the unit?", back: "Newton.", explanation: "The SI unit of force.",
  });
  expect(presentFlashcard(card, "id").front).toBe("Apa satuannya?");
  expect(studyText("en", "Bab", { en: { title: " " } }, "title")).toBe("Bab");
  expect(card.front).toBe("Apa satuannya?");
});

test("legacy Markdown translation retains link and image destinations and rejects protected markup", () => {
  const source = "Jika $x<n$, lihat ![gambar](/api/course/figure) dan [bab](/courses/concept).";
  const english = "If $x<n$, see ![figure](/api/course/figure) and the [chapter](/courses/concept).";
  expect(validStudyMarkdownTranslation(source, english)).toBe(true);
  expect(studyMarkdown("en", source, { en: { contentMarkdown: english } }, "contentMarkdown")).toBe(english);
  for (const body of [
    english.replace("/api/course/figure", "/api/other/figure"),
    english.replace("[chapter]", "![chapter]"),
    english + "\n<!--__ZYX_V4_BLOCK_PAYLOAD__:AAAA-->",
    english + "\n<img src=/api/other/figure>",
  ]) expect(studyMarkdown("en", source, { en: { contentMarkdown: body } }, "contentMarkdown")).toBe(source);
  expect(validStudyMarkdownTranslation(source + "\n<!-- visual:graph -->", english)).toBe(false);
  expect(documentTranslationsSchema.safeParse({ en: { title: "Limits", id: "new-id" } }).success).toBe(false);
});
