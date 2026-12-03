import { expect, test } from "bun:test";
import { deriveProductV4PdfEvidence } from "@/lib/compute/product-v4-pdf-evidence";
import { deriveProductV4VerificationPlan, PRODUCT_V4_ENGLISH_PRINT_STATE, recordProductV4VerificationReport, runProductV4Verification } from "@/lib/bundle/product-v4-verification";
import { resolveProductV4PdfBinding } from "@/lib/bundle/product-pdf-selection";
import { compileProductDiktatHtml } from "@/lib/bundle/product-diktat-pdf";
import { computeProductBundleChecksum, parseProductBundle } from "@/lib/bundle/product-validator";
import { fixture, hash, authority, attemptId } from "../fixtures/product-learning/pdf-verification-receipt";

test("promotes the exact verified PDF artifact with existing lineage/profile metadata", async () => {
  const input = await fixture();
  const rows = deriveProductV4PdfEvidence(input);
  expect(rows).toHaveLength(1);
  expect(rows[0].productId).toBe("diktat");
  expect(rows[0].articleHash).toBe(hash);
  expect(rows[0].pageCount).toBe(1);
  expect(rows[0].storageKey).toContain(`/artifact-${attemptId}-`);
  expect(rows[0].storageKey!.endsWith(".pdf")).toBe(true);
  expect(input.plan.requirements.every(check => check.artifactType !== "image/png")).toBe(true);
});

test("binds English and Indonesian artifacts separately and keeps the canonical publication key", async () => {
  const input = await fixture(true);
  const rows = deriveProductV4PdfEvidence(input);
  expect(rows.map(row => row.printProfile)).toEqual(["a4-self-study-readable-v3", "a4-self-study-readable-v3-en"]);
  const [canonicalRow, englishRow] = rows;
  if (!canonicalRow.storageKey || !englishRow.storageKey) throw new Error("Expected both localized PDF storage keys");
  expect(canonicalRow.storageKey).not.toBe(englishRow.storageKey);
  const { plan, attemptId, receipt } = input;
  expect(resolveProductV4PdfBinding({
    importId: "import", diktatId: "diktat",
    validationReport: {
      productV4PdfGeneration: { planHash: plan.planHash, attemptId, runId: "run", stagingAuditId: "stage-a" },
      productV4PdfEvidence: { planHash: plan.planHash, attemptId, receiptSignature: receipt.signature },
    },
    verification: { plan, attemptId, receipt, evaluation: { ready: true }, stagingAuditId: "stage-a" },
  })?.storageKey).toBe(canonicalRow.storageKey);
  const english = plan.requirements.find(check => check.state === PRODUCT_V4_ENGLISH_PRINT_STATE)!;
  const englishArtifact = receipt.results.find(result => result.checkId === english.id)!.artifacts[0];
  const canonicalArtifact = receipt.results.find(result => result.checkId !== english.id && result.artifacts.some(artifact => artifact.mediaType === "application/pdf"))!.artifacts[0];
  const swapped = new Map(input.artifactBytes);
  swapped.set(englishArtifact.id, input.artifactBytes.get(canonicalArtifact.id)!);
  expect(() => deriveProductV4PdfEvidence({ ...input, artifactBytes: swapped })).toThrow("ARTIFACT_MISMATCH");
});

