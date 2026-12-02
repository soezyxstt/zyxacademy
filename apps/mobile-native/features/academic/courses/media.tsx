import { useState } from "react";
import { Linking, View } from "react-native";
import type { CourseFixture, CoursePlaylist, CourseVideo, Flashcard, FlashcardSet } from "../../../../../packages/native-parity/academic/courses/fixtures";
import type { AcademicActor } from "../contracts";
import { DeleteRecord } from "./overview";
import { MutationStatus, useCourseMutation } from "./scope";
import { Action, CourseDialog, CourseStatus, DataRow, Field, Ink, Panel, Picker, SearchBox, layout } from "./ui";
import { useAcademicCopy } from "../locale";

type EditField = { name: string; label: string; value: string; multiline?: boolean; choices?: readonly { id: string; label: string }[] };
type EditMedia = {
  title: string;
  fields: readonly EditField[];
  apply(current: CourseFixture, changes: Record<string, string>, id: string): CourseFixture | string;
};

function MediaEditor({ actor, data, edit, close }: { actor: AcademicActor; data: CourseFixture; edit: EditMedia; close(): void }) {
  const localize = useAcademicCopy();
  const [revision] = useState(data.revision);
  const [values, setValues] = useState(() => Object.fromEntries(edit.fields.map((field) => [field.name, field.value])));
  const mutation = useCourseMutation(actor, close);
  const change = (name: string) => (value: string) => {
    setValues((prev) => ({ ...prev, [name]: value }));
    mutation.clear();
  };
  const save = () => mutation.submit({
    slug: data.course.slug, operation: "update", revision,
    apply(current, id) {
      if (!current) return localize("Mata kuliah tidak ditemukan.", "No courses found.");
      return edit.apply(current, Object.fromEntries(Object.entries(values).map(([name, value]) => [name, value.trim()])), id);
    },
  });

  return (
    <CourseDialog title={edit.title} onClose={close}>
      {edit.fields.map((field) => field.choices ? (
        <Picker key={field.name} label={field.label} selected={values[field.name]} onSelect={change(field.name)} options={field.choices} />
      ) : (
        <Field key={field.name} label={field.label} value={values[field.name]} onChangeText={change(field.name)}
          multiline={field.multiline} autoCapitalize={field.name === "url" ? "none" : undefined} autoCorrect={field.name !== "url"} />
      ))}
      <MutationStatus mutation={mutation} reload={close} />
      <Action label={localize("Simpan", "Save")} onPress={save} variation="default" disabled={mutation.result?.status === "retry" || mutation.result?.status === "conflict"} />
    </CourseDialog>
  );
}

type DeleteMedia = { title: string; impact: string; apply(current: CourseFixture): CourseFixture | string };

