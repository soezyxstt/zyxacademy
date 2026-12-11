"use client";

import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { setUsernameCredential } from "@/app/(student)/settings/username-credential-actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/components/ui/toast";
import { authClient } from "@/lib/auth-client";
import { CREDENTIAL_ACCOUNT_HEADER, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, USERNAME_MAX_LENGTH, USERNAME_MIN_LENGTH, USERNAME_PATTERN } from "@/lib/auth/username-credential-policy";
import { useTranslations } from "@/lib/i18n/client";
import { queryKeys } from "@/lib/query/keys";

export function UsernameCredentials({ accountId, initialUsername, verified }: { accountId: string; initialUsername?: string | null; verified: boolean }) {
  const t = useTranslations("auth.credentials");
  const [username, setUsername] = useState(initialUsername);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const title = username ? t("changePassword") : t("setUp");
  const changePasswordMutation = useMutation({
    mutationKey: queryKeys.auth.mutation("change-password", accountId),
    mutationFn: (input: { currentPassword: string; newPassword: string }) =>
      authClient.changePassword({
        currentPassword: input.currentPassword,
        newPassword: input.newPassword,
        fetchOptions: { headers: { [CREDENTIAL_ACCOUNT_HEADER]: accountId } },
      }),
    retry: false,
    networkMode: "always",
  });
  const setUsernameMutation = useMutation({
    mutationKey: queryKeys.auth.mutation("set-username", accountId),
    mutationFn: (formData: FormData) => setUsernameCredential(accountId, formData),
    retry: false,
    networkMode: "always",
  });
  const pending = changePasswordMutation.isPending || setUsernameMutation.isPending;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    setError(null);
    try {
      if (username) {
        const { error } = await changePasswordMutation.mutateAsync({
          currentPassword: String(form.get("currentPassword") ?? ""),
          newPassword: String(form.get("password") ?? ""),
        });
        if (error) {
          const key = {
            CREDENTIAL_ACCOUNT_CHANGED: "accountChanged",
            INVALID_PASSWORD: "invalidCurrentPassword",
          }[error.code ?? ""];
          setError(key ?? (error.status === 429 ? "rateLimited" : "saveFailed"));
          return;
        }
        toast.success(t("passwordChanged"));
      } else {
        const result = await setUsernameMutation.mutateAsync(form);
        if (result.status !== "saved" && result.status !== "alreadySet") {
          setError(result.status);
          return;
        }
        setUsername(result.username);
        if (result.status === "saved") toast.success(t("saved"));
        void authClient.getSession({ query: { disableCookieCache: true } }).catch(() => undefined);
      }
      setOpen(false);
    } catch {
      setError("saveFailed");
    }
  }

  if (!verified) return null;
  return (
    <section className="flex flex-wrap items-center justify-between gap-2 border-b border-border/40 pb-3">
      <div className="min-w-0">
        <h2 className="font-heading text-body-base font-bold">{t("title")}</h2>
        {username && <p className="break-words text-body-sm text-muted-foreground">{username}</p>}
      </div>
      <Dialog open={open} onOpenChange={(next) => {
        if (pending) return;
        setError(null);
        setOpen(next);
      }}>
        <DialogTrigger asChild><Button variant="outline">{title}</Button></DialogTrigger>
        <DialogContent aria-describedby={undefined} onInteractOutside={(event) => { if (pending) event.preventDefault(); }}>
          <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
          <form method="post" onSubmit={submit} className="space-y-(--related-gap)">
            {username ? (
              <div className="space-y-2">
                <input name="username" type="hidden" autoComplete="username" value={username} />
                <Label htmlFor="current-credential-password" className="font-semibold">{t("currentPassword")}</Label>
                <Input id="current-credential-password" name="currentPassword" type="password" autoComplete="current-password" required maxLength={PASSWORD_MAX_LENGTH} readOnly={pending} />
              </div>
            ) : (
              <div className="space-y-2">
                <Label htmlFor="new-credential-username" className="font-semibold">{t("username")}</Label>
                <Input id="new-credential-username" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} minLength={USERNAME_MIN_LENGTH} maxLength={USERNAME_MAX_LENGTH} pattern={USERNAME_PATTERN} aria-describedby="credential-username-rule" required readOnly={pending} />
                <p id="credential-username-rule" className="text-body-xs text-muted-foreground">{t("usernameRule", { min: USERNAME_MIN_LENGTH, max: USERNAME_MAX_LENGTH })}</p>
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="new-credential-password" className="font-semibold">{username ? t("newPassword") : t("password")}</Label>
              <Input id="new-credential-password" name="password" type="password" autoComplete="new-password" minLength={PASSWORD_MIN_LENGTH} maxLength={PASSWORD_MAX_LENGTH} aria-describedby="credential-password-rule" required readOnly={pending} />
              <p id="credential-password-rule" className="text-body-xs text-muted-foreground">{t("passwordRule", { min: PASSWORD_MIN_LENGTH, max: PASSWORD_MAX_LENGTH })}</p>
            </div>
            {error && <p role="alert" className="text-body-sm text-destructive">{t(error)}</p>}
            <DialogFooter>
              <Button type="submit" isLoading={pending} aria-label={t("save")}>{t("save")}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
