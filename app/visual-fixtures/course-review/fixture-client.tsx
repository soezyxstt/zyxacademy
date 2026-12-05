"use client";

import { useState } from "react";
import { CourseReviewWorkspace } from "@/components/admin/course-review-workspace";
import {
  courseReviewStatusBucket,
  type CourseReviewChapter,
  type CourseReviewDetail,
  type CourseReviewItem,
  type CourseReviewKind,
  type LegacyPendingBundle,
} from "@/lib/admin/course-review-shared";
import type { SolutionCollectionItem } from "@/lib/materials/solution-collection";

const CHAPTERS: CourseReviewChapter[] = [
  { id: "bab-1", label: "Bab 1 · Bilangan dan Fungsi", orderIndex: 1 },
  { id: "bab-2", label: "Bab 2 · Limit dan Turunan", orderIndex: 2 },
];

const INITIAL_ITEMS: CourseReviewItem[] = [
  {
    kind: "idea",
    id: "idea-limit",
    title: "Kalkulus · limit-fungsi",
    subtitle: "Limit fungsi $f(x)$ di $a$ adalah $L$ jika nilai $f(x)$ mendekati $L$ saat $x$ mendekati $a$.",
    chapterId: "bab-2",
    chapterLabel: "Bab 2 · Limit dan Turunan",
    status: "draft",
    updatedAt: "2026-12-01T08:00:00.000Z",
  },
  {
    kind: "idea",
    id: "idea-turunan",
    title: "Kalkulus · turunan-fungsi",
    subtitle: "Turunan $f'(x)$ mengukur laju perubahan sesaat dari $f$ di $x$.",
    chapterId: "bab-2",
    chapterLabel: "Bab 2 · Limit dan Turunan",
    status: "published",
    updatedAt: "2026-11-20T08:00:00.000Z",
  },
  {
    kind: "idea",
    id: "idea-himpunan",
    title: "Kalkulus · himpunan-bilangan",
    subtitle: "Bilangan real membentuk himpunan lengkap dengan urutan dan operasi aritmetika.",
    chapterId: "bab-1",
    chapterLabel: "Bab 1 · Bilangan dan Fungsi",
    status: "needs_review",
    updatedAt: "2026-12-03T08:00:00.000Z",
  },
  {
    kind: "article",
    id: "article-limit",
    title: "Memahami limit fungsi",
    subtitle: null,
    chapterId: "bab-2",
    chapterLabel: "Bab 2 · Limit dan Turunan",
    status: "draft",
    updatedAt: "2026-12-02T08:00:00.000Z",
  },
  {
    kind: "article",
    id: "article-fungsi",
    title: "Fungsi dan grafiknya",
    subtitle: null,
    chapterId: "bab-1",
    chapterLabel: "Bab 1 · Bilangan dan Fungsi",
    status: "published",
    updatedAt: "2026-11-18T08:00:00.000Z",
  },
  {
    kind: "diktat",
    id: "diktat-limit",
    title: "Diktat Limit dan Kontinuitas",
    subtitle: null,
    chapterId: "bab-2",
    chapterLabel: "Bab 2 · Limit dan Turunan",
    status: "in_review",
    updatedAt: "2026-12-01T12:00:00.000Z",
  },
  {
    kind: "flashcard",
    id: "set-limit",
    title: "Limit dasar",
    subtitle: null,
    chapterId: "bab-2",
    chapterLabel: "Bab 2 · Limit dan Turunan",
    status: "draft",
    updatedAt: "2026-12-02T09:00:00.000Z",
    metaCount: 3,
    metaKind: "cards",
  },
  {
    kind: "solution",
    id: "solution-limit",
    title: "Pembahasan limit fungsi rasional",
    subtitle: null,
    chapterId: "bab-2",
    chapterLabel: "Bab 2 · Limit dan Turunan",
    status: "draft",
    updatedAt: "2026-12-03T07:30:00.000Z",
    metaCount: 1,
    metaKind: "items",
  },
];

const SOLUTION_ITEM: SolutionCollectionItem = {
  id: "sol-1",
  title: "Limit fungsi rasional saat x menuju 2",
  questionType: "single_choice",
  discipline: "mathematics",
  template: "calculation",
  prompt: [
    {
      kind: "markdown",
      id: "prompt-1",
      markdown: "Hitung $\\lim_{x \\to 2} \\frac{x^2 - 4}{x - 2}$.",
    },
  ],
  options: [
    { id: "opt-a", parts: [{ kind: "markdown", id: "opt-a-1", markdown: "$0$" }] },
    { id: "opt-b", parts: [{ kind: "markdown", id: "opt-b-1", markdown: "$2$" }] },
    { id: "opt-c", parts: [{ kind: "markdown", id: "opt-c-1", markdown: "$4$" }] },
  ],
  answer: {
    parts: [{ kind: "markdown", id: "answer-1", markdown: "$4$" }],
    optionIds: ["opt-c"],
  },
  strategy: [
    {
      kind: "markdown",
      id: "strategy-1",
      markdown: "Faktorkan pembilang lalu sederhanakan sebelum substitusi langsung.",
    },
  ],
  steps: [
    {
      id: "step-1",
      operationMarkdown: "$x^2 - 4 = (x - 2)(x + 2)$",
      reasonMarkdown: "Selisih kuadrat mengubah bentuk rasional menjadi bentuk sederhana.",
    },
    {
      id: "step-2",
      operationMarkdown: "$\\lim_{x \\to 2} (x + 2) = 4$",
      reasonMarkdown: "Setelah penyederhanaan, substitusi langsung berlaku.",
    },
  ],
  verification: [
    {
      kind: "markdown",
      id: "verification-1",
      markdown: "Untuk $x$ dekat 2, nilai fungsi memang mendekati 4.",
    },
  ],
  visuals: [],
  provenance: {
    problem: { kind: "original", attribution: "Zyx", sources: [] },
    solution: { kind: "original", attribution: "Zyx", sources: [] },
  },
};

