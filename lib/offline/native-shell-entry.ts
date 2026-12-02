import { runNativeStartup } from "./native-startup";
import { getCapacitor, getTauri } from "@/lib/native/runtime";
import { createOfflineScope, setOfflineScope, type OfflineCacheScope } from "./cache-scope";
import { createOfflineSyncController } from "./sync-client";
import { clearAllOfflineReadings, hydrateNativeOfflineReadings, setOfflineReadingPinned, removeOfflineReadingByKey } from "./reading-cache";
import { OFFLINE_CACHE_CHANGED_EVENT, OFFLINE_RESOURCE_CHANGED_EVENT, type NativeOfflineLibrarySnapshot } from "./library-contract";
import { OFFLINE_LIBRARY_COPY } from "./library-copy";
import { mountNativeStudentNavigation } from "./native-student-navigation";
import { visibleOfflineLibrary } from "./library-access";
import { matchesNativeShellLocale, nativeShellLocale, savedNativeShellLocale, saveNativeShellLocale } from "./native-shell-locale";

type Summary = { key: string; scopeKey?: string; materialId?: string; courseId?: string; title: string; courseTitle?: string; sizeBytes: number; estimatedMinutes?: number; pinned?: boolean; contentVersion?: string; accessValidUntil?: number };
type Section = "courses" | "videos" | "achievements" | "storage";
type NativeResult = { snapshot?: NativeOfflineLibrarySnapshot | null; expired?: boolean; identity?: OfflineCacheScope };
type ShellBridge = {
  getLibrary(): Promise<NativeResult>;
  listReadings(): Promise<{ items?: Summary[]; totalBytes?: number }>;
};
declare global {
  interface Window {
    zyxNativeStartup?: typeof runNativeStartup;
    zyxOfflineShell?: { ready: Promise<void>; refresh: () => Promise<void>;
      locale: typeof nativeShellLocale; selectLocale: typeof saveNativeShellLocale; matchesLocale: typeof matchesNativeShellLocale };
  }
}

const cap = getCapacitor()?.Plugins?.ZyxOfflineStore;
const invoke = getTauri()?.core?.invoke;
const bridge: ShellBridge | null = cap?.getLibrarySnapshot ? {
  getLibrary: () => cap.getLibrarySnapshot!() as Promise<NativeResult>,
  listReadings: () => cap.listReadings() as Promise<{ items?: Summary[]; totalBytes?: number }>,
} : invoke ? {
  getLibrary: () => invoke("get_offline_library_snapshot") as Promise<NativeResult>,
  listReadings: () => invoke("list_offline_readings") as Promise<{ items?: Summary[]; totalBytes?: number }>,
} : null;

