import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";

const origin = "https://www.zyxacademy.com";
const source = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
const offlinePath = "/offline";

function fixture() {
  const stores = new Map<string, Map<string, Response>>();
  const requests: { url: string; credentials?: RequestCredentials; redirect?: RequestRedirect }[] = [];
  const unavailable = new Set<string>();
  let connected = true;
  const absolute = (value: string | Request) => typeof value === "string" ? new URL(value, origin).href : value.url;
  async function fetchPage(input: string | Request, options?: RequestInit) {
    const request = typeof input === "string" ? { url: input, mode: options?.mode, ...options } : input;
    requests.push({ url: request.url, credentials: request.credentials, redirect: request.redirect });
    const url = new URL(request.url);
    if (!connected || unavailable.has(url.searchParams.get("locale") ?? "")) throw new Error("Unavailable");
    const contentType = { "Content-Type": "text/html; charset=utf-8" };
    if (request.mode === "navigate") return new Response("private account contents", { headers: contentType });
    if (url.pathname === offlinePath) {
      const locale = url.searchParams.get("locale") ?? "id";
      return new Response(`<!doctype html><html lang="${locale}">Offline shell ${locale}</html>`, { headers: contentType });
    }
    return new Response("Static asset");
  }

  const caches = {
    async open(name: string) {
      const store = stores.get(name) ?? new Map<string, Response>();
      stores.set(name, store);
      return {
        async match(key: string | Request) { return store.get(absolute(key))?.clone(); },
        async put(key: string | Request, response: Response) { store.set(absolute(key), response.clone()); },
      };
    },
    async keys() { return [...stores.keys()]; },
    async delete(name: string) { return stores.delete(name); },
  };

  type Event = {
    data?: unknown;
    request?: Pick<Request, "url" | "method" | "mode">;
    waitUntil(promise: Promise<unknown>): void;
    respondWith(promise: Promise<Response>): void;
  };

  function startWorker() {
    const listeners = new Map<string, (event: Event) => void>();
    runInNewContext(source, {
      self: {
        location: { origin },
        addEventListener: (type: string, handler: (event: Event) => void) => listeners.set(type, handler),
        skipWaiting: async () => {},
        clients: { claim: async () => {} },
      },
      caches, fetch: fetchPage, Request, Response, URL,
    });

    async function dispatch(type: string, fields: Partial<Event> = {}) {
      const tasks: Promise<unknown>[] = [];
      let response: Promise<Response> | undefined;
      listeners.get(type)!({
        ...fields,
        waitUntil: (task) => { tasks.push(task); },
        respondWith: (result) => { response = result; },
      });
      await Promise.all(tasks);
      return response;
    }
    return {
      dispatch,
      navigate: (path: string) => dispatch("fetch", { request: { url: absolute(path), method: "GET", mode: "navigate" } }),
      select: (locale: string) => dispatch("message", { data: { type: "zyx-offline-locale", locale } }),
    };
  }
  return { stores, requests, unavailable, startWorker, disconnect: () => { connected = false; } };
}

test("offline locale variants reach the root layout without using the prior account language", () => {
  for (const locale of ["en", "id"]) {
    const request = new NextRequest(`${origin}/offline?locale=${locale}`, {
      headers: { cookie: "better-auth.session_token=fixture; zyx_locale=fr", "x-app-locale": "untrusted" },
    });
    expect(proxy(request).headers.get("x-middleware-request-x-app-locale")).toBe(locale);
  }
  const request = new NextRequest(`${origin}/offline?locale=fr`, { headers: { "x-app-locale": "en" } });
  expect(proxy(request).headers.get("x-middleware-request-x-app-locale")).toBeNull();
});

test("worker stores only anonymous localized shells and remembers the current locale across restarts", async () => {
  const { stores, requests, startWorker, disconnect } = fixture();
  stores.set("zyx-offline-shell-v3", new Map([[origin + offlinePath, new Response("old account contents")]]));
  const worker = startWorker();
  await worker.dispatch("install");
  await worker.dispatch("activate");
  expect(stores.has("zyx-offline-shell-v3")).toBe(false);
  expect(requests.filter(request => new URL(request.url).pathname === offlinePath).map(request => [
    new URL(request.url).searchParams.get("locale"), request.credentials, request.redirect,
  ])).toEqual([["id", "omit", "error"], ["en", "omit", "error"]]);

  expect(await (await worker.navigate("/offline?locale=en"))?.text()).toBe("private account contents");
  expect(await (await worker.navigate("/dashboard"))?.text()).toBe("private account contents");
  expect(await (await worker.navigate("/_next/static/private.html"))?.text()).toBe("private account contents");
  expect([...stores.values()].some(store => store.has(origin + "/_next/static/private.html"))).toBe(false);
  disconnect();
  expect(await (await worker.navigate("/dashboard"))?.text()).toContain("Offline shell id");
  await worker.select("en");
  expect(await (await worker.navigate("/dashboard"))?.text()).toContain("Offline shell en");
  expect(await (await worker.navigate("/offline?locale=id"))?.text()).toContain("Offline shell id");
  await worker.select("fr");
  const restarted = startWorker();
  expect(await (await restarted.navigate("/courses"))?.text()).toContain("Offline shell en");
  await restarted.select("id");
  expect(await (await startWorker().navigate("/dashboard"))?.text()).toContain("Offline shell id");
});

test("worker repairs a missing locale online and uses localized recovery if the variant is unavailable", async () => {
  const { unavailable, startWorker, disconnect } = fixture();
  unavailable.add("en");
  const worker = startWorker();
  await worker.dispatch("install");
  unavailable.delete("en");
  await worker.select("en");
  disconnect();
  expect(await (await worker.navigate("/dashboard"))?.text()).toContain("Offline shell en");

  const partial = fixture();
  partial.unavailable.add("en");
  const partialWorker = partial.startWorker();
  await partialWorker.dispatch("install");
  partial.disconnect();
  await partialWorker.select("en");
  const fallback = await partialWorker.navigate("/dashboard");
  expect(fallback?.status).toBe(503);
  expect(fallback?.headers.get("content-language")).toBe("en");
  expect(await fallback?.text()).toBe("You are offline.");
});