const DETAILS: Record<string, CourseReviewDetail> = {
  "idea-limit": {
    kind: "idea",
    id: "idea-limit",
    title: "Kalkulus · limit-fungsi",
    chapterId: "bab-2",
    chapterLabel: "Bab 2 · Limit dan Turunan",
    status: "draft",
    revision: "rev-idea-limit",
    updatedAt: "2026-12-01T08:00:00.000Z",
    code: "Kalkulus · limit-fungsi",
    statement: "Limit fungsi $f(x)$ di $a$ adalah $L$ jika nilai $f(x)$ mendekati $L$ saat $x$ mendekati $a$ dari kedua sisi.",
    explanation: "Definisi ini menjadi dasar turunan dan integral. Perhatikan syarat kedua sisi harus menuju nilai yang sama.",
    latex: "\\lim_{x \\to a} f(x) = L",
    knowledgeKind: "definition",
    instructionalRole: "core",
    english: ["The limit of f(x) at a is L when f(x) approaches L as x approaches a."],
    provenance: [
      {
        id: "prov-1",
        title: "Purcell, Kalkulus Bab 2",
        pageNumber: 52,
        excerpt: "Limit fungsi pada suatu titik dibahas melalui pendekatan nilai fungsi di sekitar titik tersebut.",
      },
    ],
    relations: [
      {
        id: "rel-1",
        type: "prerequisite",
        sourceCode: "Kalkulus · himpunan-bilangan",
        targetCode: "Kalkulus · limit-fungsi",
        explanation: "Urutan bilangan real diperlukan untuk menyatakan kedekatan nilai.",
      },
    ],
  },
  "idea-turunan": {
    kind: "idea",
    id: "idea-turunan",
    title: "Kalkulus · turunan-fungsi",
    chapterId: "bab-2",
    chapterLabel: "Bab 2 · Limit dan Turunan",
    status: "published",
    revision: "rev-idea-turunan",
    updatedAt: "2026-11-20T08:00:00.000Z",
    code: "Kalkulus · turunan-fungsi",
    statement: "Turunan $f'(x)$ adalah limit dari hasil bagi selisih saat $h$ menuju 0.",
    explanation: "Rumus ini menghubungkan limit dengan laju perubahan sesaat.",
    latex: "f'(x) = \\lim_{h \\to 0} \\frac{f(x+h) - f(x)}{h}",
    knowledgeKind: "definition",
    instructionalRole: "core",
    english: [],
    provenance: [],
    relations: [],
  },
  "idea-himpunan": {
    kind: "idea",
    id: "idea-himpunan",
    title: "Kalkulus · himpunan-bilangan",
    chapterId: "bab-1",
    chapterLabel: "Bab 1 · Bilangan dan Fungsi",
    status: "needs_review",
    revision: "rev-idea-himpunan",
    updatedAt: "2026-12-03T08:00:00.000Z",
    code: "Kalkulus · himpunan-bilangan",
    statement: "Bilangan real membentuk himpunan lengkap dengan urutan dan operasi aritmetika.",
    explanation: "Kelengkapan menjamin supremum setiap himpunan terbatas di atas.",
    latex: null,
    knowledgeKind: "principle",
    instructionalRole: "prerequisite",
    english: [],
    provenance: [],
    relations: [],
  },
  "article-limit": {
    kind: "article",
    id: "article-limit",
    title: "Memahami limit fungsi",
    chapterId: "bab-2",
    chapterLabel: "Bab 2 · Limit dan Turunan",
    status: "draft",
    revision: "rev-article-limit",
    updatedAt: "2026-12-02T08:00:00.000Z",
    sections: [
      {
        id: "section-1",
        title: "Apa itu limit?",
        learningObjective: "Menjelaskan ide limit melalui pendekatan nilai fungsi.",
        blocks: [
          {
            id: "block-1",
            blockType: "problem_introduction",
            title: null,
            content: "Bayangkan $x$ bergerak mendekati 2. Nilai $\\frac{x^2 - 4}{x - 2}$ tampak tak tentu pada $x = 2$, tetapi nilai fungsi di sekitarnya menunjuk satu pola.",
            parts: null,
          },
          {
            id: "block-2",
            blockType: "explanation",
            title: "Penyederhanaan rasional",
            content: "",
            parts: [
              {
                kind: "markdown",
                id: "part-1",
                markdown: "Faktorkan pembilang: $x^2 - 4 = (x - 2)(x + 2)$. Setelah disederhanakan, limitnya menjadi $\\lim_{x \\to 2} (x + 2) = 4$.",
              },
            ],
          },
        ],
      },
    ],
    contentMarkdown: null,
  },
  "article-fungsi": {
    kind: "article",
    id: "article-fungsi",
    title: "Fungsi dan grafiknya",
    chapterId: "bab-1",
    chapterLabel: "Bab 1 · Bilangan dan Fungsi",
    status: "published",
    revision: "rev-article-fungsi",
    updatedAt: "2026-11-18T08:00:00.000Z",
    sections: [],
    contentMarkdown: "# Fungsi\n\nFungsi memetakan setiap $x$ ke tepat satu nilai $f(x)$.",
  },
  "diktat-limit": {
    kind: "diktat",
    id: "diktat-limit",
    title: "Diktat Limit dan Kontinuitas",
    chapterId: "bab-2",
    chapterLabel: "Bab 2 · Limit dan Turunan",
    status: "in_review",
    revision: "rev-diktat-limit",
    updatedAt: "2026-12-01T12:00:00.000Z",
    contentMarkdown: "# Limit dan kontinuitas\n\nFungsi kontinu di $a$ jika $\\lim_{x \\to a} f(x) = f(a)$.\n\n## Catatan\n\nPeriksa nilai fungsi dan limit dari kedua sisi sebelum menyimpulkan.",
    fileKey: null,
  },
  "set-limit": {
    kind: "flashcard",
    id: "set-limit",
    title: "Limit dasar",
    chapterId: "bab-2",
    chapterLabel: "Bab 2 · Limit dan Turunan",
    status: "draft",
    revision: "rev-set-limit",
    updatedAt: "2026-12-02T09:00:00.000Z",
    cards: [
      { id: "card-1", front: "Apa syarat limit dua sisi?", back: "Kedua limit satu sisi ada dan sama.", explanation: null },
      { id: "card-2", front: "Berapa $\\lim_{x \\to 2} (x + 2)$?", back: "$4$.", explanation: "Substitusi langsung setelah fungsi kontinu." },
      { id: "card-3", front: "Apa itu limit tak tentu 0/0?", back: "Bentuk hasil substitusi langsung yang memerlukan penyederhanaan.", explanation: null },
    ],
  },
  "solution-limit": {
    kind: "solution",
    id: "solution-limit",
    title: "Pembahasan limit fungsi rasional",
    chapterId: "bab-2",
    chapterLabel: "Bab 2 · Limit dan Turunan",
    status: "draft",
    revision: "rev-solution-limit",
    updatedAt: "2026-12-03T07:30:00.000Z",
    items: [SOLUTION_ITEM],
  },
};

