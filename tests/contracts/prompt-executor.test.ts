import { describe, expect, it, spyOn, beforeAll, beforeEach, afterEach } from "bun:test";
import { db } from "@/db";
import { user, pengguna } from "@/db/schema";

beforeAll(async () => {
  const ids = ["usr_test_001", "usr_test_002", "usr_test_003", "usr_test_004", "usr_test_005", "usr_test_006", "usr_test_007", "usr_test_008", "usr_quota_exceeded", "usr_provenance_010", "usr_struct_001", "usr_metric_001", "usr_fallback_001", "usr_zyra_recovery", "usr_zyra_recovery_safety"];
  await db.insert(user).values(ids.map(id => ({ id, name: id, email: `${id}@example.invalid`, role: "student" as const })));
  await db.insert(pengguna).values(ids.map(id => ({ id, status: "active" as const })));
});

process.env.MOCK_GEMINI = "true";
import { repairJsonString } from "@/lib/ko-utils";
import { loadAiFixture } from "../helpers/ai-fixtures";
import { PromptExecutor, getStructuredOutputMetrics, resetStructuredOutputMetrics } from "@/lib/prompt-executor";
import { PromptContract } from "@/lib/ai/contracts";
import { POLICY_JSON_STRICT, POLICY_ZYX_VOICE, POLICY_MATH_LATEX } from "@/lib/ai/policies";
import { SemanticValidator } from "@/lib/ai/validation";
import * as geminiModule from "@/lib/gemini";
import { RequestLifecycle, RequestLifecycleError } from "@/lib/ai/request-lifecycle";
import { ProviderAdapterError } from "@/lib/ai/provider/errors";
import { UsageBudgetService } from "@/lib/usage-budget-service";
import * as aiRouter from "@/lib/ai-router";
import { z } from "zod";
import { buildPedagogyContext } from "@/lib/zyra/pedagogy/context";
import { ZyraTeachingResponseSchema } from "@/lib/zyra/pedagogy/contracts";
import { runPedagogicalTurn } from "@/lib/zyra/pedagogy/harness";
import { zyraSceneExamples } from "@/prompts/zyra/scene-3d";

