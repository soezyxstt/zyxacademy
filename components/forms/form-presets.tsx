"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Bookmark, FolderOpen, Trash2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useMutation } from "@tanstack/react-query";
import { z } from "zod";
import { toast } from "@/components/ui/toast";
import { ApiError, requestJson } from "@/lib/query/http";
import { queryKeys } from "@/lib/query/keys";

export type FormPresetRecord = {
  id: string;
  name: string;
  description?: string | null;
  category: "survey" | "quiz" | "feedback" | "registration" | string;
  questions: any[];
  settings?: Record<string, any> | null;
  createdAt?: string;
};

type FormCategory = "survey" | "quiz" | "feedback" | "registration";


const formPresetRecordSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable().optional(),
  category: z.string(),
  questions: z.array(z.any()).default([]),
  settings: z.record(z.string(), z.any()).nullable().optional(),
  createdAt: z.string().optional(),
});

const listPresetsResponseSchema = z.object({
  success: z.boolean(),
  presets: z.array(formPresetRecordSchema).optional(),
});

const savePresetResponseSchema = z.object({
  success: z.boolean(),
  preset: formPresetRecordSchema.optional(),
});

const deletePresetResponseSchema = z.object({
  success: z.boolean(),
  message: z.string().optional(),
});

async function fetchPresets(): Promise<FormPresetRecord[]> {
  try {
    const data = await requestJson("/api/admin/form-presets", listPresetsResponseSchema);
    return data.success && Array.isArray(data.presets) ? data.presets : [];
  } catch {
    return [];
  }
}

