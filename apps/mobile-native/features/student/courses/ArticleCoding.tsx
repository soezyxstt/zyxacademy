import { randomUUID } from "expo-crypto";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import type { CodingProblemPublic, CodingSubmissionRequest } from "../../../../../lib/coding/contracts";
import type { NativeArticleCodingScope } from "../../../../../lib/coding/native-article-contract";
import { articleCodingDraftKey, type sectionCodingParts } from "../../../../../lib/coding/native-article-parts";
import { createRemotePythonRuntime } from "../../../../../lib/coding/remote-runtime";
import { executePython } from "../../../../../lib/coding/runtime";
import { nativeColors } from "../../../../../packages/design-tokens/native-colors";
import { useNativeSession } from "../../../auth/session-provider";
import { streamNativeZyra, type NativeZyraRequest } from "../../../network/zyra";
import { Button } from "../../../components/Button";
import { Input } from "../../../components/Input";
import { useProtectedInteraction } from "../../../routing/protected-interaction";
import type { StudentRequest, StudentServices, StudentSession } from "../contracts";
import { CourseMarkdown } from "../CourseMarkdown";
import { PythonCodeField, PythonOutput } from "../learning/python-editor";
import { english, translator } from "../learning/ui";
import { loadPlaygroundDraft, savePlaygroundDraft, PlaygroundAccessError, type PlaygroundDraft } from "../learning/playground-draft";
import { articleCodingApi, ArticleCodingError, articleCodingRequest, releaseArticleSubmission, reserveArticleSubmission, restoreArticleSubmission } from "./article-coding";

export type CodingItem = ReturnType<typeof sectionCodingParts>[number];
const row = { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: 8 };
type Api = ReturnType<typeof articleCodingApi>;
type Result = Awaited<ReturnType<Api["submit"]>>;
type History = Awaited<ReturnType<Api["history"]>>;

