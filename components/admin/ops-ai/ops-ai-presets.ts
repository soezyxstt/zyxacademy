import { createTranslator } from "next-intl";
import adminOpsId from "@/messages/id/adminOps.json";

type PresetCatalog = typeof adminOpsId.opsAi.presets;
type PresetKey = keyof PresetCatalog["items"];
type PresetMessageKey = `items.${PresetKey}.${"label" | "prompt"}` | `pages.${keyof PresetCatalog["pages"]}`;
type PresetTranslator = (key: PresetMessageKey, values?: { slug?: string; slugLabel?: string }) => string;
const defaultPresetText = createTranslator({
  locale: "id",
  messages: { adminOps: adminOpsId },
  namespace: "adminOps.opsAi.presets",
});

export type OpsAiPresetCategory = "ask" | "action";

export type OpsAiPresetIcon =
  | "compass"
  | "layout"
  | "analytics"
  | "user-check"
  | "book-check"
  | "key"
  | "layers"
  | "form"
  | "article"
  | "calendar";

export interface OpsAiPreset {
  id: string;
  label: string;
  prompt: string;
  category: OpsAiPresetCategory;
  icon: OpsAiPresetIcon;
  /** Prefer read-only "ask" mode or action-ready "edit" mode when clicked. */
  recommendedMode?: "ask" | "edit";
}

export interface DynamicOpsPresetsInput {
  pathname?: string | null;
  mode: "ask" | "edit";
  hasMessages?: boolean;
}

export interface DynamicOpsPresetsResult {
  pageLabel: string;
  routeKey: string;
  entitySlug?: string;
  presets: OpsAiPreset[];
}

export function getCapabilityOverviewPreset(t: PresetTranslator): OpsAiPreset {
  return {
    id: "capabilities",
    label: t("items.capabilities.label"),
    prompt: t("items.capabilities.prompt"),
    category: "ask",
    icon: "compass",
    recommendedMode: "ask",
  };
}

export const CAPABILITY_OVERVIEW_PRESET: OpsAiPreset = getCapabilityOverviewPreset(defaultPresetText);

interface ParsedAdminRoute {
  routeKey: string;
  pageLabel: string;
  entitySlug?: string;
}

