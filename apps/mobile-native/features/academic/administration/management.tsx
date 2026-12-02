import { useState } from "react";
import { View } from "react-native";
import { packagePresets, type Group, type GroupFields, type GroupStatus, type PackageType, type TokenFields, type User, type UserRole } from "../../../../../packages/native-parity/academic/administration/fixtures";
import { useAdministrationSnapshot, useAdministrationStore } from "./provider";
import {
  Action, CourseDialog, DataRow, Field, Ink, Metrics, MultiChoice, PagedRows, Picker, SaveButtons, SearchBox,
  Subheading, courseNames, courseOptions, dateLabel, idAndRevision, layout, matchWords, normalSearch, numberValue, useAdministrationMutation,
} from "./ui";
import { useAcademicLocale, useAcademicCopy, type AcademicCopy } from "../locale";

const roles = (localize: AcademicCopy): readonly { id: UserRole; label: string }[] => [
  { id: "admin", label: "Admin" }, { id: "tutor", label: "Tutor" }, { id: "student", label: localize("Peserta", "Participant") },
];
const statusOptions = (localize: AcademicCopy) => [{ id: "active", label: localize("Aktif", "Active") }, { id: "suspended", label: localize("Ditangguhkan", "Suspended") }] as const;
const groupStatusOptions = (localize: AcademicCopy) => [
  { id: "active", label: localize("Aktif", "Active") }, { id: "completed", label: localize("Selesai", "Completed") }, { id: "inactive", label: localize("Nonaktif", "Inactive") }, { id: "archived", label: localize("Diarsipkan", "Archived") },
] as const;
const packages = (Object.keys(packagePresets) as PackageType[]).map((id) => ({ id, label: packagePresets[id].title }));
const allOptions = <T extends string>(label: string, options: readonly { id: T; label: string }[]) => [{ id: "", label }, ...options];
const roleNames = (user: User, localize: AcademicCopy) => user.roles.map((id) => roles(localize).find((role) => role.id === id)?.label).join(", ");

