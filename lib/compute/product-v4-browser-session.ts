import { randomUUID } from "node:crypto";
import { verificationBrowserProvider } from "./product-v4-browser-config";
import { NonRetriableError, RetryAfterError } from "@/lib/queue/errors";
import { chromium, type Browser } from "playwright-core";

export interface VerificationBrowserSession { browser: Browser; close(): Promise<void> }
interface Ports {
  fetch: typeof fetch;
  connect: typeof chromium.connectOverCDP;
}

/** Bound remote work, then release capacity before the caller writes DB/R2 evidence. */
export async function runVerificationBrowserOperation<T>(execute: (signal: AbortSignal) => Promise<T>, close: () => Promise<void>, timeoutMs = 60_000): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined, failed = false;
  try {
    return await Promise.race([execute(controller.signal), new Promise<never>((_, reject) => { timer = setTimeout(() => { const error = new Error("VERIFICATION_BROWSER_OPERATION_TIMEOUT"); controller.abort(error); reject(error); }, timeoutMs); })]);
  } catch (error) { failed = true; throw error; }
  finally {
    clearTimeout(timer);
    controller.abort();
    let closeTimer: ReturnType<typeof setTimeout> | undefined;
    try { await Promise.race([close(), new Promise<never>((_, reject) => { closeTimer = setTimeout(() => reject(new Error("VERIFICATION_BROWSER_RELEASE_TIMEOUT")), 15_000); })]); }
    catch (error) { if (!failed) throw error; }
    finally { clearTimeout(closeTimer); }
  }
}