function nativeFetcher(scope: OfflineCacheScope): typeof fetch {
  const nativeFetch = async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]): Promise<Response> => {
    const request = input instanceof Request ? input : null;
    const url = new URL(request?.url ?? String(input), scope.environment);
    if (url.origin !== scope.environment) throw new Error("Offline resource origin is not allowed");
    const headers = new Headers(init?.headers ?? request?.headers);
    const options = {
      path: url.pathname + url.search,
      method: (init?.method ?? request?.method ?? "GET").toUpperCase() as "GET" | "POST",
      body: typeof init?.body === "string" ? init.body : request && request.method !== "GET" ? await request.text() : undefined,
      etag: headers.get("If-None-Match") ?? undefined,
      expectedAccountId: scope.userId,
      expectedScopeKey: scope.scopeKey,
    };
    if (init?.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const response = cap?.offlineRequest ? await cap.offlineRequest(options)
      : await invoke!("offline_request", options) as { status: number; headers: Record<string, string>; bodyBase64: string };
    if (init?.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const bytes = Uint8Array.from(atob(response.bodyBase64), char => char.charCodeAt(0));
    return new Response(response.status === 304 || response.status === 204 ? null : bytes, { status: response.status, headers: response.headers });
  };
  // Native HTTP owns connection setup. Bun's optional preconnect API stays inert here.
  return Object.assign(nativeFetch, { preconnect(): void {} });
}

let snapshot: NativeOfflineLibrarySnapshot | null = null;
let items: Summary[] = [];
let bytes = 0;
let locale: "id" | "en" = document.documentElement.lang === "en" ? "en" : "id";
let section: Section | null = null;
let selectedCourse: string | null = null;
let expired = false;
let syncing = false;
let error: "network" | "storage" | "access" | null = null;
let activeKey: string | null = null;
let activeVersion: string | null = null;
let controller: ReturnType<typeof createOfflineSyncController> | null = null;
let currentScope: OfflineCacheScope | null = null;
let lastCheck = 0;
let isRendering = false;
let expiryTimer: ReturnType<typeof setTimeout> | undefined;

const root = document.createElement("section");
root.className = "offline-v2";
root.id = "offline-library-v2";
document.getElementById("library-section")?.after(root);
function node<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text?: string): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag); el.className = className; if (text) el.textContent = text; return el;
}
function action(text: string, onClick: () => void | Promise<void>, className = "offline-v2-text-button"): HTMLButtonElement {
  const el = node("button", className, text); el.type = "button"; el.addEventListener("click", () => { void onClick(); }); return el;
}
function number(value: number, maximumFractionDigits = 0): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits }).format(value);
}
function formatBytes(value: number): string { return value < 1024 * 1024 ? `${number(Math.max(1, value / 1024))} KB` : `${number(value / 1024 / 1024, 1)} MB`; }
function date(value: number): string { return new Intl.DateTimeFormat(locale === "id" ? "id-ID" : "en-GB", { dateStyle: "medium", timeStyle: "short" }).format(value); }
function empty(title: string, description?: string): HTMLElement {
  const block = node("div", "offline-v2-empty"); block.append(node("strong", "", title)); if (description) block.append(node("p", "", description)); return block;
}
function readingFor(courseId: string, materialId: string): Summary | undefined {
  return items.find(item => item.courseId === courseId && item.materialId === materialId);
}
function openReading(item: Summary): void {
  if (!currentScope || currentScope.locale !== locale || item.scopeKey !== currentScope.scopeKey) return;
  activeKey = item.key; activeVersion = item.contentVersion ?? null;
  window.dispatchEvent(new CustomEvent("zyx:offline-open-reading", { detail: { key: item.key } }));
}
let refreshQueued = false;
async function refreshNative(): Promise<void> {
  if (!bridge) return;
  if (isRendering) { refreshQueued = true; return; }
  isRendering = true;
  try {
    const [library, readings] = await Promise.all([bridge.getLibrary(), bridge.listReadings()]);
    const current = library.snapshot?.scopeKey === currentScope?.scopeKey ? library.snapshot : null;
    snapshot = visibleOfflineLibrary(current ?? null); expired = Boolean(library.expired);
    const courseIds = new Set(snapshot?.courses.map(course => course.id));
    items = (readings.items ?? []).filter(item => item.scopeKey === currentScope?.scopeKey
      && courseIds.has(item.courseId ?? "") && (item.accessValidUntil ?? 0) > Date.now());
    bytes = readings.totalBytes ?? 0;
    if (expiryTimer) clearTimeout(expiryTimer);
    if (snapshot) {
      const leases = [snapshot.accessValidUntil, ...snapshot.courses.map(course => course.accessValidUntil), ...snapshot.materials.map(material => material.accessValidUntil), ...items.map(item => item.accessValidUntil)].filter((value): value is number => typeof value === "number" && value > Date.now());
      expiryTimer = setTimeout(() => { void refreshNative(); }, Math.max(1, Math.min(...leases) - Date.now() + 1));
    }
    window.dispatchEvent(new Event("zyx:offline-library-refreshed"));
    if (activeKey) {
      const updated = items.find(item => item.key === activeKey);
      if (!updated) { window.dispatchEvent(new Event("zyx:offline-lock-reader")); activeKey = null; activeVersion = null; }
      else if (updated.contentVersion !== activeVersion) showReaderUpdate(updated);
    }
    render();
  } finally {
    isRendering = false;
    if (refreshQueued) { refreshQueued = false; void refreshNative(); }
  }
}
function showReaderUpdate(item: Summary): void {
  let bar = document.getElementById("offline-reader-update");
  if (!bar) { bar = node("div"); bar.id = "offline-reader-update"; document.querySelector("#reader-view .reader-bar")?.after(bar); }
  bar.replaceChildren(node("span", "", OFFLINE_LIBRARY_COPY[locale].updateAvailable), action(OFFLINE_LIBRARY_COPY[locale].updateNow, () => { openReading(item); bar!.hidden = true; }));
  bar.hidden = false;
}
async function sync(): Promise<void> {
  if (!controller || syncing) return;
  const active = controller;
  if (navigator.onLine === false) { error = "network"; render(); return; }
  syncing = true; error = null; render();
  try { await active.sync(); if (active === controller) { lastCheck = Date.now(); await refreshNative(); } }
  catch { if (active === controller) error = "network"; }
  finally { if (active === controller) { syncing = false; render(); } }
}
async function saveMaterial(material: NativeOfflineLibrarySnapshot["materials"][number]): Promise<void> {
  if (!controller || navigator.onLine === false) return;
  const active = controller;
  syncing = true; render();
  try {
    await active.refreshResource({ kind: material.kind === "diktat" ? "diktat" : "article", id: material.id, courseId: material.courseId }, { pinned: true });
    if (active === controller) await refreshNative();
  } catch { if (active === controller) error = "storage"; }
  finally { if (active === controller) { syncing = false; render(); } }
}
function storageRow(item: Summary): HTMLElement {
  const copy = OFFLINE_LIBRARY_COPY[locale];
  const row = node("li", "offline-v2-row");
  row.append(node("span", "offline-v2-symbol", item.pinned ? "↓" : "Aa"));
  const main = action("", () => openReading(item), "offline-v2-row-main");
  main.append(node("p", "offline-v2-row-title", item.title), node("p", "offline-v2-row-meta", [item.courseTitle, formatBytes(item.sizeBytes), item.estimatedMinutes ? `${item.estimatedMinutes} ${copy.minutes}` : "", item.pinned ? copy.pinned : ""].filter(Boolean).join(" · ")));
  const controls = node("div", "offline-v2-row-actions");
  controls.append(
    action(item.pinned ? copy.unpin : copy.pin, async () => {
      await setOfflineReadingPinned(item.key, !item.pinned);
      await refreshNative();
    }),
    action(copy.remove, async () => {
      await removeOfflineReadingByKey(item.key);
      await refreshNative();
    }),
  );
  row.append(main, controls); return row;
}
function clearDialog(): void {
  const copy = OFFLINE_LIBRARY_COPY[locale];
  const dialog = node("dialog", "offline-v2-dialog");
  dialog.append(node("h2", "", copy.clearTitle), node("p", "", copy.clearBody));
  const controls = node("div", "offline-v2-dialog-actions");
  controls.append(action(copy.cancel, () => { dialog.close(); dialog.remove(); }, "btn btn-outline"));
  controls.append(action(copy.clear, async () => {
    await clearAllOfflineReadings();
    items = []; bytes = 0;
    dialog.close(); dialog.remove(); await refreshNative();
  }, "btn btn-primary"));
  dialog.append(controls); document.body.append(dialog); dialog.showModal();
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
}
const desktopNavigation = matchMedia("(min-width: 768px)");
let navigationState = "";
function render(): void {
  const matches = currentScope?.locale === locale;
  renderLibrary(matches ? snapshot : null, matches ? items : [], matches ? bytes : 0, matches);
}
function renderLibrary(snapshot: NativeOfflineLibrarySnapshot | null, visibleItems: Summary[], bytes: number, matches: boolean): void {
  const nextNavigationState = JSON.stringify([locale, desktopNavigation.matches, snapshot?.courses.map(({ id, title }) => [id, title])]);
  if (nextNavigationState !== navigationState) {
    navigationState = nextNavigationState;
    mountNativeStudentNavigation(locale, desktopNavigation.matches, snapshot, (query) => (currentScope?.locale === locale ? items : [])
      .filter(item => (item.accessValidUntil ?? 0) > Date.now() && item.title.toLocaleLowerCase(locale).includes(query.trim().toLocaleLowerCase(locale)))
      .map(item => ({ title: item.title, open: () => openReading(item) })));
  }
  if (!bridge) return;
  const copy = OFFLINE_LIBRARY_COPY[locale];
  const wasOpen = root.querySelector("details")?.open ?? false;
  root.replaceChildren();
  const panel = node("details", "offline-v2-more");
  panel.open = wasOpen;
  panel.append(node("summary", "", copy.manage));
  const controls = node("div", "offline-v2-head-actions");
  const select = node("select");
  select.setAttribute("aria-label", copy.manage);
  select.append(node("option", "", copy.manage));
  select.options[0].value = "";
  for (const key of ["courses", "videos", "achievements", "storage"] as const) {
    const option = node("option", "", copy[key]);
    option.value = key;
    select.append(option);
  }
  select.value = section ?? "";
  select.addEventListener("change", () => {
    section = (select.value || null) as Section | null;
    selectedCourse = null;
    render();
    root.querySelector("select")?.focus();
  });
  controls.append(select);
  const syncButton = action(copy.sync, sync, "btn btn-outline");
  syncButton.disabled = syncing || !controller || !matches || navigator.onLine === false;
  controls.append(syncButton);
  panel.append(controls);
  root.append(panel);
  if (matches && (syncing || expired || error)) {
    const status = node("p", "offline-v2-notice", syncing ? copy.syncing : expired ? copy.expired : error === "storage" ? copy.storageFailed : error === "access" ? copy.unavailable : copy.syncFailed);
    status.setAttribute("role", "status");
    root.prepend(status);
  }
  if (!section) return;
  const content = node("div", "offline-v2-content");
  const contentHead = node("div", "offline-v2-content-head");
  const chosen = snapshot?.courses.find(course => course.id === selectedCourse);
  contentHead.append(node("h2", "", chosen?.title ?? copy[section]));
  if (selectedCourse) contentHead.append(action(copy.allCourses, () => { selectedCourse = null; render(); }));
  else contentHead.append(node("span", "offline-v2-count", section === "courses" ? number(snapshot?.courses.length ?? 0) : ""));
  content.append(contentHead);
  if (!matches || (!snapshot && section !== "storage")) {
    content.append(empty(copy.emptyTitle, copy.emptyBody));
  } else if (section === "courses") {
    const list = node("ul", "offline-v2-list");
    if (selectedCourse) {
      const materials = snapshot!.materials.filter(item => item.courseId === selectedCourse && item.kind !== "video");
      for (const material of materials) {
        const saved = readingFor(material.courseId, material.id);
        const row = node("li", "offline-v2-row");
        row.append(node("span", "offline-v2-symbol", material.kind === "diktat" ? "D" : "Aa"));
        const main = node("div", "offline-v2-row-main");
        main.append(node("p", "offline-v2-row-title", material.title), node("p", "offline-v2-row-meta", `${material.kind === "diktat" ? copy.diktat : copy.article} · ${saved ? copy.saved : copy.notSaved}`));
        const button = action(saved ? copy.open : copy.save, () => saved ? openReading(saved) : saveMaterial(material));
        button.disabled = !saved && (navigator.onLine === false || syncing);
        row.append(main, button); list.append(row);
      }
      if (!materials.length) content.append(empty(copy.emptyReadings, copy.emptyReadingsBody));
    } else {
      for (const course of snapshot!.courses) {
        const row = node("li", "offline-v2-row"); row.append(node("span", "offline-v2-symbol", course.code?.slice(0,2) ?? "M"));
        const button = action("", () => { selectedCourse = course.id; render(); }, "offline-v2-row-main");
        const count = snapshot!.materials.filter(item => item.courseId === course.id).length;
        button.append(node("p", "offline-v2-row-title", course.title), node("p", "offline-v2-row-meta", `${number(count)} ${copy.items} · ${number(visibleItems.filter(item => item.courseId === course.id).length)} ${copy.saved.toLocaleLowerCase(locale)}`));
        row.append(button, action(copy.open, () => { selectedCourse = course.id; render(); })); list.append(row);
      }
      if (!snapshot!.courses.length) content.append(empty(copy.noCourses, copy.emptyBody));
    }
    content.append(list);
  } else if (section === "videos") {
    const videos = snapshot!.materials.filter(item => item.kind === "video");
    if (videos.length) content.append(node("p", "offline-v2-meta", copy.videoNeedsConnection));
    const list = node("ul", "offline-v2-list");
    for (const video of videos) {
      const row = node("li", "offline-v2-row");
      if (video.thumbnailUrl?.startsWith("data:image/")) { const image = node("img", "offline-v2-thumb"); image.src = video.thumbnailUrl; image.alt = ""; row.append(image); }
      else row.append(node("span", "offline-v2-symbol", "▷"));
      const main = node("div", "offline-v2-row-main"); main.append(node("p", "offline-v2-row-title", video.title), node("p", "offline-v2-row-meta", snapshot!.courses.find(c => c.id === video.courseId)?.title ?? copy.video));
      const button = action(copy.open, () => { try { const url = new URL(video.videoUrl ?? ""); if (url.protocol === "https:") window.open(url.href, "_blank", "noopener,noreferrer"); } catch {} });
      button.disabled = navigator.onLine === false; row.append(main, button); list.append(row);
    }
    content.append(videos.length ? list : empty(copy.noVideos));
  } else if (section === "achievements") {
    const list = node("ul", "offline-v2-list");
    for (const achievement of snapshot!.achievements) { const row = node("li", "offline-v2-row"); row.append(node("span", "offline-v2-symbol", "✓")); const text = node("div", "offline-v2-row-main"); text.append(node("p", "offline-v2-row-title", achievement.title)); if (achievement.description) text.append(node("p", "offline-v2-row-meta", achievement.description)); row.append(text); list.append(row); }
    content.append(snapshot!.achievements.length ? list : empty(copy.noAchievements));
  } else if (section === "storage") {
    const storage = node("div", "offline-v2-storage"); const values = node("div", "offline-v2-storage-meta"); values.append(node("strong", "", formatBytes(bytes)), node("span", "", `${copy.of} ${formatBytes(snapshot?.policy.maxBytes ?? 100 * 1024 * 1024)}`)); storage.append(values);
    const meter = node("meter"); meter.min = 0; meter.max = snapshot?.policy.maxBytes ?? 100 * 1024 * 1024; meter.value = bytes; meter.setAttribute("aria-label", copy.usage); storage.append(meter, node("p", "offline-v2-meta", copy.pinnedHelp));
    if (snapshot?.accessValidUntil) storage.append(node("p", "offline-v2-meta", `${copy.accessUntil} ${date(snapshot.accessValidUntil)}`));
    content.append(storage); const list = node("ul", "offline-v2-list"); for (const item of visibleItems) list.append(storageRow(item)); content.append(list);
    if (snapshot || visibleItems.length) content.append(action(copy.clear, clearDialog)); else content.append(empty(copy.emptyReadings));
  }
  panel.append(content);
}

