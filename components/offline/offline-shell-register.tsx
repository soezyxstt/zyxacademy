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
      worker.controller?.postMessage({ type: "zyx-offline-locale", locale });
    };
    worker.addEventListener("controllerchange", rememberLocale);
    rememberLocale();
    return () => worker.removeEventListener("controllerchange", rememberLocale);
  }, [locale]);

  return <OfflineSyncRuntime />;
}
