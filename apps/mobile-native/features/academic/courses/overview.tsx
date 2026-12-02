import { useContext, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { nativeRadii } from "../../../../../packages/design-tokens/native-colors";
import { allowedCategories } from "../../../../../packages/academic/course-categories";
import { parseCoursePricingInput, type CoursePricing } from "../../../../../packages/academic/course-pricing";
import { emptyCourseFixture, type CourseFixture } from "../../../../../packages/native-parity/academic/courses/fixtures";
import { adminCoursePath, filterAdminCourses, type AdminChapter, type AdminCourse, type AdminCourseOverview } from "../../../../../packages/native-parity/academic/courses/model";
import { NativeListRow, NativeResponsiveList, SharedUiSearch } from "../../shared-ui";
import type { AdminChapterArchiver, AdminChapterEditor, AdminChapterReorder, AdminCourseCreateDraft, CourseWriteTarget } from "../../../../../packages/native-parity/academic/courses/edit-contract";
import { Button } from "../../../components/Button";
import { nativeTypography } from "../../../typography";
import { NavigationIcon } from "../../shared-ui/navigation-icons";
import { LiveChapterArchive, LiveChapterEditor, LiveChapterOrder } from "./live-chapters";
import { LiveCourseCreateForm } from "./live-management";
import { displayWib, formatWib } from "./course-pricing-fields";
import type { AcademicActor } from "../contracts";
import { MutationStatus, useCourseMutation } from "./scope";
import { Action, CourseDialog, CourseStatus, CourseTheme, Field, Ink, Metrics, Panel, Picker, layout, useCourseColors } from "./ui";
import { useAcademicCopy, type AcademicCopy } from "../locale";

type Navigate = (path: string) => void;
const pricingChoices = (localize: AcademicCopy) => [
  { id: "premium", label: "Premium" },
  { id: "free", label: localize("Gratis", "Free") },
  { id: "limited_time_free", label: localize("Gratis sementara", "Free for a limited time") },
] as const;
const courseCategoryChoices = allowedCategories.map((id) => ({ id, label: id }));
const pageSize = 12;
type CourseListEntry = AdminCourse & { pricing?: CoursePricing["category"] };

function CourseTag({ children }: { children: string }) {
  const palette = useCourseColors();
  return <Text style={[courseStyles.tag, { color: palette.foreground, backgroundColor: palette.muted }]}>{children}</Text>;
}

function CourseId({ id }: { id: string }) {
  const palette = useCourseColors();
  return <Text style={[courseStyles.id, { color: palette.mutedForeground }]}>{id}</Text>;
}

function CourseIconAction({ label, onPress, testID, glyph = "+", primary = false }: {
  label: string; onPress(): void; testID: string; glyph?: string; primary?: boolean;
}) {
  const theme = useContext(CourseTheme);
  return <Button theme={theme} accessibilityLabel={label} onPress={onPress} testID={testID} size="icon-lg" variant={primary ? "default" : "outline"}
    style={courseStyles.iconAction} renderIcon={(color) => <Text accessible={false} style={[courseStyles.actionGlyph, { color }]}>{glyph}</Text>} />;
}

function CourseCatalogRow({ course, navigate }: { course: CourseListEntry; navigate: Navigate }) {
  const localize = useAcademicCopy();
  const palette = useCourseColors();
  const [focused, setFocused] = useState(false);
  const counts = localize(`${course.chapterCount} bab · ${course.materialCount} dokumen · ${course.quizCount} kuis`, `${course.chapterCount} chapters · ${course.materialCount} documents · ${course.quizCount} quizzes`);
  const access = pricingChoices(localize).find(({ id }) => id === course.pricing)?.label;
  return <Pressable accessibilityRole="link" accessibilityLabel={[course.title, course.id, course.category, access, counts].filter(Boolean).join(", ")}
    testID={`course-row-${course.slug}`} onPress={() => navigate(adminCoursePath(course.slug))} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
    style={({ pressed }) => [courseStyles.catalogRow, pressed && { backgroundColor: `${palette.primary}14` },
      focused && { outlineColor: palette.accent, outlineWidth: 2, outlineOffset: -2 }]}>
    <Text style={[courseStyles.catalogTitle, { color: palette.foreground }]}>{course.title}</Text>
    <View style={courseStyles.metadata}>
      <CourseId id={course.id} />
      <CourseTag>{course.category}</CourseTag>
      {access ? <Ink kind="meta" tone="muted">{access}</Ink> : null}
    </View>
    <Ink kind="meta" tone="muted">{counts}</Ink>
  </Pressable>;
}

export function CourseList({ courses, actor, navigate, allowCreate, createCourse, initialSearch, initialCategory, pending, readError, retry }: {
  courses: readonly CourseListEntry[];
  actor: AcademicActor;
  navigate: Navigate;
  allowCreate: boolean;
  createCourse?: CourseWriteTarget<AdminCourseCreateDraft>;
  initialSearch: string;
  initialCategory: string;
  pending?: boolean;
  readError?: boolean;
  retry?(): void;
}) {
  const localize = useAcademicCopy();
  const theme = useContext(CourseTheme);
  const palette = useCourseColors();
  const [search, setSearch] = useState(initialSearch);
  const [searchOpen, setSearchOpen] = useState(false);
  const [category, setCategory] = useState(initialCategory);
  const [page, setPage] = useState(0);
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState(false);
  const filtered = filterAdminCourses(courses, search, category);
  const visiblePage = Math.min(page, Math.max(0, Math.ceil(filtered.length / pageSize) - 1));
  const visible = filtered.slice(visiblePage * pageSize, (visiblePage + 1) * pageSize);
  const categories = [...new Set([category, ...courses.map((course) => course.category)].filter(Boolean))].sort((first, right) => first.localeCompare(right, "id"));
  const reset = () => { setSearch(""); setCategory(""); setPage(0); };
  const filtersActive = Boolean(search || category);
  const searching = searchOpen || Boolean(search);
  const emptyTitle = filtersActive ? localize("Tidak ada mata kuliah yang sesuai.", "No courses match your filters.") : localize("Belum ada mata kuliah.", "No courses yet.");
  return (
    <>
      <View style={courseStyles.toolbar}>
        <View style={courseStyles.filter}>
          <Picker compact label={localize("Kategori mata kuliah", "Course category")} selected={category} onSelect={(value) => { setCategory(value); setPage(0); }} testID="course-category"
            options={[{ id: "", label: pending || readError ? localize("Semua kategori", "All categories") : localize(`Semua (${courses.length})`, `All (${courses.length})`) }, ...categories.map((id) => ({ id, label: id }))]} />
        </View>
        {filtersActive ? <Action label={localize("Atur ulang", "Reset")} onPress={reset} testID="course-clear-filters" variation="ghost" /> : null}
        <View style={searching ? courseStyles.expandedSearch : undefined}>
          <SharedUiSearch label={localize("Cari mata kuliah", "Explore courses")} clearLabel={localize("Hapus pencarian", "Clear search")} value={search} theme={theme}
            onValueChange={(value) => { setSearch(value); setPage(0); }} testID="course-search"
            expansion={{ expanded: searchOpen, onExpandedChange: setSearchOpen, closeLabel: localize("Tutup pencarian", "Close search") }} />
        </View>
        {allowCreate && !searching ? <CourseIconAction label={createCourse?.pending() ? localize("Periksa penyimpanan", "Check save status") : localize("Tambah mata kuliah", "Add course")}
          onPress={() => { setCreated(false); setCreating(true); }} testID="course-create" primary /> : null}
      </View>
      {created ? <CourseStatus label={localize("Mata kuliah dibuat.", "Course created.")} /> : null}
      {!pending && !readError && !visible.length ? <View style={courseStyles.empty} accessibilityLiveRegion="polite">
        <NavigationIcon name="book" size={22} color={palette.mutedForeground} />
        <Ink kind="strong">{emptyTitle}</Ink>
      </View> : <View style={[courseStyles.catalog, { borderColor: palette.border }]}><NativeResponsiveList
        label={localize("Daftar mata kuliah", "Course list")}
        theme={theme}
        state={pending ? { status: "loading", label: localize("Memuat mata kuliah", "Loading courses") }
          : readError && retry ? {
            status: "error", title: localize("Data mata kuliah gagal dimuat.", "Could not load course data."),
            action: { id: "retry", label: localize("Coba lagi", "Try again") }, onAction: retry,
          } : { status: "ready", rows: visible }}
        empty={{ title: emptyTitle }}
        getRowKey={(row) => row.id}
        renderRow={(course, listLayout) => listLayout === "compact" ? <CourseCatalogRow course={course} navigate={navigate} /> : (
          <NativeListRow
            layout={listLayout}
            theme={theme}
            title={course.title}
            subtitle={`${course.id} · ${course.category}`}
            metadata={[
              { id: "chapters", label: localize("Bab", "Chapter"), value: String(course.chapterCount) },
              { id: "materials", label: localize("Materi", "Material"), value: String(course.materialCount) },
              { id: "quizzes", label: localize("Kuis", "Quiz"), value: String(course.quizCount) },
            ]}
            primary={{ testID: `course-row-${course.slug}`, role: "link", onPress: () => navigate(adminCoursePath(course.slug)) }}
          />
        )}
      /></View>}
      {filtered.length > pageSize ? (
        <View style={layout.row}>
          <Action label={localize("Sebelumnya", "Previous")} onPress={() => setPage(visiblePage - 1)} disabled={visiblePage === 0} />
          <Ink kind="meta" tone="muted">{visiblePage + 1} / {Math.ceil(filtered.length / pageSize)}</Ink>
          <Action label={localize("Berikutnya", "Next")} onPress={() => setPage(visiblePage + 1)} disabled={(visiblePage + 1) * pageSize >= filtered.length} />
        </View>
      ) : null}
      {creating && createCourse ? <LiveCourseCreateForm target={createCourse} close={() => setCreating(false)}
        saved={() => { setCreating(false); setCreated(true); reset(); retry?.(); }}
        reload={() => { setCreating(false); retry?.(); }} /> : creating ? (
        <CourseDialog title={localize("Tambah mata kuliah", "Add course")} onClose={() => setCreating(false)}>
          <CourseFields actor={actor} onCancel={() => setCreating(false)} onSaved={() => { setCreating(false); setCreated(true); reset(); }} />
        </CourseDialog>
      ) : null}
    </>
  );
}

function CourseFields({ actor, data, onSaved, onCancel, onReload }: {
  actor: AcademicActor;
  data?: CourseFixture;
  onSaved(): void;
  onCancel(): void;
  onReload?(): void;
}) {
  const localize = useAcademicCopy();
  const course = data?.course;
  const [revision, setRevision] = useState(data?.revision ?? null);
  const [id, setId] = useState(course?.id ?? "");
  const [title, setTitle] = useState(course?.title ?? "");
  const [category, setCategory] = useState(course?.category ?? "");
  const [description, setDescription] = useState(course?.description ?? "");
  const [access, setAccess] = useState<CoursePricing["category"]>(data?.pricing.category ?? "premium");
  const [start, setStart] = useState(displayWib(data?.pricing.startsAt));
  const [end, setEnd] = useState(displayWib(data?.pricing.endsAt));
  const mutation = useCourseMutation(actor, () => {
    setRevision((value) => (value ?? 0) + 1);
    onSaved();
  });

  function reset() {
    setTitle(course?.title ?? "");
    setCategory(course?.category ?? "");
    setDescription(course?.description ?? "");
    setAccess(data?.pricing.category ?? "premium");
    setStart(displayWib(data?.pricing.startsAt));
    setEnd(displayWib(data?.pricing.endsAt));
    setRevision(data?.revision ?? null);
    mutation.clear();
  }

  function save() {
    const cleanId = id.trim().toLowerCase();
    const cleanTitle = title.trim();
    const cleanDescription = description.trim() || null;
    mutation.submit({
      slug: course?.slug ?? cleanId, operation: course ? "update" : "create", revision,
      apply(current) {
        if (!/^[a-z0-9-]+$/.test(cleanId)) return localize("ID hanya boleh berisi huruf kecil, angka, dan tanda hubung.", "Use lowercase letters, numbers and hyphens in the ID.");
        if (!cleanTitle) return localize("Nama mata kuliah wajib diisi.", "Course name is required.");
        if (!courseCategoryChoices.some((item) => item.id === category) && !(data?.canonicalOnly && category === "Umum")) {
          return localize("Pilih kategori mata kuliah.", "Choose a course category.");
        }
        let pricing: CoursePricing;
        try {
          pricing = parseCoursePricingInput({ category: access, startsAt: formatWib(start), endsAt: formatWib(end) });
          if (access === "limited_time_free" && (start !== displayWib(pricing.startsAt) || end !== displayWib(pricing.endsAt))) {
            return localize("Masukkan tanggal dan waktu WIB yang valid.", "Enter a valid date and time in WIB.");
          }
        } catch {
          return localize("Masukkan waktu mulai dan akhir WIB yang valid. Waktu akhir harus setelah waktu mulai.", "Enter valid start and end times in WIB. The end must follow the start.");
        }
        const initial = current ?? emptyCourseFixture({ id: cleanId, slug: cleanId, title: cleanTitle,
          category, description: cleanDescription, chapterCount: 0, materialCount: 0, quizCount: 0 });
        return { ...initial, course: { ...initial.course, title: cleanTitle, category, description: cleanDescription }, pricing };
      },
    });
  }

  const change = (set: (value: string) => void) => (value: string) => { mutation.clear(); set(value); };
  const blocked = mutation.result?.status === "conflict" || mutation.result?.status === "retry";
  return (
    <View style={layout.group}>
      {course ? <Ink kind="meta" tone="muted">{course.id}</Ink> : (
        <Field label={localize("ID mata kuliah", "Course ID")} value={id} onChangeText={change(setId)} autoCapitalize="none" autoCorrect={false} testID="course-field-id" />
      )}
      <Field label={localize("Nama mata kuliah", "Course name")} value={title} onChangeText={change(setTitle)} testID="course-field-title" />
      {data?.canonicalOnly ? <Ink>{category}</Ink> : (
        <Picker label={localize("Kategori", "Category")} selected={category} onSelect={change(setCategory)} options={courseCategoryChoices} testID="course-field-category" />
      )}
      {!data?.canonicalOnly ? <Field label={localize("Deskripsi", "Description")} multiline value={description} onChangeText={change(setDescription)} /> : null}
      <Picker label={localize("Akses mata kuliah", "Course access")} selected={access} onSelect={(value) => { mutation.clear(); setAccess(value as CoursePricing["category"]); }}
        options={pricingChoices(localize)} testID="course-field-access" />
      {access === "limited_time_free" ? (
        <View style={layout.group}>
          <Ink kind="meta" tone="muted">{localize("Gunakan format YYYY-MM-DD JJ:MM dalam WIB.", "Use YYYY-MM-DD HH:MM in WIB.")}</Ink>
          <Field label={localize("Mulai gratis", "Get started for free")} value={start} onChangeText={change(setStart)} placeholder="2026-12-01 08:00" />
          <Field label={localize("Akhir gratis", "Free access ends")} value={end} onChangeText={change(setEnd)} placeholder="2026-12-07 23:59" />
        </View>
      ) : null}
      <MutationStatus mutation={mutation} reload={onReload ?? reset} success={localize("Perubahan tersimpan.", "Changes saved.")} />
      <View style={layout.row}>
        <Action label={localize("Simpan", "Save")} onPress={save} variation="default" testID="course-save" disabled={blocked} />
        <Action label={localize("Batal", "Cancel")} onPress={onCancel} variation="ghost" />
      </View>
    </View>
  );
}

export function CourseOverview({ data, fixture, liveChapterEditor, actor, navigate }: {
  data: AdminCourseOverview;
  fixture?: CourseFixture;
  liveChapterEditor?: { save: AdminChapterEditor; archive?: AdminChapterArchiver; reorder?: AdminChapterReorder; refresh(): void };
  actor: AcademicActor;
  navigate: Navigate;
}) {
  const localize = useAcademicCopy();
  const palette = useCourseColors();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [editing, setEditing] = useState<AdminChapter | "new" | null>(null);
  const [deleting, setDeleting] = useState<AdminChapter | null>(null);
  const [ordering, setOrdering] = useState(false);
  const reorder = useCourseMutation(actor, () => undefined);
  const { course, chapters, chapterEdit } = data;
  const canEdit = fixture || (liveChapterEditor && chapterEdit);
  const createPending = liveChapterEditor?.save(course.id).pending();
  const orderTarget = chapterEdit ? liveChapterEditor?.reorder?.(course.id) : undefined;
  const pendingOrder = orderTarget?.pending();
  const canReorder = !!orderTarget && (pendingOrder || (chapters.length > 1 && chapters.length <= 1000));

  function move(chapter: AdminChapter, offset: number) {
    if (!fixture) return;
    const index = chapters.findIndex((item) => item.id === chapter.id);
    if (index + offset < 0 || index + offset >= chapters.length) return;
    const order = chapters.map((item) => item.id);
    [order[index], order[index + offset]] = [order[index + offset], order[index]];
    reorder.submit({
      slug: course.slug, operation: "update", revision: fixture.revision,
      apply: (current) => {
        if (!current) return localize("Mata kuliah tidak ditemukan.", "No courses found.");
        const byId = new Map(current.chapters.map((item) => [item.id, item]));
        return { ...current, chapters: order.map((id) => byId.get(id)!) };
      },
    });
  }

  return (
    <>
      <View style={[courseStyles.metadata, courseStyles.courseIdentity]}>
        <CourseId id={course.id} />
        <Ink kind="meta" tone="muted">{course.category}</Ink>
      </View>
      <View style={[courseStyles.chapterHeader, { borderColor: palette.border }]}>
        <View style={courseStyles.metadata}>
          <NavigationIcon name="classes" color={palette.mutedForeground} size={18} />
          <Ink kind="heading">{localize(`${chapters.length} bab`, `${chapters.length} chapters`)}</Ink>
        </View>
        {(canReorder || canEdit) ? <View style={layout.row}>
          {canReorder ? <Action label={pendingOrder ? localize("Periksa urutan", "Check order") : localize("Susun bab", "Reorder chapters")}
            onPress={() => setOrdering(true)} testID="course-chapter-order" /> : null}
          {canEdit ? createPending
            ? <Action label={localize("Periksa bab baru", "Check new chapter")} onPress={() => setEditing("new")} testID="course-chapter-create" />
            : <CourseIconAction label={localize("Tambah bab", "Add chapter")} onPress={() => setEditing("new")} testID="course-chapter-create" primary /> : null}
        </View> : null}
      </View>
      <View>
        <MutationStatus mutation={reorder} reload={reorder.clear} success={localize("Urutan bab tersimpan.", "Chapter order saved.")} />
        {chapters.length === 0 ? <CourseStatus label={localize("Belum ada bab.", "No chapters yet.")} /> : chapters.map((chapter, index) => {
          const chapterNumber = index + 1;
          const isExpanded = expanded === chapter.id;
          const editPending = liveChapterEditor?.save(course.id, chapter.id).pending();
          const archiveTarget = chapterEdit ? liveChapterEditor?.archive?.(course.id, chapter.id) : undefined;
          const editTestId = `course-chapter-edit-${chapter.id}`;
          const summary = <>
            <View style={courseStyles.metadata}>
              <CourseTag>{localize(`Bab ${chapterNumber}`, `Chapter ${chapterNumber}`)}</CourseTag>
              <Ink kind="strong">{chapter.title}</Ink>
            </View>
            {chapter.description ? <Ink kind="meta" tone="muted">{chapter.description}</Ink> : null}
            <View style={courseStyles.metadata}>
              <CourseTag>{localize(`${chapter.materialCount} dokumen`, `${chapter.materialCount} documents`)}</CourseTag>
              <CourseTag>{localize(`${chapter.questionCount} soal`, `${chapter.questionCount} questions`)}</CourseTag>
            </View>
          </>;
          return (
            <View key={chapter.id} style={[courseStyles.chapterRow, { borderColor: palette.border }]}>
              <View style={courseStyles.chapterRowTop}>
                {canEdit ? <Pressable accessibilityRole="button" accessibilityState={{ expanded: isExpanded }}
                  accessibilityLabel={localize(`${chapterNumber}. ${chapter.title}, ${chapter.materialCount} dokumen, ${chapter.questionCount} soal${chapter.description ? `. ${chapter.description}` : ""}`, `${chapterNumber}. ${chapter.title}, ${chapter.materialCount} documents, ${chapter.questionCount} questions${chapter.description ? `. ${chapter.description}` : ""}`)}
                  onPress={() => setExpanded(isExpanded ? null : chapter.id)} testID={`course-chapter-${chapter.id}`}
                  style={({ pressed }) => [courseStyles.chapterSummary, pressed && { backgroundColor: `${palette.primary}14` }]}>
                  {summary}
                </Pressable> : <View testID={`course-chapter-${chapter.id}`} style={courseStyles.chapterSummary}>{summary}</View>}
                {canEdit ? editPending
                  ? <Action label={localize("Periksa edit bab", "Check chapter changes")} onPress={() => setEditing(chapter)} testID={editTestId} />
                  : <CourseIconAction label={localize(`Edit bab ${chapter.title}`, `Edit chapter ${chapter.title}`)} onPress={() => setEditing(chapter)} testID={editTestId} glyph="✎" /> : null}
              </View>
              {isExpanded && canEdit ? (
                <View style={layout.group}>
                  <View style={layout.row}>
                    <Action label={localize("Dokumen", "Documents")} onPress={() => navigate(`${adminCoursePath(course.slug, "documents")}?chapter=${encodeURIComponent(chapter.id)}`)} />
                    <Action label={localize("Bank soal", "Question bank")} onPress={() => navigate(`${adminCoursePath(course.slug, "questions")}?chapter=${encodeURIComponent(chapter.id)}`)} />
                    {fixture || archiveTarget ? <Action label={archiveTarget?.pending() ? localize("Periksa penghapusan", "Check deletion") : localize("Hapus bab", "Delete chapter")}
                      testID={`course-chapter-archive-${chapter.id}`} onPress={() => setDeleting(chapter)} variation="destructive" /> : null}
                  </View>
                  {fixture && chapters.length > 1 ? (
                    <View style={layout.row}>
                      <Action label={localize("Naikkan", "Move up")} onPress={() => move(chapter, -1)} disabled={index === 0} />
                      <Action label={localize("Turunkan", "Move down")} onPress={() => move(chapter, 1)} disabled={index === chapters.length - 1} />
                    </View>
                  ) : null}
                </View>
              ) : null}
            </View>
          );
        })}
      </View>
      {fixture && editing ? (
        <ChapterEditor data={fixture} chapter={editing === "new" ? undefined : editing} actor={actor} onClose={() => setEditing(null)} />
      ) : null}
      {editing && liveChapterEditor && chapterEdit ? (
        <LiveChapterEditor edit={chapterEdit} chapter={editing === "new" ? undefined : editing}
          target={liveChapterEditor.save(course.id, editing === "new" ? undefined : editing.id)}
          close={() => setEditing(null)} refresh={liveChapterEditor.refresh} />
      ) : null}
      {ordering && orderTarget && liveChapterEditor && chapterEdit ? <LiveChapterOrder chapters={chapters}
        revision={chapterEdit.revision} target={orderTarget} close={() => setOrdering(false)} refresh={liveChapterEditor.refresh} /> : null}
      {deleting && liveChapterEditor?.archive && chapterEdit ? <LiveChapterArchive chapter={deleting} revision={chapterEdit.revision}
        target={liveChapterEditor.archive(course.id, deleting.id)} close={() => setDeleting(null)} refresh={liveChapterEditor.refresh} /> : null}
      {fixture && deleting ? (
        <DeleteRecord title={deleting.title} actor={actor} data={fixture} close={() => setDeleting(null)}
          impact={localize("Bab akan dihapus. Periksa dokumen, soal, dan kartu yang menggunakan bab ini.", "The chapter will be deleted. Check which documents, questions and cards use it.")}
          apply={(current) => {
            if (current.documents.some((item) => item.chapterId === deleting.id) || current.questions.some((item) => item.chapterId === deleting.id) ||
              current.flashcards.some((item) => item.chapterId === deleting.id)) {
              return localize("Pindahkan konten yang menggunakan bab ini sebelum menghapusnya.", "Move the content that uses this chapter before deleting it.");
            }
            return { ...current, chapters: current.chapters.filter((item) => item.id !== deleting.id) };
          }}
        />
      ) : null}
    </>
  );
}

const courseStyles = StyleSheet.create({
  toolbar: { flexDirection: "row", alignItems: "flex-start", flexWrap: "wrap", gap: 8 },
  filter: { flexGrow: 1, flexShrink: 1, alignItems: "flex-start" },
  expandedSearch: { flexBasis: "100%" },
  iconAction: { height: 44, width: 44, borderRadius: nativeRadii.lg },
  actionGlyph: { fontSize: 20, lineHeight: 24 },
  empty: { alignItems: "center", gap: 12, paddingVertical: 30 },
  catalog: { flex: 1, borderTopWidth: StyleSheet.hairlineWidth },
  catalogRow: { minHeight: 88, justifyContent: "center", paddingVertical: 10, gap: 4 },
  catalogTitle: { ...nativeTypography.headingSemibold, fontSize: 14, lineHeight: 20 },
  metadata: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
  id: { fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace", fontSize: 12, lineHeight: 17, flexShrink: 1 },
  tag: { ...nativeTypography.bodyMedium, fontSize: 11, lineHeight: 15, flexShrink: 1, paddingHorizontal: 6, paddingVertical: 2, borderRadius: nativeRadii.md },
  courseIdentity: { justifyContent: "flex-end", minHeight: 32 },
  chapterHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, minHeight: 44, paddingBottom: 4, borderBottomWidth: StyleSheet.hairlineWidth },
  chapterRow: { paddingVertical: 10, gap: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  chapterRowTop: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  chapterSummary: { flex: 1, minWidth: 0, minHeight: 44, gap: 5 },
});

function ChapterEditor({ data, chapter, actor, onClose }: {
  data: CourseFixture; chapter?: AdminChapter; actor: AcademicActor; onClose(): void;
}) {
  const localize = useAcademicCopy();
  const [revision] = useState(data.revision);
  const [title, setTitle] = useState(chapter?.title ?? "");
  const [description, setDescription] = useState(chapter?.description ?? "");
  const mutation = useCourseMutation(actor, onClose);
  function save() {
    mutation.submit({
      slug: data.course.slug, operation: "update", revision,
      apply(current, id) {
        if (!current) return localize("Mata kuliah tidak ditemukan.", "No courses found.");
        if (!title.trim()) return localize("Judul bab wajib diisi.", "Chapter title is required.");
        const cleanDescription = description.trim() || null;
        if (current.canonicalOnly && cleanDescription) return localize("Deskripsi bab belum didukung untuk mata kuliah ini.", "This course does not support chapter descriptions yet.");
        const chapters = chapter ? current.chapters.map((item) => item.id === chapter.id ? {
          ...item, title: title.trim(), description: cleanDescription,
        } : item) : [...current.chapters, {
          id, title: title.trim(), description: cleanDescription, orderIndex: current.chapters.length, materialCount: 0, questionCount: 0,
        }];
        return { ...current, chapters };
      },
    });
  }
  return (
    <CourseDialog title={chapter ? localize("Edit bab", "Edit chapter") : localize("Tambah bab", "Add chapter")} onClose={onClose} testID="course-chapter-dialog">
      <Field label={localize("Judul bab", "Chapter title")} value={title} onChangeText={(value) => { setTitle(value); mutation.clear(); }} testID="course-chapter-title" />
      {!data.canonicalOnly ? <Field label={localize("Deskripsi bab", "Chapter description")} value={description} multiline onChangeText={(value) => { setDescription(value); mutation.clear(); }} /> : null}
      <MutationStatus mutation={mutation} reload={onClose} />
      <View style={layout.row}>
        <Action label={localize("Simpan bab", "Save chapter")} onPress={save} variation="default" testID="course-chapter-save" disabled={mutation.result?.status === "retry" || mutation.result?.status === "conflict"} />
        <Action label={localize("Batal", "Cancel")} onPress={onClose} variation="ghost" testID="course-chapter-cancel" />
      </View>
    </CourseDialog>
  );
}

export function DeleteRecord({ title, impact, actor, data, close, onSaved, apply }: {
  title: string; impact: string; actor: AcademicActor; data: CourseFixture; close(): void; onSaved?(): void;
  apply?(current: CourseFixture): CourseFixture | string;
}) {
  const localize = useAcademicCopy();
  const [revision] = useState(data.revision);
  const mutation = useCourseMutation(actor, () => { close(); onSaved?.(); });
  return (
    <CourseDialog title={localize(`Hapus ${title}?`, `Delete ${title}?`)} onClose={close}>
      <Ink>{impact}</Ink>
      <MutationStatus mutation={mutation} reload={close} />
      <View style={layout.row}>
        <Action label={localize("Batal", "Cancel")} onPress={close} />
        <Action label={localize("Hapus", "Delete")} testID="course-delete-confirm" variation="destructive"
          disabled={mutation.result?.status === "retry" || mutation.result?.status === "conflict"}
          onPress={() => mutation.submit({
            slug: data.course.slug, operation: apply ? "update" : "delete", revision,
            apply: (current) => current && apply?.(current),
          })} />
      </View>
    </CourseDialog>
  );
}

export function CourseSettings({ data, actor, navigate, back }: {
  data: CourseFixture;
  actor: AcademicActor;
  navigate: Navigate;
  back(): void;
}) {
  const localize = useAcademicCopy();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const demos = useCourseMutation(actor, () => undefined);
  const checks = [
    { label: localize("Artikel", "Article"), count: data.documents.filter((item) => item.status === "published" && item.type === "Artikel").length },
    { label: "Diktat", count: data.documents.filter((item) => item.status === "published" && item.type === "Diktat").length },
    { label: localize("Set kartu", "Flashcard set"), count: data.flashcards.filter((item) => item.status === "published" && item.cards.length).length },
    { label: localize("Kuis", "Quiz"), count: data.quizzes.filter((item) => item.status === "published").length },
  ];
  const eligible = checks.every((item) => item.count > 0);
  return (
    <>
      <Panel title={localize("Informasi mata kuliah", "Course information")}>
        <CourseFields key={formKey} data={data} actor={actor} onSaved={() => undefined} onCancel={back}
          onReload={() => setFormKey((key) => key + 1)} />
      </Panel>
      <Panel title={localize("Demo publik", "Public demo")}>
        <Ink>{data.isDemo ? localize("Aktif untuk demo publik", "Active in public demo") : localize("Belum dipilih untuk demo publik", "Available for public demo")}</Ink>
        <Metrics values={checks.map(({ label, count }) => ({ label, value: count }))} />
        {!eligible && !data.isDemo ? <CourseStatus label={localize("Terbitkan artikel, diktat, set kartu, dan kuis untuk mengaktifkan demo.", "Publish an article, study notes, a flashcard set and a quiz to enable the demo.")} /> : null}
        <MutationStatus mutation={demos} reload={demos.clear} />
        <Action label={data.isDemo ? localize("Nonaktifkan demo", "Disable demo") : localize("Jadikan demo publik", "Use as public demo")}
          disabled={(!eligible && !data.isDemo) || demos.result?.status === "retry"}
          onPress={() => demos.submit({
            slug: data.course.slug, revision: data.revision, operation: "update",
            apply: (current) => current ? { ...current, isDemo: !current.isDemo } : localize("Mata kuliah tidak ditemukan.", "No courses found."),
          })} />
      </Panel>
      <Panel title={localize("Hapus mata kuliah", "Delete course")}>
        <Action label={localize("Hapus mata kuliah", "Delete course")} onPress={() => setDeleteOpen(true)} variation="destructive" />
      </Panel>
      {deleteOpen ? <DeleteRecord title={data.course.title} data={data} actor={actor} close={() => setDeleteOpen(false)}
        impact={localize("Seluruh bab dan konten mata kuliah akan hilang dari daftar aktif.", "All chapters and course content will leave the active list.")}
        onSaved={() => navigate("/admin/courses")} /> : null}
    </>
  );
}
