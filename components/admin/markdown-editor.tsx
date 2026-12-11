"use client";

import { useState, useEffect, useRef } from "react";
import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import Image from "next/image";
import { ImagePlus, Loader2, Eye, Code, ImageIcon } from "lucide-react";
import { toast } from "@/components/ui/toast";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useRouter } from "next/navigation";
import { saveArticle } from "@/app/(admin)/admin/blog/actions";
import { queryKeys } from "@/lib/query/keys";
import { cn } from "@/lib/utils";
import { MarkdownRenderer } from "@/components/course/markdown-renderer";
import { useTranslations } from "@/lib/i18n/client";
import { useHideMobileBottomNav } from "@/components/navigation";
import type { BlogTranslations } from "@/lib/blog/translations";

interface MarkdownEditorProps {
  initialData?: any;
  initialRevision?: string;
}

function BlogThumbnailPreview({
  url,
  alt,
  className,
  onRemove,
}: {
  url: string;
  alt: string;
  className?: string;
  onRemove?: () => void;
}) {
  const blogCopy = useTranslations("adminOps.blogEditorUI");
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [url]);

  return (
    <div className={cn("relative aspect-video rounded-md border border-border overflow-hidden bg-muted flex items-center justify-center group", className)}>
      {hasError ? (
        <div className="flex flex-col items-center justify-center p-4 text-center text-muted-foreground">
          <ImageIcon className="size-6 text-muted-foreground/60 mb-1" />
          <p className="text-body-xs font-medium text-foreground">{blogCopy("thumbnailError")}</p>
          <p className="text-body-2xs text-muted-foreground">{blogCopy("thumbnailRecovery")}</p>
        </div>
      ) : (
        <Image
          src={url}
          alt={alt}
          fill
          className="object-cover"
          onError={() => setHasError(true)}
        />
      )}
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          className="absolute top-2 right-2 bg-black/60 hover:bg-black/80 text-white rounded-md p-1.5 transition-colors text-body-xs font-semibold cursor-pointer z-10"
        >
          {blogCopy("remove")}
        </button>
      )}
    </div>
  );
}