export function FormPresetsDialogs({
  category,
  questions,
  settings,
  saveOpen,
  onSaveOpenChange,
  loadOpen,
  onLoadOpenChange,
  onApplyQuestions,
  onApplySettings,
}: {
  category: FormCategory;
  questions: any[];
  settings: Record<string, any>;
  saveOpen: boolean;
  onSaveOpenChange: (open: boolean) => void;
  loadOpen: boolean;
  onLoadOpenChange: (open: boolean) => void;
  onApplyQuestions: (questions: any[]) => void;
  onApplySettings: (settings: Record<string, any>) => void;
}) {
  const t = useTranslations("adminForms");
  const [presets, setPresets] = useState<FormPresetRecord[]>([]);
  const saveMutation = useMutation({
    mutationKey: queryKeys.admin.mutation("form-presets", "save"),
    mutationFn: async (body: {
      name: string;
      description?: string;
      category: FormCategory;
      questions: any[];
      settings?: Record<string, any>;
    }) =>
      requestJson("/api/admin/form-presets", savePresetResponseSchema, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    retry: false,
    networkMode: "always",
  });
  const deleteMutation = useMutation({
    mutationKey: queryKeys.admin.mutation("form-presets", "delete"),
    mutationFn: async (id: string) =>
      requestJson(`/api/admin/form-presets/${id}`, deletePresetResponseSchema, {
        method: "DELETE",
      }),
    retry: false,
    networkMode: "always",
  });
  const saving = saveMutation.isPending;
  const deletingId = deleteMutation.isPending ? (deleteMutation.variables ?? null) : null;

  const [presetName, setPresetName] = useState("");
  const [presetDescription, setPresetDescription] = useState("");
  const [presetCategory, setPresetCategory] = useState<FormCategory>(category);
  const [includeSettings, setIncludeSettings] = useState(true);

  const refresh = useCallback(async () => {
    setPresets(await fetchPresets());
  }, []);

  useEffect(() => {
    if (loadOpen) {
      refresh();
    }
  }, [loadOpen, refresh]);

  useEffect(() => {
    if (saveOpen) {
      setPresetCategory(category);
    }
  }, [saveOpen, category]);

  const handleSave = async () => {
    if (!presetName.trim()) {
      toast.error(t("presets.nameRequired"));
      return;
    }
    try {
      const data = await saveMutation.mutateAsync({
        name: presetName.trim(),
        description: presetDescription.trim() || undefined,
        category: presetCategory,
        questions,
        settings: includeSettings ? settings : undefined,
      });
      if (data.success && data.preset) {
        toast.success(t("presets.savedToast"));
        onSaveOpenChange(false);
        setPresetName("");
        setPresetDescription("");
        setPresetCategory(category);
        setIncludeSettings(true);
        refresh();
      } else {
        toast.error(t("presets.saveFailed"));
      }
    } catch (err) {
      toast.error(err instanceof ApiError ? t("presets.saveFailed") : t("presets.networkError"));
    }
  };

  const handleApply = (preset: FormPresetRecord) => {
    onApplyQuestions(preset.questions || []);
    if (preset.settings && Object.keys(preset.settings).length > 0) {
      onApplySettings(preset.settings);
    }
    onLoadOpenChange(false);
    toast.success(t("presets.appliedToast", { name: preset.name }));
  };

  const handleDelete = async (id: string) => {
    try {
      const data = await deleteMutation.mutateAsync(id);
      if (data.success) {
        setPresets((prev) => prev.filter((p) => p.id !== id));
        toast.success(t("presets.deletedToast"));
      } else {
        toast.error(t("presets.deleteFailed"));
      }
    } catch (err) {
      toast.error(err instanceof ApiError ? t("presets.deleteFailed") : t("presets.networkError"));
    }
  };

  return (
    <>
      {/* Save Preset Dialog */}
      <Dialog open={saveOpen} onOpenChange={onSaveOpenChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("presets.saveTitle")}</DialogTitle>
            <DialogDescription>
              {t("presets.saveDescription")}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="preset-name" className="text-body-sm font-semibold">
                {t("presets.name")}
              </Label>
              <Input
                id="preset-name"
                type="text"
                placeholder={t("presets.namePlaceholder")}
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                className="text-body-sm"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="preset-description" className="text-body-sm font-semibold">
                {t("presets.description")}
              </Label>
              <Textarea
                id="preset-description"
                rows={2}
                placeholder={t("presets.descriptionPlaceholder")}
                value={presetDescription}
                onChange={(e) => setPresetDescription(e.target.value)}
                className="text-body-sm resize-y"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-body-sm font-semibold">{t("presets.category")}</Label>
              <Select
                value={presetCategory}
                onValueChange={(val: any) => setPresetCategory(val)}
              >
                <SelectTrigger className="w-full text-body-sm">
                  <SelectValue placeholder={t("presets.chooseCategory")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="survey">{t("presets.survey")}</SelectItem>
                  <SelectItem value="feedback">{t("presets.feedback")}</SelectItem>
                  <SelectItem value="quiz">{t("presets.quiz")}</SelectItem>
                  <SelectItem value="registration">{t("presets.registration")}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <label className="flex items-center gap-2 rounded-lg border border-border bg-muted/20 p-3 cursor-pointer">
              <Checkbox
                checked={includeSettings}
                onCheckedChange={(checked) => setIncludeSettings(Boolean(checked))}
              />
              <span className="text-body-sm font-medium text-foreground">
                {t("presets.includeSettings")}
              </span>
            </label>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => onSaveOpenChange(false)} disabled={saving}>
              {t("presets.cancel")}
            </Button>
            <Button onClick={handleSave} disabled={saving} isLoading={saving}>
              {t("presets.saveAction")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Load Preset Dialog */}
      <Dialog open={loadOpen} onOpenChange={onLoadOpenChange}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{t("presets.loadTitle")}</DialogTitle>
            <DialogDescription>
              {t("presets.loadDescription")}
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-80 divide-y divide-border overflow-y-auto">
            {presets.length === 0 ? (
              <p className="py-3 text-body-sm text-muted-foreground">
                {t("presets.empty")}
              </p>
            ) : (
              presets.map((preset) => (
                <div
                  key={preset.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-3"
                >
                  <div className="min-w-0 flex-1 basis-36 space-y-1">
                    <p className="wrap-anywhere text-body-sm font-semibold text-foreground">{preset.name}</p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="secondary" className="bg-brand-primary/10 text-brand-primary text-body-2xs font-semibold">
                        {["survey", "feedback", "quiz", "registration"].includes(preset.category) ? t(`presets.${preset.category}`) : preset.category}
                      </Badge>
                      <span className="text-body-xs text-muted-foreground">
                        {(preset.questions || []).filter((q: any) => q && q.type !== "SECTION").length} {t("presets.questions")}
                      </span>
                      {preset.settings && Object.keys(preset.settings).length > 0 && (
                        <span className="text-body-xs text-muted-foreground">{t("presets.withSettings")}</span>
                      )}
                    </div>
                    {preset.description && (
                      <p className="wrap-anywhere text-body-xs text-muted-foreground">{preset.description}</p>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button
                      size="sm"
                      onClick={() => handleApply(preset)}
                    >
                      {t("presets.apply")}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={deletingId === preset.id}
                      isLoading={deletingId === preset.id}
                      onClick={() => handleDelete(preset.id)}
                      className="text-status-error hover:text-status-error"
                    >
                      <Trash2 className="size-3.5" aria-hidden />
                      {t("presets.delete")}
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function FormPresetsPanel({
  category,
  questions,
  settings,
  onApplyQuestions,
  onApplySettings,
}: {
  category: FormCategory;
  questions: any[];
  settings: Record<string, any>;
  onApplyQuestions: (questions: any[]) => void;
  onApplySettings: (settings: Record<string, any>) => void;
}) {
  const t = useTranslations("adminForms");
  const [saveOpen, setSaveOpen] = useState(false);
  const [loadOpen, setLoadOpen] = useState(false);

  return (
    <div className="space-y-2">
      <p className="text-body-xs font-semibold text-muted-foreground">
        {t("presets.title")}
      </p>

      <Button
        variant="outline"
        size="sm"
        className="w-full justify-start text-body-sm"
        onClick={() => setSaveOpen(true)}
      >
        <Bookmark className="size-3.5 text-brand-primary" />
        {t("presets.save")}
      </Button>

      <Button
        variant="outline"
        size="sm"
        className="w-full justify-start text-body-sm"
        onClick={() => setLoadOpen(true)}
      >
        <FolderOpen className="size-3.5 text-brand-primary" />
        {t("presets.load")}
      </Button>

      <FormPresetsDialogs
        category={category}
        questions={questions}
        settings={settings}
        saveOpen={saveOpen}
        onSaveOpenChange={setSaveOpen}
        loadOpen={loadOpen}
        onLoadOpenChange={setLoadOpen}
        onApplyQuestions={onApplyQuestions}
        onApplySettings={onApplySettings}
      />
    </div>
  );
}

export function PresetSettingsLoader({
  onApplySettings,
}: {
  onApplySettings: (settings: Record<string, any>) => void;
}) {
  const t = useTranslations("adminForms");
  const [presets, setPresets] = useState<FormPresetRecord[]>([]);

  const refresh = useCallback(async () => {
    setPresets(await fetchPresets());
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  if (presets.length === 0) return null;

  return (
    <div className="space-y-1.5">
      <Label className="text-body-sm font-semibold">{t("presets.loadSettings")}</Label>
      <Select
        value=""
        onValueChange={(id) => {
          const preset = presets.find((p) => p.id === id);
          if (preset?.settings && Object.keys(preset.settings).length > 0) {
            onApplySettings(preset.settings);
            toast.success(t("presets.settingsApplied", { name: preset.name }));
          } else {
            toast.error(t("presets.noSettings"));
          }
        }}
      >
        <SelectTrigger className="w-full text-body-sm">
          <SelectValue placeholder={t("presets.settingsPlaceholder")} />
        </SelectTrigger>
        <SelectContent>
          {presets.map((preset) => (
            <SelectItem key={preset.id} value={preset.id}>
              {preset.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p className="text-body-xs text-muted-foreground">
        {t("presets.settingsHelp")}
      </p>
    </div>
  );
}
