import { describe, expect, mock, test } from "bun:test";
import type { ArchiveCanaryReceipt } from "@/lib/asesmen/archive-v5-presentation";
mock.module("server-only", () => ({}));
const { projectArchiveCanary, archiveCanaryDigest } = await import("@/lib/asesmen/archive-v5-presentation");
import { archiveSolutionItemPresentationSchema } from "@/lib/materials/solution-collection";
const text = (id: string, markdown: string) => ({ id, kind: "markdown" as const, markdown });
const ctx = { environment: "staging" as const, authenticated: true, hasFullCourseContentAccess: true, courseId: "course", exam: {
  courseId: "course", id: "synthetic-archive", status: "published", type: "tryout", settings: { reviewOnly: true, showDiscussion: true } } };
const slot = { courseId: "course", examId: "synthetic-archive", order: 1, questionId: "q1", type: "short_answer",
  content: { prompt: "How many sides does a square have?", promptUi: { figureId: "native-test-figure" }, explanation: "native answer" } };
const original = { kind: "original", attribution: "Synthetic staging fixture only", sources: [] };
const item = { id: "q1", title: "Square", questionType: "short_answer", discipline: "mathematics", template: "conceptual",
  prompt: [text("p","Synthetic square")], options: [], answer: { parts: [text("a","Four")], optionIds: [] },
  strategy: [text("s","Trace the boundary once.")], steps: [{ id:"t", operationMarkdown:"Mark one vertex and follow each edge.", reasonMarkdown:"The first vertex tells us when to stop." }],
  verification:[text("v","Each vertex has two incident edges; four vertices count eight incidences, or four edges.")],
  visuals: [], provenance: { problem: original, solution: original } };
const receipt: ArchiveCanaryReceipt = { courseId: slot.courseId, examId: slot.examId, questionId: slot.questionId,
  scope:"native_archive_full_course_only", nativeDigest:archiveCanaryDigest(slot), itemDigest:archiveCanaryDigest(archiveSolutionItemPresentationSchema.parse(item)),
  review: { correctness:true, reasoning:true, nativeProblemRights:true, solutionRights:true, visualRights:true } };
