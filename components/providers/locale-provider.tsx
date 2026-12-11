"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { QueryClientContext, useMutation } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { mirrorResolvedAccountLocaleCookie, saveLocaleSelection } from "@/lib/i18n/actions";
import { loadMessages } from "@/lib/i18n/catalogs";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/locale";
import { queryKeys } from "@/lib/query/keys";
import type { MessageCatalog } from "@/lib/i18n/catalogs";

type LocaleContextValue = {
  locale: Locale;
  setLocale: (locale: Locale) => Promise<boolean>;
  isPending: boolean;
  error: string | null;
};

type LocaleMessagesInternalValue = {
  locale: Locale;
  messages: Record<string, MessageCatalog>;
  registerNamespaces: (namespaces: readonly string[]) => () => void;
};

const LocaleContext = createContext<LocaleContextValue | null>(null);
const LocaleMessagesInternalContext = createContext<LocaleMessagesInternalValue | null>(null);
const CROSS_TAB_LOCALE_KEY = "zyx-locale-selection";

type LocaleProviderProps = {
  children: React.ReactNode;
  initialLocale: Locale;
  initialMessages: Record<string, MessageCatalog>;
  accountPreference?: Locale | null;
  persistLocale?: (locale: Locale) => Promise<{ success: boolean }>;
};

function LocaleProviderWithMutation(props: LocaleProviderProps) {
  const persist = props.persistLocale ?? saveLocaleSelection;
  const { mutateAsync } = useMutation({
    mutationKey: queryKeys.public.locale(),
    mutationFn: (nextLocale: Locale) => persist(nextLocale),
    retry: false,
    networkMode: "always",
  });
  const persistLocale = useCallback((nextLocale: Locale) => mutateAsync(nextLocale), [mutateAsync]);
  return <LocaleProviderCore {...props} persistLocale={persistLocale} />;
}

export function LocaleProvider(props: LocaleProviderProps) {
  const queryClient = useContext(QueryClientContext);
  if (!queryClient) return <LocaleProviderCore {...props} />;
  return <LocaleProviderWithMutation {...props} />;
}

function LocaleProviderCore({
  children,
  initialLocale,
  initialMessages,
  accountPreference = null,
  persistLocale = saveLocaleSelection,
}: LocaleProviderProps) {
  const [locale, setLocaleState] = useState(initialLocale);
  const [messages, setMessages] = useState(initialMessages);
  const [error, setError] = useState<string | null>(null);
  const [isTransitionPending, startTransition] = useTransition();
  const [isSaving, setIsSaving] = useState(false);
  const requestInProgress = useRef(false);
  const lastServerProps = useRef({ locale: initialLocale, messages: initialMessages });
  const namespaceCountsRef = useRef<Map<string, number>>(new Map());

  const registerNamespaces = useCallback((namespaces: readonly string[]) => {
    const counts = namespaceCountsRef.current;
    for (const ns of namespaces) {
      counts.set(ns, (counts.get(ns) ?? 0) + 1);
    }
    return () => {
      for (const ns of namespaces) {
        const next = (counts.get(ns) ?? 1) - 1;
        if (next <= 0) counts.delete(ns);
        else counts.set(ns, next);
      }
    };
  }, []);

  const activeNamespaceList = useCallback(() => {
    const set = new Set<string>(Object.keys(lastServerProps.current.messages));
    for (const ns of namespaceCountsRef.current.keys()) set.add(ns);
    return set.size > 0 ? [...set] : undefined;
  }, []);

  useEffect(() => {
    const propsChanged = lastServerProps.current.locale !== initialLocale
      || lastServerProps.current.messages !== initialMessages;
    if (!propsChanged) return;
    lastServerProps.current = { locale: initialLocale, messages: initialMessages };
    if (initialLocale !== locale) {
      setLocaleState(initialLocale);
      document.documentElement.lang = initialLocale;
      setError(null);
    }
    setMessages(initialMessages);
  }, [initialLocale, initialMessages, locale]);

  useEffect(() => {
    if (!accountPreference) return;
    const currentCookie = document.cookie.split(";").map((item) => item.trim())
      .find((item) => item.startsWith("zyx_locale="))?.split("=", 2)[1];
    if (currentCookie === accountPreference) return;
    void mirrorResolvedAccountLocaleCookie(accountPreference);
  }, [accountPreference]);

  const applyLocale = useCallback(async (nextLocale: Locale, suppliedMessages?: Record<string, MessageCatalog>) => {
    const nextMessages = suppliedMessages ?? await loadMessages(nextLocale, activeNamespaceList());
    startTransition(() => {
      setMessages(nextMessages);
      setLocaleState(nextLocale);
    });
    document.documentElement.lang = nextLocale;
  }, [activeNamespaceList]);

  const setLocale = useCallback(async (nextLocale: Locale) => {
    if (nextLocale === locale || requestInProgress.current) return nextLocale === locale;
    setError(null);
    requestInProgress.current = true;
    setIsSaving(true);
    try {
      const nextMessages = await loadMessages(nextLocale, activeNamespaceList());
      const result = await persistLocale(nextLocale);
      if (!result.success) {
        setError(locale === "en" ? "Your language was not saved. Try again." : "Bahasa belum tersimpan. Coba lagi.");
        return false;
      }
      await applyLocale(nextLocale, nextMessages);
      try {
        localStorage.setItem(CROSS_TAB_LOCALE_KEY, `${nextLocale}:${Date.now()}`);
      } catch {
        // Cross-tab updates are a convenience; the current tab is already consistent.
      }
      return true;
    } catch {
      setError(locale === "en" ? "Your language was not saved. Try again." : "Bahasa belum tersimpan. Coba lagi.");
      return false;
    } finally {
      requestInProgress.current = false;
      setIsSaving(false);
    }
  }, [activeNamespaceList, applyLocale, locale, persistLocale]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== CROSS_TAB_LOCALE_KEY || !event.newValue) return;
      const nextLocale = event.newValue.split(":", 1)[0];
      if (nextLocale === "id" || nextLocale === "en") void applyLocale(nextLocale);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [applyLocale]);

  const contextValue = useMemo(() => ({
    locale,
    setLocale,
    isPending: isSaving || isTransitionPending,
    error,
  }), [locale, setLocale, isSaving, isTransitionPending, error]);

  const internalValue = useMemo(() => ({
    locale,
    messages,
    registerNamespaces,
  }), [locale, messages, registerNamespaces]);

  return (
    <LocaleContext.Provider value={contextValue}>
      <LocaleMessagesInternalContext.Provider value={internalValue}>
        <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
          {children}
        </NextIntlClientProvider>
      </LocaleMessagesInternalContext.Provider>
    </LocaleContext.Provider>
  );
}

