"use client";

import { useTranslations } from "@/lib/i18n/client";
import { Button as SdkButton } from "@ui-sdk/react/button";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui-sdk/button";
import type {
  OpsAiActionProposalV2,
  OpsAiProposalStatus,
} from "@/lib/admin-ops-ai/contracts";
import type { OpsAiActionProposal } from "@/lib/admin-ops-ai/types";
import {
  Loader2,
  CheckCircle2,
  AlertCircle,
  Clock,
  XCircle,
  Copy,
  Check,
  ChevronRight,
} from "lucide-react";
import { Collapsible, CollapsibleContent } from "@/components/ui/collapsible";
import { toast } from "@/components/ui/toast";
import { hapticError, hapticMedium, hapticSuccess } from "@/lib/native/haptics";
import { cn } from "@/lib/utils";

type SupportedProposal = OpsAiActionProposalV2 | OpsAiActionProposal;

interface ActionProposalCardProps {
  proposal: SupportedProposal;
  chatId?: string;
  disabled?: boolean;
  onExecutionChange?: (pending: boolean) => boolean;
  onExecuted?: (proposalId: string, result: unknown, grantUntil?: number) => void;
}

export interface ProposalSummaryItem {
  label: string;
  value: string;
}

export interface ProposalRawJsonBlock {
  label: string;
  json: string;
}

export interface ParsedProposalPreview {
  summaryItems: ProposalSummaryItem[];
  rawJsonBlocks: ProposalRawJsonBlock[];
}

const FIELD_MESSAGE_KEYS: Readonly<Record<string, string>> = {
  title: "title",
  judul: "title",
  name: "name",
  nama: "name",
  slug: "slug",
  category: "category",
  kategori: "category",
  status: "status",
  mode: "mode",
  description: "description",
  deskripsi: "description",
  excerpt: "excerpt",
  summary: "excerpt",
  questions: "questions",
  fields: "fields",
  items: "items",
  chapters: "chapters",
  materials: "materials",
  courseIds: "courseIds",
  courseId: "courseIds",
  courseSlug: "courseIds",
  chapterId: "chapters",
  chapterSlug: "chapters",
  tags: "tags",
  acceptingResponses: "acceptingResponses",
  collectEmail: "collectEmail",
  showProgressBar: "showProgressBar",
  customSuccessMessage: "customSuccessMessage",
  requireLogin: "requireLogin",
  isPublished: "isPublished",
  published: "isPublished",
  isActive: "isActive",
  active: "isActive",
  capacity: "capacity",
  maxResponses: "maxResponses",
  target: "target",
  resolvedTarget: "target",
  operation: "operation",
  type: "type",
  id: "id",
  formId: "formId",
  postId: "postId",
  Environment: "Environment",
  environment: "Environment",
};

const VALUE_MESSAGE_KEYS = new Set([
  "none",
  "required",
  "optional",
  "verified",
  "feedback",
  "registration",
  "survey",
  "quiz",
  "draft",
  "published",
  "archived",
  "active",
  "inactive",
  "open",
  "closed",
  "public",
  "private",
  "student",
  "tutor",
  "admin",
  "staging",
  "production",
]);

const COUNT_MESSAGE_KEYS: Readonly<Record<string, string>> = {
  questions: "questions",
  chapters: "chapters",
  materials: "materials",
  courseIds: "courses",
  courses: "courses",
  fields: "fields",
};

type ProposalTranslator = ReturnType<typeof useTranslations<"adminOps.opsAi.proposal">>;

const PRIORITY_KEYS = [
  "title",
  "judul",
  "name",
  "nama",
  "category",
  "kategori",
  "questions",
  "fields",
  "slug",
  "status",
  "mode",
  "acceptingResponses",
  "collectEmail",
  "showProgressBar",
  "published",
  "isPublished",
  "active",
  "isActive",
  "capacity",
  "description",
  "deskripsi",
  "excerpt",
  "customSuccessMessage",
];

const UNWRAP_OBJECT_KEYS = new Set([
  "settings",
  "data",
  "patch",
  "input",
  "payload",
  "resolvedTarget",
]);

function humanizeKey(key: string, t: ProposalTranslator): string {
  if (Object.hasOwn(FIELD_MESSAGE_KEYS, key)) return t(`fields.${FIELD_MESSAGE_KEYS[key]}`);
  const trimmed = key.trim();
  if (trimmed.includes(" ")) return trimmed;
  const spaced = trimmed
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim();
  if (!spaced) return key;
  return spaced.charAt(0).toUpperCase() + spaced.slice(1).toLowerCase();
}

