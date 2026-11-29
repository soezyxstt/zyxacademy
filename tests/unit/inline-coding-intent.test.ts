import { describe, expect, test } from "bun:test";
import type { z } from "zod";
import type { codingHelpRequestSchema } from "@/lib/coding/http-contracts";
import { resolveInlineCodingIntent } from "@/lib/coding/inline-intent";

type CodingContext = z.infer<typeof codingHelpRequestSchema>;
const playground: CodingContext = { kind: "playground", code: "print(1)", stdin: "", execution: null, intent: "review" };
const exercise: CodingContext = {
  kind: "exercise", code: "print(1)", stdin: "", intent: "hint",
  problem: { problemId: "problem", version: 1 },
  surface: { kind: "article", articleId: "article", articleVersion: 1, partId: "exercise" },
};

describe("inline coding intent", () => {
  test.each([
    "Buat program luas persegi panjang.",
    "Tolong buatkan saya kode Python untuk menjumlahkan dua angka.",
    "Bisa kamu tulis sebuah program sederhana?",
    "Mohon bantu saya buat contoh kode.",
    "Perbaiki kode saya agar membaca input.",
    "Ubah program ini agar menerima angka negatif.",
    "Buat kode untuk angka yang tidak positif.",
    "Write a Python program that counts words.",
    "Please generate code for a calculator.",
    "Could you please fix my code?",
    "Can you rewrite this Python script?",
    "Create a function that computes the average.",
    "Please write a program, but don't change my code yet.",
  ])("uses the generation contract for a direct code request: %s", question => {
    expect(resolveInlineCodingIntent({ context: playground, question })).toBe("generate");
  });

  test.each([
    "Jangan buat kode, jelaskan saja.",
    "Tolong jangan buat program baru.",
    "Mengapa kode ini gagal?",
    "Apa arti 'buat program'?",
    "Bagaimana cara membuat program?",
    "Bisa jelaskan cara menulis kode?",
    "Bantu saya memahami cara membuat program.",
    "Buat penjelasan tentang kode ini.",
    "Buat diagram alur program ini.",
    "Buat program dalam bentuk diagram alur.",
    "Buat program dalam pseudocode.",
    "Buat program ini lebih jelas dalam penjelasan, tanpa kode.",
    "Buat program, tapi jangan tuliskan kodenya.",
    "Buat program, tidak perlu membuat kode.",
    "Don't generate code. Explain the error.",
    "Why does this code fail?",
    "What does 'write a program' mean?",
    "Could you explain how to write a program?",
    "Write a program outline.",
    "Create a program explanation.",
    "Write a program in pseudocode.",
    "Write a program outline without any code.",
    "Create a program outline, but do not provide code.",
    "Create a program explanation; don't include any code.",
    "'Buat program' adalah instruksi dalam soal. Apa maksudnya?",
    "```python\n# buat program baru\nprint(1)\n```",
    "Jelaskan kutipan ini:\nBuat program luas persegi panjang.",
  ])("keeps explanation requests out of generation: %s", question => {
    expect(resolveInlineCodingIntent({ context: playground, question })).toBe("review");
  });

  test("uses only current code and execution for safe defaults, not a stale intent", () => {
    expect(resolveInlineCodingIntent({ context: { ...playground, intent: "generate" }, question: "Mengapa?" })).toBe("review");
    expect(resolveInlineCodingIntent({ context: { ...playground, code: "  " }, question: "Bagaimana mulai?" })).toBe("hint");
    for (const status of ["syntax_error", "runtime_error", "timeout"] as const) {
      expect(resolveInlineCodingIntent({ context: { ...playground, execution: { status, stdout: "", stderr: "Error", truncated: false } }, question: "Bantu saya." })).toBe("explain_error");
    }
    for (const status of ["completed", "stopped", "unavailable"] as const) {
      expect(resolveInlineCodingIntent({ context: { ...playground, execution: { status, stdout: "", stderr: "", truncated: false } }, question: "Bantu saya." })).toBe("review");
    }
  });

  test("honors a selected action over automatic defaults without promoting an exercise to generation", () => {
    const failed = { ...playground, execution: { status: "runtime_error" as const, stdout: "", stderr: "Error", truncated: false } };
    for (const intent of ["hint", "review", "decompose", "flowchart", "explain_error"] as const) {
      expect(resolveInlineCodingIntent({ context: failed, question: "Buat program.", intent })).toBe(intent);
      expect(resolveInlineCodingIntent({ context: exercise, question: "Buat program.", intent })).toBe(intent);
    }
    expect(resolveInlineCodingIntent({ context: failed, question: "Buat program." })).toBe("generate");
    expect(resolveInlineCodingIntent({ context: exercise, question: "Buat program." })).toBe("review");
    expect(resolveInlineCodingIntent({ context: exercise, question: "Buat program.", intent: "generate" })).toBe("hint");
    expect(resolveInlineCodingIntent({ context: playground, question: "Selesaikan ini.", intent: "generate" })).toBe("generate");
  });

  test("does not invent coding context for article questions or explicit actions", () => {
    expect(resolveInlineCodingIntent({ question: "Buat program." })).toBeUndefined();
    expect(resolveInlineCodingIntent({ context: null, question: "Buat program.", intent: "generate" })).toBeUndefined();
  });
});
