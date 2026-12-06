import { afterAll, beforeAll, describe, expect, it, spyOn } from "bun:test";
import { createHash } from "node:crypto";
import { QuotaLedger } from "../../workers/zyra-control-plane/src/quota/ledger";
import { ensureQuotaSchema } from "../../workers/zyra-control-plane/src/quota/schema";
import { BunSqliteHarness } from "../../workers/zyra-control-plane/tests/sqlite-harness";
import { prepareCompatibleText } from "@/lib/ai/provider/compatible-text";
import { setModelSettingsReaderForTests } from "@/lib/ai/model-settings-store";
import { ControlPlaneClient } from "@/lib/ai/control-plane-client";
import { ProviderAdapterError } from "@/lib/ai/provider/errors";
import type { ProviderGenerationResult } from "@/lib/ai/provider/provider-adapter";
import { ProviderNotDispatchedError, RequestLifecycle, type RequestLifecycleDependencies } from "@/lib/ai/request-lifecycle";

beforeAll(() => setModelSettingsReaderForTests(async () => null));
afterAll(() => setModelSettingsReaderForTests(null));

function appLease() {
  return {
    id: "aal-1",
    userId: "user-1",
    peran: "murid" as const,
    feature: "plan005-test",
    appDay: "2026-08-07",
    units: 1,
    premium: false,
    status: "reserved" as const,
    controlPlaneLeaseId: null,
    createdAt: new Date(1),
    expiresAt: new Date(2),
  };
}

function controlLease(modelId: string, routeClass: string, projectAlias = "gemini-project-1") {
  return {
    leaseId: `cp-${modelId}`,
    idempotencyKey: `request-1:${modelId}`,
    role: "murid" as const,
    feature: "plan005-test",
    routeClass,
    modelId,
    projectAlias,
    state: "reserved",
    providerDay: "2026-08-07",
    appDay: "2026-08-07",
    cacheStatus: "miss" as const,
    createdAtMs: 1,
    expiresAtMs: 2,
    terminalAtMs: null,
    providerOutcomeCode: null,
  };
}

function result(modelId: string): ProviderGenerationResult {
  return {
    modelId,
    text: "ok",
    finishReason: "STOP",
    latencyMs: 10,
    providerRequestId: "provider-request-1",
    retryClassification: "none",
  };
}

function dependencies(overrides: Partial<RequestLifecycleDependencies> = {}) {
  const events: string[] = [];
  const attached = { controlPlaneLeaseId: null as string | null };
  const allowance = {
    reserve: async () => {
      events.push("allowance.reserve");
      return { accepted: true as const, idempotent: false, lease: appLease(), remaining: { providerTurns: 19, totalInteractions: 59, premiumTurns: 2 } };
    },
    recordCacheHit: async () => {
      events.push("allowance.cache");
      return { accepted: true as const, idempotent: false, lease: { ...appLease(), status: "committed" as const, units: 0 }, remaining: { providerTurns: 20, totalInteractions: 59, premiumTurns: 2 } };
    },
    attachControlPlaneLease: async (_leaseId: string, controlPlaneLeaseId: string) => {
      events.push(`allowance.attach:${controlPlaneLeaseId}`);
      attached.controlPlaneLeaseId = controlPlaneLeaseId;
      return true;
    },
    markDispatched: async () => { events.push("allowance.dispatch"); return { leaseId: "aal-1", status: "dispatched" as const, changed: true }; },
    commit: async () => { events.push("allowance.commit"); return { leaseId: "aal-1", status: "committed" as const, changed: true }; },
    refund: async () => { events.push("allowance.refund"); return { leaseId: "aal-1", status: "refunded" as const, changed: true }; },
  } as unknown as RequestLifecycleDependencies["allowance"];

  const controlPlane = {
    reserve: async (input: { modelId: string; routeClass: string }) => {
      events.push(`cp.reserve:${input.modelId}:${input.routeClass}`);
      if (input.modelId === "gemini-3.5-flash") return { status: "fallback_allowed" as const, code: "PREMIUM_EXHAUSTED_FALLBACK_ALLOWED", modelId: input.modelId };
      return { status: "reserved" as const, lease: controlLease(input.modelId, input.routeClass) };
    },
    dispatch: async () => { events.push("cp.dispatch"); return { status: "updated" as const, lease: controlLease("gemini-3.5-flash-lite", "default") }; },
    commit: async ({ leaseId, outcomeCode }: { leaseId: string; outcomeCode: string }) => {
      events.push("cp.commit");
      return { status: "updated" as const, lease: { ...controlLease("gemini-3.5-flash-lite", "default"), leaseId, state: "committed", providerOutcomeCode: outcomeCode } };
    },
    refund: async (leaseId: string) => { events.push("cp.refund"); return { status: "updated" as const, lease: { ...controlLease("gemini-3.5-flash-lite", "default"), leaseId, state: "refunded" } }; },
  } as unknown as ControlPlaneClient;

  return {
    events,
    attached,
    dependencies: {
      allowance,
      controlPlane,
      invokeProvider: async ({ modelId }: { modelId: string }) => {
        events.push(`provider:${modelId}`);
        return result(modelId);
      },
      requestIdFactory: () => "request-1",
      ...overrides,
    } as RequestLifecycleDependencies,
  };
}