export function ArticleCoding({ item, courseId, articleId, version, scope, request, session, language, drafts, theme, close, closeLabel }: {
  item: CodingItem; courseId: string; articleId: string; version: number; scope: NativeArticleCodingScope;
  request: StudentRequest; session: StudentSession; language?: "id" | "en"; drafts?: StudentServices["drafts"]; theme: keyof typeof nativeColors; close(): void; closeLabel?: string;
}) {
  const { canInteract } = useProtectedInteraction();
  const { transport, revalidating } = useNativeSession();
  const canAsk = transport && !revalidating && transport.scope.accountId === session.userId && transport.scope.sessionId === session.sessionId && transport.scope.origin === session.origin;
  const { part } = item;
  const locale = language ?? (english(session.locale) ? "en" : "id");
  const copy = useMemo(() => translator(locale, "learning.coding"), [locale]);
  const scoped = useMemo(() => articleCodingRequest(request, session, scope),
    [request, session.sessionId, session.role, session.userId, scope.materialId, scope.revision, scope.sectionId, scope.partId, scope.revealGrant]);
  const owner = useMemo(() => ({ courseId, userId: session.userId, draftKey: articleCodingDraftKey(articleId, version, part, item.namespace) }),
    [courseId, session.userId, articleId, version, part, item.namespace]);
  const api = useMemo(() => articleCodingApi(scoped, courseId, articleId, version, part.id, locale), [scoped, courseId, articleId, version, part.id, locale]);
  const pendingKey = "coding:article:pending:" + JSON.stringify([courseId, articleId, version, part.id, scope.revision]);
  const [draft, setDraft] = useState<PlaygroundDraft>();
  const [problem, setProblem] = useState<CodingProblemPublic>();
  const [conflict, setConflict] = useState(false);
  const [operation, setOperation] = useState<"run" | "save" | "submit" | "history" | "help">();
  const [history, setHistory] = useState<History>();
  const [help, setHelp] = useState("");
  const [helpTurn, setHelpTurn] = useState<NativeZyraRequest>();
  const [output, setOutput] = useState("");
  const [line, setLine] = useState("");
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<Result>();
  const [pending, setPending] = useState<CodingSubmissionRequest>();
  const [notice, setNotice] = useState("");
  const [attempt, reload] = useState(0);
  const active = useRef<AbortController | null>(null);
  const sendInput = useRef<((input: string) => void) | null>(null);
  const colors = nativeColors[theme];

  useEffect(() => {
    const load = new AbortController();
    void Promise.all([loadPlaygroundDraft(scoped, owner, load.signal),
      part.kind === "coding_exercise" ? api.problem(part.problem, load.signal) : undefined,
      drafts?.get(pendingKey)]).then(([stored, published, raw]) => {
      if (load.signal.aborted || !canInteract()) return;
      const submission = restoreArticleSubmission(raw, published);
      setPending(submission);
      setDraft(submission ? { code: submission.code, stdin: submission.stdin, revision: stored.revision } : stored.revision ? stored : { ...stored, code: part.kind === "code_example" ? part.code : published?.starterCode ?? "" });
      setProblem(published);
    }, error => {
      if (load.signal.aborted || !canInteract()) return;
      if (scope.revealGrant && error instanceof PlaygroundAccessError) {
        setNotice(copy("reopenReveal"));
      } else {
        setNotice(copy("unavailable"));
      }
    });
    return () => { load.abort(); active.current?.abort(); active.current = null; sendInput.current = null; };
  }, [api, attempt, canInteract, copy, drafts, owner, part, pendingKey, scope.revealGrant, scoped]);

  async function act(action: NonNullable<typeof operation>) {
    if (!draft || active.current || !canInteract()) return;
    const controller = new AbortController();
    active.current = controller;
    const current = () => active.current === controller && !controller.signal.aborted && canInteract();
    setOperation(action);
    setNotice("");
    try {
      if (action === "run") {
        setOutput("");
        const runtime = createRemotePythonRuntime(courseId, phase => { if (current()) setRunning(phase === "running"); }, {
          prefillInput: true,
          input: send => { if (current()) sendInput.current = send; },
          output: text => { if (current()) setOutput(previous => previous + text); },
        }, scoped);
        const executed = await executePython(runtime, { code: draft.code, stdin: draft.stdin,
          limits: problem?.limits ?? { timeoutMs: 5000, maxOutputChars: 8000 }, signal: controller.signal });
        if (current()) {
          setOutput([executed.stdout, executed.status === "unavailable" ? "" : executed.stderr].filter(Boolean).join("\n"));
          if (executed.status === "unavailable") setNotice(copy("pythonUnavailable"));
          else if (executed.status === "completed" && !executed.stdout && !executed.stderr) setNotice(copy("noRunOutput"));
        }
      } else if (action === "save") {
        const saved = await savePlaygroundDraft(scoped, owner, draft, controller.signal);
        if (!current()) return;
        if (saved.conflict) setConflict(true);
        else {
          setDraft({ ...draft, revision: saved.revision });
          setNotice(copy("draftSaved"));
        }
      } else if (action === "help" && problem && canAsk && transport) {
        const turn: NativeZyraRequest = helpTurn ?? { courseId, requestId: randomUUID(), persistHistory: true,
          pathname: `/courses/${encodeURIComponent(courseId)}/material/${encodeURIComponent(articleId)}`,
          responseLanguage: locale,
          question: copy("reviewPrompt"),
          codingContext: { kind: "exercise", problem: { problemId: problem.problemId, version: problem.version },
            code: draft.code, stdin: draft.stdin, intent: "review", surface: { kind: "article", articleId, articleVersion: version, partId: part.id } } };
        setHelpTurn(turn);
        let text = "";
        for await (const event of streamNativeZyra(transport, turn, controller.signal, scope)) {
          if (!current()) return;
          if (event.type === "data-error") throw new Error(copy("helpUnavailable"));
          if (event.type === "text-delta" && typeof event.textDelta === "string") text = (text + event.textDelta).slice(0, 8000);
          if (event.type === "chunk" && typeof event.text === "string") text = (text + event.text).slice(0, 8000);
          if (event.type === "text-replace" && typeof event.text === "string") text = event.text.slice(0, 8000);
        }
        if (current()) { setHelp(text); setHelpTurn(undefined); }
      } else if (action === "history" && problem) {
        const attempts = await api.history(problem, controller.signal);
        if (current()) setHistory(attempts);
      } else if (action === "submit" && problem && drafts) {
        const proposed = pending ?? { problem: { problemId: problem.problemId, version: problem.version }, code: draft.code, stdin: draft.stdin, requestId: randomUUID() };
        const submission = await reserveArticleSubmission(drafts, pendingKey, proposed);
        if (!current()) return;
        setPending(submission);
        setDraft({ ...draft, code: submission.code, stdin: submission.stdin });
        setResult(undefined);
        const response = await api.submit(problem, submission, controller.signal);
        if (!current()) return;
        if (!response.feedback) setNotice(copy("pendingResult"));
        else { await releaseArticleSubmission(drafts, pendingKey, submission); if (current()) { setPending(undefined); setResult(response); setHistory(undefined); } }
      }
    } catch (error) {
      if (current()) {
        if (action === "submit" && error instanceof ArticleCodingError && [400, 401, 403, 404].includes(error.status)) {
          setNotice(copy("reopenReading"));
          return;
        }
        setNotice(copy(action === "submit" ? "unconfirmedResult" : action === "help" ? "helpUnavailable" : "actionFailed"));
      }
    } finally {
      if (active.current === controller) { active.current = null; sendInput.current = null; setRunning(false); setOperation(undefined); }
    }
  }

  return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 12, gap: 10 }} testID="student-article-coding">
    <View style={row}>
      <Button theme={theme} variant="outline" disabled={Boolean(operation)} onPress={close}>{closeLabel ?? copy("backToReading")}</Button>
    </View>
    {notice ? <Text accessibilityLiveRegion="polite" style={{ color: colors.foreground }}>{notice}</Text> : null}
    {!draft ? notice ? <Button theme={theme} onPress={() => { setNotice(""); reload(value => value + 1); }}>{copy("retry")}</Button>
      : <ActivityIndicator accessibilityLabel={copy("loadingWorkspace")} /> : <>
      {part.kind === "code_example" && part.captionMarkdown
        ? <CourseMarkdown source={part.captionMarkdown} services={{ session }} theme={theme} allowLinks={false} />
        : null}
      {problem && <><Text accessibilityRole="header" style={{ color: colors.foreground, fontWeight: "600", fontSize: 16 }}>{problem.title}</Text>
        <CourseMarkdown source={problem.prompt} services={{ session }} theme={theme} allowLinks={false} />
        <Text accessibilityRole="header" style={{ color: colors.foreground, fontWeight: "600" }}>{copy("objectives")}</Text>
        {problem.learningObjectives.map((objective, index) => <Text key={index} style={{ color: colors.foreground }}>{objective}</Text>)}
        {problem.publicTests.map(test => <Text selectable key={test.id} style={{ color: colors.foreground }}>
          {copy("input")} {test.stdin || JSON.stringify("")} · {copy("output")} {test.expectedStdout || JSON.stringify("")}
        </Text>)}</>}
      <PythonCodeField label={copy("code")} code={draft.code} editable={!operation && !pending}
        onChange={code => setDraft(value => value && { ...value, code })} />
      <Input accessibilityLabel={copy("initialInput")} placeholder={copy("initialInput")} value={draft.stdin}
        editable={!operation && !pending} multiline autoCapitalize="none" maxLength={8000} onChangeText={stdin => setDraft(value => value && { ...value, stdin })} />
      {conflict && <Text accessibilityRole="alert" style={{ color: colors.foreground }}>{copy("draftConflict")}</Text>}
      <View style={row}>
        <Button theme={theme} disabled={operation !== "run" && (Boolean(operation) || !draft.code.trim() || Boolean(pending))}
          onPress={() => operation === "run" ? active.current?.abort() : void act("run")}>
          {copy(operation === "run" ? "stop" : "run")}</Button>
        <Button theme={theme} variant="outline" disabled={Boolean(operation) || Boolean(pending) || conflict} onPress={() => void act("save")}>
          {copy("saveDraft")}</Button>
        {problem && drafts?.update && <Button theme={theme} variant="outline" disabled={Boolean(operation) || !draft.code.trim()} onPress={() => void act("submit")}>
          {copy(pending ? "checkResult" : "submit")}</Button>}
        {problem && <Button theme={theme} variant="outline" disabled={Boolean(operation)}
          onPress={() => history ? setHistory(undefined) : void act("history")}>
          {copy(history ? "hideHistory" : "history")}</Button>}
        {problem && canAsk && <Button theme={theme} variant="ghost" disabled={Boolean(operation) || !draft.code.trim()}
          onPress={() => void act("help")}>{copy(helpTurn ? "checkHelp" : "askZyra")}</Button>}
      </View>
      {help ? <CourseMarkdown source={help} services={{ session }} theme={theme} allowLinks={false} /> : null}
      {running && <View style={row}>
        <Input accessibilityLabel={copy("terminalInput")} value={line} onChangeText={setLine}
          autoCapitalize="none" maxLength={8000} style={{ flex: 1 }} />
        <Button theme={theme} variant="outline" onPress={() => { if (canInteract()) { sendInput.current?.(line); setLine(""); } }}>
          {copy("sendInput")}</Button>
      </View>}
      {output ? <PythonOutput content={output} /> : null}
      {history && <View style={{ gap: 6 }}>
        {history.length === 0 && <Text style={{ color: colors.foreground }}>{copy("emptyHistory")}</Text>}
        {history.map(attempt => <View key={attempt.id} style={{ gap: 4, borderTopWidth: 1, borderColor: colors.border, paddingVertical: 6 }}>
          <Text style={{ color: colors.foreground }}>
            {copy("attempt", { number: attempt.ordinal })} · {attempt.feedback && attempt.feedback.verdict !== "ungradable"
              ? copy("testsPassed", { passed: attempt.feedback.passed, total: attempt.feedback.total })
              : copy(attempt.status === "pending" ? "pending" : "ungraded")}
          </Text>
          <Button theme={theme} variant="ghost" disabled={Boolean(operation) || Boolean(pending)} onPress={() => {
            if (canInteract()) { setDraft({ ...draft, code: attempt.code }); setOutput(""); }
          }}>{copy("loadCode")}</Button>
        </View>)}
      </View>}
      {result?.feedback && <View style={{ gap: 6 }}>
        <Text accessibilityLiveRegion="polite" style={{ color: colors.foreground }}>
          {copy(`verdict.${result.feedback.verdict}`)}
        </Text>
        {result.feedback.verdict !== "ungradable" && <Text style={{ color: colors.foreground }}>
          {copy("testsPassed", { passed: result.feedback.passed, total: result.feedback.total })}
        </Text>}
        {result.feedback.publicCases.map(test => <Text key={test.testId} style={{ color: colors.foreground }}>
          {test.testId} · {copy(test.passed ? "passed" : "failed")}</Text>)}
      </View>}
    </>}
  </ScrollView>;
}
