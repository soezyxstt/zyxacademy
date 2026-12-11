"use client";

import { useMutation } from "@tanstack/react-query";
import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getSafeRedirectPath } from "@/lib/auth-redirect";
import { signIn } from "@/lib/auth-client";
import { PASSWORD_MAX_LENGTH, USERNAME_MAX_LENGTH } from "@/lib/auth/username-credential-policy";
import { saveLocaleSelection } from "@/lib/i18n/actions";
import { useTranslations } from "@/lib/i18n/client";
import { queryKeys } from "@/lib/query/keys";
import type { Locale } from "@/lib/i18n/locale";

export function UsernameSignInForm({ callbackURL, locale }: { callbackURL: string; locale: Locale }) {
  const t = useTranslations("auth");
  const idPrefix = useId();
  const usernameId = `${idPrefix}-username`;
  const passwordId = `${idPrefix}-password`;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { mutateAsync: saveLocaleAsync } = useMutation({
    mutationKey: queryKeys.public.locale(),
    mutationFn: (value: Locale) => saveLocaleSelection(value),
    retry: false,
    networkMode: "always",
  });
  const { mutateAsync: signInUsernameAsync } = useMutation({
    mutationKey: queryKeys.auth.mutation("sign-in-username"),
    mutationFn: (vars: { username: string; password: string }) => signIn.username(vars),
    retry: false,
    networkMode: "always",
  });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    const username = String(data.get("username") ?? "").trim();
    const password = String(data.get("password") ?? "");
    setPending(true);
    setError(null);
    try {
      await saveLocaleAsync(locale);
      const result = await signInUsernameAsync({ username, password });
      if (!result.error && result.data?.user) {
        window.location.assign(getSafeRedirectPath(callbackURL));
        return;
      }
      const { code, status } = result.error ?? {};
      if (code === "SESSION_LIMIT") setError("credentials.sessionLimit");
      else if (code === "ACCOUNT_UNAVAILABLE") setError("credentials.accountUnavailable");
      else if (status === 429) setError("credentials.rateLimited");
      else setError(status && status < 500 ? "credentials.invalidLogin" : "credentials.signInFailed");
    } catch {
      setError("networkError");
    }
    setPending(false);
  }

  return (
    <form method="post" onSubmit={submit} className="space-y-(--related-gap)">
      <div className="space-y-2">
        <Label htmlFor={usernameId} className="font-semibold">{t("credentials.username")}</Label>
        <Input id={usernameId} name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={USERNAME_MAX_LENGTH} required readOnly={pending} />
      </div>
      <div className="space-y-2">
        <Label htmlFor={passwordId} className="font-semibold">{t("credentials.password")}</Label>
        <Input id={passwordId} name="password" type="password" autoComplete="current-password" maxLength={PASSWORD_MAX_LENGTH} required readOnly={pending} />
      </div>
      {error && <p role="alert" className="text-body-sm text-destructive">{t(error)}</p>}
      <Button type="submit" className="h-11 w-full" isLoading={pending} aria-label={t("signIn")}>{t("signIn")}</Button>
    </form>
  );
}