/** Acquire over HTTP so quota responses and Retry-After survive the CDP handshake. */
export async function acquireVerificationBrowser(account: string, token: string, ports: Ports = { fetch, connect: chromium.connectOverCDP.bind(chromium) }): Promise<VerificationBrowserSession> {
  if (!/^[a-f0-9]{32}$/i.test(account) || !token) throw new NonRetriableError("VERIFICATION_BROWSER_CONFIGURATION_REQUIRED");
  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${account}/browser-run/devtools/browser`;
  const headers = { Authorization: `Bearer ${token}` };
  const response = await ports.fetch(`${endpoint}?keep_alive=60000`, { method: "POST", headers, redirect: "error", signal: AbortSignal.timeout(30_000) });
  if (!response.ok) {
    // Never propagate provider bodies, URLs or headers into Inngest error logs.
    const body = await response.text();
    if (response.status === 429) {
      if (/browser time limit exceeded|daily.*(?:limit|quota)|(?:limit|quota).*today/i.test(body)) throw new NonRetriableError("VERIFICATION_BROWSER_DAILY_QUOTA_EXCEEDED");
      const retry = response.headers.get("Retry-After");
      const delay = retry && /^\d+(?:\.\d+)?$/.test(retry) ? Number(retry) * 1000 : retry ? Date.parse(retry) - Date.now() : NaN;
      throw new RetryAfterError("VERIFICATION_BROWSER_RATE_LIMITED", Number.isFinite(delay) && delay > 0 ? Math.max(1000, delay) : 25_000);
    }
    if (response.status === 401 || response.status === 403) throw new NonRetriableError("VERIFICATION_BROWSER_ACCESS_DENIED");
    throw new Error(`VERIFICATION_BROWSER_ACQUIRE_FAILED:${response.status}`);
  }
  const body: unknown = await response.json();
  const session = body as { sessionId?: unknown; webSocketDebuggerUrl?: unknown };
  if (!session || typeof session.sessionId !== "string" || !/^[a-f0-9-]{36}$/i.test(session.sessionId)) throw new NonRetriableError("VERIFICATION_BROWSER_SESSION_INVALID");
  const sessionEndpoint = `${endpoint}/${session.sessionId}`;
  const release = async () => {
    const result = await ports.fetch(sessionEndpoint, { method: "DELETE", headers, redirect: "error", signal: AbortSignal.timeout(10_000) });
    if (!result.ok && result.status !== 404) throw new Error(`VERIFICATION_BROWSER_RELEASE_FAILED:${result.status}`);
  };
  try {
    const expected = sessionEndpoint.replace("https:", "wss:");
    const socket = typeof session.webSocketDebuggerUrl === "string" ? session.webSocketDebuggerUrl : "";
    // Browser Run accepts the renamed HTTP route but returns the canonical
    // browser-rendering CDP route. Both must bind the exact account/session.
    if (![expected, expected.replace("/browser-run/", "/browser-rendering/")].includes(socket)) throw new NonRetriableError("VERIFICATION_BROWSER_SESSION_INVALID");
    const browser = await ports.connect(socket, { headers, timeout: 30_000 });
    return { browser, async close() {
      // Playwright's CDP browser.close() disconnects the client. DELETE also
      // terminates the Cloudflare session instead of billing its keep-alive.
      try { await release(); }
      finally {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try { await Promise.race([browser.close(), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("VERIFICATION_BROWSER_DISCONNECT_TIMEOUT")), 5000); })]); }
        finally { clearTimeout(timer); }
      }
    } };
  } catch (error) {
    await release().catch(() => {});
    // Playwright connection errors can include authentication headers.
    if (error instanceof Error && error.message === "VERIFICATION_BROWSER_SESSION_INVALID") throw error;
    throw new Error("VERIFICATION_BROWSER_CONNECT_FAILED");
  }
}

/** Select explicitly; credentials for one provider never fall back to another. */
export async function acquireConfiguredVerificationBrowser(env = process.env, ports?: Ports): Promise<VerificationBrowserSession> {
  const provider = verificationBrowserProvider(env);
  if (provider === "local_playwright") throw new NonRetriableError("VERIFICATION_BROWSER_LOCAL_OPERATOR_REQUIRED");
  if (provider === "steel") return acquireSteelVerificationBrowser(env.STEEL_API_KEY ?? "", ports);
  if (provider === "fly") return acquireFlyVerificationBrowser(env.FLY_BROWSER_URL ?? "", env.FLY_BROWSER_SECRET ?? "", ports);
  return acquireVerificationBrowser(env.CF_ACCOUNT_ID ?? "", env.CF_BROWSER_API_TOKEN ?? env.CF_API_TOKEN ?? "", ports);
}

function parseFlyBaseUrl(baseUrl: string): URL {
  if (!baseUrl) throw new NonRetriableError("VERIFICATION_FLY_CONFIGURATION_REQUIRED");
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new NonRetriableError("VERIFICATION_FLY_CONFIGURATION_REQUIRED");
  }
  const isLoopback = url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if ((url.protocol !== "https:" && !isLoopback) || url.username || url.password || url.search || url.hash) {
    throw new NonRetriableError("VERIFICATION_FLY_CONFIGURATION_REQUIRED");
  }
  return url;
}

function flyFailure(response: Response, phase: "ACQUIRE" | "RELEASE"): Error {
  const prefix = `VERIFICATION_FLY_${phase}`;
  if (response.status === 401 || response.status === 403) return new NonRetriableError(`${prefix}_ACCESS_DENIED`);
  if ([429, 409, 503].includes(response.status)) {
    const retry = response.headers.get("Retry-After");
    const delay = retry && /^\d+(?:\.\d+)?$/.test(retry) ? Number(retry) * 1000 : retry ? Date.parse(retry) - Date.now() : NaN;
    return new RetryAfterError(`${prefix}_CAPACITY_UNAVAILABLE`, Number.isFinite(delay) && delay > 0 ? Math.max(1000, delay) : 5_000);
  }
  if (response.status >= 400 && response.status < 500) return new NonRetriableError(`${prefix}_REJECTED:${response.status}`);
  return new Error(`${prefix}_FAILED:${response.status}`);
}

/** REST + CDP WebSocket lifecycle for the self-hosted Fly.io browser service. */
export async function acquireFlyVerificationBrowser(baseUrl: string, secret: string, ports: Ports = { fetch, connect: chromium.connectOverCDP.bind(chromium) }): Promise<VerificationBrowserSession> {
  if (!secret) throw new NonRetriableError("VERIFICATION_FLY_CONFIGURATION_REQUIRED");
  const originUrl = parseFlyBaseUrl(baseUrl);
  const origin = originUrl.origin;
  const id = randomUUID();
  const authHeader = { Authorization: `Bearer ${secret}` };
  const request = async (url: string, init: RequestInit, phase: "ACQUIRE" | "RELEASE") => {
    try { return await ports.fetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(phase === "ACQUIRE" ? 30_000 : 10_000) }); }
    catch { throw new Error(`VERIFICATION_FLY_${phase}_TRANSPORT_FAILED`); }
  };
  let affinityHeaders: Record<string, string> = authHeader;
  const release = async () => {
    const response = await request(`${origin}/v1/sessions/${id}`, { method: "DELETE", headers: affinityHeaders }, "RELEASE");
    if (response.status === 404) return;
    if (!response.ok) throw flyFailure(response, "RELEASE");
  };
  let response: Response;
  try {
    response = await request(
      `${origin}/v1/sessions`,
      { method: "POST", headers: { ...authHeader, "Content-Type": "application/json" }, body: JSON.stringify({ sessionId: id, timeoutMs: 120_000 }) },
      "ACQUIRE",
    );
  } catch {
    try { await release(); } catch { throw new Error("VERIFICATION_FLY_ACQUIRE_TRANSPORT_FAILED_CLEANUP_FAILED"); }
    throw new Error("VERIFICATION_FLY_ACQUIRE_TRANSPORT_FAILED");
  }
  if (!response.ok) throw flyFailure(response, "ACQUIRE");
  try {
    let session: { sessionId?: unknown; machineId?: unknown };
    try { session = await response.json(); } catch { throw new NonRetriableError("VERIFICATION_FLY_SESSION_INVALID"); }
    if (session?.sessionId !== id) throw new NonRetriableError("VERIFICATION_FLY_SESSION_INVALID");
    if (typeof session.machineId === "string" && /^[a-z0-9_-]{1,64}$/i.test(session.machineId)) {
      affinityHeaders = { ...authHeader, "fly-force-instance-id": session.machineId };
    }
    // Construct the canonical CDP WebSocket endpoint ourselves. Never forward a returned URL.
    const wsOrigin = origin.replace(/^http/, "ws");
    const wsEndpoint = `${wsOrigin}/v1/sessions/${id}/cdp`;
    let browser: Browser;
    try { browser = await ports.connect(wsEndpoint, { headers: affinityHeaders, timeout: 30_000 }); }
    catch { throw new Error("VERIFICATION_FLY_CONNECT_FAILED"); }
    return { browser, async close() {
      // Terminate the remote Fly session first so capacity is guaranteed released,
      // then best-effort close the local Playwright CDP client (Fly's raw TCP proxy
      // does not synthesize an RFC 6455 close frame on remote teardown).
      try {
        await release();
      } finally {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([
            browser.close().catch(() => {}),
            new Promise<void>((resolve) => { timer = setTimeout(resolve, 2_000); }),
          ]);
        } finally {
          clearTimeout(timer);
        }
      }
    } };
  } catch (error) {
    try { await release(); } catch { throw new Error("VERIFICATION_FLY_CONNECT_OR_METADATA_FAILED_CLEANUP_FAILED"); }
    throw error;
  }
}

function steelFailure(response: Response, body: string, phase: "ACQUIRE" | "RELEASE"): Error {
  const prefix = `VERIFICATION_STEEL_${phase}`;
  if (response.status === 401 || response.status === 403) return new NonRetriableError(`${prefix}_ACCESS_DENIED`);
  if (response.status === 402 || /insufficient.*(?:credit|balance)|(?:credit|balance).*(?:exhaust|insufficient|deplet)/i.test(body)) return new NonRetriableError(`${prefix}_CREDITS_EXHAUSTED`);
  if ([429, 409, 503].includes(response.status)) {
    const retry = response.headers.get("Retry-After");
    const delay = retry && /^\d+(?:\.\d+)?$/.test(retry) ? Number(retry) * 1000 : retry ? Date.parse(retry) - Date.now() : NaN;
    return new RetryAfterError(`${prefix}_${response.status === 429 && !/concurrent|concurrency|capacity|maximum.*sessions/i.test(body) ? "RATE_LIMITED" : "CAPACITY_UNAVAILABLE"}`, Number.isFinite(delay) && delay > 0 ? Math.max(1000, delay) : 25_000);
  }
  if (response.status >= 400 && response.status < 500) return new NonRetriableError(`${prefix}_REJECTED:${response.status}`);
  return new Error(`${prefix}_FAILED:${response.status}`);
}

/** REST lifecycle from Steel's Sessions API, with Playwright owning screenshots/PDF. */
export async function acquireSteelVerificationBrowser(key: string, ports: Ports = { fetch, connect: chromium.connectOverCDP.bind(chromium) }): Promise<VerificationBrowserSession> {
  if (!key) throw new NonRetriableError("VERIFICATION_STEEL_CONFIGURATION_REQUIRED");
  // Reserve an ID so even an ambiguous create response can release this exact session.
  const id = randomUUID();
  const headers = { "steel-api-key": key, "Content-Type": "application/json" };
  const request = async (url: string, body: object, phase: "ACQUIRE" | "RELEASE") => {
    try { return await ports.fetch(url, { method: "POST", headers, body: JSON.stringify(body), redirect: "error", signal: AbortSignal.timeout(phase === "ACQUIRE" ? 30_000 : 10_000) }); }
    catch { throw new Error(`VERIFICATION_STEEL_${phase}_TRANSPORT_FAILED`); }
  };
  const release = async () => {
    const response = await request(`https://api.steel.dev/v1/sessions/${id}/release`, {}, "RELEASE");
    if (response.status === 404) return;
    if (!response.ok) throw steelFailure(response, await response.text().catch(() => ""), "RELEASE");
    let body;
    try { body = await response.json(); } catch { throw new Error("VERIFICATION_STEEL_RELEASE_RESPONSE_INVALID"); }
    if (body?.success !== true) throw new Error("VERIFICATION_STEEL_RELEASE_RESPONSE_INVALID");
  };
  let response: Response;
  try {
    response = await request("https://api.steel.dev/v1/sessions", { sessionId: id, timeout: 120_000, inactivityTimeout: 60_000, useProxy: false, solveCaptcha: false, headless: true, persistProfile: false }, "ACQUIRE");
  } catch {
    try { await release(); } catch { throw new Error("VERIFICATION_STEEL_ACQUIRE_TRANSPORT_FAILED_CLEANUP_FAILED"); }
    throw new Error("VERIFICATION_STEEL_ACQUIRE_TRANSPORT_FAILED");
  }
  if (!response.ok) throw steelFailure(response, await response.text().catch(() => ""), "ACQUIRE");
  try {
    let session;
    try { session = await response.json(); } catch { throw new NonRetriableError("VERIFICATION_STEEL_SESSION_INVALID"); }
    if (session?.id !== id) throw new NonRetriableError("VERIFICATION_STEEL_SESSION_INVALID");
    // Construct the documented canonical endpoint ourselves. Never forward a returned URL/key.
    const socket = new URL("wss://connect.steel.dev");
    socket.searchParams.set("apiKey", key);
    socket.searchParams.set("sessionId", id);
    let browser: Browser;
    try { browser = await ports.connect(socket.href, { timeout: 30_000 }); }
    catch { throw new Error("VERIFICATION_STEEL_CONNECT_FAILED"); }
    return { browser, async close() {
      try { await release(); }
      finally {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try { await Promise.race([browser.close().catch(() => { throw new Error("VERIFICATION_STEEL_DISCONNECT_FAILED"); }), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("VERIFICATION_STEEL_DISCONNECT_TIMEOUT")), 5000); })]); }
        finally { clearTimeout(timer); }
      }
    } };
  } catch (error) {
    try { await release(); } catch { throw new Error("VERIFICATION_STEEL_CONNECT_OR_METADATA_FAILED_CLEANUP_FAILED"); }
    throw error;
  }
}
