import { randomUUID } from "expo-crypto";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import type { StudyGroupMemberEdit, StudyGroupPerson } from "../../../../../packages/academic/study-group-members";
import type { AcademicTransport } from "../client";
import { readStudyGroupMembers, writeStudyGroupMember } from "./study-group-members-client";
import { Action, CourseDialog, Ink, SearchBox, layout } from "./ui";
import { useAcademicCopy } from "../locale";

type Pending = { draft: StudyGroupMemberEdit; requestId: string };
type ReadResult = Awaited<ReturnType<typeof readStudyGroupMembers>>;
const pendingEdits = new WeakMap<AcademicTransport, Map<string, Pending>>();

export function StudyGroupMembersEditor({ id, transport, close, denied, saved }: {
  id: string; transport: AcademicTransport; close(): void; denied(): void; saved(): void;
}) {
  const localize = useAcademicCopy();
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [attempt, bump] = useState(0);
  const [result, setResult] = useState<{ transport: AcademicTransport; key: string; state: ReadResult }>();
  const [pending, setPending] = useState(() => pendingEdits.get(transport)?.get(id));
  const [confirmation, setConfirmation] = useState<Pending>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef<AbortController | undefined>(undefined);
  const readKey = JSON.stringify([id, page, search, attempt, pending?.requestId]);
  const current = result?.transport === transport && result.key === readKey ? result.state : undefined;
  const data = current?.status === "ready" ? current.data : undefined;

  const latestDenied = useRef(denied);
  latestDenied.current = denied;
  useEffect(() => {
    const controller = new AbortController();
    const recovery = pending?.draft.accountId === transport.accountId ? { ...pending.draft, requestId: pending.requestId } : undefined;
    readStudyGroupMembers(transport, id, page, search, controller.signal, recovery).then((state) => {
      if (controller.signal.aborted) return;
      setResult({ transport, key: readKey, state });
      if (state.status === "denied") latestDenied.current();
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ transport, key: readKey, state: { status: "error" } });
    });
    return () => controller.abort();
  }, [transport, id, page, search, readKey, pending]);
  useEffect(() => () => { inFlight.current?.abort(); inFlight.current = undefined; }, [transport, id]);

  function select(person: StudyGroupPerson, action: "add" | "remove") {
    if (!data) return;
    setMessage("");
    setConfirmation({ requestId: randomUUID(), draft: {
      accountId: transport.accountId, userId: person.id, action, expectedRevision: data.revision,
    } });
  }

  const selected = pending ?? confirmation;
  const removing = selected?.draft.action === "remove";
  const selectedPerson = selected && data && (pending ? data.recoveryTarget
    : (removing ? data.members : data.candidates).find((person) => person.id === selected.draft.userId));

  async function submit(command: Pending) {
    if (inFlight.current || selectedPerson?.id !== command.draft.userId || selected?.requestId !== command.requestId) return;
    const commands = pendingEdits.get(transport) ?? new Map<string, Pending>();
    pendingEdits.set(transport, commands);
    commands.set(id, command);
    setBusy(true);
    const controller = new AbortController();
    inFlight.current = controller;
    try {
      const result = await writeStudyGroupMember(transport, id, command.draft, command.requestId, controller.signal);
      if (controller.signal.aborted) return;
      if (result === "uncertain") { recover(); return; }
      if (commands.get(id) === command) commands.delete(id);
      setPending(undefined);
      setConfirmation(undefined);
      if (result === "denied") { denied(); return; }
      if (result === "saved") {
        setMessage(command.draft.action === "add" ? localize("Anggota ditambahkan.", "Member added.") : localize("Anggota dikeluarkan.", "Member removed."));
        setPage(1);
        saved();
      } else {
        setMessage(result === "stale" ? localize("Data kelompok berubah. Tinjau daftar terbaru sebelum mencoba lagi.", "The group has changed. Review the latest list before trying again.") : localize("Perubahan anggota tidak dapat dilakukan.", "Could not change group membership."));
      }
      bump((value) => value + 1);
    } catch {
      if (!controller.signal.aborted) recover();
    } finally {
      if (inFlight.current === controller) inFlight.current = undefined;
      if (!controller.signal.aborted) setBusy(false);
    }
    function recover() {
      setConfirmation(undefined);
      setPending(command);
      bump((value) => value + 1);
    }
  }

  return <CourseDialog title={selectedPerson ? removing ? localize("Keluarkan anggota", "Remove member") : localize("Tambah anggota", "Add member") : localize("Anggota kelompok", "Group members")} onClose={close} dismissDisabled={busy}>
    {data?.name ? <Ink kind="strong">{data.name}</Ink> : null}
    {selected && selectedPerson ? <>
      <Ink kind="strong">{selectedPerson.name}</Ink><Ink>{selectedPerson.email}</Ink>
      {removing ? <Ink>{localize("Akses kursus mengikuti masa berlaku yang tersimpan.", "Course access follows the saved expiry date.")}</Ink> : <Ink>{localize("Akses baru mengikuti masa berlaku kelompok.", "New access follows the group expiry date.")}</Ink>}
      {pending && !busy ? <View accessibilityLiveRegion="polite"><Ink>{localize("Hasil perubahan belum diketahui.", "Changes have yet to be confirmed.")}</Ink></View> : null}
      <View style={layout.row}>
        <Action label={pending ? localize("Tutup", "Close") : localize("Batal", "Cancel")} onPress={pending ? close : () => setConfirmation(undefined)} disabled={busy} />
        <Action label={busy ? localize("Menyimpan…", "Saving…") : pending ? localize("Periksa dengan percobaan ulang", "Retry to check status") : removing ? localize("Keluarkan", "Sign out") : localize("Tambahkan", "Add")}
          variation={removing ? "destructive" : "default"} disabled={busy} onPress={() => void submit(selected)} />
      </View>
    </> : <>
      {message ? <View accessibilityLiveRegion="polite"><Ink>{message}</Ink></View> : null}
      {!current ? <Ink>{localize("Memuat anggota…", "Loading members…")}</Ink> : null}
      {current?.status === "error" ? <View style={layout.row}><Ink>{localize("Daftar anggota gagal dimuat.", "Could not load members.")}</Ink><Action label={localize("Muat ulang anggota", "Reload members")} onPress={() => bump((value) => value + 1)} /></View> : null}
      {current?.status === "missing" ? <Ink>{localize("Kelompok tidak ditemukan.", "Group not found.")}</Ink> : null}
      {current?.status === "denied" ? <Ink>{localize("Akses admin diperlukan.", "Admin access is required.")}</Ink> : null}
      {data && pending ? <View style={layout.row}>
        <Ink>{localize("Target percobaan ulang tidak tersedia.", "The retry target is unavailable.")}</Ink>
        <Action label={localize("Kembali ke daftar", "Back to list")} onPress={() => { pendingEdits.get(transport)?.delete(id); setPending(undefined); }} />
      </View> : null}
      {data && !pending ? <>
        {data.canAdd ? <View style={layout.row}>
          <View style={layout.flex}><SearchBox label={localize("Nama atau email", "Name or email")} value={query} onChange={setQuery} /></View>
          <Action label={localize("Cari peserta", "Search participants")} disabled={query.trim().length < 2} onPress={() => setSearch(query.trim())} />
        </View> : null}
        {search && data.canAdd ? <>
          {data.candidates.length ? data.candidates.map((person) => <View key={person.id} style={layout.row}>
            <View style={layout.flex}><Ink kind="strong">{person.name}</Ink><Ink kind="meta">{person.email}</Ink></View>
            <Action label={localize("Tambah", "Add")} onPress={() => select(person, "add")} />
          </View>) : <Ink>{localize("Peserta tidak ditemukan.", "No participants found.")}</Ink>}
        </> : null}
        {data.members.length ? data.members.map((person) => <View key={person.membershipId} style={layout.row}>
          <View style={layout.flex}><Ink kind="strong">{person.name}</Ink><Ink kind="meta">{person.email}</Ink>{person.role === "leader" ? <Ink kind="meta">{localize("Ketua", "Leader")}</Ink> : null}</View>
          <Action label={localize("Keluarkan", "Sign out")} onPress={() => select(person, "remove")} />
        </View>) : <Ink>{localize("Belum ada anggota.", "No members yet.")}</Ink>}
        {page > 1 || data.nextPage ? <View style={layout.row}>
          <Action label={localize("Sebelumnya", "Previous")} disabled={page <= 1} onPress={() => setPage(page - 1)} />
          <Action label={localize("Berikutnya", "Next")} disabled={!data.nextPage} onPress={() => setPage(page + 1)} />
        </View> : null}
      </> : null}
    </>}
  </CourseDialog>;
}
