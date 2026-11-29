import { describe, it, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { essayReceipt, reviewEvidence, summarizeReview } from "../../lib/student-assessment-review/evidence";

describe("private post-submit coaching", () => {
  it("uses missed questions first and never labels a pending essay incorrect", () => {
    const rows = [reviewEvidence(1,"multiple_choice",true),reviewEvidence(2,"essay",null),
      reviewEvidence(3,"short_answer",false),reviewEvidence(4,"multiple_choices",false)];
    expect(summarizeReview(rows).counts).toEqual({ correct:1, revisit:2, manual:1 });
    expect(summarizeReview(rows).targets.map(r => r.order)).toEqual([3,4]);
  });
  it("keeps free responses and attachment names out of the evidence even when supplied by a legacy projection", () => {
    const payload = { selected: "private.pdf", expected: "private expected" };
    for (const type of ["essay","short_answer"]) {
      expect(reviewEvidence(1,type,false,payload)).not.toHaveProperty("choice");
    }
    expect(summarizeReview([reviewEvidence(1,"essay",null,payload)]).targets).toEqual([]);
    expect(reviewEvidence(1,"multiple_choice",false,{selected:"B",expected:"A"}).choice).toEqual({selected:"B",expected:"A"});
  });
  it("shows the right essay receipt without exposing its text, filename or storage key", () => {
    expect([undefined, { text: "  " }, { text: "Reason" }, ["Legacy response"], {fileKey:"private/key"}, {text:"Reason", fileKey:"private/key"}].map(essayReceipt))
      .toEqual(["blank","blank","text","text","file","both"]);
  });
  it("only sends public locale-specific teaching instructions to the provider", () => {
    const src = readFileSync("lib/student-assessment-review/coaching.ts","utf8");
    expect(src).toContain("async (locale: Locale)");
    expect(src).not.toMatch(/ReviewEvidence|attemptId|studentId|fileKey|userId:|answerSnapshot/);
  });
});