function configureSync(): void {
  const scope = currentScope?.locale === locale ? currentScope : null;
  if (scope && controller) return;
  controller?.dispose();
  controller = null;
  syncing = false;
  setOfflineScope(scope);
  if (!scope) { render(); return; }
  const ready = hydrateNativeOfflineReadings(scope).catch(() => { error = "storage"; render(); });
  const next = createOfflineSyncController({
    scope, fetcher: nativeFetcher(scope), initialSnapshot: snapshot ?? undefined,
    ready,
    onSnapshot: value => { if (controller === next) { error = value.syncError ?? null; void refreshNative(); } },
  });
  controller = next;
  render();
  if (navigator.onLine !== false) void sync();
}

async function initialize(): Promise<void> {
  if (!bridge) return;
  try {
    const initial = await bridge.getLibrary(); snapshot = initial.snapshot ?? null; expired = Boolean(initial.expired);
    const identity = snapshot ?? initial.identity;
    if (identity?.userId && identity.environment && (identity.locale === "id" || identity.locale === "en")) {
      currentScope = createOfflineScope(identity.userId, identity.environment, identity.locale);
      if (!savedNativeShellLocale(identity.environment)) document.getElementById(`lang-${identity.locale}`)?.click();
      await refreshNative();
      configureSync();
    } else { await refreshNative(); }
  } catch { error = "storage"; render(); }
}