test("plans and compiles an English Diktat only when a referenced visual prints translated text", async () => {
  const { snapshot } = await fixture();
  const draft = snapshot.bundle.products.find(product => product.productType === "diktat")!;
  const fallback = { type: "text", summary: "Keadaan awal", content: "Periksa hasil di keadaan awal." };
  const learningUi = {
    id: "penjelasan", kind: "learning_ui", label: "Penjelasan", description: "Perhatikan contoh berikut.",
    learningObjective: "Kenali keadaan awal.", translations: { en: { learningObjective: "Identify the initial state." } },
    ui: { blocks: [{ type: "markdown", content: "Keadaan awal terlihat pada gambar." }] }, staticFallback: fallback,
  };
  const scene = {
    id: "gerak", kind: "interactive_scene", label: "Gerak", description: "Perhatikan arah panah.",
    viewBox: { x: 0, y: 0, width: 100, height: 100 },
    parameters: [{ id: "mode", label: "Keadaan", min: 0, max: 1, step: 1, initial: 0, control: "range", translations: { en: { label: "Mode" } } }],
    shapes: [
      { type: "line", x1: 0, y1: 20, x2: 50, y2: 20, action: { type: "set", parameter: "mode", value: 1 }, actionLabel: "Ubah keadaan", translations: { en: { actionLabel: "Change the state" } } },
      { type: "text", x: 10, y: 30, text: "Keadaan berikutnya", visibleWhen: { op: "eq", left: "mode", right: 1 }, translations: { en: { text: "Next state" } } },
    ],
    staticFallback: fallback,
  };
  const canvas = {
    id: "tabel", kind: "learning_canvas", label: "Data awal", description: "Perhatikan data awal.", interactive: false,
    canvas: {
      type: "table", version: "zyra-learning-canvas-v1", title: "Tabel awal", purpose: "Membaca data awal", altText: "Tabel berisi data awal",
      controls: [{ variableId: "mode", label: "Pilih keadaan", min: 0, max: 1, step: 1, translations: { en: { label: "Choose a state" } } }],
      variables: [{ id: "mode", label: "Keadaan", min: 0, max: 1, defaultValue: 0 }],
      rows: [["0"]], fallback: { summary: "Data keadaan awal", columns: [{ id: "mode", label: "Keadaan" }], rows: [["0"]] },
    },
  };
  const source = (visual: { id: string } & Record<string, unknown>) => {
    const staticMarkdown = "Amati keadaan awal.";
    const authored = { ...draft, sourceArticleId: undefined, sourceArticleVersion: undefined, sourceArticleHash: undefined,
      title: "Diktat gerak", contentMarkdown: staticMarkdown, visuals: [visual],
      units: [{ id: "unit", ideaIds: ["idea"], parts: [{ id: "figure", kind: "visual_ref", visualId: visual.id, staticMarkdown }] }],
    };
    const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
    const files = new Map([["products.json", encode([authored])], ["dependencies.json", encode([])]]);
    const manifest = { ...snapshot.bundle.manifest, entityFiles: snapshot.bundle.manifest.entityFiles.map(file => {
      const path = `${file.entityType}.json`;
      return { ...file, path, checksum: Bun.CryptoHasher.hash("sha256", files.get(path)!, "hex"), stableIds: file.entityType === "products" ? [draft.id] : [] };
    }) };
    files.set("manifest.json", encode({ ...manifest, bundleChecksum: computeProductBundleChecksum(manifest, files) }));
    const admitted = parseProductBundle(files);
    if (!admitted.success) throw new Error(JSON.stringify(admitted.issues));
    const [diktat] = admitted.data.products;
    if (diktat.productType !== "diktat") throw new Error("Expected a Diktat fixture");
    const plan = deriveProductV4VerificationPlan({ bundle: admitted.data, binding: snapshot.binding });
    return { diktat, plan };
  };

  const repeatedHeading = { ...learningUi, staticFallback: { ...fallback, translations: { en: { summary: learningUi.label } } } };
  for (const visual of [learningUi, repeatedHeading, scene, canvas]) {
    const { diktat, plan } = source(visual);
    expect(plan.requirements.filter(check => check.artifactType === "application/pdf")).toHaveLength(1);
    expect(() => compileProductDiktatHtml({ diktat }, "en")).toThrow("DIKTAT_ENGLISH_EDITION_UNAVAILABLE");
  }

  const { diktat, plan } = source({ ...learningUi, translations: { en: { ...learningUi.translations.en, label: "Worked explanation" } } });
  expect(plan.requirements.filter(check => check.artifactType === "application/pdf")).toHaveLength(2);
  expect(plan.requirements.some(check => check.state === PRODUCT_V4_ENGLISH_PRINT_STATE)).toBe(true);
  const english = compileProductDiktatHtml({ diktat }, "en");
  expect(english).toContain("<figcaption>Worked explanation</figcaption>");
  expect(english).not.toContain("Identify the initial state.");

  const repeatedDescription = source({ ...learningUi, label: "Gaya", description: "Force", translations: { en: { label: "Force" } } });
  expect(repeatedDescription.plan.requirements.some(check => check.state === PRODUCT_V4_ENGLISH_PRINT_STATE)).toBe(true);
  expect(compileProductDiktatHtml({ diktat: repeatedDescription.diktat }, "en")).toContain("<figcaption>Force</figcaption>");
});