describe("Plan 005 request lifecycle", () => {
  it("checks shared cooldown on a cold instance before dispatch and safely uses the next model", async () => {
    const health = spyOn(ControlPlaneClient.prototype, "aliasHealth").mockResolvedValue({ failures: 3, cooldownUntil: Date.now() + 86400000 });
    const fixture = dependencies({
      resolveModelChain: async () => ["openai-gpt", "deepseek-text"],
      prepareProvider: async input => {
        if (input.modelId !== "openai-gpt") return async () => result(input.modelId);
        try {
          return await prepareCompatibleText({ ...input, projectAlias: "openai" }, {
            BETTER_AUTH_URL: "https://staging.zyxacademy.com", CF_AI_GATEWAY_URL: "https://gateway.ai.cloudflare.com/v1/account/gateway", CF_AI_GATEWAY_TOKEN: "fixture",
            ZYRA_CONTROL_PLANE_URL: "https://control.fixture", ZYRA_CONTROL_PLANE_TOKEN: "fixture", AI_OPENAI_BYOK_ALIASES: "openai_1",
          });
        } catch (error) { throw new ProviderNotDispatchedError("alias unavailable before provider dispatch", error); }
      },
    });
    try {
      const output = await new RequestLifecycle(fixture.dependencies).execute({ userId: "user-1", feature: "playground", idempotencyKey: "cold-alias-fixture", singleDispatch: true, parts: [{ type: "text", text: "test" }] });
      expect(health).toHaveBeenCalledTimes(1);
      expect(output.modelId).toBe("deepseek-text");
      expect(fixture.events.filter(event => event === "cp.dispatch")).toHaveLength(1);
      expect(fixture.events.filter(event => event === "cp.refund")).toHaveLength(1);
      expect(fixture.events.filter(event => event === "cp.commit")).toHaveLength(1);
      expect(fixture.events).not.toContain("allowance.refund");
    } finally { health.mockRestore(); }
  });
  it("releases an unavailable provider slot and dispatches the next model under the same allowance", async () => {
    const fixture = dependencies({
      resolveModelChain: async () => ["openai-gpt", "deepseek-text"],
      prepareProvider: input => {
        if (input.modelId === "openai-gpt") throw new ProviderNotDispatchedError("all keys cooling down");
        return async () => result(input.modelId);
      },
    });
    const output = await new RequestLifecycle(fixture.dependencies).execute({
      userId: "user-1", feature: "playground", parts: [{type:"text",text:"test"}],
    });
    expect(output.modelId).toBe("deepseek-text");
    expect(fixture.events.filter(x => x === "cp.refund")).toHaveLength(1);
    expect(fixture.events.filter(x => x === "allowance.dispatch")).toHaveLength(1);
    expect(fixture.events).not.toContain("allowance.refund");
  });
  it("waits for an in-flight duplicate instead of dispatching a second provider call", async () => {
    let providerCalls = 0;
    let releaseProvider!: () => void;
    let providerStarted!: () => void;
    const providerReady = new Promise<void>((resolve) => {
      providerStarted = resolve;
    });
    const providerRelease = new Promise<void>((resolve) => {
      releaseProvider = resolve;
    });
    const fixture = dependencies({
      invokeProvider: async ({ modelId }) => {
        providerCalls += 1;
        providerStarted();
        await providerRelease;
        return result(modelId);
      },
    });
    const lifecycle = new RequestLifecycle(fixture.dependencies);
    const input = {
      userId: "user-1",
      feature: "plan005-free-duplicate",
      idempotencyKey: "zyra-free:duplicate-in-flight",
      parts: [{ type: "text" as const, text: "Explain" }],
    };

    const first = lifecycle.execute(input);
    await providerReady;
    const second = lifecycle.execute(input);
    expect(providerCalls).toBe(1);

    releaseProvider();
    const [firstResult, secondResult] = await Promise.all([first, second]);
    expect(secondResult).toEqual(firstResult);
    expect(fixture.events.filter((event) => event === "allowance.reserve")).toHaveLength(1);
  });

  it("replays a completed idempotent result during the retry window", async () => {
    let providerCalls = 0;
    const fixture = dependencies({
      invokeProvider: async ({ modelId }) => {
        providerCalls += 1;
        return result(modelId);
      },
    });
    const lifecycle = new RequestLifecycle(fixture.dependencies);
    const input = {
      userId: "user-1",
      courseId: "course-free",
      feature: "plan005-free-completed-replay",
      idempotencyKey: "zyra-free:duplicate-completed",
      parts: [{ type: "text" as const, text: "Explain" }],
    };

    const first = await lifecycle.execute(input);
    const second = await lifecycle.execute(input);

    expect(second).toEqual(first);
    expect(providerCalls).toBe(1);
    expect(fixture.events.filter((event) => event === "allowance.reserve")).toHaveLength(1);
  });

  it("does not replay an idempotent result for a changed request payload", async () => {
    let providerCalls = 0;
    let reserveCalls = 0;
    const base = dependencies();
    const allowance = {
      ...base.dependencies.allowance,
      reserve: async () => {
        reserveCalls += 1;
        return reserveCalls === 1
          ? { accepted: true as const, idempotent: false, lease: appLease(), remaining: { providerTurns: 19, totalInteractions: 59, premiumTurns: 2 } }
          : { accepted: true as const, idempotent: true, lease: { ...appLease(), status: "committed" as const }, remaining: { providerTurns: 19, totalInteractions: 59, premiumTurns: 2 } };
      },
    } as RequestLifecycleDependencies["allowance"];
    const fixture = dependencies({
      allowance,
      invokeProvider: async ({ modelId }) => {
        providerCalls += 1;
        return result(modelId);
      },
    });
    const lifecycle = new RequestLifecycle(fixture.dependencies);
    const baseInput = {
      userId: "user-1",
      courseId: "course-free",
      feature: "plan005-free-payload-binding",
      idempotencyKey: "zyra-free:payload-binding",
      parts: [{ type: "text" as const, text: "Explain the first concept" }],
    };

    await lifecycle.execute(baseInput);
    await expect(lifecycle.execute({
      ...baseInput,
      parts: [{ type: "text" as const, text: "Explain a different concept" }],
    })).rejects.toMatchObject({
      code: "IDEMPOTENCY_REPLAY_UNAVAILABLE",
    });
    expect(reserveCalls).toBe(2);
    expect(providerCalls).toBe(1);
  });

  it("rejects an idempotent persisted lease when its provider result cannot be replayed", async () => {
    const base = dependencies();
    let providerCalls = 0;
    const allowance = {
      ...base.dependencies.allowance,
      reserve: async () => ({
        accepted: true as const,
        idempotent: true,
        lease: { ...appLease(), status: "committed" as const },
        remaining: { providerTurns: 19, totalInteractions: 59, premiumTurns: 2 },
      }),
    } as RequestLifecycleDependencies["allowance"];
    const fixture = dependencies({
      allowance,
      invokeProvider: async ({ modelId }) => {
        providerCalls += 1;
        return result(modelId);
      },
    });
    const lifecycle = new RequestLifecycle(fixture.dependencies);

    await expect(lifecycle.execute({
      userId: "user-1",
      feature: "plan005-free-duplicate-replay",
      idempotencyKey: "zyra-free:duplicate-committed",
      parts: [{ type: "text", text: "Explain" }],
    })).rejects.toMatchObject({
      code: "IDEMPOTENCY_REPLAY_UNAVAILABLE",
      reason: "IDEMPOTENCY_REPLAY_UNAVAILABLE",
    });
    expect(providerCalls).toBe(0);
  });

  it("falls back before dispatch while keeping one application allowance", async () => {
    const fixture = dependencies({
      resolveModelChain: async () => ["gemini-3.5-flash", "gemini-3.5-flash-lite"],
    });
    const lifecycle = new RequestLifecycle(fixture.dependencies);
    const output = await lifecycle.execute({
      userId: "user-1",
      feature: "plan005-test",
      idempotencyKey: "request-1",
      useCase: "mistake-feedback",
      parts: [{ type: "text", text: "Explain" }],
    });

    expect(output.modelId).toBe("gemini-3.5-flash-lite");
    expect(output.routeClass).toBe("premium-pedagogy");
    expect(fixture.events.filter((event) => event === "allowance.reserve")).toHaveLength(1);
    expect(fixture.events).toContain("cp.reserve:gemini-3.5-flash:premium-pedagogy");
    expect(fixture.events).toContain("cp.reserve:gemini-3.5-flash-lite:default");
    expect(fixture.events).toContain("provider:gemini-3.5-flash-lite");
  });

  it("records exact cache hits without a provider lease or provider call", async () => {
    const fixture = dependencies();
    const lifecycle = new RequestLifecycle(fixture.dependencies);
    const output = await lifecycle.execute({
      userId: "user-1",
      feature: "plan005-cache",
      idempotencyKey: "request-cache",
      parts: [{ type: "text", text: "Cached" }],
      cacheLookup: async () => result("gemini-3.1-flash-lite"),
    });

    expect(output.outcome).toBe("cache_hit");
    expect(fixture.events).toEqual(["allowance.cache"]);
  });

  it("tries bounded fallbacks and refunds the application after confirmed failures", async () => {
    const fixture = dependencies({
      invokeProvider: async () => {
        fixture.events.push("provider:failure");
        throw new ProviderAdapterError({
          code: "PROVIDER_TRANSIENT",
          message: "masked",
          retryClassification: "transient",
          httpStatus: 503,
        });
      },
    });
    const lifecycle = new RequestLifecycle(fixture.dependencies);

    await expect(lifecycle.execute({
      userId: "user-1",
      feature: "plan005-failure",
      idempotencyKey: "request-failure",
      parts: [{ type: "text", text: "Failure" }],
    })).rejects.toMatchObject({ code: "PROVIDER_REQUEST_FAILED", reason: "PROVIDER_TRANSIENT" });
    expect(fixture.events).toContain("cp.commit");
    expect(fixture.events).toContain("allowance.refund");
    expect(fixture.events).not.toContain("allowance.commit");
    expect(fixture.events).not.toContain("cp.refund");
  });

  it("falls back from Interactions to generateContent with one allowance", async () => {
    const fixture = dependencies({
      resolveModelChain: async () => ["gemini-3.6-flash", "gemini-2.5-flash"],
      invokeProvider: async ({ modelId }) => {
        fixture.events.push(`provider:${modelId}`);
        if (modelId === "gemini-3.6-flash") {
          throw new ProviderAdapterError({
            code: "PROVIDER_AUTHENTICATION",
            message: "masked",
            retryClassification: "authentication",
            modelId,
            httpStatus: 403,
          });
        }
        return result(modelId);
      },
    });
    const lifecycle = new RequestLifecycle(fixture.dependencies);

    const output = await lifecycle.execute({
      userId: "user-1",
      feature: "plan005-visual-fallback",
      idempotencyKey: "request-visual-fallback",
      route: { multimodal: true },
      parts: [
        { type: "text", text: "Explain" },
        { type: "image", mimeType: "image/png", data: "aA==" },
      ],
    });

    expect(output.modelId).toBe("gemini-2.5-flash");
    expect(fixture.events.filter((event) => event === "allowance.reserve")).toHaveLength(1);
    expect(fixture.events.filter((event) => event === "allowance.commit")).toHaveLength(1);
    expect(fixture.events).toContain("provider:gemini-3.6-flash");
    expect(fixture.events).toContain("provider:gemini-2.5-flash");
    expect(fixture.events.filter((event) => event.startsWith("allowance.attach:"))).toEqual([
      "allowance.attach:cp-gemini-3.6-flash",
      "allowance.attach:cp-gemini-2.5-flash",
    ]);
    expect(fixture.attached.controlPlaneLeaseId).toBe("cp-gemini-2.5-flash");
  });

  it("falls back on confirmed gateway HTTP 400 missing BYOK credentials and HTTP 404", async () => {
    for (const [label, error] of [
      ["missing-byok-400", new ProviderAdapterError({ code: "PROVIDER_AUTHENTICATION", message: "missing byok", retryClassification: "authentication", httpStatus: 400 })],
      ["model-404", new ProviderAdapterError({ code: "PROVIDER_ERROR", message: "not found", retryClassification: "unknown", httpStatus: 404 })],
    ] as const) {
      const fixture = dependencies({
        resolveModelChain: async () => ["openai-gpt", "gemini-3.5-flash-lite"],
        invokeProvider: async ({ modelId }) => {
          fixture.events.push(`provider:${modelId}`);
          if (modelId === "openai-gpt") throw error;
          return result(modelId);
        },
      });
      const output = await new RequestLifecycle(fixture.dependencies).execute({
        userId: "user-1",
        feature: "playground",
        idempotencyKey: `fallback-${label}`,
        parts: [{ type: "text", text: "Explain" }],
      });
      expect(output.modelId).toBe("gemini-3.5-flash-lite");
      expect(fixture.events).toContain("provider:openai-gpt");
      expect(fixture.events).toContain("provider:gemini-3.5-flash-lite");
    }
  });

  it("passes derived and declared deadlines and commits beyond the old flat lease TTL", async () => {
    const harness = new BunSqliteHarness();
    ensureQuotaSchema(harness);
    let now = Date.parse("2026-08-05T12:00:00.000Z");
    const ledger = new QuotaLedger(harness, () => now);
    const reserveDeadlines: Array<number | undefined> = [];
    const dispatchDeadlines: Array<number | undefined> = [];
    let expiredDuringPrepare = -1;
    let expiredDuringProvider = -1;
    try {
      const controlPlane = {
        reserve: async (input: { idempotencyKey: string; userId: string; role: "murid" | "tutor" | "admin"; feature: string; routeClass: "stable-fallback"; modelId: "gemini-2.5-flash"; cacheStatus: "miss" | "bypass"; deadlineMs?: number }) => {
          reserveDeadlines.push(input.deadlineMs);
          return ledger.reserve({
            idempotencyKey: input.idempotencyKey,
            userHash: createHash("sha256").update(input.userId).digest("hex"),
            role: input.role,
            feature: input.feature,
            routeClass: input.routeClass,
            modelId: input.modelId,
            cacheStatus: input.cacheStatus,
            deadlineMs: input.deadlineMs,
          });
        },
        dispatch: async (leaseId: string, deadlineMs?: number) => {
          dispatchDeadlines.push(deadlineMs);
          return ledger.dispatch(leaseId, deadlineMs);
        },
        commit: async (input: Parameters<QuotaLedger["commit"]>[0]) => ledger.commit(input),
        refund: async (leaseId: string, reason: string) => ledger.refund(leaseId, reason),
      } as unknown as ControlPlaneClient;
      const fixture = dependencies({
        controlPlane,
        resolveModelChain: async () => ["gemini-2.5-flash"],
        prepareProvider: async (input) => {
          now += 35_000;
          expiredDuringPrepare = ledger.expire();
          return Object.assign(async () => {
            now += 25_000;
            expiredDuringProvider = ledger.expire();
            return result(input.modelId);
          }, { deadlineMs: 30_000 });
        },
      });

      const output = await new RequestLifecycle(fixture.dependencies).execute({
        userId: "user-1",
        feature: "playground",
        parts: [{ type: "text", text: "Explain" }],
      });

      expect(output.modelId).toBe("gemini-2.5-flash");
      expect(reserveDeadlines).toEqual([15_000]);
      expect(dispatchDeadlines).toEqual([30_000]);
      expect(expiredDuringPrepare).toBe(0);
      expect(expiredDuringProvider).toBe(0);
      const counters = ledger.diagnostics().counters.filter((counter) => counter.modelId === "gemini-2.5-flash");
      expect(counters.reduce((total, counter) => total + counter.committedCount, 0)).toBe(1);
      const health = ledger.diagnostics().health.filter((row) => row.modelId === "gemini-2.5-flash");
      expect(health.reduce((total, row) => total + row.failureCount, 0)).toBe(0);
    } finally {
      harness.close();
    }
  });

  it("falls back to the derived deadline when the preparer declares none", async () => {
    const reserveDeadlines: Array<number | undefined> = [];
    const dispatchDeadlines: Array<number | undefined> = [];
    const controlPlane = {
      reserve: async (input: { modelId: string; routeClass: string; deadlineMs?: number }) => {
        reserveDeadlines.push(input.deadlineMs);
        return { status: "reserved" as const, lease: controlLease(input.modelId, input.routeClass) };
      },
      dispatch: async (_leaseId: string, deadlineMs?: number) => {
        dispatchDeadlines.push(deadlineMs);
        return { status: "updated" as const, lease: controlLease("gemini-3.5-flash-lite", "default") };
      },
      commit: async ({ leaseId, outcomeCode }: { leaseId: string; outcomeCode: string }) => ({
        status: "updated" as const,
        lease: { ...controlLease("gemini-3.5-flash-lite", "default"), leaseId, state: "committed", providerOutcomeCode: outcomeCode },
      }),
      refund: async (leaseId: string) => ({ status: "updated" as const, lease: { ...controlLease("gemini-3.5-flash-lite", "default"), leaseId, state: "refunded" } }),
    } as unknown as ControlPlaneClient;
    const fixture = dependencies({
      controlPlane,
      resolveModelChain: async () => ["gemini-3.5-flash-lite"],
      prepareProvider: input => async () => result(input.modelId),
    });

    const output = await new RequestLifecycle(fixture.dependencies).execute({
      userId: "user-1",
      feature: "playground",
      parts: [{ type: "text", text: "Explain" }],
    });

    expect(output.modelId).toBe("gemini-3.5-flash-lite");
    expect(reserveDeadlines).toEqual([15_000]);
    expect(dispatchDeadlines).toEqual([15_000]);
  });
});
