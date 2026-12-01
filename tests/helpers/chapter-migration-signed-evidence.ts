import { expect } from "bun:test";
import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import * as t from "@/db/schema";
import type { createPostgresTestDb } from "./postgres";
import type { chapterMigrationArchives } from "./chapter-migration-writer-archives";
import { PRODUCT_DIKTAT_PRINT_PROFILE } from "@/lib/materials/diktat-renderer-policy";
import { authenticProductV4VerificationReceipt, deriveProductV4VerificationPlan, evaluateProductV4Verification, runProductV4Verification } from "@/lib/bundle/product-v4-verification";
import { deriveProductV4PdfEvidence } from "@/lib/compute/product-v4-pdf-evidence";
import { buildProductV4RuntimeBinding } from "@/lib/compute/product-v4-runtime-binding";
import { executeProductV4VerificationCheck } from "@/lib/compute/product-v4-verification-executor";
import { productPedagogyFingerprint } from "@/lib/bundle/product-review-gate";
import { computeProductV4SectionSemanticHash } from "@/lib/bundle/product-v4-review";
import { PEDAGOGIC_CRITERION_IDS, QUALITY_POLICY_VERSION } from "@/lib/materials/quality-policy";
import { resolveProductV4PdfBinding, verifyCanonicalProductPdf } from "@/lib/bundle/product-pdf-selection";
import { buildProductVerificationKey } from "@/lib/storage/keys";

type TestDb = Awaited<ReturnType<typeof createPostgresTestDb>>["testDb"];
type Bundle = ReturnType<typeof chapterMigrationArchives>["next"]["bundle"];
const authority = { signingKey:"pglite-migration-fixture-not-a-deployment-credential", executorId:"zyx-product-v4-server-runner.v1" };
const fixtureFingerprint = "9".repeat(64);
const logicAttempt = "11111111-1111-4111-8111-111111111111";
const pdfAttempt = "22222222-2222-4222-8222-222222222222";

