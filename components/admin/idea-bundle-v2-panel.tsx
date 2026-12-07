"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useTranslations } from "@/lib/i18n/client";
import { ChevronDown, Layers, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MiddleTruncate } from "@/components/ui/middle-truncate";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { SearchBar } from "@/components/ui/search-bar";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { AdminPageHeader } from "@/components/admin/page-header";
import { AdminSectionTitle } from "@/components/admin/section-title";
import { AdminTable } from "@/components/admin/table";
import { AdminStatStrip, AdminStatStripItem } from "@/components/admin/stat-card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useUrlTab } from "@/hooks/use-url-tab";
import { MathText } from "@/components/course/math-text";
import { explainBundleError } from "@/lib/bundle/admin-errors";
import {
  MaterialArtifactCard,
  type MaterialBundleRow,
  WorkflowFooter,
  WorkflowStepBar,
} from "@/components/admin/material-workflow-ui";

export type BundleRow = MaterialBundleRow;

type Props = {
  initialImports: BundleRow[];
  courseLabels?: Record<string, string>;
  authorLabels?: Record<string, string>;
  embedded?: boolean;
};

type IdeaPreview = {
  summary: { ideaCount: number; sourceCount: number; excerptCount: number; relationCount: number; ai: { provider: string; model: string; promptVersion: string } | null };
  ideas: {
    id: string;
    code: string;
    chapterId: string;
    canonicalStatement: string;
    conciseExplanation: string;
    latex: string | null;
    knowledgeKind: string;
    instructionalRole: string;
    provenance: { id: string; role: string; sourceTitle: string; excerpt: string; sectionLocator: string | null; pageNumber: number | null; note: string | null }[];
  }[];
  relations: { id: string; sourceIdeaId: string; targetIdeaId: string; relationType: string; explanation: string | null }[];
};

type IdeaDraft = {
  ideas: Array<IdeaPreview["ideas"][number] & {
    difficultyMetadata?: { level: "introductory" | "intermediate" | "advanced"; rationale?: string };
  }>;
  provenance: Array<{ id: string; provenanceRole: string; note?: string }>;
  relations: Array<IdeaPreview["relations"][number]>;
};

type IdeaAnalysis = {
  filename: string;
  manifest: { bundleId: string; courseId: string; schemaVersion: string };
  preview: IdeaPreview;
  draft: IdeaDraft;
};