/**
 * Merges route-group i18n namespaces into the active NextIntlClientProvider
 * without shipping every surface's JSON dictionary in the root layout payload.
 */
export function LocaleMessagesScope({
  children,
  initialLocale,
  messages: scopedMessages,
}: {
  children: React.ReactNode;
  initialLocale: Locale;
  messages: Record<string, MessageCatalog>;
}) {
  const parent = useContext(LocaleMessagesInternalContext);
  const namespacesKey = Object.keys(scopedMessages).sort().join(",");
  const [clientLoaded, setClientLoaded] = useState<{ locale: Locale; messages: Record<string, MessageCatalog> } | null>(null);

  useEffect(() => {
    if (!parent || !namespacesKey) return;
    return parent.registerNamespaces(namespacesKey.split(","));
  }, [parent, namespacesKey]);

  const activeLocale = parent?.locale ?? initialLocale;

  // Fallback load if a new scope mounts after the user switched locale on the client
  // and its namespaces were not yet loaded into the root provider.
  useEffect(() => {
    if (!parent || activeLocale === initialLocale || !namespacesKey) return;
    const missing = namespacesKey.split(",").filter((ns) => !(ns in parent.messages));
    if (missing.length === 0) return;
    let cancelled = false;
    void loadMessages(activeLocale, missing).then((loaded) => {
      if (!cancelled) setClientLoaded({ locale: activeLocale, messages: loaded });
    });
    return () => { cancelled = true; };
  }, [parent, activeLocale, initialLocale, namespacesKey]);

  const mergedMessages = useMemo(() => {
    const base = parent?.messages ?? {};
    if (activeLocale === initialLocale) {
      return { ...base, ...scopedMessages };
    }
    if (clientLoaded && clientLoaded.locale === activeLocale) {
      return { ...base, ...clientLoaded.messages };
    }
    return base;
  }, [parent?.messages, activeLocale, initialLocale, scopedMessages, clientLoaded]);

  const nestedInternalValue = useMemo<LocaleMessagesInternalValue | null>(() => {
    if (!parent) return null;
    return {
      locale: activeLocale,
      messages: mergedMessages,
      registerNamespaces: parent.registerNamespaces,
    };
  }, [parent, activeLocale, mergedMessages]);

  return (
    <LocaleMessagesInternalContext.Provider value={nestedInternalValue}>
      <NextIntlClientProvider locale={activeLocale} messages={mergedMessages} timeZone="UTC">
        {children}
      </NextIntlClientProvider>
    </LocaleMessagesInternalContext.Provider>
  );
}

export function useAppLocale(): LocaleContextValue {
  const context = useContext(LocaleContext);
  if (!context) {
    return {
      locale: DEFAULT_LOCALE,
      setLocale: async () => false,
      isPending: false,
      error: null,
    };
  }
  return context;
}