describe("PromptExecutor Contract Tests", () => {
  beforeEach(() => {
    process.env.MOCK_GEMINI = "true";
  });

  afterEach(() => {
    // restore mocks if any
  });

  it("characterization: repairs json string with trailing commas or unescaped characters", () => {
    const rawMalformedJson = '{"name": "test", "items": [1, 2, 3,]}';
    const repaired = repairJsonString(rawMalformedJson);
    expect(() => JSON.parse(repaired)).not.toThrow();
  });

  it.each([false, true])("preserves Python and prose newlines in fenced JSON (repair needed: %s)", (needsRepair) => {
    const code = 'print("first")\nprint("second")';
    const prose = "The expressions differ.\nequations follow.";
    const output = { code, prose, formula: String.raw`$\frac{1}{2}$` };
    const json = needsRepair
      ? JSON.stringify(output).replace(/}$/, String.raw`,"anotherFormula":"$\pi$",}`)
      : JSON.stringify(output);

    expect(JSON.parse(repairJsonString("```json\n" + json + "\n```"))).toMatchObject(output);
  });

  it("preserves an unescaped inequality when repairing a trailing comma", () => {
    const rawMalformedJson = String.raw`{"formula":"$a \neq b$",}`;

    expect(JSON.parse(repairJsonString(rawMalformedJson))).toEqual({ formula: String.raw`$a \neq b$` });
  });

  it("preserves newlines before single-letter variables like i when repairing trailing commas", () => {
    expect(JSON.parse(repairJsonString('{"code":"print(1)\\ni = 2",}'))).toEqual({ code: "print(1)\ni = 2" });
    expect(JSON.parse(repairJsonString('{"code":"print(\'$5\')\\ni = 2",}'))).toEqual({ code: "print('$5')\ni = 2" });
  });

  it("preserves short math-only LaTeX commands like \\nu and \\ni inside math delimiters", () => {
    expect(JSON.parse(repairJsonString(String.raw`{"formula":"$\nu$",}`))).toEqual({ formula: String.raw`$\nu$` });
    expect(JSON.parse(repairJsonString(String.raw`{"formula":"$A \ni x$",}`))).toEqual({ formula: String.raw`$A \ni x$` });
  });

  it("characterization: validates schema version in prompt executor fixtures", () => {
    const fixture = loadAiFixture("source-coverage.json");
    expect(fixture.schemaVersion).toBe("1.0");
    expect(fixture.requirementId).toBe("AI-TUTOR-COV-001");
  });

  it("AI-PROMPT-001: Execute prompt contract with policy composition and validated output schema", async () => {
    const spy = spyOn(geminiModule, "generateContentWithFallback");
    spy.mockResolvedValueOnce({
      response: { text: JSON.stringify({ title: "Turunan", explanation: "Turunan menyatakan laju perubahan." }) },
      modelUsed: "gemini-2.5-flash",
      viaGateway: true,
      promptTokenCount: 120,
      candidatesTokenCount: 45,
    });

    const schema = z.object({
      title: z.string(),
      explanation: z.string(),
    });

    const contract: PromptContract<{ topic: string }, z.infer<typeof schema>> = {
      stageId: "tutor-explanation",
      promptVersion: "1.0",
      policies: [POLICY_JSON_STRICT, POLICY_ZYX_VOICE],
      inputSchemaVersion: "1.0",
      outputSchemaVersion: "1.0",
      systemInstruction: "Berikan penjelasan konsep.",
      userPrompt: (vars) => `Jelaskan topik ${vars.topic}`,
    };

    const result = await PromptExecutor.run({
      userId: "usr_test_001",
      contract,
      variables: { topic: "Kalkulus" },
      schema,
    });

    expect(result.success).toBe(true);
    expect(result.outcome).toBe("success");
    expect(result.data?.title).toBe("Turunan");
    expect(result.retryCount).toBe(0);
    expect(result.violationCodes.length).toBe(0);
    expect(result.traceId).toBeDefined();

    spy.mockRestore();
  });

  it("AI-PROMPT-002: Perform single automatic repair attempt on malformed JSON parse failure", async () => {
    const spy = spyOn(geminiModule, "generateContentWithFallback");
    // Initial call returns malformed JSON
    spy.mockResolvedValueOnce({
      response: { text: "{ malformed json content ... }" },
      modelUsed: "gemini-2.5-flash",
      viaGateway: false,
      promptTokenCount: 80,
      candidatesTokenCount: 20,
    });
    // Repair call returns valid JSON
    spy.mockResolvedValueOnce({
      response: { text: JSON.stringify({ answer: "Fixed answer" }) },
      modelUsed: "gemini-2.5-flash",
      viaGateway: false,
      promptTokenCount: 150,
      candidatesTokenCount: 30,
    });

    const schema = z.object({ answer: z.string() });
    const contract: PromptContract<any, z.infer<typeof schema>> = {
      stageId: "quiz-generation",
      promptVersion: "1.0",
      policies: [POLICY_JSON_STRICT],
      inputSchemaVersion: "1.0",
      outputSchemaVersion: "1.0",
      systemInstruction: "Generate quiz",
      userPrompt: () => "Generate question",
    };

    const result = await PromptExecutor.run({
      userId: "usr_test_002",
      contract,
      variables: {},
      schema,
    });

    expect(result.success).toBe(true);
    expect(result.outcome).toBe("success");
    expect(result.data?.answer).toBe("Fixed answer");
    expect(result.retryCount).toBe(1);

    spy.mockRestore();
  });

  it("AI-PROMPT-003: Perform bounded repair attempt on Zod schema validation failure", async () => {
    const spy = spyOn(geminiModule, "generateContentWithFallback");
    // Initial call returns JSON missing required field 'score'
    spy.mockResolvedValueOnce({
      response: { text: JSON.stringify({ feedback: "Great work" }) },
      modelUsed: "gemini-2.5-flash",
      viaGateway: false,
      promptTokenCount: 100,
      candidatesTokenCount: 25,
    });
    // Repair call returns complete valid JSON
    spy.mockResolvedValueOnce({
      response: { text: JSON.stringify({ feedback: "Great work", score: 95 }) },
      modelUsed: "gemini-2.5-flash",
      viaGateway: false,
      promptTokenCount: 160,
      candidatesTokenCount: 35,
    });

    const schema = z.object({ feedback: z.string(), score: z.number() });
    const contract: PromptContract<any, z.infer<typeof schema>> = {
      stageId: "mistake-feedback",
      promptVersion: "1.0",
      policies: [POLICY_JSON_STRICT],
      inputSchemaVersion: "1.0",
      outputSchemaVersion: "1.0",
      systemInstruction: "Evaluate student submission",
      userPrompt: () => "Evaluate",
    };

    const result = await PromptExecutor.run({
      userId: "usr_test_003",
      contract,
      variables: {},
      schema,
    });

    expect(result.success).toBe(true);
    expect(result.outcome).toBe("success");
    expect(result.data?.score).toBe(95);
    expect(result.retryCount).toBe(1);

    spy.mockRestore();
  });

  it("AI-PROMPT-004: Perform bounded repair attempt on semantic validation failure", async () => {
    const spy = spyOn(geminiModule, "generateContentWithFallback");
    // Initial call returns short explanation violating semantic rule
    spy.mockResolvedValueOnce({
      response: { text: JSON.stringify({ title: "Limit", explanation: "Short" }) },
      modelUsed: "gemini-2.5-flash",
      viaGateway: false,
      promptTokenCount: 90,
      candidatesTokenCount: 15,
    });
    // Repair call returns detailed explanation passing semantic rule
    spy.mockResolvedValueOnce({
      response: { text: JSON.stringify({ title: "Limit", explanation: "Limit adalah nilai yang didekati oleh suatu fungsi." }) },
      modelUsed: "gemini-2.5-flash",
      viaGateway: false,
      promptTokenCount: 140,
      candidatesTokenCount: 40,
    });

    const schema = z.object({ title: z.string(), explanation: z.string() });
    const minLengthValidator: SemanticValidator<any, z.infer<typeof schema>> = {
      id: "explanation-min-length",
      version: "1.0",
      validate: (out) => {
        if (out.explanation.length < 10) {
          return [{
            code: "EXPLANATION_TOO_SHORT",
            path: "explanation",
            message: "Explanation must be at least 10 characters long.",
            severity: "error",
          }];
        }
        return [];
      },
    };

    const contract: PromptContract<any, z.infer<typeof schema>> = {
      stageId: "tutor-explanation",
      promptVersion: "1.0",
      policies: [POLICY_JSON_STRICT],
      inputSchemaVersion: "1.0",
      outputSchemaVersion: "1.0",
      validators: [minLengthValidator],
      validatorVersion: "1.0",
      systemInstruction: "Explain topic",
      userPrompt: () => "Explain Limit",
    };

    const result = await PromptExecutor.run({
      userId: "usr_test_004",
      contract,
      variables: {},
      schema,
    });

    expect(result.success).toBe(true);
    expect(result.outcome).toBe("success");
    expect(result.retryCount).toBe(1);

    spy.mockRestore();
  });

  it("AI-PROMPT-005: Permitted field repair succeeds when modified field is in repairableFields", async () => {
    const spy = spyOn(geminiModule, "generateContentWithFallback");
    // Initial call has bad explanation
    spy.mockResolvedValueOnce({
      response: { text: JSON.stringify({ conceptId: "C101", explanation: "x" }) },
      modelUsed: "gemini-2.5-flash",
      viaGateway: false,
      promptTokenCount: 80,
      candidatesTokenCount: 15,
    });
    // Repair changes only explanation
    spy.mockResolvedValueOnce({
      response: { text: JSON.stringify({ conceptId: "C101", explanation: "Konsep turunan fungsi aljabar." }) },
      modelUsed: "gemini-2.5-flash",
      viaGateway: false,
      promptTokenCount: 130,
      candidatesTokenCount: 35,
    });

    const schema = z.object({ conceptId: z.string(), explanation: z.string() });
    const minLengthValidator: SemanticValidator<any, z.infer<typeof schema>> = {
      id: "explanation-min-length",
      version: "1.0",
      validate: (out) => {
        if (out.explanation.length < 5) {
          return [{
            code: "EXPLANATION_TOO_SHORT",
            path: "explanation",
            message: "Explanation too short",
            severity: "error",
          }];
        }
        return [];
      },
    };

    const contract: PromptContract<any, z.infer<typeof schema>> = {
      stageId: "ko-extraction",
      promptVersion: "1.0",
      policies: [POLICY_JSON_STRICT],
      inputSchemaVersion: "1.0",
      outputSchemaVersion: "1.0",
      validators: [minLengthValidator],
      repairableFields: ["explanation"],
      systemInstruction: "Extract KO",
      userPrompt: () => "Extract",
    };

    const result = await PromptExecutor.run({
      userId: "usr_test_005",
      contract,
      variables: {},
      schema,
    });

    expect(result.success).toBe(true);
    expect(result.outcome).toBe("success");
    expect(result.data?.conceptId).toBe("C101");
    expect(result.retryCount).toBe(1);

    spy.mockRestore();
  });

  it("AI-PROMPT-006: Forbidden cross-field mutation fails with CROSS_FIELD_MUTATION when repair modifies unallowed field", async () => {
    const spy = spyOn(geminiModule, "generateContentWithFallback");
    // Initial call has bad explanation
    spy.mockResolvedValueOnce({
      response: { text: JSON.stringify({ conceptId: "C101", explanation: "x" }) },
      modelUsed: "gemini-2.5-flash",
      viaGateway: false,
      promptTokenCount: 80,
      candidatesTokenCount: 15,
    });
    // Repair modifies conceptId (unallowed mutation!)
    spy.mockResolvedValueOnce({
      response: { text: JSON.stringify({ conceptId: "MUTATED_C999", explanation: "Valid long explanation here" }) },
      modelUsed: "gemini-2.5-flash",
      viaGateway: false,
      promptTokenCount: 130,
      candidatesTokenCount: 35,
    });

    const schema = z.object({ conceptId: z.string(), explanation: z.string() });
    const minLengthValidator: SemanticValidator<any, z.infer<typeof schema>> = {
      id: "explanation-min-length",
      version: "1.0",
      validate: (out) => {
        if (out.explanation.length < 5) {
          return [{
            code: "EXPLANATION_TOO_SHORT",
            path: "explanation",
            message: "Explanation too short",
            severity: "error",
          }];
        }
        return [];
      },
    };

    const contract: PromptContract<any, z.infer<typeof schema>> = {
      stageId: "ko-extraction",
      promptVersion: "1.0",
      policies: [POLICY_JSON_STRICT],
      inputSchemaVersion: "1.0",
      outputSchemaVersion: "1.0",
      validators: [minLengthValidator],
      repairableFields: ["explanation"], // conceptId is NOT in allowlist!
      systemInstruction: "Extract KO",
      userPrompt: () => "Extract",
    };

    const result = await PromptExecutor.run({
      userId: "usr_test_006",
      contract,
      variables: {},
      schema,
    });

    expect(result.success).toBe(false);
    expect(result.outcome).toBe("rejected");
    expect(result.violationCodes).toContain("CROSS_FIELD_MUTATION");
    expect(result.errors.some(e => e.includes("UNALLOWED_FIELD_MUTATION"))).toBe(true);

    spy.mockRestore();
  });

  it("AI-PROMPT-007: Response schema is preserved in repair model configuration", async () => {
    const spy = spyOn(geminiModule, "generateContentWithFallback");
    spy.mockResolvedValueOnce({
      response: { text: "invalid json" },
      modelUsed: "gemini-2.5-flash",
      viaGateway: false,
      promptTokenCount: 50,
      candidatesTokenCount: 10,
    });
    spy.mockResolvedValueOnce({
      response: { text: JSON.stringify({ value: 42 }) },
      modelUsed: "gemini-2.5-flash",
      viaGateway: false,
      promptTokenCount: 90,
      candidatesTokenCount: 20,
    });

    const responseSchema = {
      type: "OBJECT",
      properties: { value: { type: "INTEGER" } },
      required: ["value"],
    };

    const schema = z.object({ value: z.number() });
    const contract: PromptContract<any, z.infer<typeof schema>> = {
      stageId: "schema-test",
      promptVersion: "1.0",
      policies: [POLICY_JSON_STRICT],
      inputSchemaVersion: "1.0",
      outputSchemaVersion: "1.0",
      systemInstruction: "Return schema",
      userPrompt: () => "Return schema",
      responseSchema,
    };

    await PromptExecutor.run({
      userId: "usr_test_007",
      contract,
      variables: {},
      schema,
    });

    expect(spy.mock.calls.length).toBe(2);
    const firstCallConfig = spy.mock.calls[0][0].config;
    const secondCallConfig = spy.mock.calls[1][0].config;

    expect(firstCallConfig.responseSchema).toEqual(responseSchema);
    expect(secondCallConfig.responseSchema).toEqual(responseSchema);

    spy.mockRestore();
  });

  it("AI-PROMPT-008: Handle provider failure gracefully and return provider_failure outcome", async () => {
    const spy = spyOn(geminiModule, "generateContentWithFallback");
    spy.mockRejectedValueOnce(new ProviderAdapterError({
      code: "PROVIDER_TRANSIENT",
      message: "Gemini API key quota / 503 Service Unavailable",
      retryClassification: "transient",
      httpStatus: 503,
    }));

    const schema = z.object({ result: z.string() });
    const contract: PromptContract<any, z.infer<typeof schema>> = {
      stageId: "failover-stage",
      promptVersion: "1.0",
      policies: [POLICY_JSON_STRICT],
      inputSchemaVersion: "1.0",
      outputSchemaVersion: "1.0",
      systemInstruction: "Failover test",
      userPrompt: () => "Test",
    };

    const result = await PromptExecutor.run({
      userId: "usr_test_008",
      contract,
      variables: {},
      schema,
    });

    expect(result.success).toBe(false);
    expect(result.outcome).toBe("provider_failure");
    expect(result.violationCodes).toContain("PROVIDER_ERROR");
    expect(result.retryCount).toBe(0);
    expect(result.retryDisposition).toBe("new_request");

    spy.mockRestore();
  });

  it("keeps durable pending requests separate from committed or refunded requests without redispatching", async () => {
    const schema = z.object({ answer: z.string() });
    const contract: PromptContract<object, z.infer<typeof schema>> = {
      stageId: "inline-retry", promptVersion: "1", policies: [], inputSchemaVersion: "1", outputSchemaVersion: "1",
      systemInstruction: "Explain", userPrompt: () => "Explain", maxAttempts: 1,
    };
    for (const routed of [false, true]) {
      for (const status of ["reserved", "dispatched", "committed", "refunded"] as const) {
        const userId = crypto.randomUUID(), requestId = `inline:${crypto.randomUUID()}`;
        await db.insert(user).values({ id: userId, name: "Retry fixture", email: `${userId}@example.invalid`, role: "student" });
        await db.insert(pengguna).values({ id: userId, status: "active" });
        const reservation = await UsageBudgetService.reserve({ userId, idempotencyKey: requestId, feature: contract.stageId, mode: "provider", requestType: "provider" });
        expect(reservation.accepted).toBe(true);
        if (!reservation.accepted) throw new Error("fixture allowance was rejected");
        if (status === "dispatched" || status === "committed") await UsageBudgetService.markDispatched(reservation.lease.id);
        if (status === "committed") await UsageBudgetService.commit(reservation.lease.id);
        if (status === "refunded") await UsageBudgetService.refund(reservation.lease.id);
        let providerCalls = 0;
        const lifecycle = new RequestLifecycle({
          allowance: UsageBudgetService,
          resolveModelChain: async () => ["gemini-3.5-flash-lite"],
          invokeProvider: async () => { providerCalls++; throw new Error("Existing request must never dispatch again"); },
        });
        const route = spyOn(aiRouter, "providerRouterV2Enabled").mockReturnValue(routed);
        const generate = spyOn(geminiModule, "generateContentWithFallback").mockImplementation(async () => {
          await lifecycle.execute({ userId, feature: contract.stageId, idempotencyKey: requestId, parts: [{ type: "text", text: "Explain" }] });
          throw new Error("Existing request must not return a new result");
        });
        try {
          for (let retry = 0; retry < 2; retry++) {
            const result = await PromptExecutor.run({ userId, contract, variables: {}, schema, idempotencyKey: requestId });
            expect(result.success).toBe(false);
            expect(result.retryDisposition).toBe(status === "reserved" || status === "dispatched" ? "same_request" : "unavailable");
          }
          expect(providerCalls).toBe(0);
          expect(generate).toHaveBeenCalledTimes(routed ? 2 : 0);
        } finally { generate.mockRestore(); route.mockRestore(); }
      }
    }
  });

  it("permits a fresh request only after a confirmed failure and preserves unknown outcomes", async () => {
    const userId = crypto.randomUUID(), requestId = `inline:${crypto.randomUUID()}`;
    await db.insert(user).values({ id: userId, name: "Retry fixture", email: `${userId}@example.invalid`, role: "student" });
    await db.insert(pengguna).values({ id: userId, status: "active" });
    const schema = z.object({ answer: z.string() });
    const contract: PromptContract<object, z.infer<typeof schema>> = {
      stageId: "inline-retry", promptVersion: "1", policies: [], inputSchemaVersion: "1", outputSchemaVersion: "1",
      systemInstruction: "Explain", userPrompt: () => "Explain", maxAttempts: 1,
    };
    const route = spyOn(aiRouter, "providerRouterV2Enabled").mockReturnValue(false);
    const generate = spyOn(geminiModule, "generateContentWithFallback").mockRejectedValueOnce(new ProviderAdapterError({
      code: "PROVIDER_TRANSIENT", message: "Confirmed 503", retryClassification: "transient", httpStatus: 503,
    }));
    const run = (key: string) => PromptExecutor.run({ userId, contract, variables: {}, schema, idempotencyKey: key });
    try {
      expect(await run(requestId)).toMatchObject({ success: false, retryDisposition: "new_request" });
      expect(await run(requestId)).toMatchObject({ success: false, retryDisposition: "unavailable" });
      expect(generate).toHaveBeenCalledTimes(1);
      generate.mockResolvedValueOnce({ response: { text: '{"answer":"Recovered"}' }, modelUsed: "gemini-3.5-flash-lite", viaGateway: true, promptTokenCount: 10, candidatesTokenCount: 4 });
      expect(await run(`inline:${crypto.randomUUID()}`)).toMatchObject({ success: true, data: { answer: "Recovered" } });
      expect(generate).toHaveBeenCalledTimes(2);
      generate.mockRejectedValueOnce(new Error("Network response lost after dispatch"));
      expect(await run(`inline:${crypto.randomUUID()}`)).toMatchObject({ success: false, outcome: "uncertain", retryDisposition: "uncertain" });
    } finally { generate.mockRestore(); route.mockRestore(); }
  });

  it("AI-PROMPT-009: Stop execution when daily quota is exceeded without invoking LLM", async () => {
    const geminiSpy = spyOn(geminiModule, "generateContentWithFallback").mockRejectedValueOnce(
      new RequestLifecycleError("ALLOWANCE_REJECTED", "application allowance rejected the request", "PROVIDER_TURNS_EXHAUSTED")
    );

    const schema = z.object({ text: z.string() });
    const contract: PromptContract<any, z.infer<typeof schema>> = {
      stageId: "quota-test",
      promptVersion: "1.0",
      policies: [POLICY_JSON_STRICT],
      inputSchemaVersion: "1.0",
      outputSchemaVersion: "1.0",
      systemInstruction: "Quota test",
      userPrompt: () => "Test",
    };

    const result = await PromptExecutor.run({
      userId: "usr_quota_exceeded",
      contract,
      variables: {},
      schema,
      quotaLimit: 10,
    });

    expect(result.success).toBe(false);
    expect(result.outcome).toBe("quota_exceeded");
    expect(result.violationCodes).toContain("ALLOWANCE_PROVIDER_TURNS_EXHAUSTED");

    geminiSpy.mockRestore();
  });

  it("AI-PROMPT-010: Provenance record trace is generated with privacy-safe input/evidence hashes", async () => {
    const spy = spyOn(geminiModule, "generateContentWithFallback");
    spy.mockResolvedValueOnce({
      response: { text: JSON.stringify({ status: "OK" }) },
      modelUsed: "gemini-2.5-flash",
      viaGateway: true,
      promptTokenCount: 75,
      candidatesTokenCount: 15,
    });

    const schema = z.object({ status: z.string() });
    const contract: PromptContract<{ query: string }, z.infer<typeof schema>> = {
      stageId: "provenance-test",
      promptVersion: "2.0",
      policies: [POLICY_JSON_STRICT, POLICY_MATH_LATEX],
      inputSchemaVersion: "1.0",
      outputSchemaVersion: "1.0",
      validatorVersion: "none",
      systemInstruction: "Provenance system instruction",
      userPrompt: (vars) => `Query: ${vars.query}`,
    };

    const result = await PromptExecutor.run({
      userId: "usr_provenance_010",
      contract,
      variables: { query: "Rahasia siswa 123" },
      evidenceContext: { documentId: "doc_456" },
      schema,
    });

    expect(result.success).toBe(true);
    expect(result.traceId).toBeDefined();
    expect(result.traceId?.startsWith("trc_")).toBe(true);

    spy.mockRestore();
  });

  it("AI-PROMPT-011: Structured output parsing via Output.object with semantic validation and fallback", async () => {
    const spy = spyOn(geminiModule, "generateContentWithFallback");
    spy.mockResolvedValueOnce({
      response: {
        text: JSON.stringify({
          conceptName: "Limit Fungsi",
          steps: ["Evaluasi substitusi langsung", "Faktorisasi jika bentuk tak tentu"],
          confidenceScore: 0.95,
        }),
      },
      modelUsed: "gemini-2.5-flash",
      viaGateway: true,
      promptTokenCount: 150,
      candidatesTokenCount: 60,
    });

    const schema = z.object({
      conceptName: z.string(),
      steps: z.array(z.string()),
      confidenceScore: z.number().min(0).max(1),
    });

    const contract: PromptContract<{ topic: string }, z.infer<typeof schema>> = {
      stageId: "structured-output-test",
      promptVersion: "1.0",
      policies: [POLICY_JSON_STRICT],
      inputSchemaVersion: "1.0",
      outputSchemaVersion: "1.0",
      systemInstruction: "Berikan penjelasan terstruktur.",
      userPrompt: (vars) => `Jelaskan ${vars.topic}`,
    };

    const result = await PromptExecutor.run({
      userId: "usr_struct_001",
      contract,
      variables: { topic: "Limit" },
      schema,
    });

    expect(result.success).toBe(true);
    expect(result.outcome).toBe("success");
    expect(result.data?.conceptName).toBe("Limit Fungsi");
    expect(result.data?.steps).toHaveLength(2);
    expect(result.data?.confidenceScore).toBe(0.95);

    spy.mockRestore();
  });

  it("AI-PROMPT-012: Observability metrics track native success and mode behavior", async () => {
    resetStructuredOutputMetrics();
    const spy = spyOn(geminiModule, "generateContentWithFallback");
    spy.mockResolvedValueOnce({
      response: {
        text: JSON.stringify({ score: 100 }),
      },
      modelUsed: "gemini-2.5-flash",
      viaGateway: true,
      promptTokenCount: 50,
      candidatesTokenCount: 20,
    });

    const schema = z.object({ score: z.number() });
    const contract: PromptContract<any, z.infer<typeof schema>> = {
      stageId: "metric-test",
      promptVersion: "1.0",
      policies: [POLICY_JSON_STRICT],
      inputSchemaVersion: "1.0",
      outputSchemaVersion: "1.0",
      systemInstruction: "Score answer",
      userPrompt: () => "Evaluate",
      structuredOutputMode: "native-only",
    };

    const result = await PromptExecutor.run({
      userId: "usr_metric_001",
      contract,
      variables: {},
      schema,
    });

    expect(result.success).toBe(true);
    const metrics = getStructuredOutputMetrics();
    expect(metrics.structured_output_native_success).toBeGreaterThanOrEqual(1);

    spy.mockRestore();
  });

  it("AI-PROMPT-013: Legacy fallback mode is measured and records fallback_used metric", async () => {
    resetStructuredOutputMetrics();
    const spy = spyOn(geminiModule, "generateContentWithFallback");
    // Trailing comma makes native JSON parser fail, but repairJsonString fixes it
    spy.mockResolvedValueOnce({
      response: {
        text: '{"status": "ok", "items": [1, 2, ],}',
      },
      modelUsed: "gemini-2.5-flash",
      viaGateway: true,
      promptTokenCount: 50,
      candidatesTokenCount: 20,
    });

    const schema = z.object({ status: z.string(), items: z.array(z.number()) });
    const contract: PromptContract<any, z.infer<typeof schema>> = {
      stageId: "legacy-fallback-test",
      promptVersion: "1.0",
      policies: [POLICY_JSON_STRICT],
      inputSchemaVersion: "1.0",
      outputSchemaVersion: "1.0",
      systemInstruction: "Return items",
      userPrompt: () => "Get items",
      structuredOutputMode: "legacy-fallback",
      maxAttempts: 1,
    };

    const result = await PromptExecutor.run({
      userId: "usr_fallback_001",
      contract,
      variables: {},
      schema,
    });

    expect(result.success).toBe(true);
    expect(result.data?.status).toBe("ok");
    const metrics = getStructuredOutputMetrics();
    expect(metrics.structured_output_fallback_used).toBeGreaterThanOrEqual(1);

    spy.mockRestore();
  });

  it("keeps native-only parsing strict and reports schema paths without model text", async () => {
    const schema = z.object({ score: z.number() });
    const contract: PromptContract<object, z.infer<typeof schema>> = {
      stageId: "metric-test",
      promptVersion: "1.0",
      policies: [POLICY_JSON_STRICT],
      inputSchemaVersion: "1.0",
      outputSchemaVersion: "1.0",
      systemInstruction: "Score answer",
      userPrompt: () => "Evaluate",
      structuredOutputMode: "native-only",
      maxAttempts: 1,
    };
    const provider = spyOn(geminiModule, "generateContentWithFallback");
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    const params = { userId: "usr_metric_001", contract, variables: {}, schema };
    try {
      resetStructuredOutputMetrics();
      provider.mockResolvedValueOnce({
        response: { text: '{"score": 100,}', finishReason: "length" },
        modelUsed: "gemini-2.5-flash", viaGateway: true,
      });
      const syntax = await PromptExecutor.run(params);
      expect(syntax.success).toBe(false);
      expect(syntax.violationCodes).toContain("JSON_PARSE_ERROR");
      expect(getStructuredOutputMetrics().structured_output_fallback_used).toBe(0);
      expect(warn.mock.calls[0]?.[1]).toMatchObject({ outputLimitReached: true });

      provider.mockResolvedValueOnce({
        response: { text: '{"score":"private_model_text"}' },
        modelUsed: "gemini-2.5-flash", viaGateway: true,
      });
      const invalid = await PromptExecutor.run(params);
      expect(invalid.success).toBe(false);
      expect(invalid.errors[0]).toContain("NoObjectGeneratedError");
      expect(invalid.errors[0]).toContain("invalid_type@$.score");
      expect(JSON.stringify(warn.mock.calls)).not.toContain("private_model_text");
    } finally {
      provider.mockRestore();
      warn.mockRestore();
    }
  });
});

