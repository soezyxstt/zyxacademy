import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Spec } from "@json-render/core";
import { createElement, Fragment } from "react";
import { AssessmentUiRenderer } from "@/components/course/assessment-ui-sdk/assessment-ui-renderer";
import { MarkdownRenderer } from "@/components/course/markdown-renderer";
import { findAssessmentLeakKeys, sanitizeQuizPromptUi, serializeStudentQuizAttempt } from "@/lib/assessment-serialization";
import type { AssessmentUiSpec } from "@/lib/assessment-ui-sdk/schema";
import { resolveQuizPromptContent } from "@/lib/quiz/player-state";
import { projectQuizPlayerQuestion } from "@/lib/student/assessment-projection";
import { courseDiktatPdfPath } from "@/lib/student/diktat-pdf";
import {
  cleanDocTitle,
  getMaterialHierarchyTier,
} from "@/lib/student/material-hierarchy";
import type { CourseMaterial } from "@/lib/student-course-fixtures";
import { renderWithMessages } from "@/tests/helpers/render-with-messages";

const protectedVisualFields = {
  answerKey: "private answer key",
  correctAnswer: "private correct answer",
  Correct_Answers: ["private correct answers"],
  acceptableAnswers: ["private acceptable answers"],
  acceptedAnswer: "private accepted answer",
  referenceAnswer: "private reference answer",
  expectedAnswer: "private expected answer",
  expectedIndices: [1],
  expectedValue: "private expected value",
  sampleAnswer: "private sample answer",
  model_answer: "private model answer",
  rubric: "private rubric",
  solution: "private solution",
  explanation: "private explanation",
  explanationText: "private stored explanation",
  correct_indices: [42],
  isCorrect: true,
  distractorDetails: { option: "B" },
  grading_rubric: { answer: "private grading rubric" },
  explanation_ui: { content: "private explanation UI" },
  answers: ["private answers"],
  keyAnswer: "private key answer",
};

