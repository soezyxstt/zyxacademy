import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { chromium } from "playwright-core";

const PORT = Number(process.env.PORT ?? 8080);
const SHARED_SECRET = process.env.SHARED_SECRET ?? "";
const FLY_MACHINE_ID = process.env.FLY_MACHINE_ID?.trim() || undefined;
const MAX_CONCURRENT_SESSIONS = Math.max(1, Number(process.env.MAX_CONCURRENT_SESSIONS ?? 4));
const MAX_CONCURRENT_RENDERS = Math.max(1, Number(process.env.MAX_CONCURRENT_RENDERS ?? 1));
const MAX_JSON_BODY_BYTES = 25 * 1024 * 1024;
const DEFAULT_SESSION_TIMEOUT_MS = 120_000;
const MAX_SESSION_TIMEOUT_MS = 300_000;
const MIN_SESSION_TIMEOUT_MS = 15_000;
const PDF_BROWSER_IDLE_MS = 60_000;
const UUID_RE = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

const DEFAULT_MARGIN = {
  top: "15mm",
  bottom: "15mm",
  left: "15mm",
  right: "15mm",
};

const PRINT_PROFILES = {
  "legacy-a4": {
    format: "A4",
    printBackground: true,
    scale: 1,
    margin: DEFAULT_MARGIN,
  },
  "a4-self-study-2-page-v1": {
    format: "A4",
    printBackground: true,
    scale: 1,
    margin: DEFAULT_MARGIN,
  },
  "a4-self-study-readable-v3": {
    format: "A4",
    printBackground: true,
    scale: 1,
    margin: DEFAULT_MARGIN,
  },
  "a4-self-study-compact-v2": {
    format: "A4",
    printBackground: true,
    scale: 1,
    margin: DEFAULT_MARGIN,
  },
};

function readBundledChromiumVersion() {
  try {
    const require = createRequire(import.meta.url);
    const manifestPath = path.join(path.dirname(require.resolve("playwright-core/package.json")), "browsers.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    const entry = manifest.browsers?.find((b) => b.name === "chromium");
    return typeof entry?.browserVersion === "string" ? entry.browserVersion : "unknown";
  } catch {
    return "unknown";
  }
}

const BUNDLED_BROWSER_VERSION = readBundledChromiumVersion();

function isAuthorized(authHeader, secret) {
  if (!secret || typeof authHeader !== "string" || !authHeader.startsWith("Bearer ")) {
    return false;
  }
  const provided = Buffer.from(authHeader.slice("Bearer ".length), "utf8");
  const expected = Buffer.from(secret, "utf8");
  if (provided.length !== expected.length) return false;
  return timingSafeEqual(provided, expected);
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    ...extraHeaders,
  });
  res.end(body);
}

function sendText(res, status, text, extraHeaders = {}) {
  res.writeHead(status, {
    "Content-Type": "text/plain; charset=utf-8",
    "Content-Length": Buffer.byteLength(text),
    ...extraHeaders,
  });
  res.end(text);
}

async function readJsonBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_JSON_BODY_BYTES) {
      const err = new Error("PAYLOAD_TOO_LARGE");
      err.status = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    const err = new Error("INVALID_JSON");
    err.status = 400;
    throw err;
  }
}

function allocateLoopbackPort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      if (!addr || typeof addr === "string") {
        srv.close(() => reject(new Error("PORT_ALLOCATION_FAILED")));
        return;
      }
      const { port } = addr;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