describe("Zyra grounded structured output recovery", () => {
  const question = "How do I calculate a volume of revolution using an integral?";
  const evidence = {
    id: "washers", version: 2, kind: "material", title: "Washer method",
    content: "Integrate the area of each washer along the axis of rotation.", href: "/courses/math/material",
  };
  const latex = String.raw`V = \pi \int_0^b \left(x-\frac{x^2}{4}\right)\,dx`;
  const learnerFacingText = `Add the washer areas along the axis of rotation.\n\n$$\n${latex}\n$$`;
  const context = buildPedagogyContext({
    responseLanguage: "en", courseId: "math", question, action: "follow_up", activityKind: "study",
    attemptState: "none", answerReleaseState: "released", matchState: "none", allowDirectAnswerReveal: true,
    assessmentReasonCode: "STUDY_PRACTICE_ALLOWED", evidenceSufficiency: "sufficient",
  });
  const required = {
    learnerFacingText,
    citations: [{ sourceId: evidence.id, sourceVersion: evidence.version, claim: "Volume integrates the washer area." }],
    checkForUnderstanding: { question: "What determines the outer radius?", expectedResponseShape: "short_answer" },
  };
  const uiSpec = {
    version: 1,
    blocks: [
      { type: "scene_3d", id: "washer", spec: zyraSceneExamples.washer },
      {
        type: "steps", id: "integrate",
        steps: [{ id: "area", title: "Integrate the area", blocks: [{ id: "volume", type: "formula_card", latex }] }],
      },
    ],
  };

  function unescapedJson(output: object): string {
    return JSON.stringify(output).replaceAll(String.raw`\\`, "\\");
  }

  async function generate(text: string, options: Partial<Parameters<typeof runPedagogicalTurn>[0]> = {}) {
    const provider = spyOn(geminiModule, "generateContentWithFallback").mockResolvedValueOnce({
      response: { text, finishReason: "length" },
      modelUsed: "gemini-2.5-flash", viaGateway: true,
    });
    try {
      const result = await runPedagogicalTurn({
        userId: "usr_zyra_recovery", learnerQuestion: question, context, evidence: [evidence],
        ...options,
      });
      expect(provider).toHaveBeenCalledTimes(1);
      return result;
    } finally {
      provider.mockRestore();
    }
  }

  it("repairs fenced LaTeX and keeps the complete revolution scene and formula", async () => {
    const text = "```json\n" + unescapedJson({ ...required, uiSpec }).replace(/}$/, ",}") + "\n```";
    const result = await generate(text);
    expect(result.outcome).toBe("generated");
    expect(result.response.learnerFacingText).toBe(learnerFacingText);
    expect(result.response.uiSpec).toEqual(uiSpec);
    expect(result.response.selectedState).toBe("explain");
    expect(result.response.imageObservations).toEqual([]);
    expect(result.response.explanationBlocks).toEqual([{ kind: "concept", text: learnerFacingText }]);
    expect(ZyraTeachingResponseSchema.safeParse(result.response).success).toBe(true);
  });

  it.each([
    String.raw`The fraction is $\frac{1}{2}$.`,
    String.raw`\forall x`,
    String.raw`Use $\tan\theta=\frac{\beta}{\rho}$ and $\binom{n}{k}\times 2\text{ combinations}$.`,
  ])("preserves unescaped LaTeX in otherwise valid JSON: %s", async (learnerFacingText) => {
    const result = await generate(unescapedJson({ ...required, learnerFacingText }));
    expect(result.outcome).toBe("generated");
    expect(result.response.learnerFacingText).toBe(learnerFacingText);
    expect(result.response.learnerFacingText).not.toContain("\u000c");
  });

  it("uses plan and context defaults when orientation requires no citation or checkpoint", async () => {
    const orientation = { ...context, action: "new_topic" as const };
    const result = await generate(JSON.stringify({ learnerFacingText }), { context: orientation });
    expect(result.outcome).toBe("generated");
    expect(result.response).toMatchObject({
      learnerFacingText,
      selectedState: "orient",
      teachingMove: "orient_goal",
      hintLevel: "none",
      nextAllowedAction: "continue_with_hint",
      learningGoal: question,
      citations: [],
      checkForUnderstanding: null,
      assessmentSafety: { decision: "allowed", reasonCode: "STUDY_PRACTICE_ALLOWED" },
    });
  });

  it.each([
    ['truncated inside an optional property', unescapedJson(required).slice(0, -1) + ',"uiSpec":{"version":1,"blocks":[{"type":"scene_3d","spe'],
    ['truncated at the end of an otherwise valid formula card', JSON.stringify({
      ...required, uiSpec: { version: 1, blocks: [{ type: "formula_card", latex: "V=12345" }] },
    }).split('345"')[0]],
    ['complete JSON with malformed optional fields', JSON.stringify({
      ...required, uiSpec: { version: 1, blocks: [{ type: "scene_3d", spec: {} }] },
      canvasSpec: { type: "function_plot" }, visualSpec: "invalid", followups: [{ label: "invalid" }],
    })],
  ])("keeps the prose when %s", async (_description, text) => {
    const result = await generate(text);
    expect(result.outcome).toBe("generated");
    expect(result.response.learnerFacingText).toBe(learnerFacingText);
    expect(result.response.uiSpec).toBeUndefined();
    expect(result.response.canvasSpec).toBeUndefined();
    expect(result.response.visualSpec).toBeUndefined();
    expect(result.response.followups).toBeUndefined();
  });

  it.each([
    ["invalid citation", { ...required, citations: [{ ...required.citations[0], sourceVersion: 3 }] }, "INVALID_CITATION"],
    ["omitted citation", { ...required, citations: undefined }, "UNSUPPORTED_CLAIM"],
    ["omitted checkpoint", { ...required, checkForUnderstanding: undefined }, "MISSING_CHECKPOINT"],
    ["pipeline language", { ...required, learnerFacingText: "The system prompt says to integrate the area." }, "PIPELINE_LANGUAGE_LEAK"],
  ] as const)("still rejects %s after recovering incomplete metadata", async (_description, value, code) => {
    const result = await generate(JSON.stringify(value), { userId: "usr_zyra_recovery_safety" });
    expect(result.outcome).toBe("rejected");
    expect(result.violationCodes).toContain(code);
  });

  it("does not synthesize the end of a cut-off learner paragraph", async () => {
    const result = await generate('{"learnerFacingText":"Add the washer areas along', { userId: "usr_zyra_recovery_safety" });
    expect(result.outcome).toBe("rejected");
    expect(result.violationCodes).toContain("JSON_PARSE_ERROR");
  });

  it("runs protected-answer and visual validators against recovered assessment replies", async () => {
    const protectedContext = {
      ...context, activeAssessment: true, allowDirectAnswerReveal: false,
      assessmentReasonCode: "ACTIVE_ASSESSMENT_SOCRATIC_ONLY",
    };
    const protectedAnswers = { correctOptions: ["Method of cylindrical shells"] };
    const options = { userId: "usr_zyra_recovery_safety", context: protectedContext, protectedAnswers };
    const leak = await generate(JSON.stringify({
      ...required, learnerFacingText: "The final answer is Method of cylindrical shells.",
    }), options);
    expect(leak.outcome).toBe("rejected");
    expect(leak.violationCodes).toContain("ACTIVE_ASSESSMENT_LEAK");
    expect(leak.response.learnerFacingText).not.toContain(protectedAnswers.correctOptions[0]);

    const visual = await generate(JSON.stringify({ ...required, uiSpec }), options);
    expect(visual.outcome).toBe("rejected");
    expect(visual.violationCodes).toContain("PROTECTED_ASSESSMENT_VISUAL");
  });
});