const INITIAL_LEGACY: LegacyPendingBundle[] = [
  {
    importId: "legacy-import-1",
    bundleType: "product",
    title: "Bundle Bab 2 lama",
    status: "validated",
    updatedAt: "2026-11-30T08:00:00.000Z",
  },
];

function needsReviewCount(items: CourseReviewItem[], kind: CourseReviewKind): number {
  return items.filter(
    (item) => item.kind === kind && courseReviewStatusBucket(item.status) === "review",
  ).length;
}

export function CourseReviewFixture() {
  const [items, setItems] = useState(INITIAL_ITEMS);
  const [details, setDetails] = useState(DETAILS);
  const [legacyPending, setLegacyPending] = useState(INITIAL_LEGACY);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const counts = {
    idea: needsReviewCount(items, "idea"),
    article: needsReviewCount(items, "article"),
    diktat: needsReviewCount(items, "diktat"),
    flashcard: needsReviewCount(items, "flashcard"),
    solution: needsReviewCount(items, "solution"),
  };

  return (
    <main className="mx-auto w-full max-w-7xl p-4">
      <CourseReviewWorkspace
        slug="kalkulus-1"
        chapters={CHAPTERS}
        items={items}
        needsReviewCounts={counts}
        legacyPending={legacyPending}
        initialKind="idea"
        initialStatus="review"
        initialChapterId={null}
        detail={selectedId ? details[selectedId] ?? null : null}
        onSelectItem={(item) => setSelectedId(item?.id ?? null)}
        onStatusChange={(detail, status) => {
          const nextStatus = status === "withdrawn" && detail.kind === "flashcard" ? "retired" : status;
          setDetails((current) => ({
            ...current,
            [detail.id]: { ...current[detail.id], status: nextStatus },
          }));
          setItems((current) =>
            current.map((item) => (item.id === detail.id ? { ...item, status: nextStatus } : item)),
          );
          setSelectedId(detail.id);
          return true;
        }}
        onMigrateLegacy={(bundle) => {
          setLegacyPending((current) => current.filter((row) => row.importId !== bundle.importId));
          return true;
        }}
      />
    </main>
  );
}