let resolveReady!: () => void;
window.zyxNativeStartup = runNativeStartup;
window.zyxOfflineShell = { ready: new Promise(resolve => { resolveReady = resolve; }), refresh: refreshNative,
  locale: nativeShellLocale, selectLocale: saveNativeShellLocale,
  matchesLocale: (record, origin, language) => record.scopeKey === currentScope?.scopeKey && matchesNativeShellLocale(record, origin, language) };
// The inline shell installs its locale and reader handlers after this bundle.
// Wait for those handlers, while keeping server work outside the launch gate.
const start = () => {
  locale = document.documentElement.lang === "en" ? "en" : "id";
  render();
  void initialize().finally(resolveReady);
};
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
else start();
window.addEventListener(OFFLINE_CACHE_CHANGED_EVENT, () => { void refreshNative(); });
window.addEventListener("zyx:offline-reader-opened", event => {
  const { key, version } = (event as CustomEvent<{ key: string; version?: string }>).detail;
  activeKey = key;
  activeVersion = version ?? null;
});
window.addEventListener("zyx:offline-reader-closed", () => { activeKey = null; activeVersion = null; document.getElementById("offline-reader-update")?.setAttribute("hidden", ""); });
window.addEventListener(OFFLINE_RESOURCE_CHANGED_EVENT, event => {
  const { scopeKey, change } = (event as CustomEvent<{ scopeKey: string; change: import("./sync-contract").OfflineChange }>).detail;
  if (scopeKey !== currentScope?.scopeKey || change.action !== "delete" || !activeKey) return;
  const active = items.find(item => item.key === activeKey);
  if (!active || (change.courseId && active.courseId !== change.courseId)) return;
  if (change.kind === "access" || ((change.kind === "article" || change.kind === "diktat") && active.materialId === change.resourceId)) {
    window.dispatchEvent(new Event("zyx:offline-lock-reader"));
    activeKey = null;
    activeVersion = null;
  }
});
window.addEventListener("online", () => { void sync(); });
window.addEventListener("offline", render);
desktopNavigation.addEventListener("change", render);
window.addEventListener("keydown", event => {
  if (!desktopNavigation.matches || event.isComposing || event.key.toLowerCase() !== "k"
    || !(event.ctrlKey || event.metaKey) || document.querySelector("dialog[open]")) return;
  const search = document.querySelector<HTMLButtonElement>("#offline-shell:not(.hidden) [data-native-nav-search]");
  if (!search) return;
  event.preventDefault();
  search.focus();
  search.click();
});
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { void refreshNative(); if (Date.now() - lastCheck > 15_000) void sync(); } });
for (const lang of ["id", "en"] as const) document.getElementById(`lang-${lang}`)?.addEventListener("click", event => {
  if (locale === lang) return;
  locale = lang;
  selectedCourse = null;
  if (activeKey) window.dispatchEvent(new Event("zyx:offline-lock-reader"));
  if (event.isTrusted) configureSync();
  else render();
});
setInterval(() => {
  if (document.visibilityState !== "visible") return;
  if (snapshot && snapshot.accessValidUntil <= Date.now()) { void refreshNative(); }
  if (Date.now() - lastCheck >= (snapshot?.policy.activeCheckIntervalMs ?? 60_000)) void sync();
}, 15_000);
window.addEventListener("pagehide", () => controller?.dispose());
