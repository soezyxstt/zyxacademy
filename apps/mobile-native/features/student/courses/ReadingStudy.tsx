import { hasDisplayedSectionCompletion, isHistoricalSectionWriteBlocked } from "../../../../../lib/articles/progress-contract";
import { useEffect, useMemo, useRef, useState } from "react";
import { Modal, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { mergeArticleSectionProgress, type ArticleProgressUpdate } from "../../../../../lib/articles/progress-contract";
import { parseEmbeddedVisual } from "../../../../../lib/materials/embedded-visuals";
import { splitVisualMarkdown } from "../../../../../lib/materials/interactive-document-display";
import type { ArticleField, InteractiveDocumentAssetKind, InteractiveDocumentScope } from "../../../../../lib/materials/interactive-document-path";
import { InteractiveDocumentModal, InteractiveVisual } from "../InteractiveDocument";
import type { VisualSource } from "../interactive-document";
import type { FormativeLearnerResponse } from "../../../../../lib/materials/formative-evaluation";
import { nativeColors } from "../../../../../packages/design-tokens/native-colors";
import { ExpandedImage } from "../../../components/ExpandedImage";
import { Button } from "../../../components/Button";
import { Input } from "../../../components/Input";
import type { ReadingSelectionKey } from "../../../offline/reading-selection";
import type { ReadingWidget } from "../../../../../lib/offline/reading-sections";
import { SolutionVisualPreview } from "../../solutions/SolutionVisualPreview";
import { ReadingContentDocument } from "../../../offline/ReadingDocument";
import { useProtectedInteraction } from "../../../routing/protected-interaction";
import { CourseMarkdown } from "../CourseMarkdown";
import { translator } from "../learning/ui";
import type { StudentRequest, StudentServices, StudentSession } from "../contracts";
import { formativeMarkdownCodingParts, sectionCodingParts } from "../../../../../lib/coding/native-article-parts";
import { ArticleCoding, type CodingItem } from "./ArticleCoding";
import { ReadingNavigation } from "./ReadingNavigation";
import { diktatReadingSections, readingNavigationItems, type ReadingSearchTarget } from "./reading-search";
import { OnlineReadingError, type OnlineReadingContent } from "./online-reading";
import { readingLearning, readingStudySections, resumeReadingSection, type CheckResult, type CheckReveal, type ReadProgress, type StudyBlock, type StudySection } from "./reading-learning";

type Theme = keyof typeof nativeColors;
type Study = ReturnType<typeof readingLearning>;
type Props = { content: OnlineReadingContent; courseId: string; request: StudentRequest; session: StudentSession;
  theme: Theme; drafts?: StudentServices["drafts"]; openWeb?: () => void; onSelection?: (key: ReadingSelectionKey, text: unknown, sectionTitle?: string) => void; onCompleted(): void; reload(): void };

const toolbar = { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: 8 };
const stale = (error: unknown) => error instanceof OnlineReadingError && [401, 403, 404, 409].includes(error.status);
type CheckCodingTarget = { item: CodingItem; revealGrant?: string };
type Visit = { id: string; start: number; percent: number; autoCompleted: boolean };

function takeVisit(visit: Visit) {
  const now = Date.now();
  const elapsed = Math.min(3_600, Math.max(0, Math.floor((now - visit.start) / 1000)));
  visit.start = now;
  return elapsed;
}

export function ReadingStudy({ content, courseId, request, session, theme, drafts, openWeb, onSelection, onCompleted, reload }: Props) {
  const { canInteract } = useProtectedInteraction();
  const study = useMemo(() => readingLearning(request, courseId, content), [request, courseId, content]);
  const sections = useMemo(() => readingStudySections(content), [content]);
  const diktatSections = useMemo(() => diktatReadingSections(content), [content]);
  const navigation = useMemo(() => readingNavigationItems(content), [content]);
  const [selected, setSelected] = useState<string>();
  const [unstructuredSection, setUnstructuredSection] = useState<string>();
  const [searchTarget, setSearchTarget] = useState<ReadingSearchTarget>();
  const [searchNotice, setSearchNotice] = useState<{ query: string }>();
  const [readerVisit, setReaderVisit] = useState(0);
  const [progress, setProgress] = useState<ReadProgress>();
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<"unavailable" | "stale">();
  const [busy, setBusy] = useState(false);
  const [showCoding, setShowCoding] = useState(false);
  const [coding, setCoding] = useState<CodingItem>();
  const [widget, setWidget] = useState<ReadingWidget>();
  const [selectedVisual, setSelectedVisual] = useState<VisualSource & { kind: InteractiveDocumentAssetKind }>();
  const [check, setCheck] = useState<StudyBlock>();
  const [checkCoding, setCheckCoding] = useState<CheckCodingTarget>();
  const pending = useRef<AbortController | null>(null);
  const visit = useRef<Visit | undefined>(undefined);
  const locale = content.locale;
  const id = locale === "id";
  const colors = nativeColors[theme];
  const active = sections.find(section => section.id === selected) ?? sections.find(section => section.slug === content.section) ?? sections[0];
  const codingSection = content.structured && active && "sections" in content.data
    ? content.data.sections.find(section => section.id === active.id) : undefined;
  const visualArticle = content.structured && "version" in content.data
    ? { articleId: content.data.id, articleVersion: content.data.version, courseId: content.data.courseId } : undefined;
  const codingParts = useMemo(() => sectionCodingParts(codingSection?.blocks ?? [], codingSection?.id), [codingSection]);
  const canUseNativeCoding = content.codingMode === "native" && Boolean(session.sessionId);
  const codingActions = useMemo(() => canUseNativeCoding ? new Map<string, string>(codingParts.map(item => [
    item.part.id, item.part.kind === "coding_exercise" ? id ? "Buka latihan Python" : "Open Python exercise"
      : id ? "Jalankan contoh Python" : "Run Python example",
  ])) : undefined, [canUseNativeCoding, codingParts, id]);
  function openCoding(partId: string) {
    if (busy || showCoding || !canUseNativeCoding || !canInteract()) return;
    const selectedPart = codingParts.find(item => item.part.id === partId);
    if (selectedPart) { setCoding(selectedPart); setShowCoding(true); }
  }
  const history = progress && "sectionProgress" in progress && canInteract() && !error ? progress.history : undefined;
  const previous = active ? history?.sections[active.id] : undefined;
  const sectionProgress = progress && "sectionProgress" in progress ? progress.sectionProgress : {};
  const completed = progress && ("status" in progress ? progress.status === "completed"
    : sections.length > 0 && sections.every(section => sectionProgress[section.id]?.completed));
  const displayCompleted = completed || !!history && sections.length > 0 &&
    sections.every(section => hasDisplayedSectionCompletion(sectionProgress[section.id],history.sections[section.id]));
  const [showRetired, setShowRetired] = useState(false);
  const completionReported = useRef(false);
  const checks = active?.checks ?? [];
  const requestedDiktatSection = Number(unstructuredSection ?? content.section ?? "0");
  const diktatIndex = Number.isSafeInteger(requestedDiktatSection) && diktatSections[requestedDiktatSection] ? requestedDiktatSection : 0;
  const diktatSection = diktatSections[diktatIndex];
  const selectedContent = useMemo(() => {
    if (diktatSection && !("sections" in content.data)) {
      return { ...content, data: { ...content.data, body: "# " + diktatSection.title + "\n\n" + diktatSection.content } };
    }
    return active || unstructuredSection ? { ...content, section: active?.slug ?? unstructuredSection } : content;
  }, [active, content, diktatSection, unstructuredSection]);

  useEffect(() => {
    const controller = new AbortController();
    setError(undefined);
    void study.progress(controller.signal).then(value => {
      if (controller.signal.aborted || !canInteract()) return;
      setProgress(value);
      setSelected(previous => previous ?? resumeReadingSection(value, sections, content.section)?.id);
      if ("status" in value && value.status === "unopened") {
        // An explicit completion can race this first-open write. The server keeps
        // completed statuses monotonic in either ordering.
        void study.setStatus("in_progress", controller.signal).catch(() => {});
      }
    }, failure => {
      if (!controller.signal.aborted) setError(stale(failure) ? "stale" : "unavailable");
    });
    return () => controller.abort();
  }, [study, attempt, canInteract, content.section, sections]);

  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    if (!searchNotice) return;
    const timer = setTimeout(() => setSearchNotice(undefined), 3_000);
    return () => clearTimeout(timer);
  }, [searchNotice]);
  useEffect(() => {
    if (!completed || completionReported.current) return;
    completionReported.current = true;
    onCompleted();
  }, [completed, onCompleted]);

  function received(receipt: Awaited<ReturnType<Study["save"]>>) {
    setProgress(previous => previous && "sectionProgress" in previous ? {
      ...previous, sectionProgress: { ...previous.sectionProgress,
        [receipt.sectionId]: mergeArticleSectionProgress(previous.sectionProgress[receipt.sectionId], receipt),
      },
    } : previous);
  }

  useEffect(() => {
    if (!active || !progress || !("sectionProgress" in progress) || !canInteract() || error || isHistoricalSectionWriteBlocked(history, active.id)) return;
    const current: Visit = { id: active.id, start: Date.now(), percent: 0, autoCompleted: false };
    visit.current = current;
    return () => {
      if (visit.current === current) visit.current = undefined;
      if (!canInteract() || Date.now() - current.start < 2_000) return;
      const timeSpentSeconds = takeVisit(current);
      // A lost response does not replay elapsed time. Explicit completion
      // remains idempotent and can be retried without reusing those seconds.
      void study.save({ sectionId: current.id, percent: Math.min(89, current.percent), timeSpentSeconds }).catch(() => {});
    };
    // Visit timers depend on the scope and selected section, not receipt renders.
  }, [active?.id, Boolean(progress), canInteract, study, error, history]);

  async function complete(ids?: string[]) {
    if (!progress || completed || pending.current || !canInteract() || error) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true); setError(undefined);
    try {
      if ("status" in progress) {
        await study.setStatus("completed", controller.signal);
        if (!controller.signal.aborted && canInteract()) setProgress({ ...progress, status: "completed" });
      } else {
        for (const section of sections) {
          if (controller.signal.aborted || !canInteract()) return;
          if (progress.sectionProgress[section.id]?.completed || isHistoricalSectionWriteBlocked(progress.history, section.id) || (ids && !ids.includes(section.id))) continue;
          const current = visit.current;
          const receipt = await study.save({ sectionId: section.id, percent: 100, completed: true,
            timeSpentSeconds: current?.id === section.id ? takeVisit(current) : 0 }, controller.signal);
          if (!controller.signal.aborted && canInteract()) received(receipt);
        }
      }
    } catch (failure) {
      if (!controller.signal.aborted) setError(stale(failure) ? "stale" : "unavailable");
    } finally {
      if (pending.current === controller) pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function scroll(percent: number) {
    const current = visit.current;
    if (!current || !canInteract() || error || check || showCoding || isHistoricalSectionWriteBlocked(history, current.id)) return;
    current.percent = Math.max(current.percent, percent);
    if (percent >= 90 && !current.autoCompleted && Date.now() - current.start >= 2_000 &&
      !sectionProgress[current.id]?.completed && !pending.current) {
      current.autoCompleted = true;
      void complete([current.id]);
    }
  }

  const figureUri = widget?.kind === "source_figure" && widget.asset ? content.resolveImage(widget.asset.imageUrl) : undefined;
  const page = active ? sections.indexOf(active) : diktatSection ? diktatIndex : -1;
  const pageCount = sections.length || diktatSections.length;
  function move(to: number) {
    if (to < 0 || to >= pageCount || busy || !canInteract()) return;
    setSearchTarget(undefined);
    setSearchNotice(undefined);
    if (active) select(sections[to]);
    else setUnstructuredSection(String(to));
  }
  function select(section: StudySection | undefined) {
    if (section && !busy && canInteract()) setSelected(section.id);
  }
  return <>
    {pageCount > 1 && <View style={{ ...toolbar, justifyContent: "space-between", alignItems: "center", padding: 8 }}>
      <Button theme={theme} variant="outline" disabled={busy || page <= 0} onPress={() => move(page - 1)}>{id ? "Bagian sebelumnya" : "Previous section"}</Button>
      <Text style={{ color: colors.mutedForeground }}>{page + 1} / {pageCount}</Text>
      <Button theme={theme} variant="outline" disabled={busy || page >= pageCount - 1}
        onPress={() => move(page + 1)}>{id ? "Bagian berikutnya" : "Next section"}</Button>
    </View>}
    {history && <View style={{ paddingHorizontal: 8, paddingVertical: 4 }}>
      <Text accessibilityRole="header" style={{ color: colors.foreground }}>
        {id ? "Riwayat edisi sebelumnya" : "Previous edition history"}
      </Text>
      <Text style={{ color: colors.mutedForeground }}>
        {id ? `${history.completedSections} bagian selesai di edisi sebelumnya; ${history.unchangedCompletedSections} tidak berubah. Progres edisi ini dicatat terpisah.`
          : `${history.completedSections} sections completed in the previous edition; ${history.unchangedCompletedSections} unchanged. Progress in this edition is tracked separately.`}
      </Text>
      {history.retiredSections?.length ? <Button theme={theme} variant="outline" onPress={()=>setShowRetired(value=>!value)}>
        {id ? "Bagian yang tidak ada di edisi ini" : "Sections no longer in this edition"}
      </Button> : null}
      {showRetired && history.retiredSections?.map(row=><Text key={row.key} style={{color:colors.mutedForeground}}>
        {row.title} ({row.maxReadPercent}%)
      </Text>)}
      {previous?.completed && <Text style={{ color: colors.mutedForeground }}>
        {previous.relation === "unchanged" ? (id ? "Bagian ini selesai di edisi sebelumnya dan tidak berubah." : "This section was completed in the previous edition and is unchanged.")
          : (id ? "Penyelesaian lama tidak berlaku untuk bagian ini." : "The previous completion does not apply to this section.")}
      </Text>}
    </View>}
    {searchNotice && error !== "stale" && <Text testID="student-reader-search-notice" accessibilityLiveRegion="polite" style={{ color: colors.foreground, paddingHorizontal: 8 }}>
      {id ? "Hasil untuk " : "Result for "}{searchNotice.query}
    </Text>}
    {error !== "stale" ? <ReadingContentDocument key={JSON.stringify([active?.id ?? unstructuredSection ?? content.data.id, readerVisit])}
      content={selectedContent} focus={searchTarget}
      testID="student-online-reading-document" onProgress={active ? scroll : undefined}
      codingActions={codingActions} onCodingAction={openCoding}
      selectionLabel={!content.structured ? id ? "Tinjau pilihan" : "Explore selection" : undefined}
      onSelectedText={onSelection ? (key, text) => {
        if (!canInteract() || showCoding || selectedVisual || widget || check) return;
        onSelection(key, text, typeof codingSection?.title === "string" ? codingSection.title : diktatSection?.title);
      } : undefined} onWidgetAction={visualArticle ? spec => { if (canInteract()) setWidget(spec); } : undefined}
      onVisualAction={visualArticle ? action => {
        if (canInteract()) setSelectedVisual({ spec: action.spec, scope: { ...visualArticle, ...action.location }, kind: action.kind });
      } : undefined} /> : <View style={{ flex: 1 }} />}
    <View style={{ gap: 6, padding: 8, borderTopWidth: 1, borderColor: colors.border }}>
      {error && <Text accessibilityRole="alert" style={{ color: colors.destructive }}>{error === "stale"
        ? id ? "Bacaan atau akses berubah. Muat ulang." : "The reading or access changed. Reload."
        : id ? "Progres belum dapat dipastikan." : "Reading progress could not be confirmed."}</Text>}
      <View style={toolbar}>
        {error === "stale" ? <Button theme={theme} onPress={reload}>{id ? "Muat ulang bacaan" : "Reload reading"}</Button> : <>
          {error && !progress ? <Button theme={theme} variant="outline" onPress={() => setAttempt(value => value + 1)}>{id ? "Periksa progres" : "Check progress"}</Button> : null}
          {navigation.length > 0 && <ReadingNavigation items={navigation} locale={locale} theme={theme} onOpen={(item, query) => {
            if (busy || !canInteract()) return;
            setSearchTarget(item.target);
            setSearchNotice(query.length >= 2 ? { query } : undefined);
            setReaderVisit(value => value + 1);
            if (content.structured) select(sections.find(section => section.id === item.id));
            else if (item.slug) setUnstructuredSection(item.slug);
          }} />}
          {codingParts.length > 0 && !canUseNativeCoding && openWeb && <Button theme={theme} variant="outline" disabled={busy}
            testID="student-reading-open-coding" onPress={() => {
              if (canInteract()) openWeb();
            }}>{id ? "Buka Python di web" : "Open Python on the web"}</Button>}
          {checks.length > 0 && <Button theme={theme} variant="outline" disabled={busy} onPress={() => setCheck(checks[0])}>
            {id ? "Cek pemahaman" : "Check understanding"}
          </Button>}
          {progress && <Button theme={theme} variant="outline" isLoading={busy} disabled={Boolean(displayCompleted)}
            testID="student-reading-mark-complete" onPress={() => void complete()}>
            {displayCompleted ? id ? "Selesai dibaca" : "Reading complete" : id ? "Tandai selesai" : "Mark complete"}
          </Button>}
        </>}
      </View>
    </View>
    {widget?.kind === "source_figure" && figureUri && error !== "stale" && <ExpandedImage uri={figureUri} label={widget.label} locale={locale} theme={theme} close={() => setWidget(undefined)} />}
    {widget && widget.kind !== "source_figure" && error !== "stale" && <Modal visible onRequestClose={() => setWidget(undefined)} animationType="none">
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
        <Button theme={theme} variant="ghost" testID="student-close-article-visual" onPress={() => setWidget(undefined)}>{id ? "Kembali ke artikel" : "Back to article"}</Button>
        <ScrollView contentContainerStyle={{ padding: 16 }}>
          <SolutionVisualPreview value={widget} origin={session.origin} locale={locale} theme={theme} />
        </ScrollView>
      </SafeAreaView>
    </Modal>}
    {selectedVisual && error !== "stale" && <InteractiveDocumentModal selection={selectedVisual}
      request={request} locale={locale} onClose={() => setSelectedVisual(undefined)} />}
    {codingSection && coding && "version" in content.data && <Modal visible={showCoding && error !== "stale"}
      onRequestClose={() => { setShowCoding(false); setCoding(undefined); }} animationType="none">
      {showCoding && <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
        <ArticleCoding key={coding.part.id} item={coding} courseId={courseId} articleId={content.data.id}
          version={content.data.version} scope={{ materialId: content.data.id, sectionId: codingSection.id,
            partId: coding.part.id, revision: content.revision }} request={request} session={session} language={locale} drafts={drafts} theme={theme}
          close={() => { setCoding(undefined); setShowCoding(false); }} />
      </SafeAreaView>}
    </Modal>}
    {active && <Modal visible={Boolean(check) && error !== "stale"} onRequestClose={() => {
      if (checkCoding) setCheckCoding(undefined);
      else setCheck(undefined);
    }} animationType="none">
      {check && <ReadingCheck key={check.id} block={check} blocks={checks} study={study} request={request} article={visualArticle} locale={locale}
        sectionId={active.id} select={setCheck} close={() => setCheck(undefined)} theme={theme} session={session}
        openWeb={content.codingMode === "browser" ? openWeb : undefined}
        coding={canUseNativeCoding && visualArticle ? {
          items: codingParts, target: checkCoding, open: setCheckCoding, close: () => setCheckCoding(undefined),
          drafts, courseId, revision: content.revision,
        } : undefined} />}
    </Modal>}
  </>;
}