export function MarkdownEditor({ initialData, initialRevision }: MarkdownEditorProps) {
  const blogList = useTranslations("adminOps.blogList");
  const blogCopy = useTranslations("adminOps.blogEditorUI");
  useHideMobileBottomNav(true);
  const router = useRouter();
  const t = useTranslations("adminAcademic");
  const { mutateAsync: saveArticleMutation, isPending: isSubmitting } = useMutation({
    mutationKey: queryKeys.admin.mutation("blog", "saveArticle"),
    mutationFn: (input: Parameters<typeof saveArticle>[0]) => saveArticle(input),
    retry: false,
    networkMode: "always",
  });
  const [formData, setFormData] = useState({
    id: initialData?.id || "",
    title: initialData?.title || "",
    summary: initialData?.summary || "",
    content: initialData?.content || "",
    category: initialData?.category || "tips_kuliah",
    status: initialData?.status || "draft",
    thumbnailUrl: initialData?.thumbnailUrl || "",
    tags: initialData?.tags || [],
  });
  const [contentLocale, setContentLocale] = useState<"id" | "en">("id");
  const [english, setEnglish] = useState<BlogTranslations["en"]>(initialData?.translations?.en ?? {});
  const activeContent = contentLocale === "en" ? english : formData;
  const previewContent = contentLocale === "en" ? {
    title: english.title || formData.title,
    summary: english.summary || formData.summary,
    content: english.content || formData.content,
  } : formData;

  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Preview Mode State
  const [activeMode, setActiveMode] = useState<"write" | "preview">("write");

  // Thumbnail Upload State
  const [isUploadingThumbnail, setIsUploadingThumbnail] = useState(false);
  const thumbnailFileInputRef = useRef<HTMLInputElement>(null);

  // Media Dialog State
  const [isMediaDialogOpen, setIsMediaDialogOpen] = useState(false);
  const [mediaType, setMediaType] = useState<"upload" | "youtube">("upload");
  const [isUploading, setIsUploading] = useState(false);
  const [mediaUrl, setMediaUrl] = useState("");
  const [mediaCaption, setMediaCaption] = useState("");
  const [mediaSourceLabel, setMediaSourceLabel] = useState("");
  const [mediaSourceUrl, setMediaSourceUrl] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleThumbnailUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploadingThumbnail(true);
    const form = new FormData();
    form.append("file", file);

    try {
      const res = await fetch("/api/blog/upload", {
        method: "POST",
        body: form,
      });

      const text = await res.text();
      let data: any = null;
      try {
        data = JSON.parse(text);
      } catch {
        // Not a JSON response
      }

      if (!res.ok) {
        const errorMsg = data?.error || text || `Error ${res.status}: ${res.statusText}`;
        throw new Error(errorMsg);
      }

      if (!data || !data.url) {
        throw new Error("INVALID_UPLOAD_RESPONSE");
      }

      setFormData((prev) => ({ ...prev, thumbnailUrl: data.url }));
      setFormData((prev: any) => ({ ...prev, thumbnailUrl: data.url }));
      toast.success(t("editor.thumbnailUploaded"));
    } catch {
      toast.error(t("editor.thumbnailUploadFailed"));
    } finally {
      setIsUploadingThumbnail(false);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    if (contentLocale === "en" && (name === "title" || name === "summary" || name === "content")) {
      setEnglish(prev => ({ ...prev, [name]: value }));
    } else {
      setFormData(prev => ({ ...prev, [name]: value }));
    }
  };

  const insertTextAtCursor = (text: string) => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const currentContent = activeContent.content ?? "";
    
    const newContent = currentContent.substring(0, start) + text + currentContent.substring(end);
    if (contentLocale === "en") setEnglish(prev => ({ ...prev, content: newContent }));
    else setFormData(prev => ({ ...prev, content: newContent }));
    
    // Reset cursor position
    setTimeout(() => {
      textarea.selectionStart = start + text.length;
      textarea.selectionEnd = start + text.length;
      textarea.focus();
    }, 0);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploading(true);
    const form = new FormData();
    form.append("file", file);

    try {
      const res = await fetch("/api/blog/upload", {
        method: "POST",
        body: form,
      });

      const text = await res.text();
      let data: any = null;
      try {
        data = JSON.parse(text);
      } catch {
        // Not a JSON response
      }

      if (!res.ok) {
        const errorMsg = data?.error || text || `Error ${res.status}: ${res.statusText}`;
        throw new Error(errorMsg);
      }

      if (!data || !data.url) {
        throw new Error("INVALID_UPLOAD_RESPONSE");
      }

      setMediaUrl(data.url);
      toast.success(t("editor.fileUploaded"));
    } catch {
      toast.error(t("editor.fileUploadFailed"));
    } finally {
      setIsUploading(false);
    }
  };

  const handleInsertMedia = () => {
    if (!mediaUrl) {
      toast.error(t("editor.mediaUrlRequired"));
      return;
    }

    const mediaBlock = `\n:::media {src="${mediaUrl}"${mediaCaption ? ` caption="${mediaCaption}"` : ""}${mediaSourceLabel ? ` sourceLabel="${mediaSourceLabel}"` : ""}${mediaSourceUrl ? ` sourceUrl="${mediaSourceUrl}"` : ""}} \n:::\n`;
    
    insertTextAtCursor(mediaBlock);
    setIsMediaDialogOpen(false);
    
    // Reset state
    setMediaUrl("");
    setMediaCaption("");
    setMediaSourceLabel("");
    setMediaSourceUrl("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const en = {
      title: english.title?.trim() || undefined,
      summary: english.summary?.trim() || undefined,
      content: english.content?.trim() || undefined,
      tags: english.tags?.length ? english.tags : undefined,
    };
    const translations = Object.values(en).some(Boolean) ? { en } : null;
    try {
      const res = await saveArticleMutation({ ...formData, translations, ...(formData.id ? { expectedRevision: initialRevision } : {}) });

      if (res.success) {
        toast.success(t("editor.articleSaved"));
        router.push("/admin/blog");
        router.refresh();
      } else {
        toast.error(t(res.code === "REVISION_CONFLICT" ? "editor.articleChanged" : "editor.articleSaveFailed"));
      }
    } catch {
      toast.error(t("editor.articleSaveFailed"));
    }
  };

  const addTag = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      const newTag = e.currentTarget.value.trim();
      const tags = activeContent.tags ?? [];
      if (newTag && !tags.includes(newTag)) {
        if (contentLocale === "en") setEnglish(prev => ({ ...prev, tags: [...tags, newTag] }));
        else setFormData(prev => ({ ...prev, tags: [...tags, newTag] }));
      }
      e.currentTarget.value = "";
    }
  };

  const removeTag = (tagToRemove: string) => {
    const tags = (activeContent.tags ?? []).filter((tag: string) => tag !== tagToRemove);
    if (contentLocale === "en") setEnglish(prev => ({ ...prev, tags }));
    else setFormData(prev => ({ ...prev, tags }));
  };

  return (
    <form onSubmit={handleSubmit} className="w-full space-y-8">
      <div className="flex justify-end">
        <div className="flex flex-wrap gap-3">
          <Button variant="outline" type="button" onClick={() => router.push("/admin/blog")}>
            {blogCopy("cancel")}
          </Button>
          <Button type="submit" isLoading={isSubmitting}>
            {blogCopy("save")}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-(--section-gap) lg:grid-cols-3">
        <div className="min-w-0 space-y-(--related-gap) lg:col-span-2">
          <Select value={contentLocale} onValueChange={(value: "id" | "en") => setContentLocale(value)}>
            <SelectTrigger aria-label={t("editor.contentLanguage")} className="w-fit">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="id">Bahasa Indonesia</SelectItem>
              <SelectItem value="en">English</SelectItem>
            </SelectContent>
          </Select>
          <div className="space-y-2">
            <Label htmlFor="title">{blogCopy("articleTitle")}</Label>
            <Input
              id="title"
              name="title"
              lang={contentLocale}
              value={activeContent.title ?? ""}
              onChange={handleInputChange}
              placeholder={contentLocale === "id" ? blogCopy("titlePlaceholder") : undefined}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="summary">{blogCopy("summary")}</Label>
            <Textarea
              id="summary"
              name="summary"
              lang={contentLocale}
              value={activeContent.summary ?? ""}
              onChange={handleInputChange}
              placeholder={contentLocale === "id" ? blogCopy("summaryPlaceholder") : undefined}
              rows={3}
            />
          </div>

          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <Label htmlFor="content">{blogCopy("content")}</Label>
                
                {/* Toggle Group */}
                <div className="inline-flex items-center gap-0.5 rounded-md bg-muted/40">
                  <button
                    type="button"
                    aria-pressed={activeMode === "write"}
                    onClick={() => setActiveMode("write")}
                    className={cn(
                      "flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md px-2 text-body-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring",
                      activeMode === "write"
                        ? "bg-muted text-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <Code className="w-3.5 h-3.5" />
                    {blogCopy("write")}
                  </button>
                  <button
                    type="button"
                    aria-pressed={activeMode === "preview"}
                    onClick={() => setActiveMode("preview")}
                    className={cn(
                      "flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md px-2 text-body-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring",
                      activeMode === "preview"
                        ? "bg-muted text-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    {blogCopy("preview")}
                  </button>
                </div>
              </div>

              {activeMode === "write" && (
                <Dialog open={isMediaDialogOpen} onOpenChange={setIsMediaDialogOpen}>
                  <DialogTrigger asChild>
                    <Button type="button" variant="outline" size="sm" className="cursor-pointer">
                      <ImagePlus className="w-4 h-4 mr-2" />
                      {blogCopy("insertMedia")}
                    </Button>
                  </DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>{blogCopy("insertMediaTitle")}</DialogTitle>
                    </DialogHeader>
                    <div className="space-y-4 py-4">
                      <div className="flex gap-4">
                        <Button 
                          type="button" 
                          variant={mediaType === "upload" ? "default" : "outline"}
                          onClick={() => setMediaType("upload")}
                          className="flex-1 cursor-pointer"
                        >
                          {blogCopy("uploadFile")}
                        </Button>
                        <Button 
                          type="button" 
                          variant={mediaType === "youtube" ? "default" : "outline"}
                          onClick={() => setMediaType("youtube")}
                          className="flex-1 cursor-pointer"
                        >
                          {blogCopy("youtubeLink")}
                        </Button>
                      </div>

                      {mediaType === "upload" ? (
                        <div className="space-y-2">
                          <Label>{blogCopy("chooseFile")}</Label>
                          <Input 
                            type="file" 
                            accept="image/*,video/mp4,video/webm" 
                            ref={fileInputRef}
                            onChange={handleFileUpload}
                            disabled={isUploading}
                          />
                          {isUploading && <p className="text-body-sm text-muted-foreground flex items-center"><Loader2 className="w-4 h-4 mr-2 animate-spin"/> {blogCopy("uploading")}</p>}
                          {mediaUrl && (
                            <div className="mt-2">
                              <Label>{blogCopy("fileUrl")}</Label>
                              <Input value={mediaUrl} readOnly />
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <Label>{blogCopy("youtubeUrl")}</Label>
                          <Input 
                            placeholder="https://youtube.com/watch?v=..." 
                            value={mediaUrl}
                            onChange={(e) => setMediaUrl(e.target.value)}
                          />
                        </div>
                      )}

                      <div className="space-y-2">
                        <Label>{blogCopy("caption")}</Label>
                        <Input 
                          placeholder={blogCopy("captionPlaceholder")}
                          value={mediaCaption}
                          onChange={(e) => setMediaCaption(e.target.value)}
                        />
                      </div>
                      
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <Label>{blogCopy("sourceLabel")}</Label>
                          <Input 
                            placeholder={blogCopy("sourcePlaceholder")}
                            value={mediaSourceLabel}
                            onChange={(e) => setMediaSourceLabel(e.target.value)}
                          />
                        </div>
                        <div className="space-y-2">
                          <Label>{blogCopy("sourceLink")}</Label>
                          <Input 
                            placeholder="https://..." 
                            value={mediaSourceUrl}
                            onChange={(e) => setMediaSourceUrl(e.target.value)}
                          />
                        </div>
                      </div>

                      <Button type="button" onClick={handleInsertMedia} className="w-full cursor-pointer">
                        {blogCopy("insert")}
                      </Button>
                    </div>
                  </DialogContent>
                </Dialog>
              )}
            </div>
            
            {activeMode === "write" ? (
              <Textarea
                ref={textareaRef}
                id="content"
                name="content"
                lang={contentLocale}
                value={activeContent.content ?? ""}
                onChange={handleInputChange}
                className="font-mono min-h-[500px] resize-y"
                placeholder={blogCopy("contentPlaceholder")}
                required={contentLocale === "id"}
              />
            ) : (
              <div className="min-h-80 space-y-(--section-gap) border-y border-border/60 py-(--related-gap)">
                <div className="space-y-(--compact-gap) border-b border-border/60 pb-(--related-gap)">
                  {formData.thumbnailUrl && (
                      <BlogThumbnailPreview
                        url={formData.thumbnailUrl}
                        alt={previewContent.title || blogCopy("thumbnailPreview")}
                        className="aspect-[16/9] w-full rounded-xl mt-0"
                      />
                  )}
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge className="rounded-md capitalize">
                        {blogList.has(`categories.${formData.category}`) ? blogList(`categories.${formData.category}`) : formData.category}
                      </Badge>
                      <span className="text-body-sm text-muted-foreground capitalize">
                        {blogCopy("previewStatus", { status: formData.status === "scheduled" ? blogCopy("scheduled") : blogList(formData.status === "published" ? "published" : "draft") })}
                      </span>
                    </div>
                    <h2 className="text-body-base font-heading font-bold text-foreground">
                      {previewContent.title || blogCopy("previewTitle")}
                    </h2>
                    {previewContent.summary && (
                      <p className="text-body-base text-muted-foreground italic font-sans border-l-2 border-border/80 pl-4 py-1">
                        {previewContent.summary}
                      </p>
                    )}
                  </div>
                </div>
                
                <div className="font-sans text-foreground leading-relaxed">
                  {previewContent.content ? (
                    <MarkdownRenderer content={previewContent.content} />
                  ) : (
                    <p className="text-muted-foreground italic text-body-sm">
                      {blogCopy("emptyContent")}
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="min-w-0 space-y-(--section-gap)">
          <div className="space-y-(--related-gap) border-t border-border/60 pt-(--compact-gap)">
            <h3 className="font-heading text-body-base font-bold">{blogCopy("publication")}</h3>
            
            <div className="space-y-2">
              <Label htmlFor="article-status">{blogList("status")}</Label>
              <Select 
                value={formData.status} 
                onValueChange={(val) => setFormData({ ...formData, status: val })}
              >
                <SelectTrigger id="article-status">
                  <SelectValue placeholder={blogCopy("selectStatus")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="draft">{blogList("draft")}</SelectItem>
                  <SelectItem value="published">{blogList("published")}</SelectItem>
                  <SelectItem value="scheduled">{blogCopy("scheduled")}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="article-category">{blogList("category")}</Label>
              <Select 
                value={formData.category} 
                onValueChange={(val) => setFormData({ ...formData, category: val })}
              >
                <SelectTrigger id="article-category">
                  <SelectValue placeholder={blogCopy("selectCategory")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="tips_kuliah">{blogList("categories.tips_kuliah")}</SelectItem>
                  <SelectItem value="pojok_kampus">{blogList("categories.pojok_kampus")}</SelectItem>
                  <SelectItem value="fakta_seru">{blogList("categories.fakta_seru")}</SelectItem>
                  <SelectItem value="kegiatan_zyx">{blogList("categories.kegiatan_zyx")}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>{blogCopy("mainThumbnail")}</Label>
              <div className="flex gap-2">
                <Input
                  name="thumbnailUrl"
                  value={formData.thumbnailUrl}
                  onChange={handleInputChange}
                  placeholder={blogCopy("thumbnailUrlPlaceholder")}
                  className="flex-1"
                />
                <Button
                  type="button"
                  variant="outline"
                  disabled={isUploadingThumbnail}
                  onClick={() => thumbnailFileInputRef.current?.click()}
                  className="cursor-pointer"
                >
                  {isUploadingThumbnail ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <ImagePlus className="w-4 h-4 mr-2" />
                  )}
                  {blogCopy("upload")}
                </Button>
                <input
                  type="file"
                  ref={thumbnailFileInputRef}
                  onChange={handleThumbnailUpload}
                  accept="image/*"
                  className="hidden"
                />
              </div>
              {formData.thumbnailUrl && (
                <BlogThumbnailPreview
                  url={formData.thumbnailUrl}
                  alt={blogCopy("thumbnailPreview")}
                  onRemove={() => setFormData({ ...formData, thumbnailUrl: "" })}
                />
              )}
            </div>

            <div className="space-y-2">
              <Label>{blogCopy("tag")}</Label>
              <Input
                onKeyDown={addTag}
                placeholder={blogCopy("tagPlaceholder")}
              />
              {!!activeContent.tags?.length && (
                <div className="flex flex-wrap gap-2 mt-3">
                  {activeContent.tags.map((tag: string, idx: number) => (
                    <Badge key={idx} variant="secondary" className="rounded-md">
                      {tag}
                      <button 
                        type="button" 
                        onClick={() => removeTag(tag)}
                        className="ml-2 text-muted-foreground hover:text-foreground"
                      >
                        ×
                      </button>
                    </Badge>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </form>
  );
}
