import { randomUUID } from "expo-crypto";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import type { TutorScheduleData } from "../../../../../packages/academic/tutor-support";
import type { TutorTicketCommand, TutorTicketEditor } from "../../../../../packages/academic/tutor-ticket";
import { Button } from "../../../components/Button";
import { Input } from "../../../components/Input";
import { useProtectedInteraction } from "../../../routing/protected-interaction";
import type { AcademicScreenProps } from "../contracts";
import { Label, tutorLayout } from "./ui";
import { type AcademicCopy, useAcademicCopy } from "../locale";

type Ticket = TutorScheduleData["tickets"][number];
type Mode = "reply" | "approved" | "rejected";
const actionLabels = (localize: AcademicCopy) => ({ approved: localize("Setujui tiket", "Approve ticket"), rejected: localize("Tolak tiket", "Reject ticket"), reply: localize("Balas", "Reply") });

export function TicketActions({ ticket, editor, theme, refresh, denied }: {
  ticket: Ticket; editor: TutorTicketEditor; theme: AcademicScreenProps["theme"]; refresh(): Promise<void>; denied(): void;
}) {
  const localize = useAcademicCopy();
  const { canInteract } = useProtectedInteraction();
  const frozen = editor.pending(ticket.id);
  const [mode, setMode] = useState<Mode | null>(null);
  const [text, setText] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), [editor, ticket.id]);

  function open(next: Mode) { setMode(next); setText(""); setStatus(""); }
  async function send() {
    if (!canInteract() || pending.current || (!mode && !frozen)) return;
    const command: TutorTicketCommand | undefined = frozen?.command ?? (mode === "reply" ? { action: "reply", message: text.trim() }
      : mode ? { action: "decide", decision: mode, notes: text.trim() } : undefined);
    if (!command || (command.action === "reply" && !command.message)) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    try {
      const result = await editor.submit(ticket.id, frozen ?? { command, requestId: randomUUID() }, controller.signal);
      if (controller.signal.aborted || !canInteract()) return;
      if (result === "saved") {
        setMode(null); setText(""); setStatus(command.action === "reply" ? localize("Balasan terkirim.", "Reply sent.") : localize("Keputusan tersimpan.", "Decision saved."));
        await refresh();
      } else if (result === "denied") denied();
      else if (result === "conflict" || result === "missing") {
        setMode(null); setStatus(localize("Tiket atau jadwal telah berubah. Periksa keadaan terbaru.", "The ticket or schedule has changed. Check the latest status.")); await refresh();
      } else setStatus(result === "unknown" ? localize("Hasil pengiriman belum diketahui.", "The submission has yet to be confirmed.") : localize("Periksa isi permintaan.", "Check the request details."));
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <View style={tutorLayout.group}>
    {ticket.groupName ? <Label theme={theme}>{ticket.groupName}</Label> : null}
    {ticket.decisionNotes ? <Label theme={theme}>{ticket.decisionNotes}</Label> : null}
    {ticket.messages?.map(message => <Label theme={theme} key={message.id}>{[message.sender, message.message].filter(Boolean).join(" · ")}</Label>)}
    {frozen ? <Button theme={theme} variant="outline" disabled={busy} onPress={() => void send()}>{localize("Periksa pengiriman", "Check submission")}</Button>
      : mode ? <>
        <Input theme={theme} accessibilityLabel={mode === "reply" ? localize("Balasan", "Reply") : localize("Catatan keputusan", "Decision notes")} multiline maxLength={2000}
          placeholder={mode === "reply" ? localize("Balasan", "Reply") : localize("Catatan keputusan (opsional)", "Decision notes (optional)")} editable={!busy} value={text} onChangeText={setText} />
        <Button theme={theme} disabled={busy || (mode === "reply" && !text.trim())}
          onPress={() => void send()}>{mode === "reply" ? localize("Kirim balasan", "Send reply") : actionLabels(localize)[mode]}</Button>
        <Button theme={theme} variant="ghost" disabled={busy} onPress={() => setMode(null)}>{localize("Batal", "Cancel")}</Button>
      </> : <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {(ticket.status === "pending" ? ["approved", "rejected", "reply"] as const : ["reply"] as const).map(next =>
          <Button theme={theme} key={next} variant="outline" disabled={busy} onPress={() => open(next)}>{actionLabels(localize)[next]}</Button>)}
      </View>}
    {status ? <Label theme={theme}>{status}</Label> : null}
  </View>;
}
