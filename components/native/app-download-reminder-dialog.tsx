"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { closeDialogsThen } from "@/hooks/use-dialog-history";
import { useTranslations } from "@/lib/i18n/client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export function AppDownloadReminderDialog({
  onClose,
}: {
  onClose: () => void;
}) {
  const router = useRouter();
  const t = useTranslations("student.preferences");

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("appIntroTitle")}</DialogTitle>
          <DialogDescription>{t("appIntroDescription")}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("appIntroLater")}
          </Button>
          <Button asChild>
            <Link
              href="/download"
              onNavigate={(event) => {
                event.preventDefault();
                closeDialogsThen(onClose, () => router.push("/download"));
              }}
            >
              {t("downloadApp")}
            </Link>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