export function AdministrationUsers({ actorId }: { actorId: string }) {
  const localize = useAcademicCopy();
  const { records } = useAdministrationSnapshot();
  const mutation = useAdministrationMutation(useAdministrationStore());
  const [query, setQuery] = useState("");
  const [role, setRole] = useState("");
  const [status, setStatus] = useState("");
  const [chosen, setChosen] = useState("");
  const [editing, setEditing] = useState<User>();
  const [draft, setDraft] = useState<UserRole[]>([]);
  const user = records.users.find((entry) => entry.id === chosen);
  const visible = records.users.filter((entry) => matchWords(normalSearch(query), [entry.name, entry.email])
    && (!role || entry.roles.includes(role as UserRole)) && (!status || entry.status === status));
  const current = user?.id === actorId;
  return <>
    <Metrics values={[
      { label: "Total", value: records.users.length },
      ...roles(localize).map((item) => ({ label: item.label, value: records.users.filter((entry) => entry.roles.includes(item.id)).length })),
      { label: localize("Ditangguhkan", "Suspended"), value: records.users.filter((entry) => entry.status === "suspended").length },
    ]} />
    <SearchBox label={localize("Cari nama atau email", "Search name or email")} value={query} onChange={setQuery} testID="academic-users-search" />
    <View style={layout.row}>
      <Picker label={localize("Peran", "Role")} options={allOptions(localize("Semua peran", "All roles"), roles(localize))} selected={role} onSelect={setRole} />
      <Picker label="Status" options={allOptions(localize("Semua status", "All statuses"), statusOptions(localize))} selected={status} onSelect={setStatus} />
    </View>
    {mutation.feedback}
    {user && !editing ? <CourseDialog title={user.name} onClose={() => setChosen("")}>
      <Ink>{user.email}</Ink>
      <Ink kind="meta" tone="muted">{[roleNames(user, localize), current ? localize("Akun Anda", "Your account") : "", user.status === "suspended" ? localize("Ditangguhkan", "Suspended") : localize("Aktif", "Active")].filter(Boolean).join(" · ")}</Ink>
      <View style={layout.row}>
        <Action label={localize("Kelola peran", "Manage roles")} onPress={() => { setEditing(user); setDraft(user.roles); }} testID="academic-users-edit-role" />
        {!current ? <Action label={user.status === "suspended" ? localize("Aktifkan akun", "Activate account") : localize("Tangguhkan akun", "Suspend account")} onPress={() => {
          const next = user.status === "suspended" ? "active" : "suspended";
          setChosen("");
          mutation.run({ type: "user.status", id: user.id, revision: user.revision, status: next }, {
            title: next === "active" ? localize("Aktifkan akun?", "Activate account?") : localize("Tangguhkan akun?", "Suspend account?"),
            description: `${user.name} · ${user.email}`, destructive: next === "suspended",
            confirmLabel: next === "active" ? localize("Aktifkan", "Activate") : localize("Tangguhkan", "Suspend"),
            success: next === "active" ? localize("Akun diaktifkan.", "Account activated.") : localize("Akun ditangguhkan.", "Account suspended."),
          });
        }} /> : null}
      </View>
    </CourseDialog> : null}
    {editing ? <Subheading title={localize(`Peran ${editing.name}`, `Role ${editing.name}`)}>
      <MultiChoice label={localize("Peran", "Role")} options={roles(localize)} chosen={draft} change={setDraft} />
      {current ? <Ink kind="meta" tone="muted">{localize("Pertahankan peran admin pada akun Anda.", "Keep the admin role on your account.")}</Ink> : null}
      <SaveButtons onCancel={() => { setEditing(undefined); setChosen(""); }} onSave={() => mutation.run(
        { type: "user.roles", id: editing.id, revision: editing.revision, roles: draft },
        { success: localize("Peran diperbarui.", "Roles updated."), after: () => { setEditing(undefined); setChosen(""); },
          review: () => <Ink>{localize(`Peran saat ini: ${user ? roleNames(user, localize) : "Data tidak tersedia"}`, `Current roles: ${user ? roleNames(user, localize) : "Data tidak tersedia"}`)}</Ink> },
      )} />
    </Subheading> : null}
    <PagedRows key={`${query}-${role}-${status}`} rows={visible} filtered={Boolean(query || role || status)} empty={localize("Belum ada pengguna.", "No users yet.")}
      render={(entry) => <DataRow key={entry.id} title={entry.name} description={entry.email}
        detail={[entry.id === actorId ? localize("Anda", "You") : "", ...entry.roles.filter((id) => id !== "student").map((id) => id === "admin" ? "Admin" : "Tutor"), entry.status === "suspended" ? localize("Ditangguhkan", "Suspended") : ""].filter(Boolean).join(" · ")}
        onPress={() => { setEditing(undefined); setChosen(entry.id); }} testID={`academic-users-row-${entry.id}`} />} />
  </>;
}

function PackageFields({ packageType, changePackage, total, setTotal, weekly, setWeekly }: {
  packageType: PackageType; changePackage(next: PackageType): void;
  total: string; setTotal(next: string): void; weekly: string; setWeekly(next: string): void;
}) {
  const localize = useAcademicCopy();
  return <>
    <Picker label={localize("Paket", "Package")} selected={packageType} options={packages} onSelect={(id) => changePackage(id as PackageType)} />
    {packageType === "custom" ? <View style={layout.group}>
      <Field label={localize("Total kuota sesi", "Total session quota")} value={total} onChangeText={setTotal} keyboardType="number-pad" />
      <Field label={localize("Batas sesi per minggu", "Weekly session limit")} value={weekly} onChangeText={setWeekly} keyboardType="number-pad" />
    </View> : <Ink kind="meta" tone="muted">{localize(`${total} sesi · ${weekly} per minggu`, `${total} sessions · ${weekly} per week`)}</Ink>}
  </>;
}

function usePackageDraft(existing?: { packageType: PackageType; total: number; weekly: number }) {
  const [packageType, setPackageType] = useState<PackageType>(existing?.packageType ?? "reguler_15");
  const [total, setTotal] = useState(String(existing?.total ?? 15));
  const [weekly, setWeekly] = useState(String(existing?.weekly ?? 1));
  function changePackage(next: PackageType) {
    setPackageType(next);
    if (next === "custom") return;
    setTotal(String(packagePresets[next].total));
    setWeekly(String(packagePresets[next].weekly));
  }
  return {
    controls: { packageType, changePackage, total, setTotal, weekly, setWeekly },
    fields: { packageType, total: numberValue(total), weekly: numberValue(weekly) },
  };
}