describe("student bilingual QA regressions", () => {
  test("classifies canonical diktats as diktat even when kind is article for interactive web reading", () => {
    const canonicalDiktat: CourseMaterial = {
      id: "diktat-fi1101-bab10:v10",
      courseId: "fi1101",
      title: "Teori Kinetik Gas",
      kind: "article",
      docCategory: "diktat",
      tabGroup: "diktat",
      source: "canonical-diktat",
      completed: false,
      isPastYear: false,
      isPreview: false,
    };
    const canonicalArticle: CourseMaterial = {
      id: "article-fi1101-bab10:v10",
      courseId: "fi1101",
      title: "Bab 10: Teori Kinetik Gas",
      kind: "article",
      docCategory: "materi",
      tabGroup: "materi",
      completed: false,
      isPastYear: false,
      isPreview: false,
    };
    const legacyDiktatPdf: CourseMaterial = {
      id: "legacy-diktat-1",
      courseId: "fi1101",
      title: "Diktat Lama",
      kind: "pdf",
      docCategory: "diktat",
      completed: false,
      isPastYear: false,
      isPreview: true,
    };

    expect(getMaterialHierarchyTier(canonicalDiktat)).toBe("diktat");
    expect(getMaterialHierarchyTier(canonicalArticle)).toBe("article");
    expect(getMaterialHierarchyTier(legacyDiktatPdf)).toBe("diktat");
  });

  test("preserves Bab X: chapter prefix on articles for ID/EN parity while stripping course prefix", () => {
    expect(cleanDocTitle("Bab 10: Teori Kinetik Gas", "Fisika Dasar I", "article")).toBe(
      "Bab 10: Teori Kinetik Gas",
    );
    expect(cleanDocTitle("Chapter 10: Kinetic Theory of Gases", "Fisika Dasar I", "article")).toBe(
      "Chapter 10: Kinetic Theory of Gases",
    );
    expect(
      cleanDocTitle("Fisika Dasar I: Bab 10: Teori Kinetik Gas", "Fisika Dasar I", "article"),
    ).toBe("Bab 10: Teori Kinetik Gas");
    expect(cleanDocTitle("Teori Kinetik Gas", "Fisika Dasar I", "diktat")).toBe("Teori Kinetik Gas");
    expect(cleanDocTitle("Bab 10: Teori Kinetik Gas", "Fisika Dasar I", "diktat")).toBe("Teori Kinetik Gas");
    expect(cleanDocTitle("Bab 2 - Slide Kuliah", "Fisika Dasar I", "materi_pdf")).toBe("Slide Kuliah");
  });

  test("strips a course name only at a title boundary", () => {
    expect(cleanDocTitle("Fisika Dasar II: Gelombang", "Fisika Dasar I", "article")).toBe(
      "Fisika Dasar II: Gelombang",
    );
    expect(cleanDocTitle("Fisika Dasar I", "Fisika Dasar I")).toBe("Fisika Dasar I");
    for (const separator of [": ", ", ", " - ", " "]) {
      expect(cleanDocTitle(`FISIKA DASAR I${separator}Gelombang`, "Fisika Dasar I")).toBe("Gelombang");
    }
  });

  test("avoids jsonb ? operator ambiguity and uses explicit text cast in English diktat PDF lookup", () => {
    const source = readFileSync(
      join(process.cwd(), "lib/student/diktat-english-pdf.ts"),
      "utf8",
    );
    expect(source).not.toContain("? 'productV4PdfEvidence'");
    expect(source).toContain("-> 'productV4PdfEvidence') is not null");
    expect(source).toContain("::text");
  });

  test("PDF alias URLs preserve explicit and omitted language for inline and download requests", () => {
    const base = "/api/courses/course/diktats/diktat%3Av2/pdf";
    for (const [download, language, expected] of [
      [false, undefined, ""],
      [false, "id", "?language=id"],
      [false, "en", "?language=en"],
      [true, undefined, "?download=1"],
      [true, "id", "?download=1&language=id"],
      [true, "en", "?download=1&language=en"],
    ] as const) {
      expect(courseDiktatPdfPath("course", "diktat:v2", download, language, { preserveExplicitLanguage: true })).toBe(base + expected);
    }
    expect(courseDiktatPdfPath("course", "diktat:v2", true, "id")).toBe(base + "?download=1");
  });

  test("active quiz payloads use the saved prompt UI after the bank changes", () => {
    const bankVisual = { series: [{ label: "Saved curve" }] };
    const bankPromptUi: AssessmentUiSpec = { version: 1, blocks: [{ id: "curve", type: "graph", spec: bankVisual }] };
    const snapshot = {
      id: "question",
      prompt: "Baca grafik.",
      promptUi: sanitizeQuizPromptUi(bankPromptUi),
      options: ["Naik", "Turun"],
      correct_indices: [0],
      acceptable_answers: ["Naik"],
      explanation: "Rahasia",
      explanationUi: bankPromptUi,
      gradingRubric: { internal: true },
      gamificationProvenance: { objective: "internal" },
      english: { prompt: "Read the graph.", options: ["Rises", "Falls"], explanation: "Hidden" },
    };
    expect(snapshot.promptUi).toEqual(bankPromptUi);
    bankVisual.series[0].label = "Edited curve";

    const attempt = { status: "in_progress", questionsSnapshot: [snapshot] };
    const player = projectQuizPlayerQuestion(snapshot, 1, "id");
    const [active] = serializeStudentQuizAttempt(attempt).questionsSnapshot;
    expect(player.promptUi).toEqual({ version: 1, blocks: [{ id: "curve", type: "graph", spec: { series: [{ label: "Saved curve" }] } }] });
    expect(active.promptUi).toEqual(player.promptUi);
    expect(findAssessmentLeakKeys([player, active])).toEqual([]);
    expect(active).not.toHaveProperty("english");

    expect(projectQuizPlayerQuestion(snapshot, 1, "en")).toMatchObject({
      prompt: "Read the graph.", promptUi: null, options: ["Rises", "Falls"],
    });
    expect(serializeStudentQuizAttempt(attempt, { locale: "en" }).questionsSnapshot[0]).toMatchObject({
      prompt: "Read the graph.", promptUi: null, options: ["Rises", "Falls"],
    });
    expect(projectQuizPlayerQuestion({ ...snapshot, english: { options: ["Rises", "Falls"] } }, 1, "en").promptUi).toEqual(player.promptUi);
    const { promptUi: _promptUi, ...legacy } = snapshot;
    expect(projectQuizPlayerQuestion(legacy, 1, "id")).toMatchObject({ prompt: snapshot.prompt, promptUi: null });
  });

  test("redacts answer fields inside graph, interactive visual and 3D blocks", () => {
    const graphSeries = { label: "Velocity", dataKey: "velocity" };
    const visuals = [
      { formula: "y = 2*x", series: [graphSeries] },
      { chartType: "line", xKey: "time", yKey: "velocity", data: [[0, 0], [1, 2]] },
      { title: "Axes", resolution: 16, objects: [{ id: "origin", type: "point", position: [0, 0, 0] }] },
    ];
    const safeSpecs = visuals.map((visual) => ({ ...visual, metadata: [{ key: "velocity", label: "Velocity" }] }));
    const expected: AssessmentUiSpec = {
      version: 1,
      blocks: [
        { id: "graph", type: "graph", spec: safeSpecs[0] },
        { id: "chart", type: "interactive_visual", kind: "chart", spec: safeSpecs[1] },
        { id: "scene", type: "scene_3d", spec: safeSpecs[2] },
      ],
    };
    const promptUi = {
      version: 1,
      blocks: expected.blocks.map((block, index) => ({
        ...block,
        ignoredMetadata: "private unknown block field",
        spec: {
          ...safeSpecs[index],
          ...(index === 0 ? { series: [{ ...graphSeries, correctOptions: ["B"] }] } : {}),
          metadata: [{ ...safeSpecs[index].metadata[0], ...protectedVisualFields, grading_metadata: { correctIndex: 0 } }],
        },
      })),
    };
    const question = { id: "question", prompt: "Baca grafik.", promptUi, options: ["A", "B"] };
    const active = serializeStudentQuizAttempt({ status: "in_progress", questionsSnapshot: [question] }).questionsSnapshot[0];
    expect(sanitizeQuizPromptUi(promptUi)).toEqual(expected);
    expect(projectQuizPlayerQuestion(question, 1, "id").promptUi).toEqual(expected);
    expect(active.promptUi).toEqual(expected);
    expect(findAssessmentLeakKeys(active)).toEqual([]);
    expect(JSON.stringify(active)).not.toContain("private");
    expect(promptUi.blocks[0].spec.metadata[0].answerKey).toBe(protectedVisualFields.answerKey);
  });

  test("snapshots and active student views preserve JSON render visuals and redact props and state", () => {
    const graphSpec = { formula: "y = 2*x", xKey: "time", yKey: "velocity" };
    const expected: Spec = {
      root: "root",
      elements: {
        root: { type: "Stack", props: {}, children: ["graph", "point"], repeat: { statePath: "/points", key: "key" } },
        graph: { type: "Graph", props: { spec: { ...graphSpec, series: [{ label: "Velocity" }] } }, children: [] },
        point: { type: "Markdown", props: { content: { $item: "key" } } },
      },
      state: { points: [{ key: "Point A" }] },
    };
    const authored = {
      root: expected.root,
      elements: {
        ...expected.elements,
        graph: {
          type: "Graph",
          props: {
            ...protectedVisualFields,
            spec: { ...graphSpec, series: [{ label: "Velocity", correctOptions: ["B"], ...protectedVisualFields }] },
          },
          children: [],
        },
      },
      state: {
        correctOption: "B",
        points: [{ key: "Point A", ...protectedVisualFields }],
        review: {
          key: "B",
          expected: ["B"],
          expectedIndices: [1],
          correct: true,
          feedback: "private feedback",
          why_wrong: "private rationale",
          misconceptionName: "private misconception",
        },
      },
      topLevelMetadata: "private unknown root field",
    };

    expect(findAssessmentLeakKeys(authored)).toEqual(expect.arrayContaining([
      "root.state.review",
      "root.state.review.expected",
      "root.state.review.expectedIndices",
      "root.state.review.correct",
      "root.state.review.feedback",
      "root.state.review.why_wrong",
      "root.state.review.misconceptionName",
    ]));
    const savedPromptUi = sanitizeQuizPromptUi(JSON.stringify(authored));
    expect(savedPromptUi).toEqual(expected);
    const question = { id: "question", prompt: "Read the graph.", options: ["A", "B"] };
    for (const promptUi of [savedPromptUi, authored]) {
      const snapshot = { ...question, promptUi };
      expect(projectQuizPlayerQuestion(snapshot, 1, "id").promptUi).toEqual(expected);
      for (const status of ["in_progress", "submitted"]) {
        const [active] = serializeStudentQuizAttempt({ status, questionsSnapshot: [snapshot] }).questionsSnapshot;
        expect(active.promptUi).toEqual(expected);
        expect(findAssessmentLeakKeys(active)).toEqual([]);
        expect(JSON.stringify(active)).not.toContain("private");
      }
    }
  });

  test("preserves JSON Render visibility and valid action bindings after redaction", () => {
    const root = {
      type: "Callout",
      props: { tone: "tip", content: "Check the slope." },
      visible: { $state: "/expanded", eq: true },
      on: { press: [{ action: "set", params: { path: "/expanded", value: false } }] },
      watch: { "/expanded": { action: "report" } },
    };
    const spec = { root: "root", elements: { root }, state: { expanded: true } };

    expect(sanitizeQuizPromptUi(spec)).toEqual(spec);
    expect(sanitizeQuizPromptUi({ ...spec, elements: { root: { ...root, on: { press: false } } } })).toBeNull();
  });

  test("keeps the Markdown stem alongside a visual-only prompt", () => {
    const spec: AssessmentUiSpec = {
      version: 1,
      blocks: [{ id: "graph", type: "graph", caption: "Grafik kecepatan", spec: {} }],
    };
    const prompt = "Berapakah percepatannya?";
    expect(resolveQuizPromptContent(prompt, spec)).toEqual({ markdown: prompt, spec });
    expect(resolveQuizPromptContent(" ", spec)).toEqual({ markdown: null, spec });
    expect(resolveQuizPromptContent(prompt, { blocks: [{ type: "graph" }] })).toEqual({ markdown: prompt, spec: null });
    expect(resolveQuizPromptContent(prompt, null)).toEqual({ markdown: prompt, spec: null });
  });

  test.each([
    ["image-only Markdown", "![Velocity plot](plot.png)", "Determine the acceleration."],
    ["image alt text matching the stem", "![Determine the acceleration.](plot.png)", "Determine the acceleration."],
    ["reference image alt text matching the stem", "![Determine the acceleration.][plot]\n\n[plot]: plot.png", "Determine the acceleration."],
    ["shortcut image reference", "![Determine the acceleration.]\n\n[Determine the acceleration.]: plot.png", "Determine the acceleration."],
    ["reference definition containing the stem", '[plot]: plot.png "Determine the acceleration."', "Determine the acceleration."],
    ["double-quoted reference title on the next line", '[diagram][d]\n\n[d]: https://example.org\n  "Determine the acceleration."', "Determine the acceleration."],
    ["single-quoted reference title on the next line", "[diagram][d]\n\n[d]: https://example.org\n  'Determine the acceleration.'", "Determine the acceleration."],
    ["parenthesized reference title on the next line", "[diagram][d]\r\n\r\n[d]: https://example.org\r\n  (Determine the acceleration.)", "Determine the acceleration."],
    ["multiline double-quoted reference title on the next line", '[diagram][d]\n\n[d]: https://example.org\n  "Diagram for\nDetermine the acceleration."', "Determine the acceleration."],
    ["multiline single-quoted reference title on the URL line", "[diagram][d]\n\n[d]: https://example.org 'Diagram for\nDetermine the acceleration.\nusing the plot'", "Determine the acceleration."],
    ["multiline parenthesized reference title on the next line", "[diagram][d]\r\n\r\n[d]: https://example.org  \r\n  (Diagram for\r\nDetermine the acceleration.)", "Determine the acceleration."],
    ["blank line inside a possible reference title", '[diagram][d]\n\n[d]: https://example.org\n"Diagram for\n\nDetermine the acceleration."', null],
    ["definition-like text inside a paragraph", 'Read the diagram.\n[d]: https://example.org "Diagram for\nDetermine the acceleration."', null],
    ["visible text after a reference definition", '[diagram][d]\n\n[d]: https://example.org\n"Determine the acceleration." Then check the units.', null],
    ["HTML image alt text matching the stem", '<img src="plot.png" alt="x > 0. Determine the acceleration.">', "Determine the acceleration."],
    ["link title containing the stem", '[diagram](https://example.org "Determine the acceleration.")', "Determine the acceleration."],
    ["link destination containing the stem", '[diagram](<https://example.org/Determine the acceleration.>)', "Determine the acceleration."],
    ["parentheses in a link URL and title", "[diagram](https://example.org/a(b(c)) '(\r\nDetermine the acceleration.')", "Determine the acceleration."],
    ["reference ID containing the stem", "[diagram][Determine the acceleration.]", "Determine the acceleration."],
    ["linked image with nested alt text", "[![Determine the acceleration. [diagram]](plot.png)](https://example.org)", "Determine the acceleration."],
    ["Markdown caption", "Plot of velocity vs time", "Determine the acceleration."],
    ["matching Markdown", "Determine the acceleration.", null],
    ["bold Markdown", "Determine the **acceleration**.", null],
    ["formatted link label containing the stem", "[Determine **the acceleration**.](https://example.org/a(b(c)) 'an unmatched (')", null],
    ["reference link label containing the stem", "[Determine the **acceleration**.][diagram]\n\n[diagram]: https://example.org", null],
    ["formatted blockquote", "> ### _Determine_ __the__ `acceleration`.", null],
    ["embedded stem", "![Velocity plot](plot.png)\n\nDetermine the\nacceleration.", null],
  ])("resolves the question stem with %s in either format", (_label, content, markdown) => {
    const prompt = "Determine the acceleration.";
    const spec: AssessmentUiSpec = {
      version: 1,
      blocks: [
        { id: "stem", type: "markdown", content },
        { id: "graph", type: "graph", spec: {} },
      ],
    };
    const jsonRender: Spec = {
      root: "root",
      elements: {
        root: { type: "Stack", props: {}, children: ["stem", "graph"] },
        stem: { type: "Markdown", props: { content } },
        graph: { type: "Graph", props: { spec: { formula: "y = 2*x" } } },
      },
    };
    expect(resolveQuizPromptContent(prompt, spec)).toEqual({ markdown, spec });
    expect(resolveQuizPromptContent(prompt, jsonRender)).toEqual({ markdown, spec: jsonRender });
  });

  test("compares a formatted question stem with plain structured Markdown", () => {
    const spec: AssessmentUiSpec = {
      version: 1,
      blocks: [{ id: "stem", type: "markdown", content: "Determine the acceleration." }],
    };
    expect(resolveQuizPromptContent("## Determine the *acceleration*.", spec)).toEqual({ markdown: null, spec });
  });

  test.each([
    ["[Find x](https://example.org)", "[Find x](https://example.org)", null],
    ["[Find x](https://example.org)", "Find x", null],
    ["![diagram](diagram.png)", "![diagram](another.png)", "![diagram](diagram.png)"],
    ["![diagram](diagram.png)", "![diagram](diagram.png)", null],
  ])("compares visible stem text and preserves image-only stems %s", (prompt, content, markdown) => {
    const blocks: AssessmentUiSpec = { version: 1, blocks: [{ id: "stem", type: "markdown", content }] };
    const jsonRender: Spec = { root: "stem", elements: { stem: { type: "Markdown", props: { content } } } };
    expect(resolveQuizPromptContent(prompt, blocks).markdown).toBe(markdown);
    expect(resolveQuizPromptContent(prompt, jsonRender).markdown).toBe(markdown);
  });

  test.each([
    ["Find xy", "Find x"],
    ["reFind x", "Find x"],
    ["𐐀Find x", "Find x"],
    ["Find x٢", "Find x"],
    ["Find x_1", "Find x"],
    ["Find x\u0302", "Find x"],
    ["\u0302Find x", "Find x"],
    ["Find x", null],
    ["Find x.", null],
    ["(Find x)", null],
    ["Question: Find x?", null],
    ["Find xy. Then find y. Finally: Find x.", null],
  ])("matches the complete stem in %s in either structured format", (content, markdown) => {
    const prompt = "Find x";
    const blocks: AssessmentUiSpec = { version: 1, blocks: [{ id: "stem", type: "markdown", content }] };
    const jsonRender: Spec = { root: "stem", elements: { stem: { type: "Markdown", props: { content } } } };
    expect(resolveQuizPromptContent(prompt, blocks).markdown).toBe(markdown);
    expect(resolveQuizPromptContent(prompt, jsonRender).markdown).toBe(markdown);
  });

  describe("stems with diagrams", () => {
    const diagram = "![Circuit](/series.png)";
    const prompt = `${diagram}\n\nFind x`;

    test.each([
      ["blocks", (content: string): AssessmentUiSpec => ({ version: 1, blocks: [{ id: "stem", type: "markdown", content }] })],
      ["JSON Render", (content: string): Spec => ({ root: "stem", elements: { stem: { type: "Markdown", props: { content } } } })],
    ] as const)("matches the rendered diagram in a %s prompt", (_format, makeSpec) => {
      const imageTag = /<img\b[^>]*\ssrc="\/series\.png"/g;
      for (const [imageMarkdown, rendersImage] of [
        [`[${diagram}](/full.png)`, false],
        [`\\\\[${diagram}](/full.png)`, true],
        [`[Example \`](url) ${diagram}\`](https://example.org)`, true],
        [`\`\`\`\`md\n\`\`\`\n${diagram}\n\`\`\`\``, true],
        [`- $$x$$\`${diagram}\``, false],
      ] as const) {
        const content = `${imageMarkdown}\n\nFind x`;
        const { markdown, spec } = resolveQuizPromptContent(prompt, makeSpec(content));
        const renderedSpec = createElement(AssessmentUiRenderer, { spec });
        expect(renderWithMessages(renderedSpec).match(imageTag) ?? []).toHaveLength(rendersImage ? 1 : 0);
        expect(markdown).toBe(rendersImage ? null : prompt);
        const html = renderWithMessages(createElement(Fragment, null,
          markdown !== null && createElement(MarkdownRenderer, { content: markdown }),
          renderedSpec,
        ));
        expect(html.match(imageTag)).toHaveLength(1);
      }
    });

    test.each([
      ["text with no diagram", prompt, "Find x", prompt],
      ["diagram with no text", prompt, diagram, prompt],
      ["diagram shown in inline dollar math", prompt, `$${diagram}$\n\nFind x`, prompt],
      ["diagram shown in inline LaTeX math", prompt, `\\(${diagram}\\)\n\nFind x`, prompt],
      ["diagram shown in display math", prompt, `$$${diagram}$$\n\nFind x`, prompt],
      ["diagram in a glossary token", prompt, `[[${diagram}]]\n\nFind x`, prompt],
      ["diagram syntax consumed by a raw URL", prompt, `https://example.org/${diagram}\n\nFind x`, prompt],
      ["diagram inside bold and quote formatting", prompt, `> **${diagram}**\n\nFind x`, null],
      ["diagram shown as inline code", diagram, `\`${diagram}\``, diagram],
      ["diagram shown in a backtick fence", diagram, `\`\`\`md\n${diagram}\n\`\`\``, diagram],
      ["diagram shown in a longer backtick fence", diagram, `\`\`\`\`md\n${diagram}\n\`\`\`\``, diagram],
      ["HTML diagram shown in a tilde fence", diagram, '~~~html\n<img src="/series.png">\n~~~', diagram],
      ["reference definition shown in a fence", diagram, "![Circuit][d]\n\n```md\n[d]: /series.png\n```", diagram],
      ["reference definition shown in a code span", diagram, "![Circuit][d]\n\n`Example\n[d]: /series.png\n`", diagram],
      ["both text and an inline diagram", prompt, "![Series circuit](/series.png)\n\nFind x", null],
      ["text with reference-style image syntax", prompt, "![Circuit][img]\n\n[img]: /series.png\n\nFind x", prompt],
      ["text with a shortcut image reference", prompt, "![Circuit]\n\n[Circuit]: /series.png\n\nFind x", prompt],
      ["text with raw HTML image syntax", prompt, '<img src="/series.png">\n\nFind x', prompt],
      ["an image rendered with a different source", prompt, '![Circuit](/series.png "title")\n\nFind x', prompt],
      ["text with a different inline diagram", prompt, "![Circuit](/parallel.png)\n\nFind x", prompt],
      ["only one of two diagrams", `${diagram}\n\n![Parallel circuit](/parallel.png)`, diagram, `${diagram}\n\n![Parallel circuit](/parallel.png)`],
    ])("compares %s in either structured format", (_label, stem, content, markdown) => {
      const blocks: AssessmentUiSpec = { version: 1, blocks: [{ id: "stem", type: "markdown", content }] };
      const jsonRender: Spec = { root: "stem", elements: { stem: { type: "Markdown", props: { content } } } };
      expect(resolveQuizPromptContent(stem, blocks).markdown).toBe(markdown);
      expect(resolveQuizPromptContent(stem, jsonRender).markdown).toBe(markdown);
    });
  });

  test.each([
    ["Evaluate `2*3*4`", "Evaluate `234`"],
    ["Evaluate `2*3*4`", "Evaluate `2*3*4+1`"],
    ["2*3*4", "`2*3*4+1`"],
    ["Evaluate `2*3*4`", "Evaluate 2*3*4"],
    ["Evaluate `a_b_c`", "Evaluate `abc`"],
    ["Evaluate `a  b`", "Evaluate `a b`"],
    ["Evaluate\n\n```\n2*3*4\n```", "Evaluate\n\n```\n234\n```"],
    ["Evaluate\n\n~~~\n> # example\n2*3*4\n~~~", "Evaluate\n\n~~~\nexample\n234\n~~~"],
    ["> ~~~\n> > value\n> ~~~", "> ~~~\n> value\n> ~~~"],
    ["> ~~~\n>     return x\n> ~~~", "> ~~~\n> return x\n> ~~~"],
    ["Evaluate $a*b*c$.", "Evaluate $abc$."],
    ["Evaluate $x$.", "Evaluate $x+1$."],
    ["Compare $x$ with y.", "Compare `$x$` with `y`."],
    ["Compare $x$ with y.", "Compare $x$ with `y.+1`"],
    ["Evaluate $x_1 + y_1$.", "Evaluate $x1 + y1$."],
    ["Evaluate $$a*b*c$$.", "Evaluate \\[abc\\]."],
    ["Evaluate $[x](y)$.", "Evaluate $x$."],
  ])("preserves literal differences in the stem %s", (prompt, content) => {
    const blocks: AssessmentUiSpec = { version: 1, blocks: [{ id: "stem", type: "markdown", content }] };
    const jsonRender: Spec = { root: "stem", elements: { stem: { type: "Markdown", props: { content } } } };
    expect(resolveQuizPromptContent(prompt, blocks).markdown).toBe(prompt);
    expect(resolveQuizPromptContent(prompt, jsonRender).markdown).toBe(prompt);
  });

  test.each([
    ["Find $x$.", "Find \\(x\\)."],
    ["Find \\(x\\).", "Find $x$."],
    ["Evaluate $$x^2$$.", "Evaluate \\[x^2\\]."],
    ["Evaluate \\[x^2\\].", "Evaluate $$x^2$$."],
    ["Find $x_1 + y_1$.", "**Find \\( x_1   +   y_1 \\).**"],
    ["Evaluate `2*3*4`.", "[**Evaluate ``2*3*4``.**](https://example.org)"],
    ["Compare $x$ with y.", "Compare $x$ with `y`."],
  ])("deduplicates equivalent formatted stems %s", (prompt, content) => {
    const blocks: AssessmentUiSpec = { version: 1, blocks: [{ id: "stem", type: "markdown", content }] };
    const jsonRender = { root: "stem", elements: { stem: { type: "Markdown", props: { content } } } };
    expect(resolveQuizPromptContent(prompt, blocks).markdown).toBeNull();
    expect(resolveQuizPromptContent(prompt, jsonRender).markdown).toBeNull();
  });

  test.each([
    [{ $state: "/stem" }, false, "Find $x$."],
    [{ $state: "/stem" }, true, null],
    [{ $state: "/stem" }, { $state: "/shown" }, null],
    [{ $state: "/stem" }, { $state: "/hidden" }, "Find $x$."],
    [{ $template: "${/stem} Use the diagram." }, true, null],
    [{ $state: "/missing" }, true, "Find $x$."],
  ])("compares resolved Markdown content %j with visibility %s", (content, visible, markdown) => {
    const prompt = "Find $x$.";
    const spec: Spec = {
      root: "stem",
      elements: { stem: { type: "Markdown", props: { content }, visible } },
      state: { stem: "Find \\(x\\).", shown: true, hidden: false },
    };
    expect(resolveQuizPromptContent(prompt, spec)).toEqual({ markdown, spec });
  });

  test("keeps the stem beside callouts in either format", () => {
    const prompt = "Determine the acceleration.";
    const content = "Hint: check the slope";
    const spec: AssessmentUiSpec = {
      version: 1,
      blocks: [{ id: "hint", type: "callout", tone: "tip", content }],
    };
    const jsonRender: Spec = { root: "hint", elements: { hint: { type: "Callout", props: { tone: "tip", content } } } };
    expect(resolveQuizPromptContent(prompt, spec)).toEqual({ markdown: prompt, spec });
    expect(resolveQuizPromptContent(prompt, jsonRender)).toEqual({ markdown: prompt, spec: jsonRender });
  });

  test("keeps the stem when JSON render Markdown is hidden or unreachable", () => {
    const prompt = "Determine the acceleration.";
    const spec: Spec = {
      root: "root",
      elements: {
        root: { type: "Stack", props: {}, children: ["hidden", "graph"] },
        hidden: { type: "Markdown", props: { content: prompt }, visible: false },
        unreachable: { type: "Markdown", props: { content: prompt } },
        graph: { type: "Graph", props: { spec: { formula: "y = 2*x" } } },
      },
    };
    expect(resolveQuizPromptContent(prompt, spec)).toEqual({ markdown: prompt, spec });
  });

  test("learning message bundles define localized readingMinutes in both Indonesian and English", () => {
    const idMessages = JSON.parse(
      readFileSync(join(process.cwd(), "messages/id/learning.json"), "utf8"),
    ) as { documents?: { readingMinutes?: string } };
    const enMessages = JSON.parse(
      readFileSync(join(process.cwd(), "messages/en/learning.json"), "utf8"),
    ) as { documents?: { readingMinutes?: string } };
    expect(idMessages.documents?.readingMinutes).toBe("{count} menit baca");
    expect(enMessages.documents?.readingMinutes).toBe("{count} min read");
  });
});
