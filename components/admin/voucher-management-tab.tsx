"use client";

import { VoucherListSkeleton } from "@/components/admin/content-loading-skeletons";

import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query/keys";
import { useTranslations } from "next-intl";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  MoreVertical,
  Plus,
  Power,
  RefreshCw,
  Tag,
  Ticket,
  Trash2,
} from "lucide-react";
import { AdminConfirmDialog } from "@/components/admin/confirm-dialog";
import { AdminSectionTitle } from "@/components/admin/section-title";
import { AdminEmptyState, AdminErrorState } from "@/components/admin/state-panels";
import { AdminTable, AdminTableHead } from "@/components/admin/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AdminIconAction } from "@/components/admin/icon-action";
import { FormattedDate } from "@/components/ui/formatted-date";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { daysFrom, formatIsoDateUtc } from "@/lib/date-utils";
import {
  createDiscountVoucher,
  deleteDiscountVoucher,
  getDiscountVouchers,
  toggleDiscountVoucherStatus,
  type DiscountVoucherItem,
} from "@/app/(admin)/admin/pricing/actions";

function getDefaultExpiryDate(): string {
  return formatIsoDateUtc(daysFrom(30));
}

export function VoucherManagementTab({
  onVouchersUpdated,
}: {
  onVouchersUpdated?: () => void;
}) {
  const t = useTranslations("adminMedia");
  const [vouchers, setVouchers] = useState<DiscountVoucherItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadedAt, setLoadedAt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const fetchSequenceRef = useRef(0);

  const createVoucherMutation = useMutation({
    mutationKey: queryKeys.admin.mutation("pricing", "createDiscountVoucher"),
    mutationFn: (input: Parameters<typeof createDiscountVoucher>[0]) => createDiscountVoucher(input),
    retry: false,
    networkMode: "always",
  });
  const toggleVoucherMutation = useMutation({
    mutationKey: queryKeys.admin.mutation("pricing", "toggleDiscountVoucherStatus"),
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      toggleDiscountVoucherStatus(id, isActive),
    retry: false,
    networkMode: "always",
  });
  const deleteVoucherMutation = useMutation({
    mutationKey: queryKeys.admin.mutation("pricing", "deleteDiscountVoucher"),
    mutationFn: (id: string) => deleteDiscountVoucher(id),
    retry: false,
    networkMode: "always",
  });
  const isPending = createVoucherMutation.isPending || toggleVoucherMutation.isPending;
  const isDeleting = deleteVoucherMutation.isPending;

  // Create form state
  const [code, setCode] = useState("");
  const [discountPercent, setDiscountPercent] = useState("10");
  const [maxQuota, setMaxQuota] = useState("10");
  const [expiresAt, setExpiresAt] = useState(getDefaultExpiryDate());
  const [description, setDescription] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  // Delete dialog state
  const [deleteTarget, setDeleteTarget] = useState<DiscountVoucherItem | null>(null);

  // Mutation error state
  const [actionError, setActionError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const fetchVouchers = useCallback(async () => {
    const sequence = ++fetchSequenceRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await getDiscountVouchers();
      if (sequence !== fetchSequenceRef.current) return;
      if (res.success && res.data) {
        setLoadedAt(Date.now());
        setVouchers(res.data);
      } else {
        setError(t("voucher.loadError"));
      }
    } catch {
      if (sequence !== fetchSequenceRef.current) return;
      setError(t("voucher.loadError"));
    } finally {
      if (sequence === fetchSequenceRef.current) {
        setLoading(false);
      }
    }
  }, [t]);

  useEffect(() => {
    fetchVouchers();
  }, [fetchVouchers]);

  const handleCreateVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);
    setActionError(null);

    try {
      const res = await createVoucherMutation.mutateAsync({
        code,
        discountPercent: Number(discountPercent),
        maxQuota: Number(maxQuota),
        expiresAt,
        description: description || undefined,
      });

      if (res.success && res.data) {
        setFormSuccess(t("voucher.created", { code: res.data.code }));
        setCode("");
        setDescription("");
        setDiscountPercent("10");
        setMaxQuota("10");
        setExpiresAt(getDefaultExpiryDate());
        setShowForm(false);
        fetchVouchers();
        onVouchersUpdated?.();
      } else {
        setFormError(t("voucher.createError"));
      }
    } catch {
      setFormError(t("voucher.createError"));
    }
  };

  const handleToggleStatus = async (voucher: DiscountVoucherItem) => {
    setActionError(null);
    setFormSuccess(null);

    try {
      const res = await toggleVoucherMutation.mutateAsync({
        id: voucher.id,
        isActive: !voucher.isActive,
      });
      if (res.success) {
        fetchVouchers();
        onVouchersUpdated?.();
      } else {
        setActionError(t("voucher.statusError"));
      }
    } catch {
      setActionError(t("voucher.statusError"));
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    setDeleteError(null);
    setActionError(null);

    try {
      const res = await deleteVoucherMutation.mutateAsync(deleteTarget.id);

      if (res.success) {
        setDeleteTarget(null);
        fetchVouchers();
        onVouchersUpdated?.();
      } else {
        setDeleteError(t("voucher.deleteError"));
        setActionError(t("voucher.deleteError"));
      }
    } catch {
      setDeleteError(t("voucher.deleteError"));
      setActionError(t("voucher.deleteError"));
    }
  };

  const isExpired = (date: Date) => new Date(date).getTime() <= loadedAt;

  return (
    <section className="space-y-(--related-gap)" aria-label={t("voucher.title")} data-voucher-management>
      <div className="flex flex-wrap items-center justify-end gap-2">
          <AdminIconAction label={t("voucher.refresh")}
            type="button"
            variant="outline"
            onClick={fetchVouchers}
            disabled={loading || isPending}>
            <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} />
          </AdminIconAction>

          <Button
            type="button"
            variant={showForm ? "secondary" : "default"}
            size="sm"
            onClick={() => {
              setShowForm(!showForm);
              setFormError(null);
              setFormSuccess(null);
            }}
            className="min-h-9"
          >
            <Plus className="size-3.5" />
            {showForm ? t("voucher.closeForm") : t("voucher.create")}
          </Button>
      </div>

      {formSuccess && (
        <div className="flex items-center gap-2 rounded-lg border border-status-success/30 bg-status-success/10 p-3 text-body-xs text-status-success">
          <CheckCircle2 className="size-4 shrink-0" />
          <span>{formSuccess}</span>
        </div>
      )}

      {actionError && (
        <div className="flex items-center gap-2 rounded-lg border border-status-error/30 bg-status-error/10 p-3 text-body-xs text-status-error">
          <AlertCircle className="size-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {showForm && (
        <section className="border-y border-border py-4">
          <AdminSectionTitle
            icon={Tag}
            title={t("voucher.new")}
          />

          <form onSubmit={handleCreateVoucher} className="mt-(--compact-gap) space-y-(--related-gap)">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-2">
                <Label htmlFor="voucher-code">{t("voucher.code")}</Label>
                <Input
                  id="voucher-code"
                  type="text"
                  placeholder={t("voucher.codePlaceholder")}
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  required
                  className="font-mono uppercase tracking-wider"
                />
                <p className="text-body-xs text-muted-foreground">
                  {t("voucher.codeHelp")}
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="voucher-discount">{t("voucher.discount")}</Label>
                <Input
                  id="voucher-discount"
                  type="number"
                  min={1}
                  max={100}
                  step={1}
                  value={discountPercent}
                  onChange={(e) => setDiscountPercent(e.target.value)}
                  required
                />
                <p className="text-body-xs text-muted-foreground">
                  {t("voucher.discountHelp")}
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="voucher-quota">{t("voucher.quota")}</Label>
                <Input
                  id="voucher-quota"
                  type="number"
                  min={1}
                  step={1}
                  value={maxQuota}
                  onChange={(e) => setMaxQuota(e.target.value)}
                  required
                />
                <p className="text-body-xs text-muted-foreground">
                  {t("voucher.quotaHelp")}
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="voucher-expiry">{t("voucher.expiry")}</Label>
                <Input
                  id="voucher-expiry"
                  type="date"
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="voucher-desc">{t("voucher.description")}</Label>
              <Input
                id="voucher-desc"
                type="text"
                placeholder={t("voucher.descriptionPlaceholder")}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            {formError && (
              <div className="flex items-center gap-2 rounded-lg border border-status-error/30 bg-status-error/10 p-3 text-body-xs text-status-error">
                <AlertCircle className="size-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setShowForm(false)}
                disabled={isPending}
              >
                {t("voucher.cancel")}
              </Button>
              <Button type="submit" size="sm" disabled={isPending} className="gap-1.5">
                {isPending && <Loader2 className="size-3.5 animate-spin" />}
                {t("voucher.save")}
              </Button>
            </div>
          </form>
        </section>
      )}

      {error ? (
        <AdminErrorState message={error} onRetry={fetchVouchers} />
      ) : loading ? (
        <VoucherListSkeleton />
      ) : vouchers.length === 0 ? (
        <AdminEmptyState
          icon={Ticket}
          title={t("voucher.empty")}
          description={t("voucher.emptyHelp")}
          action={
            <Button
              type="button"
              size="sm"
              onClick={() => setShowForm(true)}
              className="mt-2 gap-1.5"
            >
              <Plus className="size-3.5" />
              {t("voucher.createFirst")}
            </Button>
          }
        />
      ) : (
        <>
          <div className="hidden md:block">
            <AdminTable>
              <table className="w-full text-left text-body-xs">
                <AdminTableHead>
                  <tr>
                    <th className="px-4 py-3 font-semibold text-foreground">{t("voucher.codeColumn")}</th>
                    <th className="px-4 py-3 font-semibold text-foreground">{t("voucher.discountColumn")}</th>
                    <th className="px-4 py-3 font-semibold text-foreground">{t("voucher.quotaColumn")}</th>
                    <th className="px-4 py-3 font-semibold text-foreground">{t("voucher.activePeriod")}</th>
                    <th className="px-4 py-3 font-semibold text-foreground">{t("voucher.status")}</th>
                    <th className="px-4 py-3 text-right font-semibold text-foreground">{t("voucher.actions")}</th>
                  </tr>
                </AdminTableHead>
                <tbody className="divide-y divide-border/60">
                  {vouchers.map((v) => {
                    const expired = isExpired(v.expiresAt);
                    const exhausted = v.usedQuota >= v.maxQuota;

                    return (
                      <tr key={v.id} className="transition-colors hover:bg-muted/30">
                        <td className="px-4 py-3">
                          <div className="flex flex-col">
                            <span className="font-mono text-body-sm font-bold text-foreground">
                              {v.code}
                            </span>
                            {v.description && (
                              <span className="text-body-xs text-muted-foreground">
                                {v.description}
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="px-4 py-3">
                          <Badge
                            variant="outline"
                            className="border-[var(--zx-accent)]/30 bg-[var(--zx-accent)]/10 font-bold text-[var(--zx-accent)]"
                          >
                            {v.discountPercent}%
                          </Badge>
                        </td>

                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`font-semibold ${
                                exhausted ? "text-status-warning" : "text-foreground"
                              }`}
                            >
                              {v.usedQuota} / {v.maxQuota}
                            </span>
                            <span className="text-body-xs text-muted-foreground">
                              {t("voucher.remaining", { count: Math.max(0, v.maxQuota - v.usedQuota) })}
                            </span>
                          </div>
                        </td>

                        <td className="px-4 py-3">
                          <div className="flex flex-col">
                            <span className={expired ? "font-semibold text-status-error" : "text-foreground"}>
                              <FormattedDate
                                date={v.expiresAt}
                                options={{ dateStyle: "medium" }}
                              />
                            </span>
                            {expired && (
                              <span className="text-body-2xs text-status-error">{t("voucher.expired")}</span>
                            )}
                          </div>
                        </td>

                        <td className="px-4 py-3">
                          {expired ? (
                            <Badge variant="outline" className="border-status-error/30 bg-status-error/10 text-status-error">
                              {t("voucher.expired")}
                            </Badge>
                          ) : exhausted ? (
                            <Badge variant="outline" className="border-status-warning/30 bg-status-warning/10 text-status-warning">
                              {t("voucher.quotaUsed")}
                            </Badge>
                          ) : v.isActive ? (
                            <Badge variant="outline" className="border-status-success/30 bg-status-success/10 text-status-success">
                              {t("voucher.active")}
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="border-border bg-muted text-muted-foreground">
                              {t("voucher.inactive")}
                            </Badge>
                          )}
                        </td>

                        <td className="px-4 py-3 text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              onClick={() => handleToggleStatus(v)}
                              disabled={isPending}
                              title={v.isActive ? t("voucher.disable") : t("voucher.enable")}
                              className="h-7 px-2 text-body-2xs gap-1"
                            >
                              <Power className="size-3" />
                              {v.isActive ? t("voucher.disableAction") : t("voucher.enableAction")}
                            </Button>

                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              onClick={() => setDeleteTarget(v)}
                              disabled={isPending}
                              title={t("voucher.delete")}
                              className="text-status-error hover:bg-status-error/10"
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </AdminTable>
          </div>

          <ul className="divide-y divide-border/40 border-y border-border md:hidden">
            {vouchers.map((v) => {
              const expired = isExpired(v.expiresAt);
              const exhausted = v.usedQuota >= v.maxQuota;

              return (
                <li key={v.id} className="py-3 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-body-sm font-bold text-foreground break-all">
                          {v.code}
                        </span>
                        <Badge
                          variant="outline"
                          className="border-[var(--zx-accent)]/30 bg-[var(--zx-accent)]/10 font-bold text-[var(--zx-accent)]"
                        >
                          {v.discountPercent}%
                        </Badge>
                      </div>
                      {v.description && (
                        <p className="mt-0.5 text-body-xs text-muted-foreground break-words">
                          {v.description}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {expired ? (
                        <Badge variant="outline" className="border-status-error/30 bg-status-error/10 text-status-error">
                          {t("voucher.expired")}
                        </Badge>
                      ) : exhausted ? (
                        <Badge variant="outline" className="border-status-warning/30 bg-status-warning/10 text-status-warning">
                          {t("voucher.quotaUsed")}
                        </Badge>
                      ) : v.isActive ? (
                        <Badge variant="outline" className="border-status-success/30 bg-status-success/10 text-status-success">
                          {t("voucher.active")}
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="border-border bg-muted text-muted-foreground">
                          {t("voucher.inactive")}
                        </Badge>
                      )}

                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            disabled={isPending}
                            aria-label={t("voucher.actions")}
                          >
                            <MoreVertical className="size-4" aria-hidden />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            disabled={isPending}
                            onClick={() => handleToggleStatus(v)}
                          >
                            <Power className="size-3.5" aria-hidden />
                            {v.isActive ? t("voucher.disableAction") : t("voucher.enableAction")}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            disabled={isPending}
                            onClick={() => setDeleteTarget(v)}
                            className="text-status-error focus:text-status-error"
                          >
                            <Trash2 className="size-3.5" aria-hidden />
                            {t("voucher.delete")}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-body-xs text-muted-foreground">
                    <div className="flex items-center gap-1.5 tabular-nums">
                      <span className={exhausted ? "font-semibold text-status-warning" : "font-semibold text-foreground"}>
                        {v.usedQuota} / {v.maxQuota}
                      </span>
                      <span>
                        {t("voucher.remaining", { count: Math.max(0, v.maxQuota - v.usedQuota) })}
                      </span>
                    </div>
                    <span className={expired ? "font-semibold text-status-error" : "text-muted-foreground"}>
                      <FormattedDate
                        date={v.expiresAt}
                        options={{ dateStyle: "medium" }}
                      />
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}

      <AdminConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteTarget(null);
            setDeleteError(null);
          }
        }}
        title={t("voucher.delete")}
        description={
          deleteTarget ? (
            <span className="block space-y-2">
              <span className="block">
                {t("voucher.deleteDescription", { code: deleteTarget.code })}
              </span>
              {deleteError && (
                <span className="block rounded-md border border-status-error/30 bg-status-error/10 p-2 text-body-xs font-medium text-status-error">
                  {deleteError}
                </span>
              )}
            </span>
          ) : (
            ""
          )
        }
        confirmLabel={t("voucher.confirmDelete")}
        cancelLabel={t("voucher.cancel")}
        destructive
        loading={isDeleting}
        onConfirm={handleDeleteConfirm}
      />
    </section>
  );
}