function GroupForm({ initial, linkedToken, onSave, onCancel }: {
  initial?: Group; linkedToken: boolean; onSave(fields: GroupFields): void; onCancel(): void;
}) {
  const localize = useAcademicCopy();
  const presets = usePackageDraft(initial);
  const [name, setName] = useState(initial?.name ?? "");
  const [courseIds, setCourseIds] = useState(initial?.courseIds ?? []);
  const [year, setYear] = useState(initial?.year ?? "2026/2027");
  const [semester, setSemester] = useState<"Ganjil" | "Genap">(initial?.semester ?? "Ganjil");
  const [status, setStatus] = useState<GroupStatus>(initial?.status ?? "active");
  const [notes, setNotes] = useState(initial?.notes ?? "");
  return <Subheading title={initial ? localize("Edit kelompok", "Edit group") : localize("Buat kelompok", "Create group")}>
    <Field label={localize("Nama kelompok", "Group name")} value={name} onChangeText={setName} testID="academic-group-name" />
    <MultiChoice label={localize("Mata kuliah", "Course")} options={courseOptions} chosen={courseIds} change={setCourseIds} disabled={linkedToken} />
    <PackageFields {...presets.controls} />
    <Field label={localize("Tahun ajaran", "Academic year")} value={year} onChangeText={setYear} />
    <Picker label="Semester" options={[{ id: "Ganjil", label: localize("Ganjil", "First semester") }, { id: "Genap", label: localize("Genap", "Second semester") }]}
      selected={semester} onSelect={(value) => setSemester(value as typeof semester)} />
    <Picker label="Status" options={groupStatusOptions(localize)} selected={status} onSelect={(value) => setStatus(value as GroupStatus)} />
    <Field label={localize("Catatan", "Notes")} value={notes} onChangeText={setNotes} multiline />
    <SaveButtons onCancel={onCancel} onSave={() => onSave({ name, courseIds, ...presets.fields, year, semester, status, notes })} />
  </Subheading>;
}

