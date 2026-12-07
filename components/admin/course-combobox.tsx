"use client";

import * as React from "react";
import { Check, ChevronDown, Search, GraduationCap } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { MiddleTruncate } from "@/components/ui/middle-truncate";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

export interface CourseOption {
  id: string;
  title: string;
}

export interface CourseComboboxProps {
  courses: CourseOption[];
  value: string;
  onValueChange: (value: string) => void;
  className?: string;
  placeholder?: string;
  allLabel?: string;
}

export function CourseCombobox({
  courses,
  value,
  onValueChange,
  className,
  placeholder,
  allLabel,
}: CourseComboboxProps) {
  const t = useTranslations("ui");
  const effectivePlaceholder = placeholder ?? t("courseCombobox.placeholder");
  const effectiveAllLabel = allLabel ?? t("courseCombobox.allLabel");
  const [open, setOpen] = React.useState(false);
  const [search, setSearch] = React.useState("");

  const filteredCourses = React.useMemo(() => {
    if (!search.trim()) return courses;
    const q = search.toLowerCase().trim();
    return courses.filter((c) => c.title.toLowerCase().includes(q));
  }, [courses, search]);

  const selectedTitle = React.useMemo(() => {
    if (value === "all" || !value) return effectiveAllLabel;
    const match = courses.find((c) => c.id === value);
    return match ? match.title : effectivePlaceholder;
  }, [courses, value, effectiveAllLabel, effectivePlaceholder]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-controls="course-combobox-list"
          aria-label={effectivePlaceholder}
          className={cn(
            "flex h-9 w-[190px] shrink-0 items-center justify-between gap-2 rounded-md px-3 text-left text-body-sm font-medium text-foreground transition-colors hover:bg-muted data-[state=open]:bg-muted focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:ring-offset-2 focus-visible:outline-none sm:w-[220px]",
            className
          )}
        >
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <GraduationCap className="size-3.5 text-muted-foreground shrink-0" />
            <MiddleTruncate text={selectedTitle} className="min-w-0 flex-1" />
          </div>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={4}
        className="w-[240px] sm:w-[280px] p-1.5 shadow-md border-border bg-popover text-popover-foreground rounded-lg"
      >
        <div className="flex items-center gap-2 px-2 pb-1.5 pt-1 border-b border-border/60">
          <Search className="size-3.5 text-muted-foreground shrink-0" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("courseCombobox.searchPlaceholder")}
            className="w-full bg-transparent text-body-sm outline-none placeholder:text-muted-foreground"
            autoFocus
          />
        </div>

        <div id="course-combobox-list" role="listbox" className="max-h-60 overflow-y-auto py-1 space-y-0.5">
          {/* Option: Semua Mata Kuliah */}
          {(!search || effectiveAllLabel.toLowerCase().includes(search.toLowerCase())) && (
            <button
              type="button"
              onClick={() => {
                onValueChange("all");
                setOpen(false);
                setSearch("");
              }}
              className={cn(
                "relative flex w-full cursor-pointer select-none items-center justify-between rounded-md px-2.5 py-1.5 text-body-sm text-left outline-none transition-colors",
                value === "all" || !value
                  ? "bg-brand-primary/10 text-brand-primary"
                  : "hover:bg-muted text-foreground"
              )}
            >
              <MiddleTruncate text={effectiveAllLabel} className="min-w-0 flex-1" />
              {(value === "all" || !value) && (
                <Check className="size-3.5 text-brand-primary shrink-0 ml-2" />
              )}
            </button>
          )}

          {/* Filtered Courses List */}
          {filteredCourses.map((c) => {
            const isSelected = value === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  onValueChange(c.id);
                  setOpen(false);
                  setSearch("");
                }}
                className={cn(
                  "relative flex w-full cursor-pointer select-none items-center justify-between rounded-md px-2.5 py-1.5 text-body-sm text-left outline-none transition-colors",
                  isSelected
                    ? "bg-brand-primary/10 text-brand-primary"
                    : "hover:bg-muted text-foreground"
                )}
              >
                <MiddleTruncate text={c.title} className="min-w-0 flex-1" />
                {isSelected && (
                  <Check className="size-3.5 text-brand-primary shrink-0 ml-2" />
                )}
              </button>
            );
          })}

          {filteredCourses.length === 0 && search.trim() !== "" && (
            <div className="py-4 text-center text-body-sm text-muted-foreground">
              {t("courseCombobox.noResults")}
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
