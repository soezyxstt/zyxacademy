"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { useAssessmentFocus } from "@/components/navigation/assessment-focus";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { StudentAccountBoundary, isStudentSocialAccount } from "@/components/student-account-boundary";
import type { SearchItem } from "./command-menu-dialog";

const StudentProfileDialog = dynamic(
  () =>
    import("@/components/gamification/student-identity").then(
      (mod) => mod.StudentProfileDialog,
    ),
  {
    ssr: false,
    loading: () => null,
  },
);

export type { SearchItem };

export type CommandMenuContextValue = {
  open?: boolean;
  setOpen: (open: boolean) => void;
  openWithQuery: (query: string) => void;
};

const CommandMenuContext = createContext<CommandMenuContextValue | null>(null);

export function useCommandMenu() {
  const ctx = useContext(CommandMenuContext);
  if (!ctx) {
    return { open: false, setOpen: () => {}, openWithQuery: () => {} };
  }
  return ctx;
}

const CommandMenuDialog = dynamic(
  () =>
    import("./command-menu-dialog").then((mod) => mod.CommandMenuDialog),
  {
    ssr: false,
    loading: () => null,
  }
);

export function CommandMenuProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [open, setOpenState] = useState(false);
  const [initialQuery, setInitialQuery] = useState("");
  const [studentId, setStudentId] = useState<string | null>(null);
  const focused = useAssessmentFocus();
  const pathname = usePathname();
  const studentSurface = !pathname?.startsWith("/admin") && !pathname?.startsWith("/tutor");

  const setOpen = (next: boolean) => {
    setOpenState(next);
    if (!next) {
      setInitialQuery("");
    }
  };

  const openWithQuery = (query: string) => {
    setInitialQuery(query);
    setOpenState(true);
  };

  // Global Ctrl+K / Cmd+K shortcut listener
  useEffect(() => {
    if (focused) {
      setOpenState(false);
      setStudentId(null);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.key.toLowerCase() !== "k" || !(e.metaKey || e.ctrlKey)) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest?.("[data-cmdk-ignore-shortcut]")) return;
      e.preventDefault();
      setOpenState((v) => {
        if (v) setInitialQuery("");
        return !v;
      });
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [focused]);

  return (
    <CommandMenuContext.Provider value={{ open, setOpen, openWithQuery }}>
      {children}
      {!focused && open && (
        <CommandMenuDialog
          open={open}
          initialQuery={initialQuery}
          onOpenChange={setOpen}
          studentSurface={studentSurface}
          onSelectStudent={(id) => {
            if (studentSurface) {
              setOpen(false);
              setStudentId(id);
            }
          }}
        />
      )}
      {studentSurface && studentId && (
        <StudentAccountBoundary>
          {(account) =>
            isStudentSocialAccount(account) ? (
              <StudentProfileDialog
                publicId={studentId}
                open
                onOpenChange={(next) => {
                  if (!next) setStudentId(null);
                }}
              />
            ) : null
          }
        </StudentAccountBoundary>
      )}
    </CommandMenuContext.Provider>
  );
}
