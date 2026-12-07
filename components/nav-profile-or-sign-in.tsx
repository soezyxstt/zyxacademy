"use client";

import Link from "next/link";
import { LogOut, SlidersHorizontal, User, LayoutDashboard, GraduationCap, ShieldCheck } from "lucide-react";
import { DropdownMenu } from "radix-ui";

import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { signOut, useSession } from "@/lib/auth-client";
import { cn } from "@/lib/utils";
import { withAuthLocale } from "@/lib/i18n/auth-locale-url";
import { useAppLocale, useTranslations } from "@/lib/i18n/client";
import { MiddleTruncate } from "@/components/ui/middle-truncate";

type NavProfileOrSignInProps = {
  variant?: "toolbar" | "sheet" | "marketing";
  callbackURL?: string;
  onNavigate?: () => void;
  onLinkNavigate?: (event: { preventDefault: () => void }, href: string) => void;
  /** Set false for contexts (e.g. admin bar) where Sign In must not appear. */
  showSignIn?: boolean;
};

export function NavProfileOrSignIn({
  variant = "toolbar",
  callbackURL = "/dashboard",
  onNavigate,
  onLinkNavigate,
  showSignIn = true,
}: NavProfileOrSignInProps) {
  const t = useTranslations("marketing");
  const account = useTranslations("common");
  const { locale } = useAppLocale();
  const { data: session, isPending } = useSession();
  const sheet = variant === "sheet";
  const marketing = variant === "marketing";

  if (isPending) {
    if (!showSignIn) return null;
    return (
      <div
        className={cn(
          sheet ? "bg-muted/60 h-18 w-full shrink-0 animate-pulse rounded-xl" : "",
          !sheet &&
            cn(
              "bg-muted/60 shrink-0 animate-pulse rounded-lg",
              marketing ? "size-9" : "size-10 xl:h-10 xl:w-28"
            )
        )}
        aria-hidden
      />
    );
  }

  if (session?.user) {
    const name = session.user.name?.trim();
    const email = session.user.email;
    const label = name || email?.split("@")[0] || t("nav.account");

    const userWithRoles = session.user as { role?: string | null; roles?: string[] | null };
    const roles = Array.isArray(userWithRoles.roles) ? userWithRoles.roles : [];
    const isAdmin = userWithRoles.role === "admin" || roles.includes("admin");
    const isTutor = userWithRoles.role === "teacher" || userWithRoles.role === "tutor" || roles.includes("teacher") || roles.includes("tutor");

    return (
      <div className={cn("flex shrink-0 items-center gap-1 sm:gap-1.5", sheet && "w-full")}>
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <Button
              aria-label={account("accountNamed", { name: label })}
              data-testid="nav-profile-trigger"
              variant="ghost"
              className={cn(
                "text-foreground gap-2 rounded-lg hover:bg-muted cursor-pointer",
                sheet
                  ? "min-h-14 w-full min-w-0 justify-start border border-border px-3 py-2 text-left"
                  : marketing ? "size-9 rounded-full p-0"
                  : "h-10 w-10 max-w-[11rem] min-w-0 shrink-0 overflow-hidden xl:w-44 xl:justify-start xl:gap-2 xl:px-2 max-xl:size-10 max-xl:justify-center max-xl:border max-xl:border-border/60 max-xl:p-0 max-xl:shadow-none max-xl:hover:border-border max-xl:hover:bg-muted/80"
              )}
            >
              {marketing ? (
                <Avatar className="size-8">
                  <AvatarImage src={session.user.image ?? undefined} alt="" referrerPolicy="no-referrer" />
                  <AvatarFallback>{label.charAt(0).toUpperCase()}</AvatarFallback>
                </Avatar>
              ) : session.user.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={session.user.image}
                  alt={label}
                  decoding="async"
                  width={32}
                  height={32}
                  className={cn("border-border shrink-0 rounded-full border object-cover", sheet ? "size-10" : "max-xl:size-9 max-xl:border-0 xl:size-8")}
                  referrerPolicy="no-referrer"
                />
              ) : (
                <span className={cn("bg-muted border-border flex shrink-0 items-center justify-center rounded-full border", sheet ? "size-10" : "max-xl:size-9 xl:size-8")}>
                  <User className="text-muted-foreground size-4" aria-hidden />
                </span>
              )}
              {!marketing && <span className={cn("min-w-0 flex-1 overflow-hidden text-body-sm font-medium", !sheet && "hidden xl:block")}>
                <MiddleTruncate text={label} className="w-full" />
                {sheet && email && <span className="block truncate text-body-xs font-normal text-muted-foreground">{email}</span>}
              </span>}
            </Button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              sideOffset={6}
              align={sheet ? "start" : "end"}
              side={sheet ? "top" : "bottom"}
              className="border-border bg-popover text-popover-foreground z-50 min-w-44 rounded-xl border p-1 shadow-lg data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-[0.97] data-[state=closed]:duration-[140ms]"
            >
              <DropdownMenu.Item
                asChild
                className="hover:bg-accent hover:text-accent-foreground data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-body-sm outline-none"
              >
                <Link href="/settings" prefetch={false} onNavigate={event => onLinkNavigate?.(event, "/settings")}>
                  <SlidersHorizontal className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span>{account("preferences")}</span>
                </Link>
              </DropdownMenu.Item>
              <DropdownMenu.Item
                asChild
                className="hover:bg-accent hover:text-accent-foreground data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-body-sm outline-none"
              >
                <Link href="/dashboard" prefetch={false} onNavigate={event => onLinkNavigate?.(event, "/dashboard")}>
                  <LayoutDashboard className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span>{account("studentDashboard")}</span>
                </Link>
              </DropdownMenu.Item>
              {(isTutor || isAdmin) && (
                <DropdownMenu.Item
                  asChild
                  className="hover:bg-accent hover:text-accent-foreground data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-body-sm outline-none"
                >
                  <Link href="/tutor" prefetch={false} onNavigate={event => onLinkNavigate?.(event, "/tutor")}>
                    <GraduationCap className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    <span>{account("tutorPanel")}</span>
                  </Link>
                </DropdownMenu.Item>
              )}
              {isAdmin && (
                <DropdownMenu.Item
                  asChild
                  className="hover:bg-accent hover:text-accent-foreground data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-body-sm outline-none"
                >
                  <Link href="/admin" prefetch={false} onNavigate={event => onLinkNavigate?.(event, "/admin")}>
                    <ShieldCheck className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    <span>{account("adminPanel")}</span>
                  </Link>
                </DropdownMenu.Item>
              )}
              <DropdownMenu.Separator className="bg-border my-1 h-px" />
              <DropdownMenu.Item
                className="hover:bg-destructive/10 text-status-error focus:bg-destructive/10 flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-body-sm outline-none"
                onSelect={() => {
                  void (async () => {
                    await signOut();
                    onNavigate?.();
                  })();
                }}
              >
                <LogOut className="size-4 shrink-0" aria-hidden />
                <span>{t("nav.signOut")}</span>
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </div>
    );
  }

  if (!showSignIn) return null;

  const next = callbackURL === "/dashboard" ? "" : `?${new URLSearchParams({ next: callbackURL })}`;
  const href = withAuthLocale(`/sign-in${next}`, locale);
  return (
    <Button
      asChild
      variant={marketing ? "outline" : "default"}
      className={cn(
        "shrink-0 no-underline!",
        sheet
          ? "h-11 w-full rounded-xl"
          : marketing ? "h-10 px-3"
          : "h-10 px-4 max-lg:hidden"
      )}
    >
      <Link href={href} prefetch={false} onNavigate={event => {
        onNavigate?.();
        onLinkNavigate?.(event, href);
      }}>{t("nav.signIn")}</Link>
    </Button>
  );
}
