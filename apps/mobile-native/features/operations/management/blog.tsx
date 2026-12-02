import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import {
  ManagementFailure, articleCategories, articleTitle, emptyArticle, validateArticle,
  type Article, type ArticleFields,
} from "../../../../../packages/native-parity/operations/management-contract";
import { articlePublicationIntent } from "../../../../../packages/native-parity/operations/management-revisions";
import { previewExternalHref, previewMedia } from "../../../../../packages/native-parity/operations/admin-markdown-media";
import type { BlogUploadPurpose } from "./blog-upload";
import { RevisionReview } from "./revisions";
import { Action, Choices, Confirm, Copy, Feedback, Field, Heading, Item, LoadState, Screen, Section, Sections, styles, useAction, useDraft, useManagement, useRead, type Confirmation } from "./ui";

const articleStatuses = {
  id: { draft: "Draf", published: "Terbit", scheduled: "Terjadwal (akan datang)" },
  en: { draft: "Draft", published: "Published", scheduled: "Scheduled (upcoming)" },
};
const categoryLabels = {
  id: articleCategories,
  en: { tips_kuliah: "Study tips", pojok_kampus: "Campus corner", fakta_seru: "Fun facts", kegiatan_zyx: "Zyx activities" },
};

function articleFields(article: Article): ArticleFields {
  const { id: _id, revision: _revision, slug: _slug, author: _author, ...fields } = article;
  return fields;
}

export function BlogList() {
  const { locale, navigate, share } = useManagement();
  const read = useRead("articles", undefined);
  return <Screen title="Blog" actions={<Action variant="default" onPress={() => navigate("/admin/blog/new")}>{locale === "en" ? "Write article" : "Tulis artikel"}</Action>}>
    <LoadState {...read} retry={read.reload} />
    {read.data && <Section>
      {!read.data.length && <Copy muted>{locale === "en" ? "No articles yet." : "Belum ada artikel. Mulai tulis artikel pertamamu."}</Copy>}
      {read.data.map(article => <Item key={article.id} title={article.title} meta={`${categoryLabels[locale][article.category]} · ${articleStatuses[locale][article.status]} · ${article.author}`}
        onPress={() => navigate(`/admin/blog/${encodeURIComponent(article.id)}/edit`)} actions={<>
          {article.status === "published" ? <>
            <Action onPress={() => navigate(`/blog/${encodeURIComponent(article.slug)}`)}>{locale === "en" ? "View" : "Lihat"}</Action>
            {share && <Action onPress={() => share(`/blog/${encodeURIComponent(article.slug)}`)}>{locale === "en" ? "Share" : "Bagikan"}</Action>}
          </> : <Action onPress={() => navigate(`/admin/blog/${encodeURIComponent(article.id)}/edit?tab=preview`)}>{locale === "en" ? "Preview" : "Pratinjau"}</Action>}
        </>} />)}
    </Section>}
  </Screen>;
}

export function BlogEditorRoute({ id, tab }: { id?: string; tab?: string }) {
  const { locale, navigate } = useManagement();
  const read = useRead("article", id ?? "", Boolean(id));
  if (!id || read.data) return <BlogEditor article={read.data} initialTab={tab} />;
  return <Screen title={locale === "en" ? "Edit" : "Sunting"} back={{ label: "Blog", run: () => navigate("/admin/blog") }}><LoadState {...read} retry={read.reload} /></Screen>;
}

