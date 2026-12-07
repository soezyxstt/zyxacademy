"use client";

import { useTranslations } from "@/lib/i18n/client";

import * as React from "react";
import { AlertCircle, Image as ImageIcon, Paperclip, RotateCcw, X } from "lucide-react";
import Image from "next/image";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  handleZyraImagePasteEvent,
  readyZyraAttachmentIds,
  selectZyraImageFiles,
  type PendingZyraImage,
} from "@/lib/zyra/images/composer";
import type { ZyraMessageAttachment } from "@/lib/zyra/images/contracts";

import { useStudentExperience } from "@/components/student-experience-provider";
import { DesktopCameraDialog } from "@/components/native/desktop-camera-dialog";
import { canUseDesktopCamera, captureNativeQuestionPhoto, hasNativeCameraBridge, prepareQuestionImageFiles } from "@/lib/native/camera";
import { usePullToRefreshLock } from "@/hooks/use-pull-to-refresh-lock";
import { consumeRestoredCameraPayload, ZYX_CAMERA_RESTORED_EVENT } from "@/lib/native/camera-recovery";

interface ZyraAttachmentComposerProps {
  courseId: string;
  sessionId?: string | null;
  disabled?: boolean;
  hideStandaloneTrigger?: boolean;
  getDraftBody?: () => string;
  onRestoreDraftBody?: (body: string) => void;
  onSessionCreated?: (sessionId: string) => void;
  onAttachmentIdsChange: (ids: string[]) => void;
  onAttachmentsChange?: (attachments: ZyraMessageAttachment[]) => void;
  onAttachmentsReadyChange?: (ready: boolean) => void;
}

export interface ZyraAttachmentComposerHandle {
  addFiles: (files: readonly File[]) => void;
  openFileDialog: () => void;
  openCameraDialog: () => void;
}

function setItemStatus(
  items: readonly PendingZyraImage[],
  key: string,
  update: Partial<PendingZyraImage>,
): PendingZyraImage[] {
  return items.map((item) => item.key === key ? { ...item, ...update } : item);
}