export function IdeaBundleV2Panel({ initialImports, courseLabels = {}, authorLabels = {}, embedded = false }: Props) {
  const t = useTranslations("admin");
  const copy = useTranslations("admin.legacyIdeaBundle");
  const ideaSteps = [
    { number: 1, title: copy("stepUploadTitle"), description: copy("stepUploadDescription") },
    { number: 2, title: copy("stepReviewTitle"), description: copy("stepReviewDescription") },
    { number: 3, title: copy("stepSaveTitle"), description: copy("stepSaveDescription") },
  ];
  function label(group: "knowledge" | "role" | "relation", value: string) {
    const key = `${group}.${value}`;
    return copy.has(key) ? copy(key) : value.replaceAll("_", " ");
  }
  const [imports, setImports] = useState(initialImports);
  const [file, setFile] = useState<File | null>(null);
  const [analysis, setAnalysis] = useState<IdeaAnalysis | null>(null);
  const [query, setQuery] = useState("");
  const [analysisTab, setAnalysisTab] = useUrlTab("ideaView", "ideas");
  const [selectedIdeaId, setSelectedIdeaId] = useState<string | null>(null);
  const [selected, setSelected] = useState<{ id: string; status: string; preview: IdeaPreview } | null>(null);
  const [selectedPreviewIdeaId, setSelectedPreviewIdeaId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    const response = await fetch("/api/admin/bundles/idea", { cache: "no-store" });
    if (!response.ok) throw new Error("IDEA_BUNDLE_LIST_FAILED");
    const payload = (await response.json()) as { imports: BundleRow[] };
    setImports(payload.imports);
  }

  const visibleIdeas = useMemo(() => {
    if (!analysis) return [];
    const needle = query.trim().toLowerCase();
    return needle
      ? analysis.draft.ideas.filter((idea) => `${idea.code} ${idea.canonicalStatement} ${idea.conciseExplanation}`.toLowerCase().includes(needle))
      : analysis.draft.ideas;
  }, [analysis, query]);

  const activeIdea = visibleIdeas.find((idea) => idea.id === selectedIdeaId) ?? visibleIdeas[0] ?? null;
  const activePreviewIdea = selected?.preview.ideas.find((idea) => idea.id === selectedPreviewIdeaId) ?? selected?.preview.ideas[0] ?? null;
  const draftIssues = useMemo(() => analysis?.draft.ideas.flatMap((idea) => [
    !idea.code.trim() ? copy("missingCode", { item: idea.id }) : null,
    !idea.canonicalStatement.trim() ? copy("missingStatement", { item: idea.code || idea.id }) : null,
    !idea.conciseExplanation.trim() ? copy("missingExplanation", { item: idea.code || idea.id }) : null,
  ].filter((issue): issue is string => Boolean(issue))) ?? [], [analysis, copy]);

  useEffect(() => {
    if (!analysis) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [analysis]);

  function resetAnalysis() {
    setAnalysis(null);
    setFile(null);
    setQuery("");
    setSelectedIdeaId(null);
    setAnalysisTab("ideas");
  }

  function updateIdea(id: string, changes: Partial<IdeaDraft["ideas"][number]>) {
    setAnalysis((current) => current ? { ...current, draft: { ...current.draft, ideas: current.draft.ideas.map((idea) => idea.id === id ? { ...idea, ...changes } : idea) } } : current);
  }

  async function analyze() {
    if (!file) return;
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const form = new FormData();
      form.set("file", file);
      form.set("intent", "preview");
      const response = await fetch("/api/admin/bundles/idea", { method: "POST", body: form });
      const payload = (await response.json()) as IdeaAnalysis & { error?: string; reasonCodes?: string[] };
      if (!response.ok) throw new Error(payload.reasonCodes?.join(", ") || payload.error || "IDEA_BUNDLE_UPLOAD_FAILED");
      setAnalysis(payload);
      setSelectedIdeaId(payload.draft.ideas[0]?.id ?? null);
      setAnalysisTab("ideas");
      setMessage(copy("validationSuccess"));
    } catch (uploadError) {
      setError(explainBundleError(uploadError instanceof Error ? uploadError.message : "IDEA_BUNDLE_UPLOAD_FAILED", t));
    } finally {
      setLoading(false);
    }
  }

  async function stageDraft() {
    if (!file || !analysis) return;
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const form = new FormData();
      form.set("file", file);
      form.set("intent", "stage");
      form.set("draft", JSON.stringify(analysis.draft));
      const response = await fetch("/api/admin/bundles/idea", { method: "POST", body: form });
      const payload = (await response.json()) as { result?: { status: string; bundleId: string }; error?: string; reasonCodes?: string[] };
      if (!response.ok) throw new Error(payload.reasonCodes?.join(", ") || payload.error || "IDEA_BUNDLE_STAGE_FAILED");
      setMessage(copy(payload.result?.status === "existing" ? "alreadySaved" : "saved", { bundle: payload.result?.bundleId ?? "" }));
      resetAnalysis();
      await refresh();
    } catch (stageError) {
      setError(explainBundleError(stageError instanceof Error ? stageError.message : "IDEA_BUNDLE_STAGE_FAILED", t));
    } finally {
      setLoading(false);
    }
  }

  async function inspect(id: string) {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/admin/bundles/idea/${id}`, { cache: "no-store" });
      const payload = (await response.json()) as { bundle?: { id: string; status: string }; preview?: IdeaPreview; error?: string };
      if (!response.ok || !payload.bundle || !payload.preview) throw new Error(payload.error || "IDEA_BUNDLE_DETAIL_FAILED");
      setSelected({ id: payload.bundle.id, status: payload.bundle.status, preview: payload.preview });
      setSelectedPreviewIdeaId(payload.preview.ideas[0]?.id ?? null);
    } catch (inspectError) {
      setError(explainBundleError(inspectError instanceof Error ? inspectError.message : "IDEA_BUNDLE_DETAIL_FAILED", t));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className={embedded ? "space-y-6" : "space-y-8"}>
      {!embedded && <AdminPageHeader icon={Layers} title="Source Pack + Idea" />}

      <WorkflowStepBar steps={ideaSteps} currentStep={analysis ? 2 : 1} />

      {!analysis ? (
        <section className="space-y-4">
          <AdminSectionTitle as="h2" size="h6" icon={Upload} title={copy("uploadTitle")} description={copy("uploadDescription")} />
          <form className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 shadow-sm sm:flex-row sm:items-center" onSubmit={(event) => { event.preventDefault(); void analyze(); }}>
            <Label htmlFor="idea-bundle-file" className="sr-only">{copy("fileLabel")}</Label>
            <Input id="idea-bundle-file" type="file" accept=".zip,application/zip" onChange={(event) => { setFile(event.target.files?.[0] ?? null); setMessage(null); setError(null); }} />
            <Button type="submit" disabled={!file || loading} isLoading={loading}><Upload className="size-4" />{copy("validateZip")}</Button>
          </form>
        </section>
      ) : (
        <section className="space-y-5">
          <AdminSectionTitle as="h2" size="h6" title={copy("reviewTitle")} description={copy("reviewDescription")} right={<Badge variant="outline">{copy("unsaved")}</Badge>} />

          <AdminStatStrip>
            <AdminStatStripItem label={copy("course")} value={courseLabels[analysis.manifest.courseId] ?? analysis.manifest.courseId} />
            <AdminStatStripItem label={copy("contents")} value={copy("ideaCount", { count: analysis.draft.ideas.length })} />
            <AdminStatStripItem label={copy("sources")} value={copy("sourceCount", { count: analysis.preview.summary.sourceCount })} />
            <AdminStatStripItem label={copy("relations")} value={copy("relationCount", { count: analysis.draft.relations.length })} />
          </AdminStatStrip>

          <Tabs value={analysisTab} onValueChange={(value) => setAnalysisTab(value as "ideas" | "relations")}>
            <TabsList flush={false}>
              <TabsTrigger value="ideas">{copy("ideaTab")}</TabsTrigger>
              <TabsTrigger value="relations">{copy("relationsTab")}</TabsTrigger>
            </TabsList>

            <TabsContent value="ideas" className="space-y-4">
              <div className="min-w-[140px] max-w-xs">
                <SearchBar size="sm" value={query} onSearch={setQuery} onClear={() => setQuery("")} placeholder={copy("searchIdeas")} />
              </div>
              <div className="grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
                <div className="lg:border-r lg:border-border lg:pr-3">
                  <p className="px-2 pb-2 pt-1 text-body-xs font-semibold uppercase tracking-wide text-muted-foreground">{copy("ideaList")}</p>
                  <div className="space-y-1">
                    {visibleIdeas.map((idea, index) => <Button key={idea.id} type="button" variant={activeIdea?.id === idea.id ? "secondary" : "ghost"} className="h-auto w-full justify-start whitespace-normal px-2.5 py-2 text-left" onClick={() => setSelectedIdeaId(idea.id)}><span className="min-w-0 flex-1"><MiddleTruncate text={idea.code || copy("ideaNumber", { number: index + 1 })} className="flex text-body-sm font-semibold" /><span className="mt-0.5 block line-clamp-2 text-body-xs font-normal text-muted-foreground"><MathText as="span">{idea.canonicalStatement}</MathText></span></span><Badge variant="outline" className="shrink-0">{idea.provenance.length}</Badge></Button>)}
                    {visibleIdeas.length === 0 && <p className="px-2 py-4 text-body-sm text-muted-foreground">{copy("noIdeas")}</p>}
                  </div>
                </div>

                {activeIdea && <article className="min-w-0 space-y-5 rounded-xl border border-border bg-card p-4 shadow-sm sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4"><div className="min-w-0"><p className="text-body-xs font-semibold uppercase tracking-wide text-brand-primary">{copy("ideaEditor")}</p><MiddleTruncate as="h3" text={activeIdea.code || copy("uncoded")} className="mt-1 font-heading text-body-base text-foreground" /><p className="mt-1 text-body-sm text-muted-foreground">{copy("chapter", { chapter: activeIdea.chapterId })} · {copy("evidenceCount", { count: activeIdea.provenance.length })}</p></div><Badge variant="outline">{label("knowledge", activeIdea.knowledgeKind)}</Badge></div>
                  <div className="grid gap-4 lg:grid-cols-2"><div className="space-y-2"><Label htmlFor={`idea-code-${activeIdea.id}`}>{copy("shortCode")}</Label><Input id={`idea-code-${activeIdea.id}`} value={activeIdea.code} onChange={(event) => updateIdea(activeIdea.id, { code: event.target.value })} /></div><div className="grid grid-cols-2 gap-3"><div className="space-y-2"><Label>{copy("knowledgeKind")}</Label><Select value={activeIdea.knowledgeKind} onValueChange={(value) => updateIdea(activeIdea.id, { knowledgeKind: value })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{Object.keys(copy.raw("knowledge")).map((value) => <SelectItem key={value} value={value}>{label("knowledge", value)}</SelectItem>)}</SelectContent></Select></div><div className="space-y-2"><Label>{copy("learningRole")}</Label><Select value={activeIdea.instructionalRole} onValueChange={(value) => updateIdea(activeIdea.id, { instructionalRole: value })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{Object.keys(copy.raw("role")).map((value) => <SelectItem key={value} value={value}>{label("role", value)}</SelectItem>)}</SelectContent></Select></div></div></div>
                  <div className="space-y-2"><Label htmlFor={`idea-statement-${activeIdea.id}`}>{copy("statement")}</Label><Textarea id={`idea-statement-${activeIdea.id}`} value={activeIdea.canonicalStatement} onChange={(event) => updateIdea(activeIdea.id, { canonicalStatement: event.target.value })} className="min-h-28" /><div className="rounded-lg bg-muted p-3"><p className="mb-1 text-body-sm font-semibold text-foreground">{copy("textMathPreview")}</p><MathText as="div">{activeIdea.canonicalStatement}</MathText></div></div>
                  <div className="space-y-2"><Label htmlFor={`idea-explanation-${activeIdea.id}`}>{copy("explanation")}</Label><Textarea id={`idea-explanation-${activeIdea.id}`} value={activeIdea.conciseExplanation} onChange={(event) => updateIdea(activeIdea.id, { conciseExplanation: event.target.value })} className="min-h-28" /></div>
                  <div className="space-y-2"><Label htmlFor={`idea-latex-${activeIdea.id}`}>{copy("latex")}</Label><Input id={`idea-latex-${activeIdea.id}`} value={activeIdea.latex ?? ""} onChange={(event) => updateIdea(activeIdea.id, { latex: event.target.value || null })} placeholder={String.raw`\frac{1}{2}mv^2`} />{activeIdea.latex && <div className="rounded-lg bg-muted p-3"><MathText bareMath as="div">{activeIdea.latex}</MathText></div>}</div>
                  <div className="space-y-3 border-t border-border pt-4"><p className="text-body-sm font-semibold text-foreground">{copy("supportingEvidence")}</p>{activeIdea.provenance.length === 0 && <p className="text-body-sm text-status-warning">{copy("noEvidence")}</p>}{activeIdea.provenance.map((proof) => { const draftProof = analysis.draft.provenance.find((item) => item.id === proof.id); return <div key={proof.id} className="space-y-2 border-l-2 border-primary pl-3"><p className="text-body-sm font-medium text-foreground">{proof.sourceTitle}{proof.pageNumber ? ` · ${copy("sourcePage", { number: proof.pageNumber })}` : ""}</p><p className="text-body-sm text-muted-foreground">{proof.excerpt}</p>{draftProof && <Input value={draftProof.note ?? ""} onChange={(event) => setAnalysis((current) => current ? { ...current, draft: { ...current.draft, provenance: current.draft.provenance.map((item) => item.id === proof.id ? { ...item, note: event.target.value } : item) } } : current)} placeholder={copy("reviewerNote")} />}</div>; })}</div>
                </article>}
              </div>
            </TabsContent>

            <TabsContent value="relations" className="space-y-4">
              <AdminSectionTitle as="h3" size="lg" title={copy("ideaRelations")} />
              <AdminTable className="divide-y divide-border">
                {analysis.draft.relations.length === 0 && <p className="px-4 py-6 text-body-sm text-muted-foreground">{copy("noRelations")}</p>}
                {analysis.draft.relations.map((relation) => <div key={relation.id} className="grid gap-3 px-4 py-4 lg:grid-cols-[minmax(0,1fr)_200px_minmax(0,1fr)_minmax(0,1.5fr)] lg:items-center"><p className="text-body-sm font-medium text-foreground">{analysis.draft.ideas.find((idea) => idea.id === relation.sourceIdeaId)?.code ?? relation.sourceIdeaId}</p><Select value={relation.relationType} onValueChange={(value) => setAnalysis((current) => current ? { ...current, draft: { ...current.draft, relations: current.draft.relations.map((item) => item.id === relation.id ? { ...item, relationType: value } : item) } } : current)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{Object.keys(copy.raw("relation")).map((value) => <SelectItem key={value} value={value}>{label("relation", value)}</SelectItem>)}</SelectContent></Select><p className="text-body-sm font-medium text-foreground">{analysis.draft.ideas.find((idea) => idea.id === relation.targetIdeaId)?.code ?? relation.targetIdeaId}</p><Input value={relation.explanation ?? ""} onChange={(event) => setAnalysis((current) => current ? { ...current, draft: { ...current.draft, relations: current.draft.relations.map((item) => item.id === relation.id ? { ...item, explanation: event.target.value } : item) } } : current)} placeholder={copy("relationExplanation")} /></div>)}
              </AdminTable>
            </TabsContent>
          </Tabs>

          {draftIssues.length > 0 && <div className="rounded-lg border border-status-warning bg-status-warning/10 p-4"><p className="text-body-sm font-semibold text-foreground">{copy("completeIssues", { count: draftIssues.length })}</p><ul className="mt-2 list-disc space-y-1 pl-5 text-body-sm text-muted-foreground">{draftIssues.slice(0, 8).map((issue) => <li key={issue}>{issue}</li>)}</ul></div>}
          <WorkflowFooter onBack={resetAnalysis} onNext={() => void stageDraft()} backDisabled={loading} nextDisabled={loading || draftIssues.length > 0} nextLabel={copy("saveReview")} />
        </section>
      )}

      {message && <p className="text-body-sm text-status-success">{message}</p>}
      {error && <p className="text-body-sm text-status-error">{error}</p>}

      <section className="space-y-3">
        <AdminSectionTitle as="h2" size="h6" border title={copy("storedArtifacts")} right={<span className="text-body-sm text-muted-foreground">{copy("artifactCount", { count: imports.length })}</span>} />
        <AdminTable className="divide-y divide-border">
          {imports.length === 0 && <p className="px-4 py-6 text-body-sm text-muted-foreground">{copy("noArtifacts")}</p>}
          {imports.map((item) => <MaterialArtifactCard key={item.id} row={item} kind="idea" courseLabel={item.courseId ? courseLabels[item.courseId] : undefined} authorLabel={item.requestedBy ? authorLabels[item.requestedBy] : undefined} onInspect={() => void inspect(item.id)} loading={loading} />)}
        </AdminTable>
      </section>

      {selected && <section className="space-y-4 border-t border-border pt-6">
        <div className="flex flex-wrap items-start justify-between gap-3"><AdminSectionTitle as="h2" size="h6" title={copy("reviewArtifact")} /><Button type="button" size="sm" variant="ghost" onClick={() => setSelected(null)}>{copy("close")}</Button></div>
        <div className="grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
          <div className="lg:border-r lg:border-border lg:pr-3"><p className="px-2 pb-2 pt-1 text-body-xs font-semibold uppercase tracking-wide text-muted-foreground">{copy("ideaList")}</p><div className="space-y-1">{selected.preview.ideas.map((idea, index) => <Button key={idea.id} type="button" variant={activePreviewIdea?.id === idea.id ? "secondary" : "ghost"} className="h-auto w-full justify-start whitespace-normal px-2.5 py-2 text-left" onClick={() => setSelectedPreviewIdeaId(idea.id)}><span className="min-w-0 flex-1"><MiddleTruncate text={idea.code || copy("ideaNumber", { number: index + 1 })} className="flex text-body-sm font-semibold" /><span className="mt-0.5 block line-clamp-2 text-body-xs font-normal text-muted-foreground"><MathText as="span">{idea.canonicalStatement}</MathText></span></span><Badge variant="outline" className="shrink-0">{idea.provenance.length}</Badge></Button>)}</div></div>
          {activePreviewIdea && <article className="min-w-0 space-y-4 rounded-xl border border-border bg-card p-4 shadow-sm sm:p-5"><div className="border-b border-border pb-4"><p className="font-heading text-body-base text-foreground">{activePreviewIdea.code}</p><p className="mt-1 text-body-sm text-muted-foreground">{label("knowledge", activePreviewIdea.knowledgeKind)} · {label("role", activePreviewIdea.instructionalRole)} · {copy("chapter", { chapter: activePreviewIdea.chapterId })}</p></div><MathText as="div" className="text-body-base text-foreground">{activePreviewIdea.canonicalStatement}</MathText><p className="text-body-sm text-muted-foreground">{activePreviewIdea.conciseExplanation}</p>{activePreviewIdea.latex && <div className="rounded-lg bg-muted p-3"><MathText bareMath as="div">{activePreviewIdea.latex}</MathText></div>}<div className="space-y-2 border-t border-border pt-4"><p className="text-body-sm font-semibold text-foreground">{copy("sourceEvidence")}</p>{activePreviewIdea.provenance.map((item) => <div key={item.id} className="border-l-2 border-border pl-3 text-body-sm"><p className="font-medium text-foreground">{item.sourceTitle} · {item.role}</p><p className="text-muted-foreground">{item.excerpt}</p></div>)}</div></article>}
        </div>
        {selected.preview.relations.length > 0 && <Collapsible className="rounded-xl border border-border bg-card p-4 shadow-sm"><CollapsibleTrigger className="group flex w-full cursor-pointer items-center justify-between gap-2 text-left text-body-sm font-semibold text-foreground"><span>{copy("showRelations", { count: selected.preview.relations.length })}</span><ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-data-[state=open]:rotate-180 motion-reduce:transition-none" aria-hidden="true" /></CollapsibleTrigger><CollapsibleContent><div className="mt-3 divide-y divide-border">{selected.preview.relations.map((relation) => <p key={relation.id} className="py-2 text-body-sm text-muted-foreground">{relation.sourceIdeaId} · {label("relation", relation.relationType)} · {relation.targetIdeaId}{relation.explanation ? ` · ${relation.explanation}` : ""}</p>)}</div></CollapsibleContent></Collapsible>}
        <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
          <p className="text-body-xs text-muted-foreground">{copy("reviewInstructions")}</p>
          <Button asChild size="sm"><Link href={`/admin/materials/review/idea/${encodeURIComponent(selected.id)}`}>{copy("openReview")}</Link></Button>
        </div>
      </section>}
    </div>
  );
}
