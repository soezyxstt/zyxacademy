import { nativeColors, nativeLinkInks } from "@/packages/design-tokens/native-colors";
import { getCapacitor, getTauri } from "./runtime";

export const COURSE_SHORTCUT_SIZE = 192;
const COURSE_ID = /^[A-Za-z0-9_-]{1,128}$/;
const LABEL_LIMIT = 40;
// Use the stable, exported design tokens rather than the live theme: a pinned
// shortcut has to keep the same palette when the desktop theme changes.
const CHIP_COLORS = [
  nativeColors.light.brandPrimary,
  nativeColors.light.marketingNavy,
  nativeColors.light.primaryHover,
  nativeColors.dark.card,
  nativeColors.light.secondaryHover,
] as const;
const LOGO = "/brand/zyx-logo-symbol-white@2x.png";
export type CourseShortcutStatus = "requested" | "created" | "unsupported";
export type CourseShortcutPlatform = "android" | "windows";

type ShortcutPayload = { courseId: string; label: string; iconPng: string };
type ShortcutPlugin = {
  isSupported: () => Promise<{ supported: boolean }>;
  create: (payload: ShortcutPayload) => Promise<{ status: CourseShortcutStatus }>;
};

function capacitorPlugin(): ShortcutPlugin | undefined {
  const cap = getCapacitor();
  if (cap?.getPlatform?.() !== "android") return undefined;
  return (cap.Plugins as (typeof cap.Plugins & { CourseShortcuts?: ShortcutPlugin }) | undefined)?.CourseShortcuts;
}

export function isCourseShortcutId(id: string): boolean {
  return COURSE_ID.test(id);
}

export async function getCourseShortcutPlatform(): Promise<CourseShortcutPlatform | null> {
  try {
    const android = capacitorPlugin();
    if (android) return (await android.isSupported()).supported ? "android" : null;
    const tauri = getTauri();
    return (await tauri?.core?.invoke?.<boolean>("course_shortcut_supported")) === true ? "windows" : null;
  } catch {
    // Existing native builds may not yet have the shortcut bridge.
    return null;
  }
}

export async function createCourseShortcut(platform: CourseShortcutPlatform, payload: ShortcutPayload): Promise<CourseShortcutStatus> {
  if (!isCourseShortcutId(payload.courseId)) throw new Error("INVALID_COURSE_SHORTCUT_ID");
  const label = Array.from(payload.label.replace(/[\p{Cc}\p{Cf}]/gu, " ").trim()).slice(0, LABEL_LIMIT).join("");
  if (!label || !payload.iconPng) throw new Error("INVALID_COURSE_SHORTCUT");
  const request = { ...payload, label };
  const response = platform === "android"
    ? await capacitorPlugin()?.create(request)
    : await getTauri()?.core?.invoke?.<{ status: CourseShortcutStatus }>("create_course_shortcut", request);
  return response?.status ?? "unsupported";
}

const LEVELS: Readonly<Record<string, string>> = { I: "1", II: "2", III: "3", IV: "4", V: "5", "1": "1", "2": "2", "3": "3", "4": "4", "5": "5" };

export function courseShortcutDesign(title: string, id: string): { monogram: string; background: string } {
  const words = title.normalize("NFKD").replace(/\p{Mark}/gu, "").toUpperCase().match(/[A-Z0-9]+/g) ?? [];
  const level = words.length > 1 ? LEVELS[words.at(-1) ?? ""] : undefined;
  const name = level ? words.slice(0, -1) : words;
  const isMath = name[0] === "MATEMATIKA" || name[0] === "MATHEMATICS";
  const monogram = isMath ? `MAT${level ?? ""}` : name.length <= 1
    ? `${(name[0] ?? "ZYX").slice(0, 3)}${level ?? ""}`
    : `${(name.length === 2 ? `${name[0].slice(0, 2)}${name[1][0]}` : name.map(word => word[0]).join("").slice(0, level ? 3 : 4))}${level ?? ""}`;
  let hash = 0;
  for (const char of id) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0;
  return { monogram, background: isMath ? CHIP_COLORS[0] : CHIP_COLORS[hash % CHIP_COLORS.length] };
}

/** Base64 PNG for the native bridge, with both text and watermark inside the adaptive icon safe area. */
export async function renderCourseShortcutIcon(canvas: HTMLCanvasElement, title: string, id: string): Promise<string> {
  const { monogram, background } = courseShortcutDesign(title, id);
  const size = COURSE_SHORTCUT_SIZE;
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("COURSE_SHORTCUT_CANVAS_UNAVAILABLE");
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, size, size);
  const logo = new Image();
  const loaded = new Promise<void>((resolve, reject) => {
    logo.onload = () => resolve();
    logo.onerror = () => reject(new Error("COURSE_SHORTCUT_LOGO_UNAVAILABLE"));
  });
  logo.src = LOGO;
  await loaded;
  const logoWidth = size * 0.62;
  const logoHeight = logoWidth * logo.naturalHeight / logo.naturalWidth;
  ctx.globalAlpha = 0.15;
  ctx.drawImage(logo, (size - logoWidth) / 2, (size - logoHeight) / 2, logoWidth, logoHeight);
  ctx.globalAlpha = 1;
  ctx.fillStyle = nativeColors.light.primaryForeground;
  ctx.font = "800 42px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(monogram, size / 2, size / 2, size * 0.58);
  ctx.fillStyle = nativeLinkInks["brand-secondary"];
  ctx.beginPath();
  ctx.roundRect(size / 2 - 15, size / 2 + 35, 30, 6, 3);
  ctx.fill();
  return canvas.toDataURL("image/png").split(",")[1] ?? "";
}
