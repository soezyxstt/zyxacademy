"use client";

import { useEffect, useRef, useState, type ChangeEvent, type ComponentType, type ReactNode } from "react";
import Image from "next/image";
import { useTranslations } from "@/lib/i18n/client";
import { AlertCircle, AtSign, Bold, Camera, Check, CircleHelp, Code2, ImageOff, ImagePlus, Italic, Link2, List, Loader2, MoreHorizontal, RotateCcw, Send, Sigma, X } from "lucide-react";
import { DesktopCameraDialog } from "@/components/native/desktop-camera-dialog";
import { canUseDesktopCamera, captureNativeQuestionPhoto, hasNativeCameraBridge, prepareQuestionImageFiles } from "@/lib/native/camera";
import { hapticError, hapticSuccess } from "@/lib/native/haptics";
import { usePullToRefreshLock } from "@/hooks/use-pull-to-refresh-lock";
import { consumeRestoredCameraPayload, ZYX_CAMERA_RESTORED_EVENT } from "@/lib/native/camera-recovery";
import { Button } from "@/components/ui/button";
import { ZyraCosmeticAvatar } from "@/components/gamification/zyra-cosmetic-avatar";
import { StudentAvatar } from "@/components/gamification/student-avatar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ZyraComposerInput, type ZyraComposerInputHandle } from "@/components/course/zyra-composer-input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { DiscussionReplayTarget, DiscussionSendError, DiscussionSendFailure } from "@/lib/discussions/contracts";
import { discussionMentionTokens, validDiscussionId } from "@/lib/discussions/policy";
import { discussionMessageHref } from "./discussion-adapter";
import { DiscussionMarkdown } from "./discussion-markdown";
import type { DiscussionAttachment, DiscussionMention, DiscussionPerson, DiscussionPrivateKind, DiscussionUploadError, DiscussionWorkspaceProps } from "./view-model";

const MAX_IMAGES = 4;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

export type ComposerImage = {
  id: string;
  file: File;
  previewUrl: string;
  status: "uploading" | "ready" | "error";
  attachment?: DiscussionAttachment;
  error?: DiscussionUploadError;
};

export type ComposerDraft = {
  body: string;
  images: ComposerImage[];
  mentionedPeople: Array<DiscussionMention & { channelId: string }>;
  replyTo?: { id: string; authorName: string; excerpt: string; imageOnly?: boolean };
  sending: boolean;
  error: DiscussionSendError | null;
  requestId?: string;
  requestFingerprint?: string;
  pendingSubmission?: ComposerSubmission;
  replayTarget?: DiscussionReplayTarget;
};

export type ComposerSubmission = {
  viewerId: string; channelId: string; questionId?: string;
  questionDetails?: { title?: string; helpKind?: DiscussionPrivateKind };
  body: string; attachments: DiscussionAttachment[]; mentionIds: string[]; mentionHandles?: string[]; askZyra: boolean;
  skinId?: string | null; requestId: string; replyToMessageId?: string;
};

export const emptyComposerDraft = (): ComposerDraft => ({ body: "", images: [], mentionedPeople: [], sending: false, error: null });

export function setComposerReplyTarget(draft: ComposerDraft, replyTo?: ComposerDraft["replyTo"]): ComposerDraft {
  return draft.sending || draft.error === "unknown" || draft.error === "replay_unverified" ? draft : { ...draft, replyTo, requestId: undefined };
}

type ComposerProps = {
  draft: ComposerDraft;
  update: (change: (draft: ComposerDraft) => ComposerDraft) => void;
  channelId: string;
  questionId?: string;
  zyraUnscoped?: boolean;
  audienceHelp?: string;
  viewer: DiscussionPerson;
  onSearchMentions: DiscussionWorkspaceProps["onSearchMentions"];
  canAskZyra?: boolean;
  onUpload: DiscussionWorkspaceProps["onUploadImage"];
  onSubmit: (input: ComposerSubmission) => Promise<DiscussionSendFailure | void>;
  questionDetails?: ComposerSubmission["questionDetails"];
  onSuccess?: () => void;
  disabled?: boolean;
  submitDisabled?: boolean;
  submitLabel: string;
  beforeContent?: ReactNode;
};

function ToolButton({ label, icon: Icon, onClick, disabled }: { label: string; icon: ComponentType<{ className?: string }>; onClick: () => void; disabled: boolean }) {
  return <Tooltip><TooltipTrigger asChild><Button type="button" variant="ghost" size="icon-sm" aria-label={label} onClick={onClick} disabled={disabled}><Icon className="size-4" /></Button></TooltipTrigger><TooltipContent>{label}</TooltipContent></Tooltip>;
}

function mentionHandle(person: DiscussionMention) {
  return person.mention.toLowerCase();
}

