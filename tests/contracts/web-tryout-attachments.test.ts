import { beforeAll, expect, mock, test } from "bun:test";

mock.module("server-only", () => ({}));

type Verify = typeof import("@/lib/student/web-tryout-attachments").canonicalizeWebTryoutAttachments;
type Sign = typeof import("@/lib/student/tryout-attachment-receipt").signTryoutAttachment;
let verify: Verify;
let sign: Sign;
beforeAll(async () => {
  process.env.SKIP_ENV_VALIDATION = "1";
  process.env.BETTER_AUTH_SECRET ??= "test-web-tryout-attachment-receipt-secret";
  verify = (await import("@/lib/student/web-tryout-attachments")).canonicalizeWebTryoutAttachments;
  sign = (await import("@/lib/student/tryout-attachment-receipt")).signTryoutAttachment;
});

const examId = "exam-key";
const questions = [{ id: "essay", type: "essay", content: { acceptsFile: true } }, { id: "other", type: "essay", content: { acceptsFile: true } }];
const file = (name: string, userId = "owner", questionId = "essay") => {
  const value = { fileKey: `exams/exam-key/attachments/${name}`, fileName: name, fileSize: "0.01 MB" };
  return { ...value, receipt: sign({ ...value, userId, examId, questionId, requestId: "web" }) };
};
const run = (answers: Record<string, unknown>, inspectObject?: Parameters<Verify>[0]["inspectObject"]) =>
  verify({ examId, questions, answers, userId: "owner", inspectObject });

test("canonicalizes several signed web attachments without persisting receipt or untrusted metadata", async () => {
  const first = file("work.pdf"), second = file("photo.png");
  const accepted = await run({ essay: { type: "essay", text: "Steps", attachments: [first, { ...second, ignored: true }] } });
  expect(accepted).toEqual({ essay: { type: "essay", text: "Steps", attachments: [
    { fileKey: first.fileKey, fileName: "work.pdf", fileSize: "0.01 MB" },
    { fileKey: second.fileKey, fileName: "photo.png", fileSize: "0.01 MB" },
  ] } });
});

test("reuses a legacy draft file only when stored metadata confirms the owner and object size", async () => {
  const legacy = { fileKey: "exams/exam-key/attachments/legacy.png", fileName: "legacy.png", fileSize: "99 MB" };
  const inspect = async () => ({ size: 1024, metadata: { uploadedby: "owner", domain: "exam-essay-attachment" } });
  const accepted = await run({ essay: { type: "essay", text: "", ...legacy, attachments: [file("work.pdf")] } }, inspect);
  expect(accepted).toMatchObject({ essay: { attachments: [{ ...legacy, fileSize: "0.00 MB" }, { fileName: "work.pdf" }] } });
  await expect(run({ essay: { type: "essay", ...legacy } }, async () => ({ size: 1024, metadata: { uploadedby: "other", domain: "exam-essay-attachment" } }))).rejects.toThrow();
});

test("rejects unsigned, duplicate, moved and excess attachment entries", async () => {
  const signed = file("work.pdf");
  const invalid = [
    { essay: { attachments: [{ ...signed, receipt: undefined }] } },
    { essay: { attachments: [file("work.pdf", "other")] } },
    { other: { attachments: [signed] } },
    { essay: { attachments: [signed, signed] } },
    { essay: { attachments: Array.from({ length: 6 }, (_, i) => file(`work-${i}.pdf`)) } },
  ];
  for (const answers of invalid) await expect(run(answers)).rejects.toThrow();
});