function formatReadableValue(value: unknown, key: string, t: ProposalTranslator): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "boolean") return t(value ? "yes" : "no");
  if (typeof value === "number") return t("number", { value });
  if (typeof value === "string") {
    const compact = value.replace(/\s+/g, " ").trim();
    if (!compact) return null;
    const lowered = compact.toLowerCase();
    if (
      ["category", "kategori", "status", "mode", "type", "environment", "Environment"].includes(key) &&
      VALUE_MESSAGE_KEYS.has(lowered)
    ) return t(`values.${lowered}`);
    if (key === "Environment" || key === "environment") {
      if (lowered.startsWith("staging")) return t("values.staging");
      if (lowered.startsWith("production")) return t("values.production");
    }
    return compact.length > 140 ? `${compact.slice(0, 137)}...` : compact;
  }
  if (Array.isArray(value)) {
    if (key === "tags" && value.every((item) => typeof item === "string")) {
      const joined = (value as string[]).map((s) => s.trim()).filter(Boolean).join(", ");
      if (joined) return joined.length > 80 ? `${joined.slice(0, 77)}...` : joined;
    }
    const unit = Object.hasOwn(COUNT_MESSAGE_KEYS, key) ? COUNT_MESSAGE_KEYS[key] : "items";
    return t(`counts.${unit}`, { count: value.length });
  }
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).filter(
      ([, v]) => v !== null && v !== undefined && v !== ""
    );
    if (entries.length === 0) return null;
    return t("counts.fields", { count: entries.length });
  }
  return String(value);
}

function tryParseJsonValue(raw: string): unknown | undefined {
  const trimmed = raw.trim();
  if (
    (!trimmed.startsWith("{") || !trimmed.endsWith("}")) &&
    (!trimmed.startsWith("[") || !trimmed.endsWith("]"))
  ) {
    return undefined;
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    return undefined;
  }
}

function extractEntriesFromJsonObject(
  obj: Record<string, unknown>,
  t: ProposalTranslator,
  maxItems = 8,
): ProposalSummaryItem[] {
  const flatEntries: Array<{ key: string; value: unknown }> = [];

  for (const [key, value] of Object.entries(obj)) {
    if (value === null || value === undefined) continue;
    if (
      UNWRAP_OBJECT_KEYS.has(key) &&
      typeof value === "object" &&
      !Array.isArray(value)
    ) {
      for (const [nestedKey, nestedValue] of Object.entries(value as Record<string, unknown>)) {
        if (nestedValue === null || nestedValue === undefined) continue;
        flatEntries.push({ key: nestedKey, value: nestedValue });
      }
    } else {
      flatEntries.push({ key, value });
    }
  }

  flatEntries.sort((a, b) => {
    const idxA = PRIORITY_KEYS.indexOf(a.key);
    const idxB = PRIORITY_KEYS.indexOf(b.key);
    if (idxA >= 0 && idxB >= 0) return idxA - idxB;
    if (idxA >= 0) return -1;
    if (idxB >= 0) return 1;
    return 0;
  });

  const seenLabels = new Set<string>();
  const items: ProposalSummaryItem[] = [];
  for (const entry of flatEntries) {
    if (items.length >= maxItems) break;
    const formatted = formatReadableValue(entry.value, entry.key, t);
    if (!formatted) continue;
    const label = humanizeKey(entry.key, t);
    if (seenLabels.has(label)) continue;
    seenLabels.add(label);
    items.push({ label, value: formatted });
  }
  return items;
}

export function extractReadableProposalSummary(
  fields: Array<{ label: string; value: string }>,
  t: ProposalTranslator,
): ParsedProposalPreview {
  const summaryItems: ProposalSummaryItem[] = [];
  const rawJsonBlocks: ProposalRawJsonBlock[] = [];

  for (const field of fields) {
    const parsed = tryParseJsonValue(field.value);
    if (parsed !== undefined && typeof parsed === "object" && parsed !== null) {
      const prettyJson = JSON.stringify(parsed, null, 2);
      rawJsonBlocks.push({ label: field.label, json: prettyJson });

      if (Array.isArray(parsed)) {
        summaryItems.push({ label: humanizeKey(field.label, t), value: t("counts.items", { count: parsed.length }) });
      } else {
        const extracted = extractEntriesFromJsonObject(parsed as Record<string, unknown>, t);
        if (extracted.length > 0) {
          summaryItems.push(...extracted);
        }
      }
    } else {
      const formatted = formatReadableValue(field.value, field.label, t);
      if (formatted) {
        summaryItems.push({ label: humanizeKey(field.label, t), value: formatted });
      }
    }
  }

  return { summaryItems, rawJsonBlocks };
}

