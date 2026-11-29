"use client";

import { useEffect, useState } from "react";
import { Switch } from "@/components/ui/switch";
import { useTranslations } from "@/lib/i18n/client";
import { getTauri } from "@/lib/native/runtime";

export function DesktopBackgroundNotifications() {
  const t = useTranslations("common.desktopBackgroundNotifications");
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    if (/Windows/i.test(navigator.userAgent)) {
      void getTauri()?.core?.invoke?.<boolean>("get_desktop_background_notifications")
        .then(value => { if (active && typeof value === "boolean") setEnabled(value); })
        .catch(() => { /* A build without this bridge keeps its previous UI. */ });
    }
    return () => { active = false; };
  }, []);

  if (enabled === null) return null;
  async function toggle(value: boolean) {
    if (saving) return;
    setSaving(true);
    setError(false);
    try {
      const saved = await getTauri()?.core?.invoke?.<boolean>("set_desktop_background_notifications", { enabled: value });
      if (typeof saved !== "boolean" || saved !== value) throw new Error("background preference not saved");
      setEnabled(saved);
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-2 border-t border-border pt-3">
      <label className="flex items-start justify-between gap-3">
        <span className="min-w-0">
          <span className="block text-body-sm font-medium">{t("label")}</span>
          <span className="mt-0.5 block text-body-xs text-muted-foreground">{t("description")}</span>
        </span>
        <Switch checked={enabled} disabled={saving} onCheckedChange={(value) => void toggle(value)} />
      </label>
      {error && <p role="alert" className="text-body-xs text-destructive">{t("failed")}</p>}
    </div>
  );
}