test("rejects stale attempts, untrusted reports, failed checks, wrong targets and changed bytes", async () => {
  const input = await fixture();
  expect(() => deriveProductV4PdfEvidence({ ...input, attemptId: "00000000-0000-4000-8000-000000000002" })).toThrow("STALE");
  const local = recordProductV4VerificationReport(input.plan, input.checks, authority);
  expect(() => deriveProductV4PdfEvidence({ ...input, receipt: local })).toThrow("VERIFICATION_REQUIRED");
  const failed = await runProductV4Verification(input.plan, authority, async (required) => ({ ...input.checks.find((check) => check.checkId === required.id)!, status: "FAIL" }));
  expect(() => deriveProductV4PdfEvidence({ ...input, receipt: failed })).toThrow("VERIFICATION_REQUIRED");
  const wrongTarget = structuredClone(input.plan);
  wrongTarget.requirements.find((check) => check.artifactType === "application/pdf")!.target = "other-diktat";
  expect(() => deriveProductV4PdfEvidence({ ...input, plan: wrongTarget })).toThrow();
  const changed = new Map(input.artifactBytes);
  const pdfId = input.receipt.results.flatMap((result) => result.artifacts).find((artifact) => artifact.mediaType === "application/pdf")!.id;
  changed.set(pdfId, Buffer.from("%PDF-1.7 changed"));
  expect(() => deriveProductV4PdfEvidence({ ...input, artifactBytes: changed })).toThrow("ARTIFACT_MISMATCH");
});

test("accepts PDF-only evidence without screenshots but rejects missing page counts", async () => {
  const input = await fixture();
  const receipt = await runProductV4Verification(input.plan, authority, async (required) => {
    const original = input.checks.find((check) => check.checkId === required.id)!;
    return { ...original, ...(required.artifactType === "application/pdf" ? { pageCount: undefined } : {}) };
  });
  expect(() => deriveProductV4PdfEvidence({ ...input, receipt })).toThrow("VERIFICATION_REQUIRED");
});

test("logic receipts never attach PDF evidence", async () => {
  const input = await fixture();
  const binding = { ...input.plan.binding, purpose: "logic" as const, logicChecksum: hash };
  const plan = deriveProductV4VerificationPlan({ bundle: input.snapshot.bundle, binding });
  const receipt = await runProductV4Verification(plan, authority, async required => ({ ...input.checks.find(check => check.checkId === required.id)!, checkId: required.id }));
  expect(() => deriveProductV4PdfEvidence({ ...input, plan, receipt, snapshot: { ...input.snapshot, binding, verificationPlanHash: plan.planHash } })).toThrow("EVIDENCE_STALE");
});

test("exam verification derives separate evidence profiles at the Indonesian and English page counts", async () => {
  const input = await fixture(true);
  const bundle = { ...input.snapshot.bundle, products: input.snapshot.bundle.products.map(product =>
    product.productType === "diktat" ? { ...product, examScope: { exam: "uts" as const, chapterIds: ["a", "b"] } } : product) };
  const plan = deriveProductV4VerificationPlan({ bundle, binding: input.snapshot.binding });
  const artifactBytes = new Map<string, Uint8Array>();
  const receipt = await runProductV4Verification(plan, authority, async requirement => {
    const print = requirement.artifactType === "application/pdf";
    const id = `artifact-${attemptId}-${requirement.id}-0.${print ? "pdf" : "json"}`;
    const bytes = Buffer.from(print ? `%PDF-1.7\n${requirement.state}\n%%EOF` : "{}");
    const pageCount = requirement.state === PRODUCT_V4_ENGLISH_PRINT_STATE ? 11 : 15;
    artifactBytes.set(id, bytes);
    return { checkId: requirement.id, status: "PASS" as const, expected: "rendered pages", observed: "counted pages",
      artifacts: [{ id, bytes, mediaType: requirement.artifactType }], ...(print ? { pageCount } : {}) };
  });
  const rows = deriveProductV4PdfEvidence({ ...input, receipt, plan, artifactBytes, snapshot: { ...input.snapshot, bundle, verificationPlanHash: plan.planHash } });
  expect(rows).toMatchObject([
    { printProfile: "a4-exam-review-v1", pageCount: 15 },
    { printProfile: "a4-exam-review-v1-en", pageCount: 11 },
  ]);
});