function sameMentionNameAndRole(a: DiscussionMention, b: DiscussionMention) {
  return a.id !== b.id && a.role === b.role && a.name.trim().toLowerCase() === b.name.trim().toLowerCase();
}

export function ambiguousDiscussionMention(person: DiscussionMention, people: DiscussionMention[]) {
  const context = (value?: string | null) => (value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
  return !!person.ambiguous || people.some(other => sameMentionNameAndRole(person, other) && context(person.context) === context(other.context));
}

export function discussionMentionAmbiguityKey(person: DiscussionMention, people: DiscussionMention[]) {
  if (!ambiguousDiscussionMention(person, people)) return null;
  const context = (value?: string | null) => (value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
  return person.hasNamesake && person.ambiguous || people.some(other => sameMentionNameAndRole(person, other) && context(person.context) === context(other.context))
    ? "mentionIdentityUnavailable" : "mentionAmbiguous";
}

export function selectDiscussionMention(person: DiscussionMention, people: DiscussionMention[]): DiscussionMention {
  const existing = people.find(item => item.id === person.id);
  if (existing) return { ...person, mention: existing.mention };
  const used = new Set(people.map(item => item.mention.toLowerCase()));
  let handle = person.mention;
  for (let suffix = 2; used.has(handle.toLowerCase()); suffix++) handle = `${person.mention}_${suffix}`;
  return { ...person, mention: handle };
}

export function discussionMentions(body: string, people: DiscussionMention[]) {
  const handles = discussionMentionTokens(body);
  const eligible = people.filter(person => people.every(other => other.id === person.id || mentionHandle(other) !== mentionHandle(person)));
  return { mentionIds: [...new Set(eligible.filter((person) => mentionHandle(person) !== "zyra" && handles.has(mentionHandle(person))).map((person) => person.id))], askZyra: handles.has("zyra") };
}

export function discussionSendErrorKey(reason: unknown) {
  return `sendError_${safeSendError(reason)}` as const;
}

export function discussionUploadErrorKey(reason: unknown) {
  switch (reason) {
    case "pixels": case "size": case "format": case "origin": case "rate_limited": case "login": case "access": case "expired": return `uploadError_${reason}` as const;
    default: return "uploadError_unknown";
  }
}

function safeSendError(reason: unknown): DiscussionSendError {
  switch (reason) {
    case "unavailable": case "invalid": case "rate_limited": case "conflict": case "resolved": case "attachment_expired": return reason;
    default: return "unknown";
  }
}

export function failedComposerDraft(draft: ComposerDraft, reason: unknown, wasUncertain = false): ComposerDraft {
  if (reason && typeof reason === "object" && "error" in reason && reason.error === "replay_unverified" && "target" in reason
    && reason.target && typeof reason.target === "object" && "threadId" in reason.target && "messageId" in reason.target
    && validDiscussionId(reason.target.threadId) && validDiscussionId(reason.target.messageId) && draft.pendingSubmission) {
    return { ...draft, sending: false, error: "replay_unverified", replayTarget: { threadId: reason.target.threadId, messageId: reason.target.messageId } };
  }
  const error = safeSendError(reason);
  if (error === "resolved" && wasUncertain) return { ...draft, sending: false, error, requestId: undefined, requestFingerprint: undefined, pendingSubmission: undefined };
  if (error === "attachment_expired") return { ...draft, sending: false, error, requestId: undefined, requestFingerprint: undefined, pendingSubmission: undefined,
    images: draft.images.map(image => ({ ...image, status: "error", error: "expired", attachment: undefined })) };
  if (error === "unknown" || wasUncertain) return { ...draft, sending: false, error: "unknown" };
  return { ...draft, sending: false, error, pendingSubmission: undefined };
}

export function prepareComposerSubmission(draft: ComposerDraft, viewer: DiscussionPerson, channelId: string, questionId?: string, questionDetails?: ComposerSubmission["questionDetails"]) {
  if (draft.error === "replay_unverified") return null;
  if (draft.error === "unknown") {
    const submission = draft.pendingSubmission;
    return submission && submission.viewerId === viewer.id && submission.channelId === channelId && submission.questionId === questionId
      ? { submission, fingerprint: draft.requestFingerprint ?? "" } : null;
  }
  const attachments = draft.images.flatMap(image => image.attachment ? [image.attachment] : []);
  const mentions = discussionMentions(draft.body, draft.mentionedPeople);
  const mentionHandles = mentions.mentionIds.map(id => draft.mentionedPeople.find(person => person.id === id)!.mention);
  const fingerprint = JSON.stringify([viewer.id, viewer.skinId, channelId, questionId, questionDetails, draft.body.trim(), attachments.map(item => item.id), mentions, mentionHandles, draft.replyTo?.id]);
  const requestId = draft.requestFingerprint === fingerprint && draft.requestId ? draft.requestId : crypto.randomUUID();
  return { fingerprint, submission: { viewerId: viewer.id, channelId, questionId, questionDetails, body: draft.body.trim(), attachments,
    ...mentions, ...(mentionHandles.length ? { mentionHandles } : {}), skinId: viewer.skinId, requestId, replyToMessageId: draft.replyTo?.id } };
}

export async function deliverComposerSubmission(prepared: { submission: ComposerSubmission; fingerprint: string }, wasUncertain: boolean,
  update: ComposerProps["update"], onSubmit: ComposerProps["onSubmit"]) {
  update(current => ({ ...current, sending: true, error: null, requestId: prepared.submission.requestId, requestFingerprint: prepared.fingerprint, pendingSubmission: prepared.submission }));
  try {
    const failure = await onSubmit(prepared.submission);
    if (failure !== undefined) { update(current => failedComposerDraft(current, failure, wasUncertain)); return false; }
    update(() => emptyComposerDraft());
    return true;
  } catch {
    update(current => failedComposerDraft(current, "unknown", wasUncertain));
    return false;
  }
}

export function DiscussionComposer({ draft, update, channelId, questionId, zyraUnscoped, audienceHelp, viewer, onSearchMentions, onUpload, canAskZyra = true, onSubmit, onSuccess, disabled = false, submitDisabled = false, submitLabel, beforeContent, questionDetails }: ComposerProps) {
  const t = useTranslations("discussions");
  const textRef = useRef<ZyraComposerInputHandle>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const pendingImagesRef = useRef(0);
  const inFlight = useRef(new Set<string>());
  const uploadsInFlight = useRef(new Set<string>());
  const [fileError, setFileError] = useState<"" | "maxImages" | "fileRequirements">("");
  const [failedPreviewIds, setFailedPreviewIds] = useState<Record<string, boolean>>({});
  const [mentionOpen, setMentionOpen] = useState(false);
  const [mentionSearch, setMentionSearch] = useState("");
  const [mentionRetry, setMentionRetry] = useState(0);
  const [mentionResult, setMentionResult] = useState<{ key: string; status: "loading" | "ready" | "error"; items: DiscussionMention[] }>({ key: "", status: "ready", items: [] });
  const searchMentions = useRef(onSearchMentions);
  useEffect(() => { searchMentions.current = onSearchMentions; }, [onSearchMentions]);
  const pickerRef = useRef<HTMLDivElement>(null);
  const mentionStart = useRef<number | null>(null);
  const dismissedMentionStart = useRef<number | null>(null);
  const showZyra = canAskZyra && "zyra".startsWith(mentionSearch.toLowerCase());

  function dismissMention() {
    dismissedMentionStart.current = mentionStart.current;
    setMentionOpen(false);
  }

  function chooseMention(candidate?: DiscussionMention) {
    const editor = textRef.current;
    if (!editor) return;
    const end = editor.selectionEnd;
    const start = end - mentionSearch.length - 1;
    if (draft.body.slice(start, end) !== "@" + mentionSearch) return;
    const person = candidate && selectDiscussionMention(candidate, draft.mentionedPeople);
    const to = draft.body[end] === " " ? end + 1 : end;
    if (!editor.insertText(`@${person?.mention ?? "Zyra"} `, { from: start, to })) return;
    if (person) update(current => ({ ...current, mentionedPeople: [...current.mentionedPeople.filter(item => item.id !== person.id), { ...person, channelId }] }));
    setMentionOpen(false);
  }

  const mentionKey = JSON.stringify([channelId, questionId, mentionSearch.trim()]);
  useEffect(() => {
    const query = mentionSearch.trim();
    if (!mentionOpen || !channelId) return;
    let cancelled = false;
    setMentionResult({ key: mentionKey, status: "loading", items: [] });
    const timer = setTimeout(() => {
      void searchMentions.current({ channelId, questionId, query }).then((items) => {
        if (!cancelled) setMentionResult({ key: mentionKey, status: "ready", items: items.slice(0, 100) });
      }).catch(() => { if (!cancelled) setMentionResult({ key: mentionKey, status: "error", items: [] }); });
    }, 300);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [channelId, questionId, mentionOpen, mentionSearch, mentionKey, mentionRetry]);
  const busy = disabled || draft.sending;
  const uncertain = draft.error === "unknown";
  const replayUnverified = draft.error === "replay_unverified";
  const editingDisabled = busy || uncertain || replayUnverified;
  const canReplay = uncertain && draft.pendingSubmission?.viewerId === viewer.id && draft.pendingSubmission.channelId === channelId && draft.pendingSubmission.questionId === questionId;
  const uploading = draft.images.some((image) => image.status === "uploading");
  const failedImage = draft.images.some((image) => image.status === "error");
  usePullToRefreshLock(uploading, "discussion-upload");
  usePullToRefreshLock(draft.sending, "discussion-submit");
  const sendLabel = draft.sending ? t("sending") : uploading ? t("uploadingImages") : draft.error ? t("retrySend") : submitLabel;
  const mentions = discussionMentions(draft.body, draft.mentionedPeople);
  const staleMentions = draft.mentionedPeople.some((person) => person.channelId !== channelId && mentions.mentionIds.includes(person.id));
  const invalidContent = draft.body.length > 12_000 || draft.body.includes("\0") || mentions.mentionIds.length > 10 || staleMentions;

  function insert(before: string, after = "") {
    const textarea = textRef.current;
    const start = textarea?.selectionStart ?? draft.body.length;
    const end = textarea?.selectionEnd ?? start;
    textarea?.insertText(before + draft.body.slice(start, end) + after);
    requestAnimationFrame(() => {
      textRef.current?.focus();
      textRef.current?.setSelectionRange(start + before.length, end + before.length);
    });
  }

  async function upload(image: ComposerImage) {
    if (!onUpload) return;
    if (uploadsInFlight.current.has(image.id)) return;
    uploadsInFlight.current.add(image.id);
    update((current) => ({ ...current, images: current.images.map((item) => item.id === image.id ? { ...item, status: "uploading", error: undefined } : item) }));
    try {
      const result = await onUpload({ file: image.file, channelId, questionId });
      update((current) => ({ ...current, images: current.images.map((item) => item.id === image.id ? result.ok ? { ...item, status: "ready", attachment: result.attachment } : { ...item, status: "error", error: result.error } : item) }));
    } catch {
      update((current) => ({ ...current, images: current.images.map((item) => item.id === image.id ? { ...item, status: "error", error: "unknown" } : item) }));
    } finally {
      uploadsInFlight.current.delete(image.id);
    }
  }

  async function addFiles(rawFiles: readonly File[]) {
    if (rawFiles.length === 0) return;
    if (rawFiles.length + draftRef.current.images.length + pendingImagesRef.current > MAX_IMAGES) {
      setFileError("maxImages");
      return;
    }
    pendingImagesRef.current += rawFiles.length;
    try {
      const files = await prepareQuestionImageFiles(rawFiles);
      if (files.some((file) => !IMAGE_TYPES.includes(file.type) || file.size > MAX_IMAGE_BYTES || file.size === 0)) {
        setFileError("fileRequirements");
        return;
      }
      const remaining = Math.max(0, MAX_IMAGES - draftRef.current.images.length);
      if (remaining === 0) {
        setFileError("maxImages");
        return;
      }
      const acceptedFiles = files.slice(0, remaining);
      setFileError(files.length > remaining ? "maxImages" : "");
      const accepted: ComposerImage[] = acceptedFiles.map((file) => ({
        id: crypto.randomUUID(),
        file,
        previewUrl: URL.createObjectURL(file),
        status: "uploading",
      }));
      update((current) => ({ ...current, images: [...current.images, ...accepted], requestId: undefined }));
      accepted.forEach((image) => { void upload(image); });
    } finally {
      pendingImagesRef.current = Math.max(0, pendingImagesRef.current - rawFiles.length);
    }
  }

  function pickImages(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    void addFiles(files);
  }

  const [desktopCameraOpen, setDesktopCameraOpen] = useState(false);

  function openCamera() {
    if (editingDisabled || draft.images.length >= MAX_IMAGES) return;
    if (hasNativeCameraBridge()) {
      const pathname = typeof window !== "undefined" ? window.location.pathname : "/discussions";
      const search = typeof window !== "undefined" ? window.location.search : "";
      const recoveryTarget = questionId
        ? {
            surface: "discussion" as const,
            mode: "reply" as const,
            channelId,
            questionId,
            viewerId: viewer.id,
            draftBody: draft.body,
            replyTo: draft.replyTo,
            pathname,
            search,
          }
        : {
            surface: "discussion" as const,
            mode: "new" as const,
            channelId,
            viewerId: viewer.id,
            draftBody: draft.body,
            pathname,
            search,
          };
      void captureNativeQuestionPhoto(recoveryTarget).then((file) => {
        if (file) void addFiles([file]);
      });
      return;
    }
    if (canUseDesktopCamera()) { setDesktopCameraOpen(true); return; }
    cameraRef.current?.click();
  }

  const addFilesRef = useRef(addFiles);
  const updateRef = useRef(update);
  useEffect(() => {
    addFilesRef.current = addFiles;
    updateRef.current = update;
  });

  useEffect(() => {
    if (!channelId || !onUpload) return;
    const tryConsumeRestoredPhoto = () => {
      const restored = consumeRestoredCameraPayload((target) => {
        if (target.surface !== "discussion") return false;
        if (target.viewerId !== viewer.id || target.channelId !== channelId) return false;
        if (questionId) {
          return target.mode === "reply" && target.questionId === questionId;
        }
        return target.mode === "new";
      });
      if (!restored) return;
      const { payload, file } = restored;
      if (payload.target.surface === "discussion") {
        const restoredBody = payload.target.draftBody;
        const restoredReplyTo = payload.target.mode === "reply" ? payload.target.replyTo : undefined;
        if (restoredBody || restoredReplyTo) {
          updateRef.current((current) => ({
            ...current,
            body: current.body.length > 0 ? current.body : restoredBody,
            replyTo: current.replyTo ?? restoredReplyTo,
          }));
        }
      }
      void addFilesRef.current([file]);
    };

    tryConsumeRestoredPhoto();
    window.addEventListener(ZYX_CAMERA_RESTORED_EVENT, tryConsumeRestoredPhoto);
    return () => window.removeEventListener(ZYX_CAMERA_RESTORED_EVENT, tryConsumeRestoredPhoto);
  }, [channelId, questionId, viewer.id, onUpload]);

  function removeImage(image: ComposerImage) {
    URL.revokeObjectURL(image.previewUrl);
    update((current) => ({ ...current, images: current.images.filter((item) => item.id !== image.id), requestId: undefined }));
  }

  async function submit() {
    const lane = questionId ?? `new:${channelId}`;
    if (inFlight.current.has(lane) || busy || submitDisabled || replayUnverified || (uncertain ? !canReplay : uploading || failedImage || invalidContent || (!draft.body.trim() && draft.images.length === 0))) return;
    const prepared = prepareComposerSubmission(draft, viewer, channelId, questionId, questionDetails);
    if (!prepared) return;
    inFlight.current.add(lane);
    try {
      if (!canAskZyra) prepared.submission.askZyra = false;
      if (await deliverComposerSubmission(prepared, uncertain, update, onSubmit)) {
        draft.images.forEach((image) => URL.revokeObjectURL(image.previewUrl));
        void hapticSuccess();
        onSuccess?.();
      } else {
        void hapticError();
      }
    } finally {
      inFlight.current.delete(lane);
    }
  }

  return <div className="flex min-h-0 min-w-0 flex-col" data-discussion-composer onKeyDownCapture={event => {
    if (!mentionOpen || event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      dismissMention();
      textRef.current?.focus();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const picker = pickerRef.current;
      const target = event.target as HTMLElement;
      if (!picker || (!target.closest(".cm-editor") && !picker.contains(target))) return;
      const choices = Array.from(picker.querySelectorAll<HTMLButtonElement>("button:enabled"));
      if (!choices.length) return;
      event.preventDefault();
      event.stopPropagation();
      const current = choices.indexOf(target.closest("button") as HTMLButtonElement);
      const next = event.key === "ArrowDown" ? current + 1 : current < 0 ? choices.length - 1 : current - 1;
      if (next < 0) textRef.current?.focus();
      else choices[Math.min(next, choices.length - 1)].focus();
    }
  }}>
    <div role="region" tabIndex={0} aria-label={t("editorRegion")} className="min-h-0 space-y-2 overflow-y-auto focus-visible:outline-2 focus-visible:outline-ring">
    {beforeContent}
    <div className="relative min-w-0 max-w-full overflow-hidden rounded-2xl border border-border bg-background/95 p-1.5 shadow-sm transition-colors focus-within:border-brand-primary/60 focus-within:ring-1 focus-within:ring-brand-primary/20">
    {draft.replyTo && <div data-discussion-reply-target className="mb-1.5 flex min-w-0 items-center gap-2 rounded-r-lg border-l-2 border-primary bg-muted/50 px-2 py-1 text-body-xs animate-in fade-in slide-in-from-top-1 duration-200 ease-[var(--ease-out)] motion-reduce:animate-none"><div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden"><span className="min-w-0 shrink break-words font-semibold">{t("replyingTo", { name: draft.replyTo.authorName })}</span><div className="line-clamp-1 min-w-0 flex-1 break-words text-muted-foreground [&_div]:text-body-xs [&_p]:text-body-xs"><DiscussionMarkdown content={draft.replyTo.imageOnly ? t("image") : draft.replyTo.excerpt.slice(0, 600)} /></div></div><Button type="button" variant="ghost" size="icon-xs" className="size-6 shrink-0" aria-label={t("cancelReply")} disabled={editingDisabled} onClick={() => update((current) => setComposerReplyTarget(current))}><X className="size-3.5" /></Button></div>}
    {draft.images.length > 0 && <div data-discussion-images className="mb-1.5 flex gap-2 overflow-x-auto px-1 py-1">{draft.images.map(image => <div key={image.id} className="relative size-16 shrink-0 rounded-md border border-border bg-muted animate-in fade-in zoom-in-95 slide-in-from-bottom-1 duration-200 ease-[var(--ease-out)] motion-reduce:zoom-in-100 motion-reduce:slide-in-from-bottom-0 motion-reduce:duration-[120ms]">
      {failedPreviewIds[image.id] ? <span role="status" aria-label={t("imageDisplayError")} className="flex size-full items-center justify-center text-muted-foreground"><ImageOff className="size-4" /></span> : <Image src={image.previewUrl} alt={t("imagePreview", { name: image.file.name })} fill sizes="64px" unoptimized className="rounded-md object-cover" onError={() => setFailedPreviewIds((current) => ({ ...current, [image.id]: true }))} />}
      <span role="status" aria-label={`${image.file.name}: ${t(image.status === "error" ? "uploadFailed" : image.status === "uploading" ? "uploading" : "ready")}`} className="absolute bottom-0 left-0 rounded-md bg-background p-1">{image.status === "error" ? <AlertCircle className="size-4 text-destructive" /> : image.status === "uploading" ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" /> : <Check className="size-4" />}</span>
      <Tooltip><TooltipTrigger asChild><Button type="button" variant="secondary" size="icon-sm" className="absolute right-0 top-0" aria-label={t("removeFile", { name: image.file.name })} disabled={editingDisabled} onClick={() => removeImage(image)}><X /></Button></TooltipTrigger><TooltipContent>{t("removeFile", { name: image.file.name })}</TooltipContent></Tooltip>
    </div>)}</div>}
    {draft.images.filter(image => image.status === "error").map(image => <div key={image.id} role="alert" className="mb-1.5 flex items-center gap-2 px-1 text-body-xs text-destructive animate-in fade-in slide-in-from-top-1 duration-[120ms] ease-[var(--ease-out)] motion-reduce:animate-none"><span className="min-w-0 break-words">{image.file.name}: {t(discussionUploadErrorKey(image.error))}</span><Tooltip><TooltipTrigger asChild><Button type="button" variant="outline" size="icon-sm" disabled={editingDisabled} aria-label={t("retryFile", { name: image.file.name })} onClick={() => void upload(image)}><RotateCcw /></Button></TooltipTrigger><TooltipContent>{t("retryFile", { name: image.file.name })}</TooltipContent></Tooltip></div>)}
    <ZyraComposerInput onCursorChange={(body, start, end) => {
      const match = start === end && /(?:^|[^\p{L}\p{N}_@])@([\p{L}\p{M}\p{N}_ '-]{0,80})$/u.exec(body.slice(0, start));
      const query = match ? match[1] : "";
      mentionStart.current = match ? start - query.length - 1 : null;
      if (mentionStart.current !== dismissedMentionStart.current) dismissedMentionStart.current = null;
      const firstWord = query.split(" ", 1)[0].toLowerCase();
      const followsSelection = query.includes(" ") && (firstWord === "zyra" || draft.mentionedPeople.some(person => mentionHandle(person) === firstWord));
      setMentionOpen(Boolean(match) && !followsSelection && dismissedMentionStart.current === null);
      setMentionSearch(query);
    }} ref={textRef} value={draft.body} onChange={(body) => update((current) => ({ ...current, body, mentionedPeople: current.mentionedPeople.filter((person) => discussionMentions(body, [person]).mentionIds.length > 0), error: submitDisabled && current.error === "resolved" ? current.error : null, requestId: undefined }))} onSubmit={() => void submit()} submitOnEnter={false} renderFormatting maxLength={12_000} disabled={editingDisabled} placeholder={t("writeMessage")} aria-label={t("writeMessage")} className="min-w-0 px-1 text-body-sm" />
      <div data-discussion-toolbar className="flex items-center justify-between gap-1 pt-1">
        <div className="flex flex-wrap items-center gap-0.5">
          <DropdownMenu><Tooltip disableHoverableContent><TooltipTrigger asChild><DropdownMenuTrigger asChild><Button type="button" variant="ghost" size="icon-sm" aria-label={t("formatting")} disabled={editingDisabled}><MoreHorizontal /></Button></DropdownMenuTrigger></TooltipTrigger><TooltipContent>{t("formatting")}</TooltipContent></Tooltip><DropdownMenuContent collisionPadding={16} className="min-w-[8.5rem] p-1" onCloseAutoFocus={(event) => { if (textRef.current) { event.preventDefault(); textRef.current.focus(); } }}>
            <DropdownMenuItem className="gap-2 px-2 py-1.5 text-body-xs" onSelect={() => insert("**", "**")}><Bold className="size-3.5" />{t("bold")}</DropdownMenuItem>
            <DropdownMenuItem className="gap-2 px-2 py-1.5 text-body-xs" onSelect={() => insert("*", "*")}><Italic className="size-3.5" />{t("italic")}</DropdownMenuItem>
            <DropdownMenuItem className="gap-2 px-2 py-1.5 text-body-xs" onSelect={() => insert("\n- ")}><List className="size-3.5" />{t("list")}</DropdownMenuItem>
            <DropdownMenuItem className="gap-2 px-2 py-1.5 text-body-xs" onSelect={() => insert("`", "`")}><Code2 className="size-3.5" />{t("code")}</DropdownMenuItem>
            <DropdownMenuItem className="gap-2 px-2 py-1.5 text-body-xs" onSelect={() => insert("[", "](https://)")}><Link2 className="size-3.5" />{t("link")}</DropdownMenuItem>
            <DropdownMenuItem className="gap-2 px-2 py-1.5 text-body-xs" onSelect={() => insert("$", "$")}><Sigma className="size-3.5" />{t("formula")}</DropdownMenuItem>
          </DropdownMenuContent></DropdownMenu>
          <Popover modal={false} open={mentionOpen && !editingDisabled} onOpenChange={open => { if (!open) dismissMention(); }}><PopoverAnchor asChild><span><Tooltip><TooltipTrigger asChild><Button type="button" variant="ghost" size="icon-sm" aria-label={t("mentionPerson")} disabled={editingDisabled} onClick={() => {
            const caret = textRef.current?.selectionStart ?? 0;
            textRef.current?.insertText((caret && /[\p{L}\p{N}_]/u.test(draft.body[caret - 1]) ? " " : "") + "@");
          }}><AtSign /></Button></TooltipTrigger><TooltipContent>{t("mentionPerson")}</TooltipContent></Tooltip></span></PopoverAnchor><PopoverContent ref={pickerRef} side="top" align="start" onOpenAutoFocus={event => event.preventDefault()} onCloseAutoFocus={event => event.preventDefault()} onInteractOutside={event => { if (event.target instanceof Element && event.target.closest(".cm-editor")) event.preventDefault(); }} aria-label={t("mentionPerson")} collisionPadding={8} className="w-56 max-w-[calc(100vw-2rem)] p-1">
            <div key={mentionKey} className="max-h-27 overflow-y-auto overscroll-contain">
            {showZyra && <Button type="button" variant="ghost" className="h-9 w-full [&>span]:justify-start" onClick={() => chooseMention()}><span aria-hidden="true"><ZyraCosmeticAvatar size={24} /></span>Zyra</Button>}
            {mentionResult.key !== mentionKey || mentionResult.status === "loading" ? <p role="status" className="px-2 text-body-xs text-muted-foreground">{t("searchingPeople")}</p> : mentionResult.status === "error" ? <div role="alert" className="space-y-1 px-2 text-body-xs text-destructive"><p className="text-body-xs">{t("peopleSearchError")}</p><Button type="button" variant="outline" size="sm" onClick={() => setMentionRetry((value) => value + 1)}>{t("retry")}</Button></div> : mentionResult.items.length === 0 ? <p className="px-2 text-body-xs text-muted-foreground">{t("noPeople")}</p> : <>{mentionResult.items.map((person) => {
              const needsContext = person.hasNamesake || mentionResult.items.some(other => sameMentionNameAndRole(person, other));
              const showRole = needsContext || mentionResult.items.some(other => person.id !== other.id && person.name.trim().toLowerCase() === other.name.trim().toLowerCase());
              const ambiguous = ambiguousDiscussionMention(person, mentionResult.items);
              return <Button key={person.id} type="button" variant="ghost" disabled={editingDisabled || ambiguous} className="h-auto min-h-9 w-full whitespace-normal py-1 text-left [&>span]:justify-start" onClick={() => { chooseMention(person); }}><span aria-hidden="true"><StudentAvatar name={person.name} image={person.avatarUrl} size={24} /></span><span className="min-w-0 break-words">{person.name}{showRole && ", " + t(person.role === "student" ? "role_student" : person.role === "tutor" ? "role_tutor" : person.role === "admin" ? "role_admin" : "role_unknown")}{needsContext && `, ${person.context?.trim() || t("mentionNoContext")}`}{ambiguous && `, ${t(discussionMentionAmbiguityKey(person, mentionResult.items)!)}`}</span></Button>;
            })}</>}
            </div>
          </PopoverContent></Popover>
          <Popover><Tooltip><TooltipTrigger asChild><PopoverTrigger asChild><Button type="button" variant="ghost" size="icon-sm" aria-label={t("composerHelp")}><CircleHelp /></Button></PopoverTrigger></TooltipTrigger><TooltipContent>{t("composerHelp")}</TooltipContent></Tooltip><PopoverContent aria-label={t("composerHelp")} align="end" collisionPadding={16} className="max-h-[min(24rem,calc(100dvh-2rem))] max-w-[calc(100vw-2rem)] space-y-2 overflow-y-auto text-body-xs">
            {audienceHelp && <p>{audienceHelp}</p>}
            {canAskZyra && <p>{t("zyraContext")}</p>}
            {canAskZyra && zyraUnscoped !== undefined && <p>{t(viewer.role === "student" ? zyraUnscoped ? "zyraUnscopedFreeText" : "zyraFreeText" : "zyraImages")}</p>}
            {canAskZyra && viewer.role === "student" && <p>{t("zyraQuota")}</p>}
          </PopoverContent></Popover>
          <DesktopCameraDialog open={desktopCameraOpen} onOpenChange={setDesktopCameraOpen} onPhoto={(photo) => {
            if (!editingDisabled) void addFiles([photo]);
          }} onPickFile={() => { if (!editingDisabled) fileRef.current?.click(); }} />
          {onUpload && <><ToolButton label={t("takePhoto")} icon={Camera} disabled={editingDisabled || draft.images.length >= MAX_IMAGES} onClick={openCamera} />
          <input ref={cameraRef} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" disabled={editingDisabled} className="sr-only" tabIndex={-1} onChange={pickImages} />
          <ToolButton label={t("addImage")} icon={ImagePlus} disabled={editingDisabled || draft.images.length >= MAX_IMAGES} onClick={() => fileRef.current?.click()} />
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" disabled={editingDisabled} multiple className="sr-only" tabIndex={-1} onChange={pickImages} /></>}
        </div>
        {!(replayUnverified && draft.replayTarget) && <Tooltip><TooltipTrigger asChild><Button type="button" size="icon-sm" className="size-8 shrink-0 rounded-lg transition-transform duration-150 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100" aria-label={sendLabel} onClick={() => void submit()} isLoading={draft.sending} disabled={busy || submitDisabled || replayUnverified || (uncertain ? !canReplay : uploading || failedImage || invalidContent || (!draft.body.trim() && draft.images.length === 0))}><Send className="size-3.5" /></Button></TooltipTrigger><TooltipContent>{sendLabel}</TooltipContent></Tooltip>}
      </div>
    </div>
    {fileError && <p role="alert" className="text-body-xs text-destructive animate-in fade-in slide-in-from-top-1 duration-[120ms] ease-[var(--ease-out)] motion-reduce:animate-none">{fileError === "maxImages" ? t("maxImages", { count: MAX_IMAGES }) : t("fileRequirements")}</p>}
    {invalidContent && !staleMentions && <p role="alert" className="text-body-xs text-destructive animate-in fade-in slide-in-from-top-1 duration-[120ms] ease-[var(--ease-out)] motion-reduce:animate-none">{t("contentLimit")}</p>}
    {draft.error && !replayUnverified && !(draft.error === "attachment_expired" && draft.images.some(image => image.error === "expired")) && (draft.error !== "resolved" || submitDisabled) && <p role="alert" className="text-body-xs text-destructive animate-in fade-in slide-in-from-top-1 duration-[120ms] ease-[var(--ease-out)] motion-reduce:animate-none">{t(discussionSendErrorKey(draft.error))}</p>}
    </div>
    {(staleMentions || replayUnverified && draft.replayTarget || uncertain || draft.error === "resolved" && submitDisabled) && <div className="shrink-0 space-y-2 pt-2">
      {staleMentions && <p role="alert" className="text-body-xs text-destructive">{t("staleMentions")}</p>}
      {replayUnverified && draft.replayTarget ? <div role="alert" className="space-y-2 text-body-xs"><p className="text-body-xs">{t("sendError_replay_unverified")}</p><div className="flex flex-wrap gap-2"><Button asChild type="button" variant="outline" size="sm"><a href={discussionMessageHref(draft.replayTarget)} target="_blank" rel="noopener noreferrer">{t("inspectPrevious")}</a></Button><Button type="button" variant="outline" size="sm" onClick={() => { draft.images.forEach(image => URL.revokeObjectURL(image.previewUrl)); update(() => emptyComposerDraft()); }}>{t("discardPending")}</Button></div></div> : (uncertain || draft.error === "resolved" && submitDisabled) && <div className="flex justify-end"><Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => { draft.images.forEach(image => URL.revokeObjectURL(image.previewUrl)); update(() => emptyComposerDraft()); }}>{t(uncertain ? "discardPending" : "discardDraft")}</Button></div>}
    </div>}
  </div>;
}
