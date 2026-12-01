import { describe, expect, mock, test } from "bun:test";
mock.module("server-only", () => ({}));
const { archiveCanaryDigest: hash } = await import("@/lib/asesmen/archive-v5-presentation");
const { ARCHIVE_RECEIPT_CANARY: key, ARCHIVE_RECEIPT_CANARY_STUDENT: caller, readSyntheticArchiveReasoning: read } =
  await import("@/lib/asesmen/archive-v5-receipt-admission");

const audience = "native_archive_full_course_only";
const markdown = (id: string, text: string) => ({ id, kind: "markdown", markdown: text });
const provenance = { kind: "original", attribution: "Synthetic canary, authored only for this test", sources: [] };
function fixture() {
  const exam = { id:key.examId, courseId:key.courseId, status:"published", type:"tryout",
    settings:{ reviewOnly:true,showDiscussion:true, maxAttempts:2 } };
  const slot = { ...key, order:1, type:"short_answer", content:{ prompt:"What is half of four?", points:5,
    promptUi:{ nativeFigureMediaRef:"synthetic-squares-original" }, correctAnswerLabel:"ORIGINAL-ANSWER-STAYS-NATIVE" } };
  const candidate = { id:key.questionId,title:"Two equal groups",questionType:"short_answer",discipline:"mathematics",template:"conceptual",
    prompt:[markdown("p","Proof fixture")],options:[],answer:{ parts:[markdown("a","The quantity is two.")],optionIds:[] },
    strategy:[markdown("s","Share equally.")],steps:[{ id:"step",operationMarkdown:"Divide into two identical groups.",reasonMarkdown:"A half is one of two equal parts." }],
    verification:[markdown("check","Two plus two gives four.")],visuals:[],provenance:{problem:provenance,solution:provenance} };
  const contentDigest = hash("ORIGINAL FIGURE BYTES");
  const nativeAssets = [{ immutableKey:`sha256:${contentDigest}`, contentDigest }];
  const version = 2;
  const binding = { revision:version, nativeExamDigest:hash(exam), nativeSlotDigest:hash(slot),
    candidateDigest:hash(candidate), nativeAssetManifestDigest:hash(nativeAssets) };
  const evidence = { key:{...key}, binding:{...binding}, audience, environment:"staging", submittedAt:100, validUntil:500,
    problem:{grantId:"grant-p", sourceDigest:hash("original synthetic source"), ownerRef:"source-owner"},
    solution:{grantId:"grant-s", sourceDigest:hash("authored synthetic solution"), ownerRef:"author"},
    figures:{grantId:"grant-f", sourceDigest:binding.nativeAssetManifestDigest, ownerRef:"visual-owner"} };
  const receipt = { key:{...key}, binding:{...binding}, profile:"native_archive_v5_canary_receipt.v1", audience,
    receiptId:"receipt-2", authorId:"author", reviewedBy:{actorId:"reviewer",at:120}, approvedBy:{actorId:"admin",at:130},
    evidenceDigest:hash(evidence),notBefore:150,expiresAt:450 };
  return { now:200,caller,access:{requestedCourseId:key.courseId,legacyCourseId:key.courseId,isAuthenticated:true,
    hasCourseAccess:true,hasFullContentAccess:true},exam,slot,version,candidate,nativeAssets,evidence,receipt,
    activeReceiptId:"receipt-2",revokedAt:null as number|null,
    currentGrants:(["problem","solution","figures"] as const).map(kind=>({...evidence[kind], key:{...key}, kind, audience, environment:"staging", expiresAt:600})),
    currentAcademicReviewerIds:["reviewer"],currentAdminIds:["admin"] };
}
type Fixture = ReturnType<typeof fixture>;
const project = (snapshot: unknown) => read({readCurrentForSession:async () => snapshot},"staging",key);
async function deny(edits: Array<(s: Fixture) => unknown>) {
  for (const edit of edits) {
    const s = fixture();
    edit(s);
    expect(await project(s)).toBeNull();
  }
}

