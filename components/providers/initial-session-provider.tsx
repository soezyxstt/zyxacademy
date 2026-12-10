"use client";

import { createContext, useContext, type ReactNode } from "react";

export type InitialSessionUser = {
  id: string;
  name: string;
  email: string;
  image?: string | null;
  role?: string | null;
  roles?: string[] | null;
};

export type InitialSessionData = {
  user: InitialSessionUser;
};

const InitialSessionContext = createContext<InitialSessionData | null>(null);

export function InitialSessionProvider({
  session,
  children,
}: {
  session: InitialSessionData | null;
  children: ReactNode;
}) {
  return (
    <InitialSessionContext.Provider value={session}>
      {children}
    </InitialSessionContext.Provider>
  );
}

export function useInitialSession(): InitialSessionData | null {
  return useContext(InitialSessionContext);
}