const project = (c = ctx, s = slot, i = item, r: ArchiveCanaryReceipt | null = receipt) => projectArchiveCanary(c,s,i,r);
describe("exact native archive V5 presentation canary", () => {
  test("opt-in projects typed reasoning only and never replaces the archive item", () => {
    const before = JSON.stringify(slot);
    expect(project()).toEqual({strategy:item.strategy,steps:item.steps,verification:item.verification,misconceptions:[],visuals:[]});
    expect(JSON.stringify(slot)).toBe(before);
    expect(project(ctx,slot,item,null)).toBeNull();
  });
  test("fail closed for active/hidden exams, direct-review URLs, wrong course, anonymous, free and prod", () => {
    for(const c of [{...ctx, environment:"production" as const},{...ctx, authenticated:false},{...ctx, hasFullCourseContentAccess:false},
      {...ctx, courseId:"other"},{...ctx, exam:{...ctx.exam, type:"quiz"}},{...ctx, exam:{...ctx.exam,status:"draft"}},
      {...ctx, exam:{...ctx.exam, settings:{reviewOnly:false,showDiscussion:true,view:"review"}}},
      {...ctx, exam:{...ctx.exam, settings:{reviewOnly:true,showDiscussion:false}}}]) {
      expect(projectArchiveCanary(c,slot,item,receipt)).toBeNull();
    }
  });
  test("exact rights, native revision, order, identity and V5 payload are individually required", () => {
    for(const k of Object.keys(receipt.review)) expect(projectArchiveCanary(ctx,slot,item,{...receipt,review:{...receipt.review,[k]:false}})).toBeNull();
    expect(project(ctx,{...slot,order:2})).toBeNull();
    expect(project(ctx,{...slot,content:{...slot.content,promptUi:{figureId:"different"}}})).toBeNull();
    expect(project(ctx,{...slot,examId:"other"})).toBeNull();
    expect(project(ctx,slot,{...item,title:"edited"})).toBeNull();
    expect(project(ctx,slot,item,{...receipt,questionId:"q2"})).toBeNull();
  });
  test("requires strict plain server data, rejects inherited, unknown and nonliteral input without invoking getters", () => {
    for (const c of [null, {...ctx, authenticated:"false"}, {...ctx, hasFullCourseContentAccess:1}, {...ctx, role:"admin"},
      {...ctx, exam:{...ctx.exam, settings:Object.create({reviewOnly:true,showDiscussion:true})}}, Object.create(ctx)]) {
      expect(projectArchiveCanary(c,slot,item,receipt)).toBeNull();
    }
    const accessor = Object.defineProperty({...receipt}, "review", { enumerable:true, get() { throw new Error("must not execute"); } });
    for (const r of [null, {...receipt, release:true}, {...receipt, itemDigest:"1"}, {...receipt, review:{...receipt.review, release:true}},
      {...receipt,review:{...receipt.review,visualRights:"true"}}, {...receipt,review:Object.create(receipt.review)}, Object.create(receipt), accessor]) {
      expect(projectArchiveCanary(ctx,slot,item,r)).toBeNull();
    }
    expect(projectArchiveCanary(ctx,Object.create(slot),item,receipt)).toBeNull();
    expect(projectArchiveCanary(ctx,slot,Object.create(item),receipt)).toBeNull();
  });
  test("does not project unreviewed image transports through text fields", () => {
    const figure = { id:"local-geometry",kind:"geometry_2d",label:"Typed figure",description:"Two points",bounds:{xMin:-2,xMax:2,yMin:-2,yMax:2},
      geometry:{points:[{id:"a",x:0,y:0},{id:"b",x:1,y:1}],segments:[{id:"ab",from:"a",to:"b"}]},
      staticFallback:{type:"text",summary:"Segment",content:"A diagonal segment."} };
    expect(archiveSolutionItemPresentationSchema.safeParse({...item,visuals:[figure]}).success).toBe(true);
    for (const raw of ["![secret](/api/private)", "![protected][reference]", "[source](/private)", "<img src='/api/secret'>",
      "![inline](data:image/png;base64,AAAA)", "https://example.invalid/image.png", "[ref]: /private", "<picture></picture>"]) {
      for(const input of [{...item,strategy:[text("s",raw)]},{...item,steps:[{...item.steps[0],reasonMarkdown:raw}]},
        {...item,verification:[text("v",raw)]},{...item,misconceptions:[{id:"m",misconceptionMarkdown:"A misconception",correctionMarkdown:raw}]},
        {...item,visuals:[{...figure,staticFallback:{...figure.staticFallback,content:raw}}]}]) {
        expect(archiveSolutionItemPresentationSchema.safeParse(input).success).toBe(false);
      }
    }
    expect(archiveSolutionItemPresentationSchema.safeParse({...item, provenance:{...item.provenance,
      problem:{...original,kind:"adapted",sources:[{title:"Attributed original",locator:"p. 3",url:"https://example.invalid/source"}]}}}).success).toBe(true);
  });
  test("shared V5 item rules reject shallow-valid but inconsistent or unsafe material", () => {
    expect(archiveSolutionItemPresentationSchema.safeParse({...item, answer:{parts:[text("p","duplicate existing ID")],optionIds:[]}}).success).toBe(false);
    expect(archiveSolutionItemPresentationSchema.safeParse({...item,template:"choice"}).success).toBe(false);
    expect(archiveSolutionItemPresentationSchema.safeParse({...item, steps:[{...item.steps[0],parts:[{kind:"visual_ref",id:"bad",visualId:"missing"}]}]}).success).toBe(false);
  });
});
