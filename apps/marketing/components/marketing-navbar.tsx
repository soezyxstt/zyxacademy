"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowDownToLine, ArrowUpRight, Menu, X } from "lucide-react";
import { Button } from "@zyx/components/ui/button";
import { Logo } from "@zyx/components/logo";
import { ThemeToggle } from "@zyx/components/theme-toggle";
import { useAppLocale, useTranslations } from "../lib/i18n-client";
import { LanguageMenu } from "@zyx/components/language-menu";
import { localizedPublicPath } from "@zyx/lib/public-locale-routes";
import { cn } from "@zyx/lib/utils";
import { getLmsUrl } from "../lib/env";

const links = [
  ["nav.plans", "/plans"],
  ["nav.about", "/about"],
  ["nav.testimonials", "/testimonial"],
  ["nav.blog", "/blog"],
] as const;

export function MarketingNavbar() {
  const t = useTranslations("marketing");
  const pathname = usePathname();
  const { locale } = useAppLocale();
  const hrefFor = (path: string) => localizedPublicPath(locale, path) ?? path;
  const lmsUrl = getLmsUrl();
  const signInLabel = locale === "en" ? "Sign in" : "Masuk";
  const signUpLabel = locale === "en" ? "Sign up" : "Daftar";
  const [open, setOpen] = useState(false);
  const [desktopNav, setDesktopNav] = useState(false);
  const [navSynced, setNavSynced] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const header = useRef<HTMLElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);
  useEffect(() => {
    const query = window.matchMedia("(min-width: 1024px)");
    const sync = () => {
      setDesktopNav(query.matches);
      setNavSynced(true);
      if (query.matches) setOpen(false);
    };
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);
  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector("a")?.focus();
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        setOpen(false);
        toggle.current?.focus();
      }
    };
    const outside = (e: Event) => {
      if (e.target instanceof Element && !header.current?.contains(e.target) && !e.target.closest('[role="menu"], [role="dialog"]')) setOpen(false);
    };
    window.addEventListener("keydown", escape);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      window.removeEventListener("keydown", escape);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [open]);

  const signInButton = (
    <Button variant="outline" asChild className="h-10 shrink-0 px-4 no-underline! max-lg:flex-1">
      <a href={`${lmsUrl}/sign-in`} onClick={() => setOpen(false)}>
        {signInLabel}
      </a>
    </Button>
  );
  const signUpButton = (
    <Button variant="marketingPrimary" asChild className="h-10 shrink-0 px-4 no-underline! max-lg:flex-1">
      <a href={`${lmsUrl}/sign-up`} onClick={() => setOpen(false)}>
        {signUpLabel}
      </a>
    </Button>
  );
  const downloadButton = (
    <Button variant="marketingPrimary" asChild className="h-10 gap-2 px-4 no-underline! max-lg:mb-1 max-lg:h-14 max-lg:w-full max-lg:justify-between max-lg:px-5">
      <Link href={hrefFor("/download")} onClick={() => setOpen(false)}>
        {t("nav.download")}
        <ArrowDownToLine aria-hidden />
      </Link>
    </Button>
  );

  return (
    <header ref={header} className="fixed inset-x-0 top-0 z-50 h-(--marketing-navbar-height) border-b border-border/70 bg-background/95 backdrop-blur-md">
      <div
        aria-hidden="true"
        className={cn(
          "fixed inset-x-0 top-full -z-10 h-dvh bg-black/25 lg:hidden transition-opacity duration-200 motion-reduce:transition-none",
          open ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none",
        )}
        onClick={() => {
          setOpen(false);
          toggle.current?.focus();
        }}
      />
      <nav aria-label={t("nav.primary")} className="marketing-container flex h-full items-center justify-between gap-2 lg:justify-start lg:gap-0">
        <Link href={hrefFor("/")} onClick={() => setOpen(false)} aria-label={t("nav.homeBrand")} className="flex min-h-10 shrink-0 items-center">
          <Logo className="[--logo-height:0.95rem] sm:[--logo-height:1.15rem]" />
        </Link>
        <div
          id="mobile-navigation"
          ref={panel}
          aria-hidden={open || desktopNav || !navSynced ? undefined : true}
          inert={!open && !desktopNav && navSynced}
          className={cn(
            "flex-col lg:contents",
            "max-lg:absolute max-lg:inset-x-0 max-lg:top-full max-lg:max-h-[calc(100dvh-var(--marketing-navbar-height))] max-lg:overflow-y-auto max-lg:overscroll-contain max-lg:border-b max-lg:border-border max-lg:bg-background max-lg:px-5 max-lg:pb-4 max-lg:shadow-lg",
            "max-lg:transition-[opacity,transform,translate,visibility] max-lg:duration-200 max-lg:ease-[var(--ease-out)] motion-reduce:max-lg:transition-[opacity,visibility] motion-reduce:max-lg:duration-150",
            open ? "flex max-lg:visible max-lg:translate-y-0 max-lg:opacity-100" : "flex max-lg:pointer-events-none max-lg:invisible max-lg:-translate-y-1 max-lg:opacity-0 motion-reduce:max-lg:translate-y-0",
          )}
        >
          <ul className="flex flex-col lg:mx-auto lg:flex-row lg:items-center lg:gap-5 xl:gap-6">
            {links.map(([key, path]) => (
              <li key={path} className="max-lg:border-b max-lg:border-border">
                <Link
                  href={hrefFor(path)}
                  onClick={() => setOpen(false)}
                  aria-current={pathname === hrefFor(path) || pathname === path ? "page" : undefined}
                  className="flex min-h-14 select-none items-center justify-between text-body-base font-medium no-underline! hover:text-primary active:bg-muted/60 aria-[current=page]:text-primary lg:min-h-10 lg:text-body-sm"
                >
                  {t(key)}
                  <ArrowUpRight className="size-4 text-muted-foreground lg:hidden" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
          <div className="flex items-center gap-1 max-lg:flex-wrap max-lg:pt-4">
            {!desktopNav && downloadButton}
            {!desktopNav && (
              <div className="flex w-full gap-2 pt-2">
                {signInButton}
                {signUpButton}
              </div>
            )}
            <div className="flex items-center gap-1 lg:mr-2 lg:border-r lg:border-border lg:pr-3">
              <LanguageMenu />
              <ThemeToggle />
            </div>
            {desktopNav && downloadButton}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-0.5 sm:gap-1 lg:ml-2">
          <div className="hidden items-center gap-2 lg:flex">
            {signInButton}
            {signUpButton}
          </div>
          <Button
            ref={toggle}
            variant="ghost"
            size="icon"
            className="size-10 lg:hidden"
            aria-expanded={open}
            aria-controls="mobile-navigation"
            aria-label={t(open ? "nav.closeMenu" : "nav.openMenu")}
            onClick={() => setOpen(!open)}
          >
            {open ? <X aria-hidden /> : <Menu aria-hidden />}
          </Button>
        </div>
      </nav>
    </header>
  );
}
