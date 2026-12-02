import { useRef, useState, useSyncExternalStore, type ComponentRef } from "react";
import { View } from "react-native";
import { parseTutorWeek } from "../../../../../packages/academic/tutor-support";
import { addTutorDays, slotEndTime, tutorFixtureWeek, type TutorFixtureRepository, type TutorSlotDraft } from "../../../../../packages/native-parity/academic/tutor/fixture-interactions";
import { Button } from "../../../components/Button";
import { Input } from "../../../components/Input";
import type { AcademicScreenProps } from "../contracts";
import { SharedDialog } from "../../shared-ui";
import { TutorWeekCalendar } from "./schedule-calendar";
import { Choices, Empty, Heading, Label, Row, TutorDetail, TutorPage, tutorLayout } from "./ui";
import { type AcademicCopy, useAcademicCopy } from "../locale";

type Props = Pick<AcademicScreenProps, "theme" | "navigate" | "back" | "query">;

type ScheduleTab = "calendar" | "tickets" | "groups";

export function TutorSchedule({ theme, back, query, populated, repository }: Props & { populated: boolean; repository: TutorFixtureRepository }) {
  const localize = useAcademicCopy();
  const [week, setWeek] = useState(() => parseTutorWeek(query.week));
  const [tab, setTab] = useState<ScheduleTab>(query.tab === "tickets" ? "tickets" : "calendar");
  const [search, setSearch] = useState("");
  const [selectedDate, setSelectedDate] = useState<string>();
  const { slots } = useSyncExternalStore(repository.subscribe, repository.getSnapshot, repository.getSnapshot);
  const [draft, setDraft] = useState<TutorSlotDraft | null>(null);
  const [error, setError] = useState("");
  const addSlotRef = useRef<ComponentRef<typeof Button>>(null);
  const dateInputRef = useRef<ComponentRef<typeof Input>>(null);
  const monday = addTutorDays(tutorFixtureWeek, week * 7);
  const sunday = addTutorDays(monday, 6);
  const visible = slots.filter((slot) => slot.date >= monday && slot.date <= sunday &&
    `${slot.topic} ${slot.date} ${slot.time} ${slot.location}`.toLowerCase().includes(search.trim().toLowerCase()));
  const activeDate = selectedDate ?? visible[0]?.date ?? monday;

  function saveSlot() {
    if (!draft) return;
    const result = repository.saveSlot(draft);
    if (!result.ok) {
      setError({
        invalid: localize("Periksa tanggal, waktu, dan lokasi untuk sesi tatap muka.", "Check the date, time and location for this in-person session."),
        conflict: localize("Waktu ini bertabrakan dengan slot lain.", "This time overlaps another slot."),
        unavailable: localize("Slot ini sudah tidak tersedia.", "This slot is no longer available."),
      }[result.reason]);
      return;
    }
    setWeek(Math.floor((Date.parse(draft.date) - Date.parse(tutorFixtureWeek)) / (7 * 86_400_000)));
    setSelectedDate(draft.date);
    setDraft(null);
  }

  return <>
    <TutorPage title={localize("Jadwal mengajar", "Teaching schedule")} theme={theme} onBack={back}>
      <Choices<ScheduleTab> theme={theme} label={localize("Bagian jadwal", "Schedule section")} value={tab} change={setTab}
        options={[["calendar", localize("Kalender", "Calendar")], ["tickets", localize("Tiket", "Tickets")], ["groups", localize("Kelas dan kelompok", "Classes and groups")]]} />
      {tab === "calendar" ? <>
        <Button ref={addSlotRef} theme={theme} style={tutorLayout.action} onPress={() => {
          setError("");
          setDraft({ date: selectedDate ?? monday, time: "09:00", mode: "online", topic: "", location: "" });
        }}>{localize("Tambah slot", "Add a slot")}</Button>
        <Input theme={theme} accessibilityLabel={localize("Cari slot", "Search slots")} placeholder={localize("Cari slot, topik, kelompok", "Search slots, topics or groups")} value={search}
          onChangeText={(value) => { setSearch(value); setSelectedDate(undefined); }} style={tutorLayout.input} />
        <TutorWeekCalendar theme={theme} start={monday} week={week} today="2026-11-26" selectedDate={activeDate}
          events={visible.map((slot) => ({
            id: slot.id,
            dateId: slot.date,
            title: slot.topic || localize("Slot ketersediaan", "Availability"),
            caption: [localize(`${slot.time} sampai ${slotEndTime(slot.time)}`, `${slot.time} to ${slotEndTime(slot.time)}`), slot.mode === "online" ? localize("Daring", "Online") : slot.location, slot.booked ? localize("Terisi", "Booked") : localize("Tersedia", "Available")].join(" · "),
            disabled: slot.booked,
          }))}
          onDateChange={setSelectedDate}
          onWeekChange={(direction) => { setSelectedDate(undefined); setWeek((current) => current + direction); }}
          onEventPress={(id) => {
            const slot = visible.find((item) => item.id === id);
            if (slot && !slot.booked) {
              setError("");
              setDraft(slot);
            }
          }}
        />
      </> : null}
      {tab === "tickets" ? (populated ? <Row theme={theme} title={localize("Penjadwalan ulang", "Rescheduling")} subtitle={localize("Kelompok Sel · Biologi Dasar", "Cell Group · Basic Biology")} meta={localize("Menunggu keputusan", "Awaiting decision")}>
        <Label theme={theme}>{localize("Kelompok meminta waktu pengganti.", "The group requested a new time.")}</Label>
      </Row> : <Empty theme={theme} title={localize("Tidak ada tiket penjadwalan ulang atau pembatalan", "No rescheduling or cancellation tickets")} />) : null}
      {tab === "groups" ? (populated ? <Row theme={theme} title={localize("Kelompok Sel", "Cell Group")} subtitle={localize("Biologi Dasar · Tutorial reguler", "Basic Biology · Regular tutorial")} meta="2/8 sesi" />
        : <Empty theme={theme} title={localize("Belum ada kelompok aktif", "No active groups yet")} />) : null}
    </TutorPage>
    <SharedDialog open={Boolean(draft)} theme={theme} title={draft?.id ? localize("Edit slot ketersediaan", "Edit availability slot") : localize("Tambah slot ketersediaan", "Add availability")}
      description={localize("90 menit", "90 minutes")} closeLabel={localize("Kembali", "Back")} onDismiss={() => setDraft(null)} dismissOnBackdrop={false}
      initialFocusRef={dateInputRef} returnFocusRef={addSlotRef} testID="tutor-schedule-slot-dialog"
      footer={<Button theme={theme} style={tutorLayout.action} onPress={saveSlot}>{localize("Simpan slot", "Save slot")}</Button>}>
      {draft ? <>
        <Label theme={theme} tone="strong">{localize("Tanggal (YYYY-MM-DD)", "Date (YYYY-MM-DD)")}</Label>
        <Input ref={dateInputRef} theme={theme} accessibilityLabel={localize("Tanggal", "Date")} value={draft.date} onChangeText={(date) => setDraft({ ...draft, date })} />
        <Label theme={theme} tone="strong">{localize("Mulai (HH:MM)", "Start (HH:MM)")}</Label>
        <Input theme={theme} accessibilityLabel={localize("Waktu mulai", "Start time")} value={draft.time} onChangeText={(time) => setDraft({ ...draft, time })} />
        <Choices<TutorSlotDraft["mode"]> theme={theme} label={localize("Mode sesi", "Session mode")} value={draft.mode} change={(mode) => setDraft({ ...draft, mode })}
          options={[["online", localize("Daring", "Online")], ["offline", localize("Tatap muka", "In person")]]} />
        {draft.mode === "offline" ? <Input theme={theme} accessibilityLabel={localize("Lokasi", "Location")} placeholder={localize("Lokasi atau ruangan", "Location or room")} value={draft.location}
          onChangeText={(location) => setDraft({ ...draft, location })} /> : null}
        <Input theme={theme} accessibilityLabel={localize("Topik sesi", "Session topic")} placeholder={localize("Topik sesi (opsional)", "Session topic (optional)")} value={draft.topic} onChangeText={(topic) => setDraft({ ...draft, topic })} />
        {error ? <Label theme={theme} tone="error">{error}</Label> : null}
      </> : null}
    </SharedDialog>
  </>;
}