async function waitForDevToolsVersion(port, child, timeoutMs = 25_000) {
  const deadline = Date.now() + timeoutMs;
  let exited = false;
  let exitCode = null;
  const onExit = (code) => {
    exited = true;
    exitCode = code;
  };
  child.once("exit", onExit);
  try {
    while (Date.now() < deadline) {
      if (exited) {
        throw new Error(`CHROMIUM_EXITED_EARLY:${exitCode}`);
      }
      try {
        const res = await fetch(`http://127.0.0.1:${port}/json/version`, {
          signal: AbortSignal.timeout(1_000),
        });
        if (res.ok) {
          const data = await res.json();
          if (typeof data?.webSocketDebuggerUrl === "string") {
            const wsUrl = new URL(data.webSocketDebuggerUrl);
            const browserMatch = typeof data.Browser === "string" ? data.Browser.match(/\/(\d+\.\d+\.\d+\.\d+)/) : null;
            return {
              wsPath: `${wsUrl.pathname}${wsUrl.search}`,
              browserVersion: browserMatch?.[1] ?? BUNDLED_BROWSER_VERSION,
            };
          }
        }
      } catch {
        // Chromium is still starting up.
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error("CHROMIUM_STARTUP_TIMEOUT");
  } finally {
    child.off("exit", onExit);
  }
}

// Active CDP sessions keyed by sessionId.
const sessions = new Map();

async function releaseSession(sessionId) {
  const session = sessions.get(sessionId);
  if (!session) return false;
  sessions.delete(sessionId);
  clearTimeout(session.ttlTimer);

  for (const sock of session.sockets) {
    try {
      sock.destroy();
    } catch {
      // ignore
    }
  }
  session.sockets.clear();

  if (!session.child.killed && session.child.exitCode === null) {
    session.child.kill("SIGTERM");
    await new Promise((resolve) => {
      const killTimer = setTimeout(() => {
        if (session.child.exitCode === null) {
          try {
            session.child.kill("SIGKILL");
          } catch {
            // ignore
          }
        }
        resolve();
      }, 2_000);
      session.child.once("exit", () => {
        clearTimeout(killTimer);
        resolve();
      });
    });
  }

  await rm(session.userDataDir, { recursive: true, force: true }).catch(() => {});
  return true;
}

async function createCdpSession(sessionId, timeoutMs) {
  const port = await allocateLoopbackPort();
  const userDataDir = await mkdtemp(path.join(os.tmpdir(), `zyx-cdp-${sessionId.slice(0, 8)}-`));
  const executablePath = chromium.executablePath();
  const child = spawn(
    executablePath,
    [
      "--headless=new",
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--disable-gpu",
      "--disable-background-networking",
      "--disable-default-apps",
      "--disable-extensions",
      "--disable-sync",
      "--metrics-recording-only",
      "--no-first-run",
      "--mute-audio",
      "--remote-debugging-address=127.0.0.1",
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${userDataDir}`,
      "about:blank",
    ],
    {
      stdio: ["ignore", "ignore", "pipe"],
    },
  );

  try {
    const { wsPath, browserVersion } = await waitForDevToolsVersion(port, child);
    const boundedTimeout = Math.min(
      Math.max(Number.isFinite(timeoutMs) ? Number(timeoutMs) : DEFAULT_SESSION_TIMEOUT_MS, MIN_SESSION_TIMEOUT_MS),
      MAX_SESSION_TIMEOUT_MS,
    );
    const ttlTimer = setTimeout(() => {
      console.warn(JSON.stringify({ event: "cdp_session_ttl_expired", sessionId }));
      void releaseSession(sessionId);
    }, boundedTimeout);
    ttlTimer.unref();

    const session = {
      sessionId,
      port,
      wsPath,
      browserVersion,
      child,
      userDataDir,
      ttlTimer,
      sockets: new Set(),
      createdAt: Date.now(),
    };
    sessions.set(sessionId, session);

    child.once("exit", () => {
      if (sessions.has(sessionId)) {
        sessions.delete(sessionId);
        clearTimeout(ttlTimer);
      }
      void rm(userDataDir, { recursive: true, force: true }).catch(() => {});
    });

    return session;
  } catch (err) {
    try {
      child.kill("SIGKILL");
    } catch {
      // ignore
    }
    await rm(userDataDir, { recursive: true, force: true }).catch(() => {});
    throw err;
  }
}

// Lazily-launched shared Playwright browser for /render PDF requests.
let pdfBrowserPromise = null;
let pdfIdleTimer = null;
let activeRenders = 0;

function schedulePdfBrowserIdleClose() {
  clearTimeout(pdfIdleTimer);
  if (activeRenders > 0) return;
  pdfIdleTimer = setTimeout(async () => {
    if (activeRenders > 0 || !pdfBrowserPromise) return;
    const pending = pdfBrowserPromise;
    pdfBrowserPromise = null;
    try {
      const browser = await pending;
      await browser.close();
    } catch {
      // ignore
    }
  }, PDF_BROWSER_IDLE_MS);
  pdfIdleTimer.unref();
}

async function getPdfBrowser() {
  clearTimeout(pdfIdleTimer);
  if (pdfBrowserPromise) {
    try {
      const existing = await pdfBrowserPromise;
      if (existing.isConnected()) return existing;
    } catch {
      // relaunch below
    }
    pdfBrowserPromise = null;
  }
  pdfBrowserPromise = chromium.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
  });
  try {
    return await pdfBrowserPromise;
  } catch (err) {
    pdfBrowserPromise = null;
    throw err;
  }
}

async function renderHtmlToPdf({ html, printProfile, footerTemplate }) {
  const profileKey =
    typeof printProfile === "string" && Object.hasOwn(PRINT_PROFILES, printProfile)
      ? printProfile
      : "legacy-a4";
  const pdfOptions = { ...PRINT_PROFILES[profileKey] };
  if (typeof footerTemplate === "string" && footerTemplate.trim()) {
    Object.assign(pdfOptions, {
      displayHeaderFooter: true,
      headerTemplate: "<span></span>",
      footerTemplate,
      preferCSSPageSize: true,
    });
  }

  const startMs = Date.now();
  const browser = await getPdfBrowser();
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(30_000);
    try {
      await page.setContent(html, { waitUntil: "networkidle", timeout: 30_000 });
    } catch {
      await page.setContent(html, { waitUntil: "load", timeout: 15_000 });
    }
    await page.evaluate(async () => {
      if (document.fonts && typeof document.fonts.ready?.then === "function") {
        await document.fonts.ready;
      }
    }).catch(() => {});

    const pdfBytes = await page.pdf(pdfOptions);
    const elapsedMs = Date.now() - startMs;
    return { pdfBytes, elapsedMs, profileKey };
  } finally {
    await context.close().catch(() => {});
  }
}

export function createBrowserServer(secret = SHARED_SECRET, options = {}) {
  const maxConcurrentSessions = Math.max(1, Number(options.maxConcurrentSessions ?? MAX_CONCURRENT_SESSIONS));
  const maxConcurrentRenders = Math.max(1, Number(options.maxConcurrentRenders ?? MAX_CONCURRENT_RENDERS));
  const machineId = options.machineId !== undefined ? options.machineId : FLY_MACHINE_ID;
  const renderPdf = options.renderHtmlToPdf ?? renderHtmlToPdf;
  const launchSession = options.createCdpSession ?? createCdpSession;
  let pendingSessions = 0;
  const pendingSessionIds = new Set();

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);

    if (url.pathname === "/health" && req.method === "GET") {
      return sendJson(res, 200, {
        ok: true,
        activeSessions: sessions.size,
        pendingSessions,
        activeRenders,
        browserVersion: BUNDLED_BROWSER_VERSION,
        ...(machineId ? { machineId } : {}),
      });
    }

    if (!isAuthorized(req.headers.authorization, secret)) {
      return sendText(res, 401, "Unauthorized");
    }

    if (url.pathname === "/render" && req.method === "POST") {
      // Reserve capacity synchronously before any async I/O so concurrent bursts cannot bypass the limit.
      if (activeRenders >= maxConcurrentRenders) {
        return sendJson(res, 503, { error: "Renderer busy" }, { "Retry-After": "5" });
      }
      activeRenders += 1;
      try {
        let payload;
        try {
          payload = await readJsonBody(req);
        } catch (err) {
          return sendText(res, err.status ?? 400, err.message === "PAYLOAD_TOO_LARGE" ? "Payload too large" : "Invalid JSON body");
        }
        const { html, printProfile, footerTemplate } = payload;
        if (!html || typeof html !== "string") {
          return sendText(res, 400, "Missing html");
        }

        const { pdfBytes, elapsedMs, profileKey } = await renderPdf({ html, printProfile, footerTemplate });
        console.log(
          JSON.stringify({
            event: "diktat_pdf_rendered",
            browserMsUsed: String(elapsedMs),
            printProfile: profileKey,
            status: 200,
          }),
        );
        res.writeHead(200, {
          "Content-Type": "application/pdf",
          "Content-Length": pdfBytes.byteLength,
          "X-Browser-Ms-Used": String(elapsedMs),
        });
        res.end(pdfBytes);
      } catch (err) {
        console.error(JSON.stringify({ event: "diktat_pdf_error", message: err instanceof Error ? err.message : "PDF_FAILED" }));
        return sendJson(res, 500, { error: "PDF generation failed" });
      } finally {
        activeRenders -= 1;
        schedulePdfBrowserIdleClose();
      }
      return;
    }

    if (url.pathname === "/v1/sessions" && req.method === "POST") {
      // Reserve capacity synchronously before any async I/O or Chromium launch.
      if (sessions.size + pendingSessions >= maxConcurrentSessions) {
        return sendJson(res, 503, { error: "Session capacity reached" }, { "Retry-After": "5" });
      }
      pendingSessions += 1;
      let reservedSessionId = null;
      try {
        let payload;
        try {
          payload = await readJsonBody(req);
        } catch (err) {
          return sendText(res, err.status ?? 400, "Invalid JSON body");
        }
        const sessionId = typeof payload.sessionId === "string" ? payload.sessionId : randomUUID();
        if (!UUID_RE.test(sessionId)) {
          return sendJson(res, 400, { error: "Invalid sessionId" });
        }
        if (sessions.has(sessionId) || pendingSessionIds.has(sessionId)) {
          return sendJson(res, 409, { error: "Session already exists" }, { "Retry-After": "5" });
        }
        pendingSessionIds.add(sessionId);
        reservedSessionId = sessionId;

        const session = await launchSession(sessionId, payload.timeoutMs);
        console.log(JSON.stringify({ event: "cdp_session_created", sessionId, activeSessions: sessions.size }));
        return sendJson(res, 200, {
          sessionId: session.sessionId,
          browserVersion: session.browserVersion,
          cdpPath: `/v1/sessions/${session.sessionId}/cdp`,
          ...(machineId ? { machineId } : {}),
        });
      } catch (err) {
        console.error(JSON.stringify({ event: "cdp_session_create_failed", message: err instanceof Error ? err.message : "LAUNCH_FAILED" }));
        return sendJson(res, 500, { error: "Failed to launch browser session" });
      } finally {
        if (reservedSessionId) {
          pendingSessionIds.delete(reservedSessionId);
        }
        pendingSessions -= 1;
      }
    }

    const deleteMatch = url.pathname.match(/^\/v1\/sessions\/([a-f0-9-]{36})$/i);
    if (deleteMatch && req.method === "DELETE") {
      const sessionId = deleteMatch[1];
      const released = await releaseSession(sessionId);
      if (!released) {
        return sendJson(res, 404, { error: "Session not found" });
      }
      console.log(JSON.stringify({ event: "cdp_session_released", sessionId, activeSessions: sessions.size }));
      return sendJson(res, 200, { released: true });
    }

    return sendText(res, 404, "Not found");
  });

  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    const match = url.pathname.match(/^\/v1\/sessions\/([a-f0-9-]{36})\/cdp$/i);
    if (!match) {
      socket.write("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }

    if (!isAuthorized(req.headers.authorization, secret)) {
      socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }

    const sessionId = match[1];
    const session = sessions.get(sessionId);
    if (!session) {
      socket.write("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }

    const upstream = net.connect(session.port, "127.0.0.1");
    session.sockets.add(socket);
    session.sockets.add(upstream);

    const cleanup = () => {
      session.sockets.delete(socket);
      session.sockets.delete(upstream);
      if (!socket.destroyed) socket.destroy();
      if (!upstream.destroyed) upstream.destroy();
    };

    upstream.on("connect", () => {
      const lines = [`GET ${session.wsPath} HTTP/1.1`, `Host: 127.0.0.1:${session.port}`];
      const forwardHeaders = [
        "upgrade",
        "connection",
        "sec-websocket-key",
        "sec-websocket-version",
        "sec-websocket-extensions",
        "sec-websocket-protocol",
      ];
      for (const name of forwardHeaders) {
        const value = req.headers[name];
        if (typeof value === "string") {
          lines.push(`${name}: ${value}`);
        }
      }
      upstream.write(`${lines.join("\r\n")}\r\n\r\n`);
      if (head && head.length > 0) {
        upstream.write(head);
      }
      upstream.pipe(socket);
      socket.pipe(upstream);
    });

    upstream.on("error", cleanup);
    socket.on("error", cleanup);
    upstream.on("end", cleanup);
    socket.on("end", cleanup);
    upstream.on("close", cleanup);
    socket.on("close", cleanup);
  });

  return server;
}

const isEntrypoint = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isEntrypoint) {
  if (!SHARED_SECRET) {
    console.error("SHARED_SECRET environment variable is required.");
    process.exit(1);
  }
  const server = createBrowserServer(SHARED_SECRET);
  server.listen(PORT, "0.0.0.0", () => {
    console.log(
      JSON.stringify({
        event: "fly_browser_started",
        port: PORT,
        browserVersion: BUNDLED_BROWSER_VERSION,
        maxConcurrentSessions: MAX_CONCURRENT_SESSIONS,
        maxConcurrentRenders: MAX_CONCURRENT_RENDERS,
      }),
    );
  });

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(JSON.stringify({ event: "fly_browser_stopping", signal, activeSessions: sessions.size }));
    server.close();
    clearTimeout(pdfIdleTimer);
    await Promise.allSettled([...sessions.keys()].map((id) => releaseSession(id)));
    if (pdfBrowserPromise) {
      const pending = pdfBrowserPromise;
      pdfBrowserPromise = null;
      await pending.then((b) => b.close()).catch(() => {});
    }
    process.exit(0);
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}