function BlogEditor({ article, initialTab }: { article?: Article; initialTab?: string }) {
  const { client, navigate, renderMarkdown, pickBlogMedia, locale, origin } = useManagement();
  const id = article?.id;
  const draft = useDraft<ArticleFields>(`blog:${id ?? "new"}`, article ? articleFields(article) : emptyArticle, article?.revision);
  const value = draft.value;
  const [contentLanguage, setContentLanguage] = useState<"id" | "en">("id");
  const english = value.translations?.en;
  const content = contentLanguage === "en" ? english ?? {} : value;
  const preview = contentLanguage === "en" ? {
    ...value, title: english?.title || value.title, summary: english?.summary || value.summary, content: english?.content || value.content,
  } : value;
  const thumbnail = value.thumbnailUrl ? { url: value.thumbnailUrl, alt: articleTitle(value) || (locale === "en" ? "Article thumbnail" : "Thumbnail artikel") } : undefined;
  const action = useAction();
  const [mode, setMode] = useState<"write" | "preview">(initialTab === "preview" ? "preview" : "write");
  const [tag, setTag] = useState("");
  const [media, setMedia] = useState(false);
  const [mediaMode, setMediaMode] = useState<"file" | "youtube" | "link">("file");
  const [mediaUrls, setMediaUrls] = useState({ file: "", youtube: "", link: "" });
  const mediaUrl = mediaUrls[mediaMode];
  const [mediaCaption, setMediaCaption] = useState("");
  const [mediaSource, setMediaSource] = useState("");
  const [mediaSourceUrl, setMediaSourceUrl] = useState("");
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [needsReview, setNeedsReview] = useState(Boolean(article && article.revision !== draft.revision));
  const [latest, setLatest] = useState<Article | null>(() => needsReview ? article ?? null : null);
  const [checking, setChecking] = useState(false);
  const [uploading, setUploading] = useState<BlogUploadPurpose | null>(null);
  const [uploadError, setUploadError] = useState<{ purpose: BlogUploadPurpose; message: string }>();
  const uploadRequest = useRef<AbortController | null>(null);
  const selection = useRef<{ start: number; end: number } | null>(null);
  useEffect(() => () => uploadRequest.current?.abort(), []);
  const mustReview = needsReview || (action.error instanceof ManagementFailure && action.error.code === "conflict");
  const edit = <K extends keyof ArticleFields>(key: K, next: ArticleFields[K]) => { if (!action.busy) draft.update(fields => ({ ...fields, [key]: next })); };
  const editContent = <K extends "title" | "summary" | "content" | "tags">(key: K, next: ArticleFields[K]) => {
    if (contentLanguage === "id") edit(key, next);
    else edit("translations", { en: { ...english, [key]: next } });
  };
  const leave = () => {
    uploadRequest.current?.abort();
    uploadRequest.current = null;
    setUploading(null);
    navigate("/admin/blog");
  };

  function submit() {
    if (mustReview || uploadRequest.current) return;
    const error = validateArticle(value, locale);
    if (error) return action.setError(new ManagementFailure("invalid", error));
    const en = {
      title: english?.title?.trim() || undefined, summary: english?.summary?.trim() || undefined,
      content: english?.content?.trim() || undefined, tags: english?.tags,
    };
    const fields = { ...value, translations: value.translations === undefined ? undefined : Object.values(en).some(Boolean) ? { en } : null };
    const save = () => action.run({ type: "article.save", id, revision: draft.revision, fields }, () => { draft.clear(); leave(); });
    const intent = articlePublicationIntent(draft.baseline.status, value.status);
    if (intent === "publish") setConfirmation({ title: locale === "en" ? "Publish article?" : "Terbitkan artikel?", description: locale === "en" ? `${articleTitle(value)} will appear on the blog.` : `Artikel ${articleTitle(value)} akan tampil di blog.`, label: locale === "en" ? "Publish" : "Terbitkan", run: save });
    else if (intent === "withdraw") setConfirmation({ title: locale === "en" ? "Unpublish article?" : "Tarik artikel dari blog?", description: locale === "en" ? `${articleTitle(value)} will be saved as a draft.` : `Artikel ${articleTitle(value)} akan disimpan sebagai draf.`, label: locale === "en" ? "Save draft" : "Simpan draf", run: save });
    else void save();
  }

  function insertMedia() {
    if (action.busy || uploadRequest.current) return;
    const target = previewMedia(mediaUrl, origin, "blog");
    const source = mediaSourceUrl.trim();
    const safeSource = source ? previewExternalHref(source, origin) : "";
    if (!target || (mediaMode === "youtube" && target.kind !== "youtube") || (source && !safeSource)) {
      setUploadError({ purpose: "body", message: mediaMode === "youtube" ? (locale === "en" ? "Check the YouTube and source links." : "Periksa tautan YouTube dan tautan sumber.") : (locale === "en" ? "Check the media and source links, or upload a file." : "Periksa tautan media dan sumber, atau unggah berkas.") });
      return;
    }
    const url = target.kind === "storage-image" ? target.path : target.kind === "image" ? target.uri : target.url;
    const attribute = (name: string, data: string) => data ? ` ${name}="${data.replace(/["\n\r]/g, "")}"` : "";
    const block = `\n\n:::media {${attribute("src", url).trim()}${attribute("caption", mediaCaption)}${attribute("sourceLabel", mediaSource)}${attribute("sourceUrl", safeSource ?? "")}}\n:::\n`;
    const markdown = content.content ?? "";
    const { start, end } = selection.current ?? { start: markdown.length, end: markdown.length };
    editContent("content", markdown.slice(0, start) + block + markdown.slice(end));
    const next = start + block.length;
    selection.current = { start: next, end: next };
    setMedia(false);
    setMediaUrls({ file: "", youtube: "", link: "" });
    setMediaCaption("");
    setMediaSource("");
    setMediaSourceUrl("");
    setUploadError(undefined);
  }

  async function inspectLatest() {
    if (!id || checking) return;
    setNeedsReview(true);
    setChecking(true);
    try { setLatest(await client.read("article", id)); }
    catch (error) { action.setError(error); }
    finally { setChecking(false); }
  }

  async function uploadMedia(purpose: BlogUploadPurpose) {
    if (!pickBlogMedia || uploadRequest.current || action.busy || mustReview) return;
    const controller = new AbortController();
    uploadRequest.current = controller;
    setUploading(purpose);
    setUploadError(undefined);
    try {
      const result = await pickBlogMedia({
        route: id ? `/admin/blog/${encodeURIComponent(id)}/edit` : "/admin/blog/new",
        draftId: `blog:${id ?? "new"}`,
        locale,
      }, controller.signal, purpose);
      if (uploadRequest.current !== controller || controller.signal.aborted || result.status === "cancelled") return;
      if (result.status === "uploaded") {
        if (purpose === "thumbnail") draft.update(fields => ({ ...fields, thumbnailUrl: result.url }));
        else setMediaUrls(previous => ({ ...previous, file: result.url }));
      } else {
        setUploadError({ purpose, message: {
          unavailable: locale === "en" ? "Could not select the file." : "Berkas belum dapat dipilih.",
          type: purpose === "body" ? (locale === "en" ? "Choose JPEG, PNG, WebP, GIF, MP4, or WebM." : "Pilih JPEG, PNG, WebP, GIF, MP4, atau WebM.") : (locale === "en" ? "Choose a JPEG, PNG, WebP, or GIF image." : "Pilih gambar JPEG, PNG, WebP, atau GIF."),
          size: locale === "en" ? "File size must be 20 MB or smaller." : "Ukuran berkas maksimal 20 MB.",
          forbidden: locale === "en" ? "An active admin session and a valid draft are required." : "Sesi Admin aktif dan draf yang valid diperlukan.",
          uncertain: purpose === "body" ? (locale === "en" ? "Upload status is unknown. Select the same file to check again." : "Unggahan belum dapat dipastikan. Pilih berkas yang sama untuk memeriksa kembali.") : (locale === "en" ? "Upload status is unknown. Check the media library." : "Hasil unggahan belum dapat dipastikan. Periksa pustaka media."),
        }[result.status] });
      }
    } catch {
      if (!controller.signal.aborted) setUploadError({ purpose, message: locale === "en" ? "Could not select the file." : "Berkas belum dapat dipilih." });
    } finally {
      if (uploadRequest.current === controller) {
        uploadRequest.current = null;
        if (!controller.signal.aborted) setUploading(null);
      }
    }
  }

  return <Screen title={article ? (locale === "en" ? "Edit" : "Sunting") : (locale === "en" ? "Write article" : "Tulis artikel")} description={article?.title} back={{ label: "Blog", run: leave }}>
    <View style={styles.row}>
      <Action onPress={leave} disabled={action.busy}>{locale === "en" ? "Cancel" : "Batal"}</Action>
      <Action variant="default" onPress={submit} busy={action.busy} disabled={mustReview || Boolean(uploading)}>{locale === "en" ? "Save article" : "Simpan artikel"}</Action>
    </View>
    <Feedback {...action} />
    {mustReview && !latest && <Action onPress={inspectLatest} busy={checking}>{locale === "en" ? "Load latest revision" : "Muat revisi terbaru"}</Action>}
    {latest && <RevisionReview key={latest.revision} baseline={draft.baseline} local={value} saved={articleFields(latest)}
      onClose={() => setLatest(null)} onResolve={fields => {
        selection.current = null;
        draft.resolve(fields, articleFields(latest), latest.revision);
        setNeedsReview(false);
        setLatest(null);
        action.setError(undefined);
      }} />}
    <Copy strong>{locale === "en" ? "Content language" : "Bahasa konten"}</Copy>
    <Choices current={contentLanguage} values={[["id", "Bahasa Indonesia"], ["en", "English"]]}
      onChange={language => { selection.current = null; setTag(""); setContentLanguage(language); }} />
    <Field label={locale === "en" ? "Article title (optional)" : "Judul artikel (opsional)"} value={content.title ?? ""} onChangeText={next => editContent("title", next)} />
    <Field label={locale === "en" ? "Summary (optional)" : "Ringkasan (opsional)"} value={content.summary ?? ""} multiline onChangeText={next => editContent("summary", next)} />
    {contentLanguage === "id" && !value.summary.trim() && <Copy muted>{locale === "en" ? "If empty, AI summarizes the article when you save." : "Jika kosong, AI akan merangkum isi artikel saat disimpan."}</Copy>}
    <Heading>{locale === "en" ? "Content (Markdown)" : "Konten (Markdown)"}</Heading>
    <Sections variant="inline" current={mode} values={[["write", locale === "en" ? "Write" : "Tulis"], ["preview", locale === "en" ? "Preview" : "Pratinjau"]]} onChange={setMode} />
    {mode === "write" ? <>
      <Field label={locale === "en" ? "Content (Markdown)" : "Konten (Markdown)"} value={content.content ?? ""} multiline style={{ minHeight: 180 }}
        onSelectionChange={event => { selection.current = event.nativeEvent.selection; }} onChangeText={next => editContent("content", next)} />
      <View style={styles.row}><Action disabled={uploading === "body"} onPress={() => setMedia(!media)}>{media ? (locale === "en" ? "Close media" : "Tutup media") : (locale === "en" ? "Insert media" : "Sisipkan media")}</Action></View>
      {media && <Section title={locale === "en" ? "Insert media" : "Sisipkan media"}>
        {uploading !== "body" ? <Choices current={mediaMode} values={[["file", locale === "en" ? "File" : "Berkas"], ["youtube", "YouTube"], ["link", locale === "en" ? "Link" : "Tautan"]]}
          onChange={next => { setMediaMode(next); setUploadError(undefined); }} /> : null}
        {mediaMode === "file" ? <>
          {pickBlogMedia && <Action testID="native-blog-body-upload" onPress={() => void uploadMedia("body")} busy={uploading === "body"}
            disabled={Boolean(uploading) || action.busy || mustReview}>{locale === "en" ? "Upload image or video" : "Unggah gambar atau video"}</Action>}
          {mediaUrl ? <Field label={locale === "en" ? "File URL" : "URL berkas"} value={mediaUrl} editable={false} /> : null}
        </> : <Field label={mediaMode === "youtube" ? (locale === "en" ? "YouTube link" : "Tautan YouTube") : (locale === "en" ? "Media URL" : "URL media")} value={mediaUrl}
          onChangeText={next => { setUploadError(undefined); setMediaUrls(previous => ({ ...previous, [mediaMode]: next })); }}
          autoCapitalize="none" keyboardType="url" />}
        {uploadError?.purpose === "body" && <Copy status="error">{uploadError.message}</Copy>}
        <Field label={locale === "en" ? "Media caption" : "Keterangan media"} value={mediaCaption} onChangeText={setMediaCaption} />
        <Field label={locale === "en" ? "Source name" : "Nama sumber"} value={mediaSource} onChangeText={setMediaSource} />
        <Field label={locale === "en" ? "Source URL" : "URL sumber"} value={mediaSourceUrl} onChangeText={setMediaSourceUrl} autoCapitalize="none" keyboardType="url" />
        <Action disabled={Boolean(uploading) || action.busy || !mediaUrl.trim()} onPress={insertMedia}>{locale === "en" ? "Insert media" : "Sisipkan media"}</Action>
      </Section>}
    </> : <Section>
      <Heading>{articleTitle(preview) || (locale === "en" ? "Article title" : "Judul artikel")}</Heading>
      <Copy muted>{categoryLabels[locale][value.category]} · {articleStatuses[locale][value.status]}</Copy>
      {preview.summary && <Copy muted>{preview.summary}</Copy>}
      {renderMarkdown?.(preview.content, thumbnail) ?? (preview.content ? <Copy>{preview.content}</Copy> : null)}
      {!preview.content ? <Copy muted>{locale === "en" ? "No content yet." : "Konten masih kosong."}</Copy> : null}
    </Section>}
    <Section title={locale === "en" ? "Publishing settings" : "Pengaturan publikasi"}>
      <Copy strong>Status</Copy><Choices values={Object.entries(articleStatuses[locale]) as [ArticleFields["status"], string][]} current={value.status} onChange={next => edit("status", next)} />
      <Copy strong>{locale === "en" ? "Category" : "Kategori"}</Copy><Choices values={Object.entries(categoryLabels[locale]) as [ArticleFields["category"], string][]} current={value.category} onChange={next => edit("category", next)} />
      <Field label={locale === "en" ? "Main thumbnail" : "Thumbnail utama"} value={value.thumbnailUrl} autoCapitalize="none" keyboardType="url" editable={uploading !== "thumbnail"} onChangeText={next => { setUploadError(undefined); edit("thumbnailUrl", next); }} />
      {mode === "write" && thumbnail ? renderMarkdown?.("", thumbnail) : null}
      {pickBlogMedia && <Action onPress={() => void uploadMedia("thumbnail")} busy={uploading === "thumbnail"} disabled={Boolean(uploading) || action.busy || mustReview}>{locale === "en" ? "Upload thumbnail" : "Unggah thumbnail"}</Action>}
      {thumbnail ? <Action onPress={() => { setUploadError(undefined); edit("thumbnailUrl", ""); }} disabled={Boolean(uploading) || action.busy}>
        {locale === "en" ? "Remove thumbnail" : "Hapus thumbnail"}
      </Action> : null}
      {uploadError?.purpose === "thumbnail" && <Copy status="error">{uploadError.message}</Copy>}
      <Field label={locale === "en" ? "Tag (press Enter)" : "Tag (tekan Enter)"} value={tag} onChangeText={setTag} onSubmitEditing={() => {
        const next = tag.trim();
        const tags = content.tags ?? [];
        if (next && !tags.includes(next)) editContent("tags", [...tags, next]);
        setTag("");
      }} />
      {!!content.tags?.length && <View style={styles.row}>{content.tags.map(entry => <Action key={entry} onPress={() => editContent("tags", content.tags!.filter(item => item !== entry))}>{locale === "en" ? `Remove ${entry}` : `Hapus ${entry}`}</Action>)}</View>}
    </Section>
    <Confirm value={confirmation} onClose={() => setConfirmation(null)} />
  </Screen>;
}