function getProposalStatusBadge(status: OpsAiProposalStatus | string, t: ProposalTranslator) {
  switch (status) {
    case "pending":
      return {
        label: t("pending"),
        badgeClass: "bg-status-warning/15 text-status-warning border-status-warning/30",
        icon: <Clock className="size-3.5" />,
      };
    case "executing":
      return {
        label: t("executing"),
        badgeClass: "bg-primary/10 text-primary border-primary/30",
        icon: <Loader2 className="size-3.5 animate-spin" />,
      };
    case "job-pending":
      return {
        label: t("jobPending"),
        badgeClass: "bg-muted text-muted-foreground border-border/60",
        icon: <Clock className="size-3.5" />,
      };
    case "job-attention":
      return {
        label: t("jobAttention"),
        badgeClass: "bg-status-warning/15 text-status-warning border-status-warning/30",
        icon: <AlertCircle className="size-3.5" />,
      };
    case "executed":
      return {
        label: t("executed"),
        badgeClass: "bg-status-success/15 text-status-success border-status-success/30",
        icon: <CheckCircle2 className="size-3.5" />,
      };
    case "failed":
      return {
        label: t("failed"),
        badgeClass: "bg-destructive/15 text-destructive border-destructive/30",
        icon: <AlertCircle className="size-3.5" />,
      };
    case "cancelled":
      return {
        label: t("cancelled"),
        badgeClass: "bg-muted text-muted-foreground border-border/60",
        icon: <XCircle className="size-3.5" />,
      };
    case "expired":
      return {
        label: t("expired"),
        badgeClass: "bg-muted text-muted-foreground border-border/60",
        icon: <Clock className="size-3.5" />,
      };
    default:
      return {
        label: t("unknownStatus"),
        badgeClass: "bg-muted text-muted-foreground border-border/60",
        icon: <Clock className="size-3.5" />,
      };
  }
}

