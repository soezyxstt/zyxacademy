"use client";

import { OfflineSyncRuntime } from "./offline-sync-runtime";
import { useEffect } from "react";
import { useAppLocale } from "@/lib/i18n/client";
import { registerOfflineServiceWorker } from "@/lib/offline/register-sw";

export function OfflineShellRegister() {
  const { locale } = useAppLocale();

  useEffect(() => {
    void registerOfflineServiceWorker();
  }, []);

  useEffect(() => {
    const worker = navigator.serviceWorker;
    if (!worker) return;
    const rememberLocale = () => {
      if (document.visibilityState === "visible") {
        worker.controller?.postMessage({ type: "zyx-offline-locale", locale });
      }
    };
    worker.addEventListener("controllerchange", rememberLocale);
    document.addEventListener("visibilitychange", rememberLocale);
    window.addEventListener("focus", rememberLocale);
    rememberLocale();
    return () => {
      worker.removeEventListener("controllerchange", rememberLocale);
      document.removeEventListener("visibilitychange", rememberLocale);
      window.removeEventListener("focus", rememberLocale);
    };
  }, [locale]);

  return <OfflineSyncRuntime />;
}