describe("disabled synthetic native archive receipt repository", () => {
  test("reads only an exact reviewed current slot and returns no native payload, answer, evidence or receipt", async () => {
    const seeded = fixture();
    const before = JSON.stringify(seeded);
    const result = await project(seeded);
    expect(result).not.toBeNull();
    expect(result?.steps).toEqual(seeded.candidate.steps);
    expect(Object.keys(result ?? {}).sort()).toEqual(["misconceptions","steps","strategy","verification","visuals"]);
    expect(JSON.stringify(seeded)).toBe(before);
  });
  test("only its exact independent synthetic key and staging may reach the repository", async () => {
    const repo = { readCurrentForSession:mock(async () => fixture()) };
    expect(await read(repo, "production", key)).toBeNull();
    expect(await read(repo, "development", key)).toBeNull();
    expect(await read(repo, "staging", {...key,questionId:"other"})).toBeNull();
    expect(await read(repo, "staging", {...key,courseId:"ma1101"})).toBeNull();
    expect(await read(repo, "staging", {...key,receipt:{active:true}})).toBeNull();
    expect(await read(repo, "staging", Object.create(key))).toBeNull();
    expect(repo.readCurrentForSession).not.toHaveBeenCalled();
  });
  test("evidence and decisions bind exact source revisions, figure bytes and reasoning", async () => {
    await deny([
      s => s.version++, s => s.exam.settings.maxAttempts++, s => s.slot.order++,
      s => s.slot.content.points++, s => s.slot.content.prompt="changed",
      s => s.slot.content.promptUi.nativeFigureMediaRef="changed",
      s => s.nativeAssets[0].contentDigest=hash("different immutable bytes"),
      s => s.candidate.steps[0].reasonMarkdown="changed",
      s => s.receipt.binding.candidateDigest=hash("changed"),
      s => s.evidence.problem.ownerRef="unknown", s => s.evidence.figures.sourceDigest=hash("bad figure grant"),
      s => s.currentGrants=s.currentGrants.filter(g=>g.grantId!=="grant-f"),
      s => { s.evidence.problem.ownerRef="spoofed"; s.evidence.problem.sourceDigest=hash("fake proof"); s.receipt.evidenceDigest=hash(s.evidence); },
      s => { s.currentGrants[0].expiresAt=s.now; },
      s => { s.currentGrants[0].kind="solution"; },
      s => {
        s.nativeAssets[0].immutableKey="mutable-alias";
        const d=hash(s.nativeAssets);
        s.evidence.binding.nativeAssetManifestDigest=d; s.receipt.binding.nativeAssetManifestDigest=d;
        s.currentGrants[2].sourceDigest=d; s.evidence.figures.sourceDigest=d;
        s.receipt.evidenceDigest=hash(s.evidence);
      },
    ]);
  });
  test("requires authenticated full native entitlement, current independent authorizations and unrevoked active receipt", async () => {
    await deny([
      s => s.access.hasFullContentAccess=false, s => s.access.hasCourseAccess=false,
      s => s.access.isAuthenticated=false, s => Object.assign(s,{caller:"random-user"}),
      s => Object.assign(s.access,{legacyCourseId:"other"}), s => s.exam.settings.reviewOnly=false,
      s => s.exam.settings.showDiscussion=false, s => s.revokedAt=190, s => s.activeReceiptId="new-receipt",
      s => s.currentAdminIds=[], s => s.currentAcademicReviewerIds=[],
      s => s.receipt.approvedBy.actorId=s.receipt.authorId, s => s.receipt.reviewedBy.actorId=s.receipt.approvedBy.actorId,
      s => s.currentAdminIds.push(s.receipt.authorId) && (s.receipt.approvedBy.actorId=s.receipt.authorId),
      s => s.now=149, s => s.now=450, s => s.receipt.expiresAt=501,
    ]);
  });
  test("rejects unchecked prototypes and accessors without invoking them", async () => {
    const seeded = fixture();
    expect(await project({...seeded,receipt:Object.create(seeded.receipt)})).toBeNull();
    expect(await project(Object.create(seeded))).toBeNull();
    expect(await project({...seeded,access:Object.create(seeded.access)})).toBeNull();
    let accessed = false;
    const accessor = Object.defineProperty({...seeded}, "receipt", { enumerable:true, get() { accessed = true; return seeded.receipt; } });
    expect(await project(accessor)).toBeNull();
    expect(accessed).toBe(false);
  });
  test("reads the latest revocation state on every call and keeps legacy on repository failure", async () => {
    const seeded = fixture();
    const repo = { readCurrentForSession:mock(async () => structuredClone(seeded)) };
    expect(await read(repo,"staging",key)).not.toBeNull();
    seeded.revokedAt=seeded.now;
    expect(await read(repo,"staging",key)).toBeNull();
    expect(repo.readCurrentForSession).toHaveBeenCalledTimes(2);
    expect(await read({readCurrentForSession:async()=>{throw new Error("unavailable");}},"staging",key)).toBeNull();
  });
});