export function ActionProposalCard({
  proposal: initialProposal,
  chatId,
  disabled,
  onExecuted,
  onExecutionChange,
}: ActionProposalCardProps) {
  const errorText = useTranslations("adminOps.opsAi.errors");
  const t = useTranslations("adminOps.opsAi.proposal");
  const [status, setStatus] = useState<string>(initialProposal.status);
  const [loading, setLoading] = useState(false);
  const inFlight = useRef(false);
  const [submittedChoice, setSubmittedChoice] = useState<"once" | "chat" | null>(null);
  const approval = "approval" in initialProposal ? initialProposal.approval : undefined;
  const expiresAt = "expiresAt" in initialProposal ? initialProposal.expiresAt : undefined;
  const [expired, setExpired] = useState(() => Boolean(expiresAt && expiresAt <= Date.now()));
  const [canCheckResult, setCanCheckResult] = useState(false);
  const [showRawJson, setShowRawJson] = useState(false);
  const [jsonCopied, setJsonCopied] = useState(false);
  useEffect(() => {
    if (!expiresAt || expired) return;
    const timer = window.setTimeout(() => setExpired(true), Math.max(0, expiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [expiresAt, expired]);
  const [executionResult, setExecutionResult] = useState<Record<string, unknown> | null>(() => {
    if ("result" in initialProposal && initialProposal.result) {
      return initialProposal.result as Record<string, unknown>;
    }
    return null;
  });
  const [errorCode, setErrorCode] = useState<string | null>(() =>
    "error" in initialProposal && initialProposal.error ? "EXECUTION_FAILED" : null
  );
  const [tokenCopied, setTokenCopied] = useState(false);

  // Extract preview fields from either v2 preview or v1 params
  const previewFields: Array<{ label: string; value: string }> = [];
  if ("preview" in initialProposal && initialProposal.preview?.fields) {
    previewFields.push(...initialProposal.preview.fields);
  } else if ("params" in initialProposal && initialProposal.params) {
    for (const [key, val] of Object.entries(initialProposal.params)) {
      previewFields.push({
        label: key,
        value: Array.isArray(val) ? val.join(", ") : String(val),
      });
    }
  }

  const { summaryItems, rawJsonBlocks } = extractReadableProposalSummary(previewFields, t);

  const handleCopyJson = () => {
    if (typeof navigator === "undefined" || !navigator.clipboard || rawJsonBlocks.length === 0) return;
    const combined = rawJsonBlocks
      .map((block) => (rawJsonBlocks.length > 1 ? `// ${block.label}\n${block.json}` : block.json))
      .join("\n\n");
    navigator.clipboard.writeText(combined);
    setJsonCopied(true);
    setTimeout(() => setJsonCopied(false), 2000);
    toast.success(t("jsonCopied"));
  };

  const handleExecute = async (choice: "once" | "chat") => {
    if (inFlight.current || disabled || (approval && !chatId)) return;
    if (onExecutionChange?.(true) === false) return;
    void hapticMedium();
    inFlight.current = true;
    setSubmittedChoice(choice);
    setCanCheckResult(false);
    setLoading(true);
    setStatus("executing");
    setErrorCode(null);

    try {
      // Strictly call execute with only { proposalId } to prevent parameter tampering
      const res = await fetch("/api/admin/ops-ai/execute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ proposalId: initialProposal.id, ...(approval ? { choice, chatId } : {}) }),
      });

      const data = await res.json();
      if (!res.ok) {
        void hapticError();
        setCanCheckResult(data.retryable === true);
        setStatus("failed");
        setErrorCode(
          data.retryable === true
            ? "unverified"
            : typeof data.code === "string" && errorText.has(data.code)
              ? data.code
              : res.status === 403 ? "FORBIDDEN" : "EXECUTION_FAILED"
        );
        return;
      }

      setStatus("executed");
      const resObj = (data.result && typeof data.result === "object") ? data.result : {};
      setExecutionResult(resObj);
      void hapticSuccess();
      if (!resObj.jobId) toast.success(t("actionSuccess"));
      onExecuted?.(initialProposal.id, resObj, typeof data.grantUntil === "number" ? data.grantUntil : undefined);
    } catch {
      void hapticError();
      setStatus("failed");
      setCanCheckResult(true);
      setErrorCode("unverified");
    } finally {
      inFlight.current = false;
      onExecutionChange?.(false);
      setLoading(false);
    }
  };

  const handleCopyToken = (token: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(token);
      setTokenCopied(true);
      setTimeout(() => setTokenCopied(false), 2000);
      toast.success(t("tokenCopied"));
    }
  };

  const jobState = executionResult?.jobState;
  const jobBadge = jobState === "pending" ? "job-pending" : jobState === "attention" ? "job-attention" : undefined;
  const badge = getProposalStatusBadge(status === "executed" && jobBadge ? jobBadge : status === "pending" && expired ? "expired" : status, t);
  const isPending = status === "pending";
  const isExecuted = status === "executed";
  const isFailed = status === "failed";


  const tokenString = executionResult?.token ? String(executionResult.token) : null;
  const messageString = executionResult?.message
    ? String(executionResult.message)
    : t("proposalSuccess");

  const showActionButtons =
    (isPending && !expired) || loading || (isFailed && canCheckResult && submittedChoice);

  return (
    <div className="rounded-xl border border-border/80 bg-card/50 px-3 py-2.5 space-y-2">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-1.5 sm:gap-2">
        <div className="min-w-0 flex-1">
          <h4 className="font-heading text-body-sm font-bold text-foreground leading-snug break-words">
            {initialProposal.title}
          </h4>
          {initialProposal.description && (
            <p className="mt-0.5 text-body-xs text-muted-foreground leading-relaxed">
              {initialProposal.description}
            </p>
          )}
        </div>

        <span
          className={cn(
            "self-start inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-body-xs font-medium shrink-0",
            badge.badgeClass
          )}
        >
          {badge.icon}
          <span>{badge.label}</span>
        </span>
      </div>

      {/* Flat Human-Readable Summary Rows (no nested card wrapper) */}
      {summaryItems.length > 0 && (
        <dl className="divide-y divide-border/50 border-t border-border/50 pt-0.5">
          {summaryItems.map((field, idx) => (
            <div
              key={`${field.label}-${idx}`}
              className="flex items-baseline justify-between gap-3 py-1.5 min-w-0"
            >
              <dt className="text-body-xs text-muted-foreground shrink-0">
                {field.label}
              </dt>
              <dd className="text-body-xs font-medium text-foreground text-right wrap-anywhere min-w-0">
                {field.value}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {/* Execution Result Row */}
      {isExecuted && (
        <div className={cn("border-t border-border/50 pt-2 text-body-xs space-y-1.5", jobBadge ? "text-foreground" : "text-status-success")}>
          <div className="flex items-center gap-1.5 font-medium">
            {jobBadge ? badge.icon : <CheckCircle2 className="size-3.5 shrink-0" />}
            <span>{messageString}</span>
          </div>

          {tokenString && (
            <div className="flex items-center justify-between gap-2 rounded-md border border-border/60 bg-background/80 px-2.5 py-1.5">
              <div className="min-w-0">
                <span className="text-body-2xs uppercase font-semibold text-muted-foreground block">
                  {t("tokenCreated")}
                </span>
                <span className="font-mono text-body-xs font-bold text-foreground select-all break-all block">
                  {tokenString}
                </span>
              </div>
              <SdkButton
                type="button"
                onClick={() => handleCopyToken(tokenString)}
                aria-label={t("copyToken")}
                className="inline-flex size-7 items-center justify-center rounded-md border border-border/60 bg-muted hover:bg-muted/80 text-foreground transition-colors shrink-0 cursor-pointer"
              >
                {tokenCopied ? (
                  <Check className="size-3.5 text-status-success" />
                ) : (
                  <Copy className="size-3.5" />
                )}
              </SdkButton>
            </div>
          )}
        </div>
      )}

      {/* Error Row */}
      {isFailed && errorCode && (
        <div className="flex items-start gap-1.5 border-t border-border/50 pt-2 text-body-xs text-destructive">
          <AlertCircle className="size-3.5 shrink-0 mt-0.5" />
          <span>{errorCode === "unverified" ? t("unverified") : errorText(errorCode)}</span>
        </div>
      )}

      {/* Contextual guidance */}
      {isPending && !expired && !approval && (
        <p className="text-body-xs text-muted-foreground">{t("allowOnce")}</p>
      )}
      {isPending && expired && (
        <p className="text-body-xs text-muted-foreground">{t("requestAgain")}</p>
      )}
      {approval === "chat" && isPending && !expired && (
        <p className="text-body-xs text-muted-foreground">{t("permissionDuration")}</p>
      )}

      {/* Compact Footer Row: Technical Details Toggle + Approval Controls */}
      {(rawJsonBlocks.length > 0 || showActionButtons) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-2">
          {rawJsonBlocks.length > 0 ? (
            <div className="flex items-center gap-1.5">
              <SdkButton
                type="button"
                onClick={() => setShowRawJson((prev) => !prev)}
                aria-expanded={showRawJson}
                className="inline-flex items-center gap-1 rounded-md px-1 py-0.5 text-body-xs text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
              >
                <ChevronRight
                  className={cn(
                    "size-3.5 transition-transform duration-200 ease-[var(--ease-out)] motion-reduce:transition-none",
                    showRawJson && "rotate-90"
                  )}
                  aria-hidden="true"
                />
                <span>{t("details")}</span>
              </SdkButton>

              {showRawJson && (
                <SdkButton
                  type="button"
                  onClick={handleCopyJson}
                  aria-label={t("copyJson")}
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-body-xs text-muted-foreground hover:bg-muted/60 hover:text-foreground transition-colors cursor-pointer"
                >
                  {jsonCopied ? (
                    <>
                      <Check className="size-3 text-status-success" aria-hidden="true" />
                      <span>{t("copied")}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="size-3" aria-hidden="true" />
                      <span>{t("copy")}</span>
                    </>
                  )}
                </SdkButton>
              )}
            </div>
          ) : (
            <span />
          )}

          {showActionButtons && (
            <div className="flex flex-wrap items-center gap-1.5 ml-auto">
              {approval === "chat" && isPending && (
                <Button type="button" variant="outline" size="sm" disabled={disabled || !chatId} onClick={() => void handleExecute("chat")}>
                  {t("allowChat")}
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                disabled={disabled || loading || Boolean(approval && !chatId)}
                onClick={() => void handleExecute(submittedChoice ?? "once")}
                aria-label={approval || isFailed ? undefined : t("confirm")}
              >
                {loading ? <><Loader2 className="animate-spin" aria-hidden="true" />{t("processing")}</> : isFailed ? t("retry") : t("allow")}
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Collapsible Raw JSON Payload */}
      {rawJsonBlocks.length > 0 && (
        <Collapsible open={showRawJson}>
          <CollapsibleContent>
            <div className="space-y-1.5 pt-0.5">
          {rawJsonBlocks.map((block, idx) => (
            <div key={`${block.label}-${idx}`} className="space-y-1">
              {rawJsonBlocks.length > 1 && (
                <span className="block text-body-2xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {block.label}
                </span>
              )}
              <pre
                tabIndex={0}
                className="max-h-48 overflow-auto rounded-md border border-border/60 bg-background p-2 font-mono text-body-xs text-foreground whitespace-pre-wrap wrap-anywhere"
              >
                {block.json}
              </pre>
            </div>
          ))}
            </div>
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );
}