function ReadingCheck({ block, blocks, sectionId, study, request, article, session, locale, theme, select, close, coding, openWeb }: {
  block: StudyBlock; blocks: StudyBlock[]; sectionId: string; study: Study; theme: Theme;
  request: StudentRequest; article?: Pick<ArticleField, "articleId" | "articleVersion" | "courseId">;
  session: StudentSession; locale: "id" | "en"; select(block: StudyBlock): void; close(): void;
  openWeb?: () => void;
  coding?: { items: CodingItem[]; target?: CheckCodingTarget; open(target: CheckCodingTarget): void; close(): void;
    courseId: string; revision: string; drafts?: StudentServices["drafts"] };
}) {
  const { canInteract } = useProtectedInteraction();
  const [choice, setChoice] = useState<string>();
  const [answer, setAnswer] = useState("");
  const [hint, setHint] = useState(0);
  const [result, setResult] = useState<CheckResult>();
  const [reveal, setReveal] = useState<CheckReveal>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ stale: boolean; feedback: string }>();
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const check = block.formativeCheck;
  if (!check) return null;
  const id = locale === "id";
  const colors = nativeColors[theme];
  const text = answer.trim();
  const response: FormativeLearnerResponse | undefined = check.checkKind === "multiple_choice" ? choice ? { kind: "choice", optionId: choice } : undefined
    : text ? check.checkKind === "short_answer" ? { kind: "text", text }
      : check.checkKind === "numeric_answer" ? { kind: "numeric", value: text } : { kind: "conceptual", text } : undefined;
  const markdown = (source: string, scope: InteractiveDocumentScope | null = null) =>
    splitVisualMarkdown(source, parseEmbeddedVisual).map((part, index) => {
      if (typeof part === "string") return <CourseMarkdown key={index} allowLinks={false} source={part} theme={theme} services={{ session }} />;
      if (part.kind === "interactive_document") return <InteractiveVisual key={index} source={{ spec: part, scope }} request={request} locale={locale} />;
      if (part.kind === "source_figure") return <CourseMarkdown key={index} allowLinks={false} source={part.captionMarkdown ?? part.description}
        theme={theme} services={{ session }} />;
      return <SolutionVisualPreview key={index} value={part} origin={session.origin} locale={locale} theme={theme} />;
    });
  const grantScope = (field: "answer" | "explanation") => {
    const grant = reveal?.visualAccess?.[field];
    return grant ? { grant } : null;
  };
  const runActions = (items: CodingItem[], revealGrant?: string) => coding && items.map((item, index) =>
    <Button key={item.part.id} theme={theme} variant="outline" disabled={busy || error?.stale}
      testID="student-formative-run-python" onPress={() => {
        if (canInteract() && !pending.current) coding.open({ item, revealGrant });
      }}>{(id ? "Jalankan contoh Python" : "Run Python example") + (items.length > 1 ? ` ${index + 1}` : "")}</Button>,
  );
  const revealActions = (field: "answer" | "explanation") => {
    if (!reveal || (!coding && !openWeb)) return null;
    const items = formativeMarkdownCodingParts(reveal[field], sectionId, block, field);
    const grant = reveal.codingAccess?.[field];
    if (coding && grant) return runActions(items, grant);
    return openWeb && items.length > 0 ? <Button theme={theme} variant="outline" onPress={() => {
      if (canInteract()) openWeb();
    }}>{id ? "Buka Python di web" : "Open Python on the web"}</Button> : null;
  };
  const report = async (operation: "evaluate" | "reveal") => {
    if (!canInteract() || pending.current || error?.stale || (operation === "evaluate" && !response)) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true); setError(undefined);
    try {
      if (operation === "evaluate" && response) {
        const result = await study.evaluate(sectionId, block.id, response, controller.signal);
        if (!controller.signal.aborted && canInteract()) { setResult(result.result); setReveal(undefined); }
      } else {
        const result = await study.reveal(sectionId, block.id, controller.signal);
        if (!controller.signal.aborted && canInteract()) setReveal(result);
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        const isStale = stale(failure);
        const feedback = failure instanceof OnlineReadingError ? failure.feedback : undefined;
        const copy = translator(locale, "learning.formative");
        setError({ stale: isStale, feedback: feedback ?? copy(isStale ? "stale" : operation) });
      }
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  };
  const hints = check.feedbackPolicy?.hints ?? [];
  const locked = busy || Boolean(result) || Boolean(error?.stale);
  const index = blocks.indexOf(block);
  const verdicts = id ? { correct: "Benar", partial: "Sebagian benar", incorrect: "Belum tepat", ungradable: "Perlu diperiksa" }
    : { correct: "Correct", partial: "Partly correct", incorrect: "Incorrect", ungradable: "Needs review" };
  const target = coding?.target;
  if (coding && target && article) return <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
    <ArticleCoding key={target.item.part.id} item={target.item} courseId={coding.courseId} articleId={article.articleId}
      version={article.articleVersion} scope={{ materialId: article.articleId, sectionId, partId: target.item.part.id,
        revision: coding.revision, revealGrant: target.revealGrant }}
      request={request} session={session} language={locale} drafts={coding.drafts} theme={theme} close={coding.close}
      closeLabel={id ? "Kembali ke cek pemahaman" : "Back to understanding check"} />
  </SafeAreaView>;
  return <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
    <View style={{ ...toolbar, alignItems: "center", padding: 12 }}>
      <Button theme={theme} variant="outline" onPress={close}>{id ? "Kembali" : "Back"}</Button>
      <Text accessibilityRole="header" style={{ color: colors.foreground, fontSize: 16 }}>{id ? "Cek pemahaman" : "Check understanding"}</Text>
    </View>
    <ScrollView contentContainerStyle={{ gap: 8, padding: 12 }} keyboardShouldPersistTaps="handled">
      {block.title ? <Text style={{ color: colors.foreground, fontWeight: "600" }}>{block.title}</Text> : null}
      {markdown(block.content, article ? { ...article, sectionId, blockId: block.id, field: "content" } : null)}
      {check.options?.map(option => <View key={option.id} style={toolbar}>
        <Button theme={theme} variant={choice === option.id ? "default" : "outline"} disabled={locked}
          accessibilityLabel={splitVisualMarkdown(option.text, parseEmbeddedVisual).map(part => typeof part === "string" ? part : part.label).join(" ")} onPress={() => setChoice(option.id)}>{String.fromCharCode(65 + (check.options?.indexOf(option) ?? 0))}</Button>
        {markdown(option.text, article ? { ...article, sectionId, blockId: block.id, optionId: option.id } : null)}
        {coding && runActions(coding.items.filter(item => item.formativeOption?.blockId === block.id && item.formativeOption.optionId === option.id))}
      </View>)}
      {!check.options?.length && check.evaluationMode && <Input theme={theme} accessibilityLabel={id ? "Jawaban" : "Answer"}
        value={answer} onChangeText={setAnswer} editable={!locked} multiline={check.checkKind === "conceptual_explanation"}
        maxLength={check.checkKind === "numeric_answer" ? 200 : check.checkKind === "short_answer" ? 2000 : 6000} />}
      {check.unit && <Text style={{ color: colors.mutedForeground }}>{check.unit}</Text>}
      {hints.slice(0, hint).map((value, index) => <View key={index}>{markdown(value)}</View>)}
      {result && <>
        <Text accessibilityRole="header" style={{ color: colors.foreground }}>{verdicts[result.verdict]}</Text>
        {markdown(result.feedback)}
        {result.misconceptions?.map((value, index) => <View key={index}>{markdown(value)}</View>)}
      </>}
      {reveal && <>
        <Text accessibilityRole="header" style={{ color: colors.foreground }}>{id ? "Pembahasan" : "Explanation"}</Text>
        {markdown(reveal.answer, grantScope("answer"))}
        {revealActions("answer")}
        {markdown(reveal.explanation, grantScope("explanation"))}
        {revealActions("explanation")}
      </>}
      {error && <Text accessibilityRole="alert" style={{ color: colors.destructive }}>{error.feedback}</Text>}
      <View style={toolbar}>
        {hint < hints.length && <Button theme={theme} variant="outline" disabled={busy} onPress={() => setHint(value => value + 1)}>
          {id ? "Petunjuk" : "Hint"}
        </Button>}
        {!result && check.evaluationMode && <Button theme={theme} disabled={!response || error?.stale} isLoading={busy}
          testID="student-formative-submit" onPress={() => void report("evaluate")}>{id ? "Periksa jawaban" : "Check answer"}</Button>}
        {result?.canRetry && <Button theme={theme} variant="outline" disabled={busy} onPress={() => { setResult(undefined); setReveal(undefined); setError(undefined); }}>
          {id ? "Coba jawaban lain" : "Try another answer"}
        </Button>}
        {(!check.evaluationMode || result?.revealAllowed || !result) && <Button theme={theme} variant="outline" disabled={busy || error?.stale}
          onPress={() => reveal ? setReveal(undefined) : void report("reveal")}>{reveal ? id ? "Sembunyikan pembahasan" : "Hide explanation"
            : id ? "Lihat pembahasan" : "Show explanation"}</Button>}
      </View>
      {blocks.length > 1 && <View style={toolbar}>
        <Button theme={theme} variant="outline" disabled={busy || index === 0} onPress={() => select(blocks[index - 1])}>{id ? "Cek sebelumnya" : "Previous check"}</Button>
        <Button theme={theme} variant="outline" disabled={busy || index >= blocks.length - 1}
          onPress={() => select(blocks[index + 1])}>{id ? "Cek berikutnya" : "Next check"}</Button>
      </View>}
    </ScrollView>
  </SafeAreaView>;
}
