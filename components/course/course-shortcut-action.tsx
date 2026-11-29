"use client";

import { useEffect, useRef, useState } from "react";
import { LoaderCircle, SquareArrowOutUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useTranslations } from "@/lib/i18n/client";
import { COURSE_SHORTCUT_SIZE, courseShortcutDesign, createCourseShortcut, getCourseShortcutPlatform, isCourseShortcutId, renderCourseShortcutIcon, type CourseShortcutPlatform, type CourseShortcutStatus } from "@/lib/native/course-shortcuts";

export function CourseShortcutAction({ courseId, title }: { courseId: string; title: string }) {
  const t = useTranslations("learning.courseShortcut");
  const [platform, setPlatform] = useState<CourseShortcutPlatform | null>(null);
  const [open, setOpen] = useState(false);
  const [outcome, setOutcome] = useState<CourseShortcutStatus | "pending" | "failed" | null>(null);
  const [previewCanvas, setPreviewCanvas] = useState<HTMLCanvasElement | null>(null);
  const iconPng = useRef("");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    if (isCourseShortcutId(courseId)) void getCourseShortcutPlatform().then(value => {
      if (active) setPlatform(value);
    });
    return () => { active = false; };
  }, [courseId]);

  useEffect(() => {
    if (!open || !previewCanvas) return;
    let active = true;
    void renderCourseShortcutIcon(previewCanvas, title, courseId).then(png => {
      if (!active) return;
      iconPng.current = png;
      setReady(Boolean(png));
    }).catch(() => { if (active) setOutcome("failed"); });
    return () => { active = false; };
  }, [open, title, courseId, previewCanvas]);

  if (!platform) return null;
  const done = outcome === "created" || outcome === "requested";
  const busy = outcome === "pending";
  const { background } = courseShortcutDesign(title, courseId);

  async function addShortcut() {
    if (!platform || !iconPng.current || busy || done) return;
    setOutcome("pending");
    try {
      setOutcome(await createCourseShortcut(platform, { courseId, label: title, iconPng: iconPng.current }));
    } catch {
      setOutcome("failed");
    }
  }

  return (
    <div className="mb-3 flex justify-end" data-course-shortcut-action>
      <Dialog open={open} onOpenChange={(value) => {
        if (busy && !value) return;
        iconPng.current = "";
        setReady(false);
        setOutcome(null);
        setOpen(value);
      }}>
        <DialogTrigger asChild>
          <Button type="button" variant="outline" size="sm">
            <SquareArrowOutUpRight aria-hidden="true" className="size-4" />
            {t("trigger")}
          </Button>
        </DialogTrigger>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t("title")}</DialogTitle>
            <DialogDescription>{t(platform === "android" ? "androidDescription" : "windowsDescription")}</DialogDescription>
          </DialogHeader>
          <div className="flex min-w-0 items-center gap-3 rounded-lg border border-border bg-muted/35 p-3">
            <canvas ref={setPreviewCanvas} width={COURSE_SHORTCUT_SIZE} height={COURSE_SHORTCUT_SIZE} aria-hidden="true"
              className="size-14 shrink-0 rounded-xl" style={{ background }} />
            <p className="min-w-0 break-words text-sm font-medium">{title}</p>
          </div>
          {outcome && outcome !== "pending" && (
            <p role={done ? "status" : "alert"} className={done ? "text-sm text-muted-foreground" : "text-sm text-destructive"}>
              {t(outcome)}
            </p>
          )}
          <DialogFooter>
            <DialogClose asChild><Button type="button" variant="outline" disabled={busy}>{t("close")}</Button></DialogClose>
            {!done && <Button type="button" disabled={!ready || busy || outcome === "unsupported"} onClick={addShortcut}>
              {busy && <LoaderCircle aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />}
              {t("confirm")}
            </Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
