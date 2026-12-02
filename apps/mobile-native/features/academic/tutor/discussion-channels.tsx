import { useEffect, useRef, useState } from "react";
import { useIsFocused } from "expo-router";
import { ActivityIndicator, AppState, View } from "react-native";
import { randomUUID } from "expo-crypto";
import type { DiscussionChannelMetadata, DiscussionPage } from "../../../../../lib/discussions/contracts";
import type { TutorDiscussionWorkspaceClient } from "../../../../../packages/academic/tutor-discussion-workspace";
import { Button } from "../../../components/Button";
import { Input } from "../../../components/Input";
import { useProtectedInteraction } from "../../../routing/protected-interaction";
import { Label, Row, tutorLayout, type TutorTheme } from "./ui";
import { useAcademicCopy } from "../locale";

type Props = {
  active: boolean; client: TutorDiscussionWorkspaceClient; courseId?: string; theme: TutorTheme; selected?: DiscussionChannelMetadata;
  choose(channel?: DiscussionChannelMetadata): void; create(channel: DiscussionChannelMetadata): void;
};

export function TutorDiscussionChannels({ active, client, courseId, theme, selected, choose, create }: Props) {
  const localize = useAcademicCopy();
  const { canInteract, suspended } = useProtectedInteraction();
  const [page, setPage] = useState<DiscussionPage<DiscussionChannelMetadata>>();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  const [cursor, setCursor] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [readError, setReadError] = useState(false);
  const [muting, setMuting] = useState(false);
  const [muteError, setMuteError] = useState("");
  const write = useRef<AbortController | null>(null);
  const focused = useIsFocused();
  const selectedId = useRef(selected?.id);
  selectedId.current = selected?.id;
  const apply = useRef(choose);
  apply.current = choose;
  useEffect(() => () => write.current?.abort(), []);
  useEffect(() => {
    if (suspended || !focused || !active || muting) return;
    let controller: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout>;
    const stop = () => { clearTimeout(timer); controller?.abort(); };
    const refresh = (initial: boolean) => {
      stop();
      if (AppState.currentState !== "active" || !canInteract()) return;
      const next = new AbortController();
      controller = next;
      if (initial) setLoading(true);
      void client.catalog(courseId, term, cursor, next.signal).then(result => {
        if (next.signal.aborted) return;
        setPage(result);
        setReadError(false);
        const selected = result.items.find(item => courseId ? item.kind === "course" : item.id === selectedId.current);
        if (courseId || selected) apply.current(selected);
      }).catch(() => {
        if (!next.signal.aborted) setReadError(true);
      }).finally(() => {
        if (next.signal.aborted) return;
        setLoading(false);
        timer = setTimeout(() => refresh(false), 60_000);
      });
    };
    refresh(true);
    const foreground = AppState.addEventListener("change", state => { if (state === "active") refresh(false); else stop(); });
    return () => { foreground.remove(); stop(); };
  }, [client, courseId, term, cursor, attempt, suspended, focused, active, muting, canInteract]);

  async function mute(channel: DiscussionChannelMetadata) {
    if (!canInteract() || write.current) return;
    const controller = new AbortController();
    write.current = controller;
    setMuting(true);
    setMuteError("");
    try {
      await client.mute(courseId, channel.id, !channel.muted, randomUUID(), controller.signal);
      if (controller.signal.aborted) return;
      const updated = { ...channel, muted: !channel.muted };
      setPage(current => current && { ...current, items: current.items.map(item => item.id === channel.id ? updated : item) });
      apply.current(updated);
    } catch {
      if (!controller.signal.aborted) setMuteError(localize("Pengaturan kanal belum terkonfirmasi. Muat ulang kanal.", "Channel settings have yet to be confirmed. Reload channels."));
    } finally {
      if (write.current === controller) write.current = null;
      if (!controller.signal.aborted) setMuting(false);
    }
  }

  const label = selected ? selected.courseTitle ?? selected.title : courseId ? localize("Kanal mata kuliah", "Course channels") : localize("Semua kanal", "All channels");
  return <View style={tutorLayout.group}>
    <View style={tutorLayout.cluster}>
      {!courseId ? <Button theme={theme} variant="outline" accessibilityLabel={localize(`Pilih kanal, ${label}`, `Select channel, ${label}`)}
        accessibilityState={{ expanded: open }} testID="tutor-discussion-channel-picker" onPress={() => setOpen(value => !value)}>{label}</Button> : null}
      {selected ? <>
        <Button theme={theme} variant="outline" isLoading={muting} disabled={Boolean(muteError)}
          testID="tutor-discussion-mute" onPress={() => void mute(selected)}>{selected.muted ? localize("Aktifkan notifikasi", "Turn on notifications") : localize("Bisukan kanal", "Mute channel")}</Button>
        {selected.kind === "course" || selected.kind === "global" ? <Button theme={theme} testID="tutor-discussion-create"
          onPress={() => { if (canInteract()) create(selected); }}>{localize("Pertanyaan baru", "New question")}</Button> : null}
      </> : null}
    </View>
    {muteError ? <View style={tutorLayout.group}>
      <Label theme={theme} tone="error">{muteError}</Label>
      <Button theme={theme} variant="outline" onPress={() => {
        apply.current(undefined);
        setSearch(""); setTerm(""); setCursor(undefined); setAttempt(value => value + 1); setMuteError("");
        if (!courseId) setOpen(true);
      }}>{localize("Muat ulang kanal", "Reload channels")}</Button>
    </View> : null}
    {readError && (open || courseId) ? <Button theme={theme} variant="outline"
      onPress={() => setAttempt(value => value + 1)}>{localize("Coba muat kanal lagi", "Retry loading channels")}</Button> : null}
    {open ? <View style={tutorLayout.group}>
      <Input theme={theme} accessibilityLabel={localize("Cari kanal", "Search channels")} placeholder={localize("Cari kanal", "Search channels")} maxLength={160}
        value={search} onChangeText={setSearch} onSubmitEditing={() => { setCursor(undefined); setTerm(search.trim()); }} />
      {search.trim() !== term ? <Button theme={theme} variant="outline" onPress={() => { setCursor(undefined); setTerm(search.trim()); }}>{localize("Cari kanal", "Search channels")}</Button> : null}
      {!loading && !readError ? <>
        <Row theme={theme} title={localize("Semua kanal", "All channels")} onPress={() => { choose(undefined); setOpen(false); }} />
        {page?.items.map(channel => <Row key={channel.id} theme={theme} title={channel.courseTitle ?? channel.title}
          meta={channel.muted ? localize("Dibisukan", "Muted") : undefined} onPress={() => { choose(channel); setOpen(false); }} />)}
        {cursor ? <Button theme={theme} variant="outline" onPress={() => setCursor(undefined)}>{localize("Kanal pertama", "First channel")}</Button> : null}
        {page?.nextCursor ? <Button theme={theme} variant="outline" onPress={() => setCursor(page.nextCursor ?? undefined)}>{localize("Kanal berikutnya", "Next channel")}</Button> : null}
      </> : null}
    </View> : null}
    {loading && (open || courseId) ? <ActivityIndicator accessibilityLabel={localize("Memuat kanal", "Loading channels")} /> : null}
  </View>;
}
