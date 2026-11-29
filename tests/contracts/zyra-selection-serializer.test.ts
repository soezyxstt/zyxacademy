import { describe, expect, test } from "bun:test";
import {
  sanitizeKatexInHtml,
  normalizeCleanMathText,
  determineSuggestedIntent,
  extractContextFromContainer,
  extractZyraSelection,
} from "@/lib/zyra/selection-serializer";

describe("Zyra Selection Serializer Contracts", () => {
  test.each(["same block", "cross block", "reverse cross block"])("keeps the first source anchor for a %s selection", (kind) => {
    const originalNode = Object.getOwnPropertyDescriptor(globalThis, "Node");
    // The serializer only needs node constants and a cloned text fragment here.
    // Keep range order separate from Selection.anchorNode to cover reverse drags.
    Object.defineProperty(globalThis, "Node", { configurable: true, value: { TEXT_NODE: 3, ELEMENT_NODE: 1, DOCUMENT_FRAGMENT_NODE: 11 } });
    try {
      const heading = { innerHTML: "Bilangan real" };
      const article = { closest: () => null, querySelector: () => heading, parentElement: null };
      const anchor = { getAttribute: (key: string) => key === "data-article-block-id" ? "real-1" : null };
      const source = {
        getAttribute: (key: string) => key === "data-block-type" ? "explanation" : null,
        closest: (selector: string): unknown => selector.includes("data-article-block-id") ? anchor
          : selector.includes("data-block-type") ? source
          : selector.includes("data-section-slug") ? article : null,
        querySelector: () => null,
        classList: { contains: () => false },
        innerHTML: "Bilangan real mencakup bilangan rasional dan irasional.",
        parentElement: article,
      };
      const start = { nodeType: 3, nodeValue: "Bilangan real", parentElement: source };
      const end = { nodeType: 3, nodeValue: "Garis bilangan", parentElement: article };
      const crossBlock = kind !== "same block";
      const selectedText = crossBlock ? "Bilangan real mencakup dua jenis. Garis bilangan." : "Bilangan real mencakup dua jenis.";
      const range = {
        startContainer: start,
        endContainer: crossBlock ? end : start,
        commonAncestorContainer: crossBlock ? article : start,
        cloneContents: () => ({ nodeType: 11, childNodes: [{ nodeType: 3, nodeValue: selectedText }] }),
      };
      const selection = { rangeCount: 1, isCollapsed: false, anchorNode: kind === "reverse cross block" ? end : start, getRangeAt: () => range };
      const result = extractZyraSelection(selection as unknown as Selection, "Dasar bilangan");
      expect(result).toMatchObject({
        blockId: "real-1", cleanText: selectedText, blockType: "explanation",
        surroundingText: "Bilangan real mencakup bilangan rasional dan irasional.",
        sectionTitle: "Bilangan real", chapterTitle: "Dasar bilangan",
      });
    } finally {
      if (originalNode) Object.defineProperty(globalThis, "Node", originalNode);
      else Reflect.deleteProperty(globalThis, "Node");
    }
  });

  test("anchors a nested additional example to its stable outer block", () => {
    const outer = { getAttribute: (key: string) => key === "data-article-block-id" ? "second-example" : null };
    const semantic = {
      getAttribute: (key: string) => key === "data-block-type" ? "worked_example" : null,
      querySelector: () => null, classList: { contains: () => false },
      innerHTML: "Periksa contoh kedua.", parentElement: null,
    };
    const selected = {
      getAttribute: () => null,
      closest: (selector: string) => selector.includes("data-article-block-id") ? outer : selector.includes("data-block-type") ? semantic : null,
    };
    expect(extractContextFromContainer(selected as unknown as Node)).toMatchObject({
      blockId: "second-example", blockType: "worked_example", surroundingText: "Periksa contoh kedua.",
    });
  });
  test("normalizes whitespace and LaTeX delimiters cleanly", () => {
    const raw = "  Untuk   $ P(x) = x^2 - 5x + 6 $ ,   tentukan akar   ";
    const cleaned = normalizeCleanMathText(raw);
    expect(cleaned).toBe("Untuk $P(x) = x^2 - 5x + 6$, tentukan akar");
  });

  test("determines suggested intent based on word count, math, and block type", () => {
    // 1-3 words: definition intent
    expect(determineSuggestedIntent("Diskriminan", false, 1)).toBe("define");
    expect(determineSuggestedIntent("Faktor linear", false, 2)).toBe("define");

    // Math equation step or worked example: step by step
    expect(
      determineSuggestedIntent("D = (-5)^2 - 4(1)(6) = 1 > 0", true, 6, "worked_example")
    ).toBe("step_by_step");

    // Conceptual statements / long paragraphs: intuition
    expect(
      determineSuggestedIntent(
        "Polinom pangkat empat ditambah satu tidak memiliki akar real pada bidang Kartesius.",
        false,
        11,
        "explanation"
      )
    ).toBe("intuition");
  });

  test("replaces KaTeX HTML structure with single LaTeX formula, eliminating duplicate MathML and HTML spans", () => {
    const katexHtml = `
      <p>
        Untuk
        <span class="katex">
          <span class="katex-mathml">
            <math xmlns="http://www.w3.org/1999/xhtml">
              <semantics>
                <mrow><mi>P</mi><mo stretchy="false">(</mo><mi>x</mi><mo stretchy="false">)</mo></mrow>
                <annotation encoding="application/x-tex">P(x) = x^2 - 5x + 6</annotation>
              </semantics>
            </math>
          </span>
          <span class="katex-html" aria-hidden="true">
            <span class="base">
              <span class="mord mathnormal">P</span>
              <span class="mopen">(</span>
              <span class="mord mathnormal">x</span>
              <span class="mclose">)</span>
              <span class="mspace"></span>
              <span class="mrel">=</span>
            </span>
          </span>
        </span>
        tentukan faktor.
      </p>
    `;

    const text = sanitizeKatexInHtml(katexHtml);
    expect(text).toBe("Untuk $P(x) = x^2 - 5x + 6$ tentukan faktor.");
    // Crucially: no duplicated "P ( x ) = x 2 − 5 x + 6 P(x)=x 2 −5x+6"
    expect(text).not.toContain("P ( x ) =");
  });
});