// Small valid PDF with a real page/content stream and byte offsets. This proves signed
// transport/selection, NOT the hosted renderer or visual correctness of a teaching asset.
function fixturePdf() {
  const stream = "BT /F1 14 Tf 44 732 Td (Local staging cutover fixture only) Tj ET\n";
  const entries = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}endstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = entries.map((entry,index) => {
    const offset = pdf.length;
    pdf += `${index+1} 0 obj\n${entry}\nendobj\n`;
    return offset;
  });
  const offset = pdf.length;
  pdf += `xref\n0 ${offsets.length+1}\n0000000000 65535 f \n` + offsets.map(n=>String(n).padStart(10,"0")+" 00000 n \n").join("") +
    `trailer\n<< /Root 1 0 R /Size ${offsets.length+1} >>\nstartxref\n${offset}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}

export async function signFixtureEvidence(db:TestDb, target:typeof t.imporBundle.$inferSelect, bundle:Bundle, actor:string) {
  const a = bundle.products.find(p=>p.productType==="article")!;
  const d = bundle.products.find(p=>p.productType==="diktat")!;
  if (!target.courseId) throw Error("MISSING_FIXTURE_COURSE");
  const stage = await db.select().from(t.auditMutasi).where(and(eq(t.auditMutasi.entityType,"product_bundle"),eq(t.auditMutasi.entityId,target.id),eq(t.auditMutasi.action,"draft_created")));
  if (stage.length!==1 || !stage[0].correlationId) throw Error("MISSING_FIXTURE_STAGING_AUDIT");
  const [{id:stagingAuditId,correlationId:runId}]=stage;
  const ports = {
    async course() { return {id:bundle.manifest.courseId,legacyCourseId:target.courseId!}; },
    async figure():Promise<never> { throw Error("UNEXPECTED_FIXTURE_FIGURE"); },
    async download():Promise<never> { throw Error("UNEXPECTED_EXTERNAL_DOWNLOAD"); },
    async runtime() { return {rendererChecksum:fixtureFingerprint,fontChecksum:fixtureFingerprint,contractChecksum:fixtureFingerprint,playbookChecksum:fixtureFingerprint,printProfile:PRODUCT_DIKTAT_PRINT_PROFILE}; },
    async logicRuntime() { return {logicChecksum:fixtureFingerprint,contractChecksum:fixtureFingerprint,playbookChecksum:fixtureFingerprint}; },
    async dependencies() {
      const [ideas,sources,chunks] = await Promise.all([db.select().from(t.ide),db.select().from(t.sumberMateri),db.select().from(t.potonganSumber)]);
      return [
        ...ideas.map(r=>({type:"idea" as const,id:r.id,version:r.version,hash:r.semanticHash,status:r.status,courseId:r.mataKuliahId})),
        ...sources.map(r=>({type:"source_material" as const,id:r.id,version:r.version,hash:r.checksum,status:r.status,courseId:r.mataKuliahId})),
        ...chunks.map(r=>({type:"source_chunk" as const,id:r.id,version:r.sourceVersion,hash:r.checksum,status:"active",courseId:bundle.manifest.courseId,sourceId:r.sumberMateriId})),
      ];
    },
  };
  const bytes = fixturePdf();
  async function verify(purpose:"logic"|"pdf", attemptId:string) {
    const binding = await buildProductV4RuntimeBinding({row:{...target,courseId:target.courseId!},bundle,runId,purpose},ports);
    const plan = deriveProductV4VerificationPlan({bundle,binding});
    const receipt = await runProductV4Verification(plan,authority,async requirement => {
      if(requirement.layer==="print") {
        if(requirement.target!==d.id || requirement.artifactType!=="application/pdf" || requirement.layer!=="print") throw Error("UNEXPECTED_PDF_REQUIREMENT");
        return {checkId:requirement.id,status:"PASS",expected:"Local one-page fixture",observed:"One PDF, not hosted evidence",pageCount:1,artifacts:[{id:`artifact-${attemptId}-${requirement.id}-0.pdf`,mediaType:"application/pdf",bytes}]};
      }
      const result = await executeProductV4VerificationCheck({bundle,plan,requirement});
      return {...result,artifacts:result.artifacts.map((artifact,index)=>({...artifact,id:`artifact-${attemptId}-${requirement.id}-${index}.json`}))};
    });
    const evaluation = evaluateProductV4Verification(plan,[receipt],authority);
    expect(evaluation.ready).toBe(true);
    expect(authenticProductV4VerificationReceipt(receipt,authority)?.signature).toBe(receipt.signature);
    expect(authenticProductV4VerificationReceipt(receipt,{...authority,signingKey:"different-unsigned-fixture-key-0123456789"})).toBeNull();
    return {jobId:plan.planHash,attemptId,stagingAuditId,plan,receipt,state:{status:"complete" as const},evaluation};
  }
  const logic = await verify("logic",logicAttempt);
  const pdf = await verify("pdf",pdfAttempt);
  const ref = (v:typeof pdf)=>({runId,stagingAuditId,planHash:v.plan.planHash,attemptId:v.attemptId});
  const validationReport = {...target.validationReport,productV4Verification:ref(logic),productV4PdfGeneration:ref(pdf),productV4PdfEvidence:{planHash:pdf.plan.planHash,attemptId:pdf.attemptId,receiptSignature:pdf.receipt.signature}};
  const artifactBytes = new Map(pdf.receipt.results.flatMap(result=>result.artifacts.filter(x=>x.mediaType==="application/pdf").map(x=>[x.id,bytes] as const)));
  const evidence = deriveProductV4PdfEvidence({
    snapshot:{importId:target.id,checksum:bundle.checksum,sourceUriOrKey:target.sourceUriOrKey,stagingAuditId,stagingRunId:runId,importState:{bundleType:"product",bundleId:target.bundleId,courseId:target.courseId,version:5,status:"draft",validationReport},bundle,binding:pdf.plan.binding,verificationAttemptId:pdf.attemptId,verificationPlanHash:pdf.plan.planHash},
    plan:pdf.plan,attemptId:pdf.attemptId,receipt:pdf.receipt,authority,artifactBytes,
  });
  expect(evidence).toHaveLength(1);
  await db.update(t.imporBundle).set({validationReport}).where(eq(t.imporBundle.id,target.id));
  await db.insert(t.buktiPdfBundle).values(evidence);
  await db.insert(t.reviewBundle).values({id:"v5-rehearsal-review",imporBundleId:target.id,reviewerId:actor,status:"approved"});
  await db.insert(t.reviewPedagogiBundle).values({id:"v5-rehearsal-pedagogic",imporBundleId:target.id,reviewerId:actor,contentFingerprint:productPedagogyFingerprint(bundle.products),policyVersion:QUALITY_POLICY_VERSION,status:"approved",exceptions:[],rubric:{
    verificationPlanHash:logic.plan.planHash,verificationReceiptSignature:logic.receipt.signature,
    sectionDecisions:a.sections.map(section=>({productId:a.id,sectionId:section.id,semanticHash:computeProductV4SectionSemanticHash(a,section.id),decision:"approved"})),
    criteria:PEDAGOGIC_CRITERION_IDS.map(criterionId=>({criterionId,status:"met",contentAnchors:[{targetType:"section",targetId:a.sections[0].id}],reason:"Reviewed exact content in inert fixture"})),
  }});
  await db.insert(t.reviewItemBundle).values(a.sections.map(section=>({id:"v5-review-"+section.id,imporBundleId:target.id,productId:a.id,reviewerId:actor,targetType:"article_section" as const,targetId:section.id,status:"approved" as const})));
  const binding = resolveProductV4PdfBinding({importId:target.id,diktatId:d.id,validationReport,verification:pdf});
  if (!binding) throw Error("UNBOUND_FIXTURE_PDF");
  const [[artifactId]] = artifactBytes;
  expect(binding.storageKey).toBe(buildProductVerificationKey(pdf.plan.planHash, artifactId));
  expect(binding.checksum).toBe(createHash("sha256").update(bytes).digest("hex"));
  // Verify against a serialized, attempt-keyed receipt, as canonical readers do.
  const receiptKey = buildProductVerificationKey(pdf.plan.planHash, `receipt-${pdf.attemptId}.json`);
  const receiptBytes = new TextEncoder().encode(JSON.stringify(pdf.receipt));
  return {logic,pdf,binding,bytes,receiptKey,receiptBytes};
}

export async function authenticateProductFixturePdf(signed:Awaited<ReturnType<typeof signFixtureEvidence>>, bundle:Bundle, importId:string, objects: Map<string,Uint8Array>) {
  expect(signed.pdf.plan.binding.importId).toBe(importId);
  const expected = signed.binding.storageKey;
  const receipt = authenticProductV4VerificationReceipt(JSON.parse(new TextDecoder().decode(objects.get(signed.receiptKey))),authority);
  expect(receipt?.signature).toBe(signed.pdf.receipt.signature);
  expect(receipt && evaluateProductV4Verification(signed.pdf.plan,[receipt],authority).ready).toBe(true);
  const corrupted = signed.bytes.slice();
  corrupted[corrupted.length-4] ^= 1;
  expect(await verifyCanonicalProductPdf({existingKey:expected,binding:signed.binding,read:async()=>corrupted})).toBe(false);
  expect(deriveProductV4VerificationPlan({bundle,binding:signed.pdf.plan.binding}).planHash).toBe(signed.pdf.plan.planHash);
  expect(await verifyCanonicalProductPdf({existingKey:expected,binding:signed.binding,read:async key=>objects.get(key)!})).toBe(true);
}
