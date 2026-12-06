import { afterEach, expect, test } from "bun:test";
import {
  createGoogleMeetSpace,
  endGoogleMeetActiveConference,
  GoogleMeetRequestRejected,
} from "../../lib/google-meet";
import { googleOperationError } from "../../lib/google-operation-error";

const originalFetch = globalThis.fetch;
const envKeys = ["GOOGLE_REFRESH_TOKEN", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"] as const;
const originalEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));

type FetchCall = { url: string; init: RequestInit | undefined };

function setTestEnv() {
  process.env.GOOGLE_REFRESH_TOKEN = "test-refresh-token-value";
  process.env.GOOGLE_CLIENT_ID = "test-client-id";
  process.env.GOOGLE_CLIENT_SECRET = "test-client-secret-value";
}

function jsonResponse(body: unknown, status = 200, statusText = "") {
  return new Response(JSON.stringify(body), {
    status,
    statusText,
    headers: { "Content-Type": "application/json" },
  });
}

function installFetch(handler: (url: string, init: RequestInit | undefined) => Response | Promise<Response>) {
  const calls: FetchCall[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    return handler(url, init);
  }) as typeof fetch;
  return calls;
}

function tokenOk(url: string) {
  return url.includes("oauth2.googleapis.com/token")
    ? jsonResponse({ access_token: "test-access-token-value" })
    : null;
}

