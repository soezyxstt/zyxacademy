"use client";

import { useEffect, useRef, useState } from "react";
import { Camera } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useTranslations } from "@/lib/i18n/client";

export function DesktopCameraDialog({ open, onOpenChange, onPhoto, onPickFile }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPhoto: (photo: File) => void;
  onPickFile: () => void;
}) {
  const t = useTranslations("common.desktopCamera");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>
        {open && <CameraPreview onPhoto={(photo) => {
          onOpenChange(false);
          onPhoto(photo);
        }} onPickFile={() => {
          onOpenChange(false);
          onPickFile();
        }} />}
      </DialogContent>
    </Dialog>
  );
}

function CameraPreview({ onPhoto, onPickFile }: { onPhoto: (photo: File) => void; onPickFile: () => void }) {
  const t = useTranslations("common.desktopCamera");
  const preview = useRef<HTMLVideoElement>(null);
  const alive = useRef(false);
  const [state, setState] = useState<"starting" | "ready" | "unavailable">("starting");
  const [capturing, setCapturing] = useState(false);
  const [captureFailed, setCaptureFailed] = useState(false);

  useEffect(() => {
    const video = preview.current;
    let current = true;
    let stream: MediaStream | undefined;
    const stop = (source?: MediaStream) => source?.getTracks().forEach(track => track.stop());
    alive.current = true;

    async function start() {
      try {
        if (!video) throw new Error("no camera preview");
        const source = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1600 }, height: { ideal: 1200 } },
          audio: false,
        });
        if (!current) { stop(source); return; }
        stream = source;
        video.srcObject = source;
        await video.play();
        if (current) setState("ready");
      } catch {
        stop(stream);
        if (current) setState("unavailable");
      }
    }
    void start();
    return () => {
      current = false;
      alive.current = false;
      stop(stream);
      if (video) video.srcObject = null;
    };
  }, []);

  async function capture() {
    const video = preview.current;
    if (!video || video.videoWidth <= 0 || video.videoHeight <= 0 || capturing) return;
    setCapturing(true);
    setCaptureFailed(false);
    try {
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 2048 / Math.max(video.videoWidth, video.videoHeight));
      canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("no canvas");
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", 0.86));
      if (!blob?.size) throw new Error("empty photo");
      if (alive.current) onPhoto(new File([blob], "photo.jpg", { type: "image/jpeg" }));
    } catch {
      if (alive.current) setCaptureFailed(true);
    } finally {
      if (alive.current) setCapturing(false);
    }
  }

  return (
    <>
      <div className="relative grid aspect-video place-items-center overflow-hidden rounded-lg bg-muted">
        <video ref={preview} className="size-full object-contain" playsInline muted aria-label={t("preview")} />
        {state !== "ready" && (
          <p role={state === "unavailable" ? "alert" : "status"} className="absolute inset-x-4 text-center text-sm text-muted-foreground">
            {t(state)}
          </p>
        )}
      </div>
      {captureFailed && <p role="alert" className="text-sm text-destructive">{t("captureFailed")}</p>}
      <DialogFooter>
        <DialogClose asChild><Button type="button" variant="outline">{t("cancel")}</Button></DialogClose>
        {state === "unavailable"
          ? <Button type="button" onClick={onPickFile}>{t("pickFile")}</Button>
          : <Button type="button" onClick={() => void capture()} disabled={state !== "ready" || capturing}>
              <Camera aria-hidden="true" className="size-4" />{t("capture")}
            </Button>}
      </DialogFooter>
    </>
  );
}