function normalizePathname(pathname?: string | null): string {
  if (!pathname) return "/admin";
  const withoutQuery = pathname.split(/[?#]/)[0] || "/admin";
  const trimmed = withoutQuery.replace(/\/+$/, "");
  return trimmed || "/admin";
}

function formatSlugLabel(slug: string): string {
  return decodeURIComponent(slug)
    .replace(/[-_]+/g, " ")
    .trim();
}

export function parseAdminRoute(pathname?: string | null, t: PresetTranslator = defaultPresetText): ParsedAdminRoute {
  const path = normalizePathname(pathname);

  const courseMaterialsMatch = path.match(/^\/admin\/courses\/([^/]+)\/materials(?:\/|$)/);
  if (courseMaterialsMatch) {
    const slug = decodeURIComponent(courseMaterialsMatch[1]);
    return {
      routeKey: "course-materials",
      pageLabel: t("pages.course-materials", { slugLabel: formatSlugLabel(slug) }),
      entitySlug: slug,
    };
  }

  const courseQuizzesMatch = path.match(/^\/admin\/courses\/([^/]+)\/quizzes(?:\/|$)/);
  if (courseQuizzesMatch) {
    const slug = decodeURIComponent(courseQuizzesMatch[1]);
    return {
      routeKey: "course-quizzes",
      pageLabel: t("pages.course-quizzes", { slugLabel: formatSlugLabel(slug) }),
      entitySlug: slug,
    };
  }

  const courseDetailMatch = path.match(/^\/admin\/courses\/([^/]+)(?:\/|$)/);
  if (courseDetailMatch && courseDetailMatch[1] !== "new") {
    const slug = decodeURIComponent(courseDetailMatch[1]);
    return {
      routeKey: "course-detail",
      pageLabel: t("pages.course-detail", { slugLabel: formatSlugLabel(slug) }),
      entitySlug: slug,
    };
  }

  if (path === "/admin/courses" || path.startsWith("/admin/courses/")) {
    return { routeKey: "courses", pageLabel: t("pages.courses") };
  }

  if (path === "/admin/forms" || path.startsWith("/admin/forms/")) {
    return { routeKey: "forms", pageLabel: t("pages.forms") };
  }

  if (path === "/admin/users" || path.startsWith("/admin/users/")) {
    return { routeKey: "users", pageLabel: t("pages.users") };
  }

  if (path === "/admin/tokens" || path.startsWith("/admin/tokens/")) {
    return { routeKey: "tokens", pageLabel: t("pages.tokens") };
  }

  if (path === "/admin/groups" || path.startsWith("/admin/groups/")) {
    return { routeKey: "groups", pageLabel: t("pages.groups") };
  }

  if (path === "/admin/schedules" || path.startsWith("/admin/schedules/")) {
    return { routeKey: "schedules", pageLabel: t("pages.schedules") };
  }

  if (path === "/admin/blog" || path.startsWith("/admin/blog/")) {
    return { routeKey: "blog", pageLabel: t("pages.blog") };
  }

  if (path === "/admin/analytics" || path.startsWith("/admin/analytics/")) {
    return { routeKey: "analytics", pageLabel: t("pages.analytics") };
  }

  if (path === "/admin/ops/tutor-activity" || path.startsWith("/admin/ops/tutor-activity/")) {
    return { routeKey: "ops-tutor-activity", pageLabel: t("pages.ops-tutor-activity") };
  }

  if (path === "/admin/ops/ai-analytics" || path.startsWith("/admin/ops/ai-analytics/")) {
    return { routeKey: "ops-ai-analytics", pageLabel: t("pages.ops-ai-analytics") };
  }

  if (path === "/admin/ops" || path.startsWith("/admin/ops/")) {
    return { routeKey: "ops", pageLabel: t("pages.ops") };
  }

  return { routeKey: "dashboard", pageLabel: t("pages.dashboard") };
}

function buildRoutePresets(
  parsed: ParsedAdminRoute,
  mode: "ask" | "edit",
  t: PresetTranslator,
): OpsAiPreset[] {
  const slug = parsed.entitySlug;
  const values = { slug: slug ?? "", slugLabel: slug ? formatSlugLabel(slug) : "" };
  const preset = (
    key: PresetKey,
    category: OpsAiPresetCategory,
    icon: OpsAiPresetIcon,
    forCourse = false,
    recommendedMode = category === "ask" ? "ask" as const : "edit" as const,
  ): OpsAiPreset => ({
    id: forCourse ? `${key}-${slug}` : key,
    label: t(`items.${key}.label`, values),
    prompt: t(`items.${key}.prompt`, values),
    category,
    icon,
    recommendedMode,
  });

  switch (parsed.routeKey) {
    case "course-materials":
      if (mode === "ask") {
        return [
          preset("cm-ask-audit", "ask", "book-check", true),
          preset("cm-ask-unassigned", "ask", "layers", true),
          preset("cm-ask-rag", "ask", "analytics", true),
          preset("cm-ask-page", "ask", "layout", true),
        ];
      }
      return [
        preset("cm-edit-metadata", "action", "layers", true),
        preset("cm-edit-chapters", "action", "book-check", true),
        preset("cm-edit-audit", "ask", "analytics", true),
        preset("cm-edit-authoring", "action", "article", true),
      ];

    case "course-quizzes":
      if (mode === "ask") {
        return [
          preset("cq-ask-list", "ask", "book-check", true),
          preset("cq-ask-audit", "ask", "analytics", true),
          preset("cq-ask-jobs", "ask", "layers", true),
          preset("cq-ask-sop", "ask", "layout", true),
        ];
      }
      return [
        preset("cq-edit-review", "action", "book-check", true),
        preset("cq-edit-chapters", "action", "layers", true),
        preset("cq-edit-audit", "ask", "analytics", true),
      ];

    case "course-detail":
      if (mode === "ask") {
        return [
          preset("cd-ask-audit", "ask", "book-check", true),
          preset("cd-ask-quizzes", "ask", "layers", true),
          preset("cd-ask-jobs", "ask", "analytics", true),
          preset("cd-ask-page", "ask", "layout", true),
        ];
      }
      return [
        preset("cd-edit-chapters", "action", "layers", true),
        preset("cd-edit-materials", "action", "book-check", true),
        preset("cd-edit-token", "action", "key", true),
        preset("cd-edit-audit", "ask", "analytics", true),
      ];

    case "courses":
      if (mode === "ask") {
        return [
          preset("courses-ask-summary", "ask", "book-check"),
          preset("courses-ask-gaps", "ask", "analytics"),
          preset("courses-ask-jobs", "ask", "layers"),
          preset("courses-ask-page", "ask", "layout"),
        ];
      }
      return [
        preset("courses-edit-create", "action", "book-check"),
        preset("courses-edit-chapters", "action", "layers"),
        preset("courses-edit-token", "action", "key"),
        preset("courses-edit-audit", "ask", "analytics"),
      ];

    case "forms":
      if (mode === "ask") {
        return [
          preset("forms-ask-list", "ask", "form"),
          preset("forms-ask-presets", "ask", "layers"),
          preset("forms-ask-recent", "ask", "analytics"),
          preset("forms-ask-sop", "ask", "layout"),
        ];
      }
      return [
        preset("forms-edit-create", "action", "form"),
        preset("forms-edit-preset", "action", "layers"),
        preset("forms-edit-publish", "action", "article"),
        preset("forms-edit-summary", "ask", "analytics"),
      ];

    case "users":
      if (mode === "ask") {
        return [
          preset("users-ask-pending", "ask", "user-check"),
          preset("users-ask-summary", "ask", "analytics"),
          preset("users-ask-recent", "ask", "layers"),
          preset("users-ask-sop", "ask", "layout"),
        ];
      }
      return [
        preset("users-edit-pending", "action", "user-check"),
        preset("users-edit-token", "action", "key"),
        preset("users-edit-group", "action", "layers"),
        preset("users-edit-summary", "ask", "analytics"),
      ];

    case "tokens":
      if (mode === "ask") {
        return [
          preset("tokens-ask-quota", "ask", "key"),
          preset("tokens-ask-low", "ask", "analytics"),
          preset("tokens-ask-sop", "ask", "layout"),
        ];
      }
      return [
        preset("tokens-edit-create", "action", "key"),
        preset("tokens-edit-audit", "ask", "analytics"),
        preset("tokens-edit-groups", "action", "layers"),
      ];

    case "groups":
      if (mode === "ask") {
        return [
          preset("groups-ask-list", "ask", "layers"),
          preset("groups-ask-capacity", "ask", "analytics"),
          preset("groups-ask-sop", "ask", "layout"),
        ];
      }
      return [
        preset("groups-edit-create", "action", "layers"),
        preset("groups-edit-quota", "action", "user-check"),
        preset("groups-edit-schedule", "ask", "calendar"),
      ];

    case "schedules":
      if (mode === "ask") {
        return [
          preset("schedules-ask-upcoming", "ask", "calendar"),
          preset("schedules-ask-conflicts", "ask", "analytics"),
          preset("schedules-ask-sop", "ask", "layout"),
        ];
      }
      return [
        preset("schedules-edit-create", "action", "calendar"),
        preset("schedules-edit-shortlink", "action", "layers"),
        preset("schedules-edit-upcoming", "ask", "analytics"),
      ];

    case "blog":
      if (mode === "ask") {
        return [
          preset("blog-ask-list", "ask", "article"),
          preset("blog-ask-drafts", "ask", "layers"),
          preset("blog-ask-sop", "ask", "layout"),
        ];
      }
      return [
        preset("blog-edit-create", "action", "article"),
        preset("blog-edit-update", "action", "layers"),
        preset("blog-edit-shortlink", "action", "compass"),
      ];

    case "analytics":
      if (mode === "ask") {
        return [
          preset("analytics-ask-overview", "ask", "analytics"),
          preset("analytics-ask-jobs", "ask", "layers"),
          preset("analytics-ask-courses", "ask", "book-check"),
        ];
      }
      return [
        preset("analytics-edit-overview", "ask", "analytics"),
        preset("analytics-edit-token", "action", "key"),
        preset("analytics-edit-form", "action", "form"),
      ];

    case "ops-tutor-activity":
      if (mode === "ask") {
        return [
          preset("ota-ask-24h", "ask", "analytics"),
          preset("ota-ask-risky", "ask", "user-check"),
          preset("ota-ask-sop", "ask", "layout"),
        ];
      }
      return [
        preset("ota-edit-24h", "ask", "analytics"),
        preset("ota-edit-audit-course", "ask", "book-check"),
        preset("ota-edit-ops-status", "action", "layers"),
      ];

    case "ops-ai-analytics":
      if (mode === "ask") {
        return [
          preset("oaa-ask-summary", "ask", "analytics"),
          preset("oaa-ask-errors", "ask", "layers"),
          preset("oaa-ask-sop", "ask", "layout"),
        ];
      }
      return [
        preset("oaa-edit-jobs", "ask", "analytics"),
        preset("oaa-edit-flags", "ask", "layers"),
        preset("oaa-edit-audit", "ask", "compass"),
      ];

    case "ops":
      if (mode === "ask") {
        return [
          preset("ops-ask-status", "ask", "analytics"),
          preset("ops-ask-tutor", "ask", "user-check"),
          preset("ops-ask-system", "ask", "layers"),
          preset("ops-ask-runbook", "ask", "layout"),
        ];
      }
      return [
        preset("ops-edit-status", "ask", "analytics"),
        preset("ops-edit-token", "action", "key"),
        preset("ops-edit-form", "action", "form"),
        preset("ops-edit-schedule", "action", "calendar"),
      ];

    case "dashboard":
    default:
      if (mode === "ask") {
        return [
          preset("dash-ask-overview", "ask", "analytics"),
          preset("dash-ask-pending-users", "ask", "user-check"),
          preset("dash-ask-tutor-activity", "ask", "book-check"),
          preset("dash-ask-page", "ask", "layout"),
        ];
      }
      return [
        preset("dash-edit-token", "action", "key"),
        preset("dash-edit-form", "action", "form"),
        preset("dash-edit-chapters", "action", "layers"),
        preset("dash-edit-blog", "action", "article"),
        preset("dash-edit-overview", "ask", "analytics"),
      ];
  }
}

/**
 * Deterministically resolves 3 to 6 relevant presets tailored to the active
 * admin route/entity and chat mode (`ask` vs `edit`).
 */
export function resolveDynamicOpsPresets({
  pathname,
  mode,
  hasMessages = false,
}: DynamicOpsPresetsInput, t: PresetTranslator = defaultPresetText): DynamicOpsPresetsResult {
  const parsed = parseAdminRoute(pathname, t);
  const rawPresets = buildRoutePresets(parsed, mode, t);

  // When already mid-conversation, omit generic "Jelaskan fitur halaman ini"
  // if we still have at least 3 concrete route presets.
  const filtered =
    hasMessages && rawPresets.length > 3
      ? rawPresets.filter((item) => item.icon !== "layout")
      : rawPresets;

  return {
    pageLabel: parsed.pageLabel,
    routeKey: parsed.routeKey,
    ...(parsed.entitySlug ? { entitySlug: parsed.entitySlug } : {}),
    presets: filtered.slice(0, 6),
  };
}

/**
 * Default dashboard preset set combining ask and action entries.
 * Retained for compatibility with callers expecting a flat preset list.
 */
export const OPS_AI_PRESETS: OpsAiPreset[] = [
  ...resolveDynamicOpsPresets({ pathname: "/admin", mode: "ask" }).presets,
  ...resolveDynamicOpsPresets({ pathname: "/admin", mode: "edit" }).presets.filter(
    (p) => p.category === "action"
  ),
];

export function getAdminRouteContext(pathname?: string | null): {
  pageLabel: string;
  routePreset: OpsAiPreset | null;
} {
  const resolved = resolveDynamicOpsPresets({ pathname, mode: "edit" });
  return {
    pageLabel: resolved.pageLabel,
    routePreset: resolved.routeKey === "dashboard" ? null : (resolved.presets[0] ?? null),
  };
}