export const ZyraAttachmentComposer = React.forwardRef<ZyraAttachmentComposerHandle, ZyraAttachmentComposerProps>(function ZyraAttachmentComposer({
  courseId,
  sessionId = null,
  disabled = false,
  hideStandaloneTrigger = false,
  getDraftBody,
  onRestoreDraftBody,
  onSessionCreated,
  onAttachmentIdsChange,
  onAttachmentsChange,
  onAttachmentsReadyChange,
}: ZyraAttachmentComposerProps, ref) {
  const t = useTranslations("zyra.attachmentComposer");
  const experience = useStudentExperience();
  const [items, setItems] = React.useState<PendingZyraImage[]>([]);
  const isUploadingAny = items.some((item) => item.status === "uploading");
  usePullToRefreshLock(isUploadingAny, "zyra-upload");
  const itemsRef = React.useRef<PendingZyraImage[]>([]);
  const updateItems = React.useCallback((update: (current: PendingZyraImage[]) => PendingZyraImage[]) => {
    itemsRef.current = update(itemsRef.current);
    setItems(itemsRef.current);
  }, []);
  const [previews, setPreviews] = React.useState<Record<string, string>>({});
  const [composerError, setComposerError] = React.useState<{
    message: string;
    source: "selection" | "upload";
  } | null>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const cameraInputRef = React.useRef<HTMLInputElement>(null);
  const sessionIdRef = React.useRef<string | null>(sessionId);
  const uploadQueueRef = React.useRef<Promise<void>>(Promise.resolve());
  const cancelledUploadKeysRef = React.useRef<Set<string>>(new Set());
  const uploadAbortControllersRef = React.useRef<Map<string, AbortController>>(new Map());

  React.useEffect(() => {
    sessionIdRef.current = sessionId;
  }, [sessionId]);

  React.useEffect(() => {
    const next = Object.fromEntries(items.map((item) => [item.key, URL.createObjectURL(item.file)]));
    setPreviews(next);
    return () => Object.values(next).forEach((url) => URL.revokeObjectURL(url));
  }, [items]);

  React.useEffect(() => {
    onAttachmentIdsChange(readyZyraAttachmentIds(items));
    onAttachmentsChange?.(items.flatMap((item) => item.status === "ready" && item.attachmentId && item.width && item.height
      ? [{ id: item.attachmentId, mimeType: item.mimeType, width: item.width, height: item.height }]
      : []));
    onAttachmentsReadyChange?.(items.every((item) => item.status === "ready"));
  }, [items, onAttachmentIdsChange, onAttachmentsChange, onAttachmentsReadyChange]);

  const performUpload = React.useCallback(async (item: PendingZyraImage) => {
    if (cancelledUploadKeysRef.current.has(item.key)) {
      cancelledUploadKeysRef.current.delete(item.key);
      return;
    }
    if (experience.mode === "demo") {
      setComposerError({ message: "account", source: "upload" });
      updateItems(current => setItemStatus(current, item.key, { status: "failed", errorCode: "ATTACHMENT_UPLOAD_FAILED" }));
      return;
    }
    const controller = new AbortController();
    uploadAbortControllersRef.current.set(item.key, controller);
    try {
      const form = new FormData();
      form.set("courseId", courseId);
      if (sessionIdRef.current) {
        form.set("sessionId", sessionIdRef.current);
      }
      const uploadFile = item.file.type === item.mimeType
        ? item.file
        : new File([item.file], item.name, { type: item.mimeType, lastModified: item.file.lastModified });
      form.set("file", uploadFile, item.name);
      try {
        const response = await fetch("/api/zyra/attachments", { method: "POST", body: form, signal: controller.signal });
        const payload = await response.json().catch(() => null) as {
          id?: string;
          sessionId?: string;
          width?: number;
          height?: number;
          error?: string;
        } | null;
        if (cancelledUploadKeysRef.current.has(item.key)) {
          if (response.ok && payload?.id) {
            const deleteSessionId = payload.sessionId ?? sessionIdRef.current;
            const query = new URLSearchParams({ courseId });
            if (deleteSessionId) query.set("sessionId", deleteSessionId);
            await fetch(`/api/zyra/attachments/${encodeURIComponent(payload.id)}?${query.toString()}`, { method: "DELETE" }).catch(() => undefined);
          }
          return;
        }
        if (!response.ok || !payload?.id || !payload.width || !payload.height) {
          setComposerError({
            message: "failedUpload",
            source: "upload",
          });
          updateItems((current) => setItemStatus(current, item.key, {
            status: "failed",
            errorCode: payload?.error ?? "ATTACHMENT_UPLOAD_FAILED",
          }));
          return;
        }
        if (payload.sessionId && payload.sessionId !== sessionIdRef.current) {
          sessionIdRef.current = payload.sessionId;
          onSessionCreated?.(payload.sessionId);
        }
        updateItems((current) => setItemStatus(current, item.key, {
          status: "ready",
          attachmentId: payload.id,
          width: payload.width,
          height: payload.height,
          errorCode: undefined,
        }));
        if (!itemsRef.current.some((candidate) => candidate.status === "failed")) {
          setComposerError((current) => current?.source === "upload" ? null : current);
        }
      } catch {
        if (cancelledUploadKeysRef.current.has(item.key)) return;
        setComposerError({
          message: "disconnected",
          source: "upload",
        });
        updateItems((current) => setItemStatus(current, item.key, {
          status: "failed",
          errorCode: "ATTACHMENT_UPLOAD_FAILED",
        }));
      }
    } finally {
      if (uploadAbortControllersRef.current.get(item.key) === controller) {
        uploadAbortControllersRef.current.delete(item.key);
      }
      cancelledUploadKeysRef.current.delete(item.key);
    }
  }, [courseId, onSessionCreated, updateItems, experience.mode]);

  const uploadItem = React.useCallback((item: PendingZyraImage) => {
    // If no sessionId exists yet, serialize behind the queue so multi-file paste
    // shares the session created by the first upload.
    if (!sessionIdRef.current) {
      uploadQueueRef.current = uploadQueueRef.current.then(() => performUpload(item));
      return uploadQueueRef.current;
    }
    return performUpload(item);
  }, [performUpload]);

  const addPreparedFiles = React.useCallback((files: readonly File[]) => {
    const current = itemsRef.current;
    const result = selectZyraImageFiles(current, files);
    if (result.rejected.length > 0) {
      const first = result.rejected[0];
      setComposerError({
        message: first === "SOURCE_TOO_LARGE"
          ? "tooLarge"
          : first === "IMAGE_COUNT_LIMIT"
            ? "tooMany"
            : first === "DUPLICATE_IMAGE"
              ? "duplicate"
              : "format",
        source: "selection",
      });
    } else {
      setComposerError(null);
    }
    if (result.accepted.length === current.length) return;
    updateItems(() => result.accepted);
    const newItems = result.accepted.slice(current.length);
    newItems.forEach((item) => { void uploadItem(item); });
  }, [updateItems, uploadItem]);

  const addFiles = React.useCallback((files: readonly File[]) => {
    void prepareQuestionImageFiles(files).then((prepared) => {
      addPreparedFiles(prepared);
    });
  }, [addPreparedFiles]);

  const getDraftBodyRef = React.useRef(getDraftBody);
  const onRestoreDraftBodyRef = React.useRef(onRestoreDraftBody);
  React.useEffect(() => {
    getDraftBodyRef.current = getDraftBody;
    onRestoreDraftBodyRef.current = onRestoreDraftBody;
  }, [getDraftBody, onRestoreDraftBody]);

  const [desktopCameraOpen, setDesktopCameraOpen] = React.useState(false);
  const openCameraDialog = React.useCallback(() => {
    if (disabled) return;
    if (hasNativeCameraBridge()) {
      const pathname = typeof window !== "undefined" ? window.location.pathname : `/courses/${courseId}`;
      const search = typeof window !== "undefined" ? window.location.search : "";
      void captureNativeQuestionPhoto({
        surface: "zyra",
        courseId,
        sessionId: sessionIdRef.current,
        draftBody: getDraftBodyRef.current?.() ?? "",
        pathname,
        search,
      }).then((file) => {
        if (file) addPreparedFiles([file]);
      });
      return;
    }
    if (canUseDesktopCamera()) { setDesktopCameraOpen(true); return; }
    cameraInputRef.current?.click();
  }, [disabled, addPreparedFiles, courseId]);

  React.useEffect(() => {
    if (!courseId) return;
    const tryConsumeRestoredPhoto = () => {
      const restored = consumeRestoredCameraPayload(
        (target) => target.surface === "zyra" && target.courseId === courseId,
      );
      if (!restored) return;
      const { payload, file } = restored;
      if (payload.target.surface === "zyra") {
        if (payload.target.sessionId && !sessionIdRef.current) {
          sessionIdRef.current = payload.target.sessionId;
          onSessionCreated?.(payload.target.sessionId);
        }
        if (payload.target.draftBody) {
          onRestoreDraftBodyRef.current?.(payload.target.draftBody);
        }
      }
      addFiles([file]);
    };

    tryConsumeRestoredPhoto();
    window.addEventListener(ZYX_CAMERA_RESTORED_EVENT, tryConsumeRestoredPhoto);
    return () => window.removeEventListener(ZYX_CAMERA_RESTORED_EVENT, tryConsumeRestoredPhoto);
  }, [courseId, addFiles, onSessionCreated]);

  React.useImperativeHandle(ref, () => ({
    addFiles,
    openFileDialog: () => inputRef.current?.click(),
    openCameraDialog,
  }), [addFiles, openCameraDialog]);

  const removeItem = async (item: PendingZyraImage) => {
    const currentItem = itemsRef.current.find((candidate) => candidate.key === item.key) ?? item;
    if (currentItem.status === "uploading") {
      cancelledUploadKeysRef.current.add(item.key);
      uploadAbortControllersRef.current.get(item.key)?.abort();
    }
    const activeSessionId = sessionIdRef.current;
    if (experience.mode !== "demo" && item.attachmentId && activeSessionId) {
      const query = new URLSearchParams({ courseId, sessionId: activeSessionId });
      await fetch(`/api/zyra/attachments/${encodeURIComponent(item.attachmentId)}?${query.toString()}`, { method: "DELETE" }).catch(() => undefined);
    }
    updateItems((current) => current.filter((candidate) => candidate.key !== item.key));
    if (!itemsRef.current.some((candidate) => candidate.status === "failed")) {
      setComposerError((current) => current?.source === "upload" ? null : current);
    }
  };

  const retryItem = (item: PendingZyraImage) => {
    cancelledUploadKeysRef.current.delete(item.key);
    setComposerError((current) => current?.source === "upload" ? null : current);
    updateItems((current) => setItemStatus(current, item.key, { status: "uploading", errorCode: undefined }));
    void uploadItem({ ...item, status: "uploading", attachmentId: undefined });
  };

  const handlePaste = (event: React.ClipboardEvent<HTMLDivElement>) => {
    handleZyraImagePasteEvent(event, { disabled, onFiles: addFiles });
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (!disabled) addFiles(Array.from(event.dataTransfer.files));
  };

  return (
    <div
      className={cn("space-y-1.5", items.length === 0 && hideStandaloneTrigger && !composerError && "hidden")}
      onPaste={handlePaste}
      onDragOver={(event) => event.preventDefault()}
      onDrop={handleDrop}
    >
      <DesktopCameraDialog open={desktopCameraOpen} onOpenChange={setDesktopCameraOpen} onPhoto={(photo) => {
        if (!disabled) addPreparedFiles([photo]);
      }} onPickFile={() => { if (!disabled) inputRef.current?.click(); }} />
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        className="sr-only"
        onChange={(event) => {
          addFiles(Array.from(event.target.files ?? []));
          event.currentTarget.value = "";
        }}
        disabled={disabled}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        className="sr-only"
        onChange={(event) => {
          addFiles(Array.from(event.target.files ?? []));
          event.currentTarget.value = "";
        }}
        disabled={disabled}
      />

      {items.length > 0 && (
        <div className="flex flex-wrap gap-1.5" aria-label={t("attachments")}>
          {items.map((item) => (
            <div key={item.key} className="flex items-center gap-1.5 rounded-lg border border-border bg-muted/60 px-2 py-1">
              {previews[item.key] ? (
                <Image
                  src={previews[item.key]}
                  alt={t("preview", { name: item.name })}
                  width={32}
                  height={32}
                  unoptimized
                  className="size-7 rounded object-cover"
                />
              ) : (
                <ImageIcon className="size-6 p-0.5 text-muted-foreground" aria-hidden="true" />
              )}
              <span className="max-w-28 truncate text-body-xs font-medium text-foreground">{item.name}</span>
              {item.status === "uploading" && <span className="size-3 animate-pulse rounded bg-muted-foreground/35" aria-label={t("uploading")} />}
              {item.status === "failed" && (
                <Button type="button" variant="ghost" size="icon-xs" onClick={() => retryItem(item)} aria-label={t("retry", { name: item.name })} className="size-5">
                  <RotateCcw className="size-3" />
                </Button>
              )}
              {item.status === "failed" && <span className="inline-flex items-center gap-0.5 text-[11px] text-status-error font-medium"><AlertCircle className="size-3" aria-hidden="true" />{t("failed")}</span>}
              <Button type="button" variant="ghost" size="icon-xs" onClick={() => void removeItem(item)} aria-label={t("remove", { name: item.name })} className="size-5 text-muted-foreground hover:text-foreground">
                <X className="size-3" />
              </Button>
            </div>
          ))}
        </div>
      )}

      {!hideStandaloneTrigger && (
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => inputRef.current?.click()}
            disabled={disabled || items.length >= 4}
            className={cn("text-muted-foreground", items.length >= 4 && "hidden")}
            aria-label={t("add")}
          >
            <Paperclip className="size-4" />
            {t("image")}
          </Button>
          <span className="text-body-xs text-muted-foreground">{t("hint")}</span>
        </div>
      )}
      {composerError && <p className="flex items-center gap-1.5 text-body-xs text-status-error" role="alert"><AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />{t(composerError.message)}</p>}
    </div>
  );
});
