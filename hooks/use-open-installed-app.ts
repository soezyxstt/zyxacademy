"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { showsInstalledAndroidAppAction } from "@/lib/native/android-app-registration";
import { buildOpenInstalledAppHref, detectInstalledZyxAndroidApp } from "@/lib/native/installed-app";

let currentDocumentDetection: ReturnType<typeof detectInstalledZyxAndroidApp> | undefined;

export function useOpenInstalledAppHref() {
  const pathname = usePathname();
  const [result, setResult] = useState<Awaited<ReturnType<typeof detectInstalledZyxAndroidApp>>>(null);
  useEffect(() => {
    if (!showsInstalledAndroidAppAction(window.location.origin)) return;
    let live = true;
    const sync = () => {
      currentDocumentDetection ??= detectInstalledZyxAndroidApp();
      void currentDocumentDetection.then(app => { if (live) setResult(app); });
    };
    const resume = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      currentDocumentDetection = undefined;
      sync();
    };
    sync();
    window.addEventListener("pageshow", resume);
    return () => { live = false; window.removeEventListener("pageshow", resume); };
  }, []);
  if (!result || typeof window === "undefined") return null;
  return buildOpenInstalledAppHref(window.location.origin, pathname ?? "/", result);
}