export function CourseVideos({ data, actor }: { data: CourseFixture; actor: AcademicActor }) {
  const localize = useAcademicCopy();
  const [editing, setEditing] = useState<EditMedia | null>(null);
  const [deleting, setDeleting] = useState<DeleteMedia | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [preview, setPreview] = useState<CourseVideo | null>(null);
  const [playError, setPlayError] = useState(false);
  const term = search.trim().toLocaleLowerCase("id");
  const playlists = data.playlists.filter((item) => item.title.toLocaleLowerCase("id").includes(term) ||
    item.videos.some((video) => video.title.toLocaleLowerCase("id").includes(term)));

  function editPlaylist(playlist?: CoursePlaylist) {
    setEditing({
      title: playlist ? localize("Edit daftar putar", "Edit playlist") : localize("Tambah daftar putar", "Add playlist"),
      fields: [{ name: "title", label: localize("Judul daftar putar", "Playlist title"), value: playlist?.title ?? "" }],
      apply(current, { title }, id) {
        if (!title) return localize("Judul daftar putar wajib diisi.", "Enter a playlist title.");
        const next = { id: playlist?.id ?? id, title, videos: playlist?.videos ?? [] };
        return { ...current, playlists: playlist ? current.playlists.map((item) => item.id === playlist.id ? next : item) : [...current.playlists, next] };
      },
    });
  }

  function editVideo(playlist: CoursePlaylist, video?: CourseVideo) {
    setEditing({
      title: video ? "Edit video" : localize("Tambah video", "Add video"),
      fields: [
        { name: "title", label: localize("Judul video", "Video title"), value: video?.title ?? "" },
        { name: "url", label: localize("Tautan video HTTPS", "HTTPS video link"), value: video?.url ?? "" },
      ],
      apply(current, { title, url }, id) {
        if (!title) return localize("Judul video wajib diisi.", "Enter a video title.");
        try {
          if (new URL(url).protocol !== "https:") return localize("Gunakan tautan HTTPS.", "Use an HTTPS link.");
        } catch {
          return localize("Masukkan tautan video yang valid.", "Enter a valid video link.");
        }
        const next = { id: video?.id ?? id, title, url, duration: video?.duration ?? "" };
        return { ...current, playlists: current.playlists.map((item) => item.id === playlist.id ? {
          ...item, videos: video ? item.videos.map((entry) => entry.id === video.id ? next : entry) : [...item.videos, next],
        } : item) };
      },
    });
  }

  return (
    <>
      <SearchBox label={localize("Cari video atau daftar putar", "Search videos or playlists")} value={search} onChange={setSearch} />
      <Panel title={localize("Daftar putar", "Playlist")} action={<Action label={localize("Tambah", "Add")} onPress={() => editPlaylist()} />}>
        {playlists.length ? playlists.map((playlist) => (
          <View key={playlist.id} style={layout.compact}>
            <DataRow title={playlist.title} detail={localize(`${playlist.videos.length} video`, `${playlist.videos.length} videos`)}
              onPress={() => setExpanded(playlist.id === expanded ? null : playlist.id)} expanded={playlist.id === expanded} />
            {playlist.id === expanded ? (
              <>
                <View style={layout.row}>
                  <Action label={localize("Tambah video", "Add video")} onPress={() => editVideo(playlist)} />
                  <Action label={localize("Edit daftar", "Edit list")} onPress={() => editPlaylist(playlist)} variation="ghost" />
                  <Action label={localize("Hapus daftar", "Delete list")} onPress={() => setDeleting({
                    title: playlist.title, impact: localize(`${playlist.videos.length} video dalam daftar akan dihapus.`, `${playlist.videos.length} videos in the playlist will be deleted.`),
                    apply: (current) => ({ ...current, playlists: current.playlists.filter((item) => item.id !== playlist.id) }),
                  })} variation="ghost" />
                </View>
                {playlist.videos.map((video) => (
                  <View style={layout.group} key={video.id}>
                    <DataRow title={video.title} detail={video.duration} onPress={() => { setPlayError(false); setPreview(video); }} />
                    <View style={layout.row}>
                      <Action label="Edit video" onPress={() => editVideo(playlist, video)} variation="ghost" />
                      <Action label={localize("Hapus video", "Delete video")} onPress={() => setDeleting({
                        title: video.title, impact: localize("Video akan dihapus dari daftar putar.", "The video will be removed from the playlist."),
                        apply: (current) => ({ ...current, playlists: current.playlists.map((item) => item.id === playlist.id ? {
                          ...item, videos: item.videos.filter((entry) => entry.id !== video.id),
                        } : item) }),
                      })} variation="ghost" />
                    </View>
                  </View>
                ))}
              </>
            ) : null}
          </View>
        )) : <CourseStatus label={term ? localize("Tidak ada video yang sesuai.", "No videos match your search.") : localize("Belum ada daftar putar.", "No playlists yet.")} />}
      </Panel>
      {preview ? (
        <CourseDialog title={preview.title} onClose={() => setPreview(null)}>
          {preview.duration ? <Ink kind="meta" tone="muted">{preview.duration}</Ink> : null}
          {playError ? <CourseStatus label={localize("Tautan video tidak dapat dibuka.", "Could not open the video link.")} error /> : null}
          <Action label={localize("Buka video", "Open video")} onPress={() => { setPlayError(false); void Linking.openURL(preview.url).catch(() => setPlayError(true)); }} />
        </CourseDialog>
      ) : null}
      {editing ? <MediaEditor data={data} actor={actor} edit={editing} close={() => setEditing(null)} /> : null}
      {deleting ? <DeleteRecord data={data} actor={actor} {...deleting} close={() => setDeleting(null)} /> : null}
    </>
  );
}

