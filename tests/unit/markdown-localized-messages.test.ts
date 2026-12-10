import { describe, expect, it } from "bun:test";
import idLearning from "@/messages/id/learning.json";
import enLearning from "@/messages/en/learning.json";
import { MARKDOWN_LOCALIZED_MESSAGES } from "@/components/course/markdown-renderer";

describe("markdown localized message parity", () => {
  it("matches messages/id/learning.json and messages/en/learning.json", () => {
    const catalogs = { id: idLearning, en: enLearning } as const;
    for (const locale of ["id", "en"] as const) {
      const embedded = MARKDOWN_LOCALIZED_MESSAGES[locale];
      const catalog = catalogs[locale];
      for (const [key, value] of Object.entries(embedded.markdown)) {
        expect((catalog.markdown as Record<string, unknown>)[key]).toEqual(value);
      }
      for (const [key, value] of Object.entries(embedded.solutionCollection)) {
        expect((catalog.solutionCollection as Record<string, unknown>)[key]).toEqual(value);
      }
    }
  });
});