export function AdministrationGroups() {
  const academicLocale = useAcademicLocale();
  const localize = useAcademicCopy();
  const { records } = useAdministrationSnapshot();
  const mutation = useAdministrationMutation(useAdministrationStore());
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [course, setCourse] = useState("");
  const [packageType, setPackageType] = useState("");
  const [chosen, setChosen] = useState("");
  const [editing, setEditing] = useState<Group | "new">();
  const [memberQuery, setMemberQuery] = useState("");
  const group = records.groups.find((entry) => entry.id === chosen);
  const visible = records.groups.filter((entry) => matchWords(normalSearch(query), [entry.name, courseNames(entry.courseIds, academicLocale)])
    && (!status || entry.status === status) && (!course || entry.courseIds.includes(course)) && (!packageType || entry.packageType === packageType));
  const assigned = new Set(group?.members.map((member) => member.userId));
  const candidates = records.users.filter((entry) => entry.status === "active" && entry.roles.includes("student") && !assigned.has(entry.id)
    && matchWords(normalSearch(memberQuery), [entry.name, entry.email]));
  return <>
    <View style={layout.row}>
      <Action label={localize("Buat kelompok", "Create group")} variation="default" onPress={() => { setChosen(""); setEditing("new"); }} testID="academic-group-create" />
    </View>
    {mutation.feedback}
    {editing ? <GroupForm key={editing === "new" ? editing : editing.id} initial={editing === "new" ? undefined : editing}
      linkedToken={editing !== "new" && records.tokens.some((token) => token.groupId === editing.id)}
      onCancel={() => setEditing(undefined)} onSave={(fields) => {
        const initial = editing === "new" ? undefined : editing;
        mutation.run({ type: "group.save", ...idAndRevision(initial), fields }, {
          success: initial ? localize("Kelompok diperbarui.", "Group updated.") : localize("Kelompok dibuat.", "Group created."), after: () => setEditing(undefined),
          review: () => {
            const current = initial && records.groups.find((entry) => entry.id === initial.id);
            return current ? <Ink>{localize(`${current.name} · ${current.total} sesi, ${current.weekly} per minggu`, `${current.name} · ${current.total} sessions, ${current.weekly} per week`)}</Ink> : null;
          },
        });
      }} /> : null}
    {group && !editing ? <Subheading title={group.name} action={<Action label={localize("Tutup", "Close")} onPress={() => setChosen("")} />}>
      <Ink>{courseNames(group.courseIds, academicLocale)}</Ink>
      <Ink kind="meta" tone="muted">{localize(`${packagePresets[group.packageType].title} · ${group.used}/${group.total} sesi · ${group.weekly} per minggu`, `${packagePresets[group.packageType].title} · ${group.used}/${group.total} sessions · ${group.weekly} per week`)}</Ink>
      {group.notes ? <Ink>{group.notes}</Ink> : null}
      <View style={layout.row}>
        <Action label={localize("Edit kelompok", "Edit group")} onPress={() => setEditing(group)} />
        <Action label={localize("Hapus kelompok", "Delete group")} variation="destructive" onPress={() => mutation.run(
          { type: "group.delete", id: group.id, revision: group.revision },
          { title: localize("Hapus kelompok?", "Delete group?"), description: localize(`${group.name} beserta token dan sesi terkait akan dihapus.`, `${group.name}, its tokens and its sessions will be deleted.`), destructive: true,
            confirmLabel: localize("Hapus kelompok", "Delete group"), success: localize("Kelompok dihapus.", "Group deleted."), after: () => setChosen("") },
        )} />
      </View>
      <Ink kind="strong">{localize(`Anggota (${group.members.length})`, `Members (${group.members.length})`)}</Ink>
      {group.members.map((member) => {
        const user = records.users.find((entry) => entry.id === member.userId);
        if (!user) return null;
        return <DataRow key={user.id} title={user.name} description={member.role === "leader" ? localize("Ketua", "Leader") : localize("Anggota", "Members")}
          detail={localize("Keluarkan", "Sign out")} onPress={() => mutation.run(
            { type: "group.member", id: group.id, revision: group.revision, userId: user.id, action: "remove" },
            { title: localize("Keluarkan anggota?", "Remove member?"), description: localize(`${user.name} akan dikeluarkan dari ${group.name}.`, `${user.name} will be removed from ${group.name}.`),
              destructive: true, confirmLabel: localize("Keluarkan", "Sign out"), success: localize("Anggota dikeluarkan.", "Member removed.") },
          )} />;
      })}
      <SearchBox label={localize("Cari peserta untuk ditambahkan", "Search for participants to add")} value={memberQuery} onChange={setMemberQuery} />
      {memberQuery.trim() ? <PagedRows rows={candidates} filtered empty={localize("Belum ada peserta.", "No participants yet.")}
        render={(user) => <DataRow key={user.id} title={user.name} description={user.email} detail={localize("Tambah", "Add")} onPress={() => mutation.run(
          { type: "group.member", id: group.id, revision: group.revision, userId: user.id, action: "add" },
          { success: localize("Anggota ditambahkan.", "Member added."), after: () => setMemberQuery("") },
        )} />} /> : null}
    </Subheading> : null}
    <SearchBox label={localize("Cari kelompok", "Search groups")} value={query} onChange={setQuery} />
    <View style={layout.row}>
      <Picker label="Status" options={allOptions(localize("Semua status", "All statuses"), groupStatusOptions(localize))} selected={status} onSelect={setStatus} />
      <Picker label={localize("Paket", "Package")} options={allOptions(localize("Semua paket", "All packages"), packages)} selected={packageType} onSelect={setPackageType} />
      <Picker label={localize("Mata kuliah", "Course")} options={allOptions(localize("Semua mata kuliah", "All courses"), courseOptions)} selected={course} onSelect={setCourse} />
    </View>
    <PagedRows key={`${query}-${status}-${course}-${packageType}`} rows={visible} empty={localize("Belum ada kelompok belajar.", "No study groups yet.")} filtered={Boolean(query || status || course || packageType)}
      render={(entry) => <DataRow key={entry.id} title={entry.name} description={courseNames(entry.courseIds, academicLocale)}
        detail={localize(`${entry.members.length} anggota · ${groupStatusOptions(localize).find((option) => option.id === entry.status)?.label}`, `${entry.members.length} members · ${groupStatusOptions(localize).find((option) => option.id === entry.status)?.label}`)}
        testID={`academic-group-row-${entry.id}`} onPress={() => { setEditing(undefined); setChosen(entry.id); setMemberQuery(""); }} />} />
  </>;
}

