"use client";

import { createContext, useCallback, useContext, useLayoutEffect, useState, type ReactNode } from "react";

const Focused = createContext(false);
const Register = createContext<() => () => void>(() => () => {});

/** Scope focus to the mounted student shell, not a path shared by attempts and results. */
export function AssessmentFocusProvider({ children }: { children: ReactNode }) {
  const [count, setCount] = useState(0);
  const register = useCallback(() => {
    setCount(n => n + 1);
    return () => setCount(n => n - 1);
  }, []);
  return <Register.Provider value={register}><Focused.Provider value={count > 0}>{children}</Focused.Provider></Register.Provider>;
}

export function useActiveAssessment(active: boolean) {
  const register = useContext(Register);
  useLayoutEffect(() => {
    if (active) return register();
  }, [active, register]);
}

export function useAssessmentFocus() {
  return useContext(Focused);
}