afterEach(() => {
  globalThis.fetch = originalFetch;
  for (const key of envKeys) {
    const value = originalEnv[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

test("googleOperationError inspects GoogleMeetRequestRejected cause for credentials, apiDisabled and permission", () => {
  expect(
    googleOperationError(
      new GoogleMeetRequestRejected("Google Meet authorization is unavailable", {
        cause: new Error('Failed to refresh Google OAuth token (400): {"error":"invalid_grant"}'),
      }),
    ),
  ).toBe("credentials");
  expect(
    googleOperationError(
      new GoogleMeetRequestRejected("Google Meet rejected the request (403): SERVICE_DISABLED", {
        cause: new Error("Google Meet API error (403 Forbidden): SERVICE_DISABLED"),
      }),
    ),
  ).toBe("apiDisabled");
  expect(
    googleOperationError(
      new GoogleMeetRequestRejected("Google Meet rejected the request (403): PERMISSION_DENIED", {
        cause: new Error("PERMISSION_DENIED"),
      }),
    ),
  ).toBe("permission");
  const scopeCause = new Error("wrapper") as Error & { cause?: unknown };
  scopeCause.cause = new Error("ACCESS_TOKEN_SCOPE_INSUFFICIENT");
  expect(
    googleOperationError(
      new GoogleMeetRequestRejected("Google Meet rejected the request (403): ACCESS_TOKEN_SCOPE_INSUFFICIENT", {
        cause: scopeCause,
      }),
    ),
  ).toBe("permission");
  // Nested cause chain without relying on the wrapper message.
  const nested = new Error("wrapper") as Error & { cause?: unknown };
  nested.cause = new Error("middle") as Error & { cause?: unknown };
  (nested.cause as Error & { cause?: unknown }).cause = new Error("invalid_grant");
  expect(googleOperationError(new GoogleMeetRequestRejected("rejected", { cause: nested }))).toBe("credentials");
  expect(googleOperationError(new Error("unrelated failure"))).toBe("failed");
  expect(googleOperationError(undefined)).toBe("failed");
});

test("createGoogleMeetSpace preserves invalid_grant classification on OAuth failure without leaking secrets", async () => {
  setTestEnv();
  const calls = installFetch((url) =>
    url.includes("oauth2.googleapis.com/token")
      ? jsonResponse({ error: "invalid_grant", error_description: "Token has been expired or revoked." }, 400, "Bad Request")
      : jsonResponse({}, 500),
  );

  const error = await createGoogleMeetSpace({ accessType: "OPEN" }).catch((caught: unknown) => caught);

  expect(error).toBeInstanceOf(GoogleMeetRequestRejected);
  expect(googleOperationError(error)).toBe("credentials");
  expect(error).toBeInstanceOf(Error);
  if (!(error instanceof Error)) throw new Error("expected Error");
  expect(error.message).toContain("invalid_grant");
  expect((error as { cause?: unknown }).cause).toBeInstanceOf(Error);
  expect(((error as { cause?: unknown }).cause as Error).message).toContain("invalid_grant");
  expect(error.message).not.toContain("test-refresh-token-value");
  expect(error.message).not.toContain("test-client-secret-value");
  const tokenCall = calls.find((call) => call.url.includes("oauth2.googleapis.com/token"));
  expect(tokenCall?.init?.signal).toBeInstanceOf(AbortSignal);
});

test("createGoogleMeetSpace preserves SERVICE_DISABLED classification on 403 without leaking the access token", async () => {
  setTestEnv();
  const calls = installFetch((url) => {
    const token = tokenOk(url);
    if (token) return token;
    return jsonResponse(
      {
        error: {
          code: 403,
          message: "Meet API has not been used in project before or it is disabled.",
          status: "PERMISSION_DENIED",
          details: [{ reason: "SERVICE_DISABLED" }],
        },
      },
      403,
      "Forbidden",
    );
  });

  const error = await createGoogleMeetSpace({ accessType: "OPEN" }).catch((caught: unknown) => caught);

  expect(error).toBeInstanceOf(GoogleMeetRequestRejected);
  expect(googleOperationError(error)).toBe("apiDisabled");
  if (!(error instanceof Error)) throw new Error("expected Error");
  expect(error.message).toContain("SERVICE_DISABLED");
  expect(((error as { cause?: unknown }).cause as Error).message).toContain("SERVICE_DISABLED");
  expect(error.message).not.toContain("test-access-token-value");
  const meetCall = calls.find((call) => call.url.includes("meet.googleapis.com"));
  expect(meetCall?.init?.signal).toBeInstanceOf(AbortSignal);
  expect(meetCall?.init?.method).toBe("POST");
});

test("createGoogleMeetSpace preserves PERMISSION_DENIED classification on 403 scope failures", async () => {
  setTestEnv();
  installFetch((url) => {
    const token = tokenOk(url);
    if (token) return token;
    return jsonResponse(
      { error: { code: 403, message: "Access token scope insufficient.", status: "PERMISSION_DENIED", details: [{ reason: "ACCESS_TOKEN_SCOPE_INSUFFICIENT" }] } },
      403,
      "Forbidden",
    );
  });

  const error = await createGoogleMeetSpace({ accessType: "OPEN" }).catch((caught: unknown) => caught);

  expect(error).toBeInstanceOf(GoogleMeetRequestRejected);
  expect(googleOperationError(error)).toBe("permission");
});

test("endGoogleMeetActiveConference returns alreadyEnded true on 400 FAILED_PRECONDITION and sends an empty JSON body", async () => {
  setTestEnv();
  const calls = installFetch((url) => {
    const token = tokenOk(url);
    if (token) return token;
    return jsonResponse(
      { error: { code: 400, message: "The space does not have an active conference.", status: "FAILED_PRECONDITION" } },
      400,
      "Bad Request",
    );
  });

  await expect(endGoogleMeetActiveConference("spaces/abc-defg-hij")).resolves.toEqual({ alreadyEnded: true });

  const meetCall = calls.find((call) => call.url.includes(":endActiveConference"));
  expect(meetCall?.url).toContain("spaces/abc-defg-hij:endActiveConference");
  expect(meetCall?.init?.method).toBe("POST");
  expect(meetCall?.init?.body).toBe("{}");
  expect(meetCall?.init?.signal).toBeInstanceOf(AbortSignal);
});

test("endGoogleMeetActiveConference still throws on unrelated 400 INVALID_ARGUMENT", async () => {
  setTestEnv();
  installFetch((url) => {
    const token = tokenOk(url);
    if (token) return token;
    return jsonResponse(
      { error: { code: 400, message: "Invalid space name", status: "INVALID_ARGUMENT" } },
      400,
      "Bad Request",
    );
  });

  const error = await endGoogleMeetActiveConference("spaces/abc-defg-hij").catch((caught: unknown) => caught);

  expect(error).toBeInstanceOf(Error);
  expect(error).not.toEqual({ alreadyEnded: true });
  if (!(error instanceof Error)) throw new Error("expected Error");
  expect(error.message).toContain("400");
  expect(error.message).toContain("INVALID_ARGUMENT");
  expect(error.message).toContain("Invalid space name");
  expect(error.message).not.toContain("test-access-token-value");
});

test("endGoogleMeetActiveConference returns alreadyEnded false on 200 OK", async () => {
  setTestEnv();
  installFetch((url) => {
    const token = tokenOk(url);
    if (token) return token;
    return jsonResponse({});
  });

  await expect(endGoogleMeetActiveConference("abc-defg-hij")).resolves.toEqual({ alreadyEnded: false });
});

test("endGoogleMeetActiveConference still throws on 403 and 500", async () => {
  setTestEnv();
  installFetch((url) => {
    const token = tokenOk(url);
    if (token) return token;
    return jsonResponse(
      { error: { code: 403, message: "denied", status: "PERMISSION_DENIED" } },
      403,
      "Forbidden",
    );
  });
  await expect(endGoogleMeetActiveConference("spaces/abc-defg-hij")).rejects.toThrow("403");

  installFetch((url) => {
    const token = tokenOk(url);
    if (token) return token;
    return jsonResponse({ error: { code: 500, message: "internal", status: "INTERNAL" } }, 500, "Internal Server Error");
  });
  const error = await endGoogleMeetActiveConference("spaces/abc-defg-hij").catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(Error);
  if (!(error instanceof Error)) throw new Error("expected Error");
  expect(error.message).toContain("500");
  expect(error.message).not.toContain("test-access-token-value");
});