function TokenForm({ onSave, onCancel }: { onSave(fields: TokenFields): void; onCancel(): void }) {
  const localize = useAcademicCopy();
  const [capacity, setCapacity] = useState("");
  const [courseIds, setCourseIds] = useState<string[]>([]);
  const presets = usePackageDraft();
  return <Subheading title={localize("Buat token pendaftaran", "Create enrolment token")}>
    <Field label={localize("Kapasitas kelompok", "Group capacity")} value={capacity} onChangeText={setCapacity} keyboardType="number-pad" testID="academic-token-capacity" />
    <MultiChoice label={localize("Mata kuliah", "Course")} options={courseOptions} chosen={courseIds} change={setCourseIds} />
    <PackageFields {...presets.controls} />
    <SaveButtons saveLabel={localize("Buat token", "Create token")} onCancel={onCancel} onSave={() => onSave({ courseIds, capacity: numberValue(capacity), ...presets.fields })} />
  </Subheading>;
}

export function AdministrationTokens() {
  const academicLocale = useAcademicLocale();
  const localize = useAcademicCopy();
  const { records } = useAdministrationSnapshot();
  const mutation = useAdministrationMutation(useAdministrationStore());
  const [search, setSearch] = useState("");
  const [course, setCourse] = useState("");
  const [creating, setCreating] = useState(false);
  const [chosen, setChosen] = useState("");
  const token = records.tokens.find((entry) => entry.id === chosen);
  const visible = records.tokens.filter((entry) => matchWords(normalSearch(search), [entry.code, courseNames(entry.courseIds, academicLocale)]) && (!course || entry.courseIds.includes(course)));
  return <>
    <View style={layout.row}><Action label={localize("Buat token", "Create token")} variation="default" onPress={() => { setChosen(""); setCreating(true); }} testID="academic-token-create" /></View>
    {mutation.feedback}
    {creating ? <TokenForm onCancel={() => setCreating(false)} onSave={(fields) => mutation.run({ type: "token.create", fields }, {
      success: localize("Token pendaftaran dibuat.", "Enrolment token created."), after: () => setCreating(false),
    })} /> : null}
    <SearchBox label={localize("Cari token", "Search tokens")} value={search} onChange={setSearch} />
    <Picker label={localize("Mata kuliah", "Course")} options={allOptions(localize("Semua mata kuliah", "All courses"), courseOptions)} selected={course} onSelect={setCourse} />
    <PagedRows key={`${search}-${course}`} rows={visible} empty={localize("Belum ada token pendaftaran.", "No enrolment tokens yet.")} filtered={Boolean(search || course)}
      render={(entry) => <DataRow key={entry.id} title={entry.code} description={courseNames(entry.courseIds, academicLocale)}
        detail={localize(`${entry.used}/${entry.capacity} terpakai`, `${entry.used}/${entry.capacity} used`)} onPress={() => setChosen(entry.id)} />} />
    {token ? <CourseDialog title={token.code} onClose={() => setChosen("")}>
      <Ink>{courseNames(token.courseIds, academicLocale)}</Ink>
      <Ink>{localize(`Kedaluwarsa ${dateLabel(token.expires, academicLocale)}`, `Expires ${dateLabel(token.expires, academicLocale)}`)}</Ink>
      <Ink>{localize(`${token.total} sesi · ${token.weekly} per minggu`, `${token.total} sessions · ${token.weekly} per week`)}</Ink>
      <Action label={localize("Hapus token", "Delete token")} variation="destructive" onPress={() => {
        setChosen("");
        mutation.run({ type: "token.delete", id: token.id, revision: token.revision }, {
          title: localize("Hapus token?", "Delete token?"), description: localize(`Token ${token.code}, kelompok, dan sesi terkait akan dihapus.`, `Token ${token.code}, its group and associated sessions will be deleted.`),
          confirmLabel: localize("Hapus token", "Delete token"), destructive: true, success: localize("Token dihapus.", "Token deleted."),
        });
      }} />
    </CourseDialog> : null}
  </>;
}