const thread = (localize: AcademicCopy) => ({
  title: localize("Apa perbedaan difusi dan osmosis?", "What's the difference between diffusion and osmosis?"),
  body: localize("Kapan perpindahan zat melalui membran disebut osmosis?", "When is transport across a membrane called osmosis?"),
  student: "Nadia Lestari",
});

export function TutorDiscussions({ courseTitle, courseId, populated, theme, back, repository }: Props & {
  courseTitle?: string;
  courseId?: string;
  populated: boolean;
  repository: TutorFixtureRepository;
}) {
  const localize = useAcademicCopy();
  const [search, setSearch] = useState("");
  const [active, setActive] = useState(false);
  const [answer, setAnswer] = useState("");
  const { discussionReplies: responses } = useSyncExternalStore(repository.subscribe, repository.getSnapshot, repository.getSnapshot);
  const visible = populated && `${thread(localize).title} ${thread(localize).body} ${thread(localize).student}`.toLowerCase().includes(search.trim().toLowerCase());
  return <>
    <TutorPage title={localize("Diskusi", "Discussions")} subtitle={courseTitle} theme={theme} onBack={back}>
      <Input theme={theme} accessibilityLabel={localize("Cari diskusi", "Search discussions")} placeholder={localize("Cari diskusi", "Search discussions")} value={search} onChangeText={setSearch} style={tutorLayout.input} />
      {visible ? <Row theme={theme} title={thread(localize).title} subtitle={localize(`${thread(localize).student} · Biologi Dasar`, `${thread(localize).student} · Basic Biology`)} meta={localize(`${responses.length} jawaban`, `${responses.length} answers`)} onPress={() => setActive(true)} />
        : <Empty theme={theme} title={search.trim() ? localize("Diskusi tidak ditemukan", "Discussion not found") : localize("Belum ada diskusi", "No discussions yet")} />}
    </TutorPage>
    {active ? <TutorDetail title={thread(localize).title} subtitle={thread(localize).student} theme={theme} onBack={() => setActive(false)}
      footer={<View style={tutorLayout.group}>
        <Input theme={theme} accessibilityLabel={localize("Jawaban", "Answer")} placeholder={localize("Tulis jawaban", "Write an answer")} multiline value={answer} onChangeText={setAnswer} />
        <Button theme={theme} style={tutorLayout.action} disabled={!answer.trim()} onPress={() => {
          if (repository.replyToDiscussion(courseId, answer)) setAnswer("");
        }}>{localize("Kirim jawaban", "Send answer")}</Button>
      </View>}>
      <Label theme={theme}>{thread(localize).body}</Label>
      <Heading theme={theme} title={localize("Jawaban", "Answer")} count={String(responses.length)} />
      {responses.map((response) => <Row key={response.id} theme={theme} title={localize("Anda", "You")} subtitle={response.body} />)}
    </TutorDetail> : null}
  </>;
}
