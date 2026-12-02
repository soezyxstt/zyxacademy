import { useState } from "react";
import { View } from "react-native";
import { adminUserRoles, type AdminUserRole, type AdminUserRolesEdit, type AdminUserRolesRevision } from "../../../../../packages/academic/admin-user-roles";
import type { AcademicTransport } from "../client";
import { useCourseWrite } from "../courses/live-write";
import { createCourseCommandTarget } from "../courses/write-client";
import { Action, CourseDialog, Ink, layout, MultiChoice } from "./ui";
import { type AcademicCopy, useAcademicCopy } from "../locale";

const labels = (localize: AcademicCopy) => ({ admin: "Admin", tutor: "Tutor", murid: localize("Peserta", "Participant") });
const commands = new WeakMap<AcademicTransport, ReturnType<typeof createCourseCommandTarget<AdminUserRolesEdit>>>();

export function UserRolesEditor({ id, name, email, initial, transport, send, close, refresh, denied, saved }: {
  id: string; name: string; email?: string; initial: AdminUserRolesRevision; transport: AcademicTransport;
  send: NonNullable<AcademicTransport["command"]>; close(): void; refresh(): void; denied(): void; saved(): void;
}) {
  const localize = useAcademicCopy();
  const roleLabels = labels(localize);
  const options = adminUserRoles.map((id) => ({ id, label: roleLabels[id] }));
  let factory = commands.get(transport);
  if (!factory) {
    factory = createCourseCommandTarget<AdminUserRolesEdit>(send.bind(transport), undefined, "/api/native/academic-administration/users");
    commands.set(transport, factory);
  }
  const target = factory(`${encodeURIComponent(id)}/roles`, "PATCH");
  const prior = target.pending()?.draft;
  const [roles, setRoles] = useState<AdminUserRole[]>(prior?.roles ?? initial.roles);
  const [confirm, setConfirm] = useState(Boolean(prior));
  const write = useCourseWrite(target, saved);
  const selfDemotion = id === transport.accountId && !roles.includes("admin");
  const changed = options.some(({ id: role }) => initial.roles.includes(role) !== roles.includes(role));
  const valid = roles.length > 0 && !selfDemotion && changed;
  return <CourseDialog title={confirm ? localize("Konfirmasi perubahan peran", "Confirm role changes") : localize("Kelola peran", "Manage roles")} onClose={close} dismissDisabled={write.busy}>
    <Ink kind="strong">{name}</Ink>
    {email ? <Ink>{email}</Ink> : null}
    {confirm ? <Ink>{localize(`Peran sesudah disimpan: ${roles.map((role) => roleLabels[role]).join(", ")}`, `Roles after saving: ${roles.map((role) => roleLabels[role]).join(", ")}`)}</Ink>
      : <MultiChoice label={localize("Peran", "Role")} options={options} chosen={roles} change={setRoles} disabled={!write.editable} />}
    {selfDemotion ? <Ink tone="error">{localize("Pertahankan peran Admin pada akun Anda.", "Keep the admin role on your account.")}</Ink> : null}
    {write.status === "retry" ? <Ink>{localize("Hasil perubahan belum diketahui.", "Changes have yet to be confirmed.")}</Ink> : null}
    {write.stale ? <Ink>{localize("Data akun telah berubah. Muat ulang sebelum mengubah peran.", "The account has changed. Reload before changing roles.")}</Ink> : null}
    {write.status === "invalid" ? <Ink tone="error">{localize("Perubahan peran tidak dapat disimpan.", "Could not save role changes.")}</Ink> : null}
    {write.status === "denied" ? <Ink tone="error">{localize("Akses Admin diperlukan.", "Admin access is required.")}</Ink> : null}
    <View style={layout.row}>
      <Action label={localize("Tutup", "Close")} onPress={close} disabled={write.busy} />
      {write.stale ? <Action label={localize("Muat ulang", "Reload")} onPress={refresh} />
        : write.status === "denied" ? <Action label={localize("Periksa akses", "Check access")} onPress={denied} />
        : write.status === "retry" ? <Action label={localize("Coba lagi", "Try again")} onPress={write.retry} />
        : <Action label={confirm ? localize("Simpan peran", "Save roles") : localize("Lanjutkan", "Continue")} disabled={!valid || !write.editable} variation="default"
          onPress={() => confirm ? write.submit({ accountId: transport.accountId, roles, expectedRevision: initial.revision, confirmed: true }) : setConfirm(true)} />}
    </View>
  </CourseDialog>;
}