export function CourseFlashcards({ data, actor }: { data: CourseFixture; actor: AcademicActor }) {
  const localize = useAcademicCopy();
  const [editing, setEditing] = useState<EditMedia | null>(null);
  const [deleting, setDeleting] = useState<DeleteMedia | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [flippedCard, setFlippedCard] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [chapter, setChapter] = useState("");
  const term = search.trim().toLocaleLowerCase("id");
  const chapters = data.chapters.map(({ id, title }) => ({ id, label: title }));
  const sets = data.flashcards.filter((set) => (!chapter || set.chapterId === chapter) && set.title.toLocaleLowerCase("id").includes(term));

  function editSet(set?: FlashcardSet) {
    setEditing({
      title: set ? localize("Edit set kartu", "Edit flashcard set") : localize("Tambah set kartu", "Add flashcard set"),
      fields: [
        { name: "title", label: localize("Judul set", "Set title"), value: set?.title ?? "" },
        { name: "chapterId", label: localize("Bab", "Chapter"), value: set?.chapterId ?? "", choices: chapters },
        { name: "status", label: localize("Status set", "Set status"), value: set?.status ?? "draft", choices: [{ id: "draft", label: localize("Draf", "Draft") }, { id: "published", label: localize("Terbit", "Published") }] },
      ],
      apply(current, values, id) {
        if (!values.title) return localize("Judul set kartu wajib diisi.", "Enter a flashcard set title.");
        if (!current.chapters.some((item) => item.id === values.chapterId)) return localize("Pilih bab untuk set kartu.", "Choose a chapter for the flashcard set.");
        const status = values.status === "published" ? "published" : "draft";
        if (status === "published" && !set?.cards.length) return localize("Tambahkan kartu sebelum menerbitkan set ini.", "Add a card before publishing this set.");
        const next = { id: set?.id ?? id, title: values.title, chapterId: values.chapterId, status, cards: set?.cards ?? [] } satisfies FlashcardSet;
        return { ...current, flashcards: set ? current.flashcards.map((item) => item.id === set.id ? next : item) : [...current.flashcards, next] };
      },
    });
  }

  function editCard(set: FlashcardSet, card?: Flashcard) {
    setEditing({
      title: card ? localize("Edit kartu", "Edit card") : localize("Tambah kartu", "Add card"),
      fields: [
        { name: "front", label: localize("Sisi depan", "Front side"), value: card?.front ?? "", multiline: true },
        { name: "back", label: localize("Sisi belakang", "Back side"), value: card?.back ?? "", multiline: true },
      ],
      apply(current, { front, back }, id) {
        if (!front || !back) return localize("Isi kedua sisi kartu.", "Fill in both sides of the card.");
        const next = { id: card?.id ?? id, front, back };
        return { ...current, flashcards: current.flashcards.map((item) => item.id === set.id ? {
          ...item, cards: card ? item.cards.map((entry) => entry.id === card.id ? next : entry) : [...item.cards, next],
        } : item) };
      },
    });
  }

  return (
    <>
      <SearchBox label={localize("Cari set kartu", "Search flashcard sets")} value={search} onChange={setSearch} />
      {chapters.length ? <Picker label={localize("Bab", "Chapter")} options={[{ id: "", label: localize("Semua bab", "All chapters") }, ...chapters]} selected={chapter} onSelect={setChapter} /> : null}
      <Panel title={localize("Set kartu", "Flashcard set")} action={<Action label={localize("Tambah set", "Add set")} onPress={() => editSet()} disabled={!chapters.length} />}>
        {!chapters.length ? <CourseStatus label={localize("Buat bab sebelum menambah set kartu.", "Create a chapter before adding a flashcard set.")} /> : null}
        {sets.length ? sets.map((set) => (
          <View key={set.id} style={layout.group}>
            <DataRow title={set.title} description={`${chapters.find((item) => item.id === set.chapterId)?.label ?? localize("Tanpa bab", "No chapter")} · ${set.status === "published" ? localize("Terbit", "Published") : localize("Draf", "Draft")}`}
              detail={localize(`${set.cards.length} kartu`, `${set.cards.length} cards`)} onPress={() => setExpanded(set.id === expanded ? null : set.id)} expanded={set.id === expanded} />
            {expanded === set.id ? (
              <>
                <View style={layout.row}>
                  <Action label={localize("Tambah kartu", "Add card")} onPress={() => editCard(set)} />
                  <Action label={localize("Edit set kartu", "Edit flashcard set")} onPress={() => editSet(set)} variation="ghost" />
                  <Action label={localize("Hapus set", "Delete set")} onPress={() => setDeleting({
                    title: set.title, impact: localize(`Set dan ${set.cards.length} kartu akan dihapus.`, `The set and its ${set.cards.length} cards will be deleted.`),
                    apply: (current) => ({ ...current, flashcards: current.flashcards.filter((item) => item.id !== set.id) }),
                  })} variation="ghost" />
                </View>
                {set.cards.map((card) => (
                  <View key={card.id} style={layout.compact}>
                    <DataRow title={card.front} description={flippedCard === card.id ? card.back : undefined}
                      onPress={() => setFlippedCard(flippedCard === card.id ? null : card.id)} expanded={flippedCard === card.id} />
                    {flippedCard === card.id ? (
                      <View style={layout.row}>
                        <Action label={localize("Edit kartu", "Edit card")} onPress={() => editCard(set, card)} variation="ghost" />
                        <Action label={localize("Hapus kartu", "Delete card")} onPress={() => setDeleting({
                          title: "kartu", impact: card.front,
                          apply: (current) => ({ ...current, flashcards: current.flashcards.map((item) => item.id === set.id ? {
                            ...item, cards: item.cards.filter((entry) => entry.id !== card.id),
                          } : item) }),
                        })} variation="ghost" />
                      </View>
                    ) : null}
                  </View>
                ))}
              </>
            ) : null}
          </View>
        )) : <CourseStatus label={term || chapter ? localize("Tidak ada set pada pilihan ini.", "No sets match your selection.") : localize("Belum ada set kartu.", "No flashcard sets yet.")} />}
      </Panel>
      {editing ? <MediaEditor data={data} actor={actor} edit={editing} close={() => setEditing(null)} /> : null}
      {deleting ? <DeleteRecord data={data} actor={actor} {...deleting} close={() => setDeleting(null)} /> : null}
    </>
  );
}
