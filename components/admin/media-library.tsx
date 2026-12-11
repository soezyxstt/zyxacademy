"use client";

import { MediaItemsSkeleton } from "@/components/admin/content-loading-skeletons";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import Image from "next/image";
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileCode2,
  FileIcon,
  FileText,
  Folder,
  FolderPlus,
  FolderOpen,
  Grid3X3,
  Image as ImageIcon,
  List,
  Loader2,
  MoreVertical,
  Music,
  Pencil,
  RefreshCw,
  Trash2,
  UploadCloud,
  Video,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { AdminIconAction } from "@/components/admin/icon-action";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { SearchBar } from "@/components/ui/search-bar";
import { MiddleTruncate } from "@/components/ui/middle-truncate";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { toast } from "@/components/ui/toast";
import { useQueryAccountId } from "@/hooks/use-query-account";
import { requestJson } from "@/lib/query/http";
import { queryKeys } from "@/lib/query/keys";
import { AdminConfirmDialog } from "@/components/admin/confirm-dialog";
import { AdminEmptyState, AdminErrorState } from "@/components/admin/state-panels";
import { DocumentViewer } from "@/components/admin/document-viewer";
import { flattenTree, FolderPicker } from "@/components/admin/folder-picker";
import {
  baseFolderName,
  filterMediaNames,
  folderPathOfKey,
  formatBytes,
  MEDIA_ACCEPT_ATTR,
  MEDIA_MAX_UPLOAD_BYTES,
  type MediaFile,
  type MediaKind,
  type MediaListing,
  type MediaTreeNode,
} from "@/lib/media";

const KIND_ICON: Record<MediaKind, LucideIcon> = {
  image: ImageIcon,
  video: Video,
  audio: Music,
  pdf: FileText,
  markdown: FileCode2,
  text: FileText,
  other: FileIcon,
};

const mediaKindSchema = z.enum(["image", "video", "audio", "pdf", "markdown", "text", "other"]);

const mediaFileSchema = z.object({
  key: z.string(),
  name: z.string(),
  folderPath: z.string(),
  size: z.number(),
  lastModified: z.string(),
  kind: mediaKindSchema,
  url: z.string(),
});

const mediaFolderSchema = z.object({
  name: z.string(),
  path: z.string(),
});

const mediaTreeNodeSchema: z.ZodType<MediaTreeNode> = z.lazy(() =>
  z.object({
    name: z.string(),
    path: z.string(),
    children: z.array(mediaTreeNodeSchema),
  })
);

const mediaListingSchema: z.ZodType<MediaListing> = z.object({
  path: z.string(),
  folders: z.array(mediaFolderSchema),
  files: z.array(mediaFileSchema),
  tree: z.array(mediaTreeNodeSchema),
});

const mediaOpResponseSchema = z.object({
  success: z.boolean(),
  key: z.string().optional(),
  folderPath: z.string().optional(),
  deleted: z.number().optional(),
});

const mediaMkdirResponseSchema = z.object({
  success: z.boolean(),
  folderPath: z.string().optional(),
  key: z.string().optional(),
});


type TargetItem = {
  kind: "file" | "folder";
  name: string;
  key?: string;
  folderPath?: string;
};

type DropHandlers = {
  onDragOver: (e: React.DragEvent<HTMLElement>) => void;
  onDragLeave: (e: React.DragEvent<HTMLElement>) => void;
  onDrop: (e: React.DragEvent<HTMLElement>) => void;
};

type MarqueeRect = { left: number; top: number; width: number; height: number };

const fileRef = (key: string) => `file:${key}`;
const folderRef = (path: string) => `folder:${path}`;

function refKindOf(ref: string): "file" | "folder" {
  return ref.startsWith("folder:") ? "folder" : "file";
}

function refValueOf(ref: string): string {
  return ref.startsWith("folder:") ? ref.slice("folder:".length) : ref.slice("file:".length);
}

function rectsIntersect(a: { left: number; top: number; right: number; bottom: number }, b: DOMRect): boolean {
  return a.left <= b.right && a.right >= b.left && a.top <= b.bottom && a.bottom >= b.top;
}

function FileThumb({ file }: { file: MediaFile }) {
  if (file.kind === "image") {
    return (
      <div className="bg-muted relative flex aspect-photo-card w-full items-center justify-center overflow-hidden rounded-lg">
        <Image src={file.url} alt={file.name} fill sizes="(max-width: 768px) 50vw, 25vw" unoptimized className="object-cover" />
      </div>
    );
  }
  const Icon = KIND_ICON[file.kind];
  return (
    <div className="bg-muted flex aspect-photo-card w-full items-center justify-center rounded-lg">
      <Icon className="text-muted-foreground size-10 opacity-60" aria-hidden />
    </div>
  );
}

function MenuButton({
  icon: Icon,
  label,
  onClick,
  danger = false,
}: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-body-sm transition-colors",
        danger ? "text-status-error hover:bg-destructive/10" : "text-foreground hover:bg-muted"
      )}
    >
      <Icon className="size-4 shrink-0" />
      {label}
    </button>
  );
}

function FolderTreeItem({
  node,
  depth,
  current,
  expanded,
  dropFolder,
  onToggle,
  onNavigate,
  getDropProps,
}: {
  node: MediaTreeNode;
  depth: number;
  current: string;
  expanded: Set<string>;
  dropFolder: string | null;
  onToggle: (path: string) => void;
  onNavigate: (path: string) => void;
  getDropProps: (path: string) => DropHandlers;
}) {
  const active = current === node.path;
  const isExpanded = expanded.has(node.path);
  const isDropTarget = dropFolder === node.path;
  return (
    <div>
      <button
        type="button"
        onClick={() => (node.children.length ? onToggle(node.path) : onNavigate(node.path))}
        {...getDropProps(node.path)}
        style={{ paddingLeft: `${8 + depth * 16}px` }}
        className={cn(
          "flex w-full cursor-pointer items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-body-sm transition-colors",
          active ? "bg-brand-primary/10 font-medium text-brand-primary" : "text-foreground hover:bg-muted",
          isDropTarget && "border-brand-primary bg-brand-primary/10 ring-1 ring-brand-primary/40"
        )}
      >
        {node.children.length ? (
          isExpanded ? (
            <ChevronDown className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
          ) : (
            <ChevronRight className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
          )
        ) : (
          <span className="size-3.5 shrink-0" />
        )}
        <Folder className={cn("size-4 shrink-0", active ? "text-brand-primary" : "text-muted-foreground")} aria-hidden />
        <MiddleTruncate text={node.name} className="min-w-0 flex-1" />
      </button>
      {isExpanded &&
        node.children.map((child) => (
          <FolderTreeItem
            key={child.path}
            node={child}
            depth={depth + 1}
            current={current}
            expanded={expanded}
            dropFolder={dropFolder}
            onToggle={onToggle}
            onNavigate={onNavigate}
            getDropProps={getDropProps}
          />
        ))}
    </div>
  );
}

export function MediaLibrary() {
  const locale = useLocale();
  const t = useTranslations("adminMedia");
  const accountId = useQueryAccountId();
  const queryClient = useQueryClient();
  const [folder, setFolder] = useState("");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [query, setQuery] = useState("");
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const mediaQuery = useQuery({
    queryKey: queryKeys.admin.media(folder, "", accountId),
    queryFn: ({ signal }) =>
      requestJson(`/api/admin/media?folder=${encodeURIComponent(folder)}`, mediaListingSchema, { signal }),
    placeholderData: keepPreviousData,
  });
  const { refetch: refetchMedia } = mediaQuery;
  const data = mediaQuery.data;
  const loading = mediaQuery.isPending || (mediaQuery.isFetching && !data);
  const error = mediaQuery.isError ? t("media.error.load") : null;
  const opsMutation = useMutation({
    mutationKey: queryKeys.admin.mutation("media", "ops", accountId),
    mutationFn: async (payload: Record<string, unknown>) =>
      requestJson("/api/admin/media/ops", mediaOpResponseSchema, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }),
    retry: false,
    networkMode: "always",
  });
  const mkdirMutation = useMutation({
    mutationKey: queryKeys.admin.mutation("media", "mkdir", accountId),
    mutationFn: async (fullPath: string) =>
      requestJson("/api/admin/media", mediaMkdirResponseSchema, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "mkdir", folderPath: fullPath }),
      }),
    retry: false,
    networkMode: "always",
  });
  const [selected, setSelected] = useState<string[]>([]);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());

  const [viewerFile, setViewerFile] = useState<MediaFile | null>(null);

  const [mkdirOpen, setMkdirOpen] = useState(false);
  const [mkdirName, setMkdirName] = useState("");

  const [renameTarget, setRenameTarget] = useState<TargetItem | null>(null);
  const [renameName, setRenameName] = useState("");

  const [moveTarget, setMoveTarget] = useState<TargetItem | null>(null);
  const [moveFolder, setMoveFolder] = useState("");

  const [copyTarget, setCopyTarget] = useState<TargetItem | null>(null);
  const [copyFolder, setCopyFolder] = useState("");

  const [replaceTarget, setReplaceTarget] = useState<TargetItem | null>(null);
  const [replaceFile, setReplaceFile] = useState<File | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<TargetItem | null>(null);
  const [bulkMoveOpen, setBulkMoveOpen] = useState(false);
  const [bulkMoveFolder, setBulkMoveFolder] = useState("");
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);

  const [dropFolder, setDropFolder] = useState<string | null>(null);
  const [marquee, setMarquee] = useState<MarqueeRect | null>(null);

  const uploadInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const marqueeStartRef = useRef<{ x: number; y: number } | null>(null);
  const dragRefsRef = useRef<string[]>([]);

  const invalidateMedia = useCallback(
    () => queryClient.invalidateQueries({ queryKey: queryKeys.admin.mediaAll(accountId) }),
    [queryClient, accountId]
  );

  useEffect(() => {
    if (!data) return;
    const parts = folder.split("/").filter(Boolean);
    const ancestors = parts.reduce<string[]>((acc, part, idx) => {
      acc.push(parts.slice(0, idx + 1).join("/"));
      return acc;
    }, []);
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      ancestors.forEach((a) => next.add(a));
      return next;
    });
  }, [folder, data]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setSelected([]);
      setDropFolder(null);
      setMarquee(null);
      marqueeStartRef.current = null;
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const refresh = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.admin.mediaAll(accountId), refetchType: "none" });
    void refetchMedia();
  }, [queryClient, accountId, refetchMedia]);

  const navigate = useCallback((path: string) => {
    setFolder(path);
    setSelected([]);
  }, []);

  const toggleFolder = (path: string) => {
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const allFolders = useMemo(() => (data ? flattenTree(data.tree) : []), [data]);

  const visibleFolders = useMemo(() => filterMediaNames(data?.folders ?? [], query, folder => folder.name), [data, query]);
  const visibleFiles = useMemo(() => filterMediaNames(data?.files ?? [], query, file => file.name), [data, query]);

  const visibleItems = useMemo(
    () => [
      ...visibleFolders.map((f) => ({ kind: "folder" as const, ref: folderRef(f.path), path: f.path, name: f.name })),
      ...visibleFiles.map((f) => ({ kind: "file" as const, ref: fileRef(f.key), file: f })),
    ],
    [visibleFolders, visibleFiles]
  );

  const allVisibleSelected = visibleItems.length > 0 && visibleItems.every((item) => selected.includes(item.ref));

  const selectedFileCount = selected.filter((ref) => refKindOf(ref) === "file").length;
  const selectedFolderCount = selected.length - selectedFileCount;

  function toggleRef(ref: string) {
    setSelected((prev) => (prev.includes(ref) ? prev.filter((r) => r !== ref) : [...prev, ref]));
  }

  function toggleSelectAll() {
    setSelected((prev) =>
      visibleItems.every((item) => prev.includes(item.ref)) ? [] : visibleItems.map((item) => item.ref)
    );
  }

  function onItemClick(e: React.MouseEvent, ref: string, action: () => void) {
    if (e.shiftKey || e.metaKey || e.ctrlKey) {
      e.preventDefault();
      e.stopPropagation();
      toggleRef(ref);
      return;
    }
    action();
  }

  function dedupeSelected(refs: string[]): string[] {
    const folderPaths = refs.filter((r) => refKindOf(r) === "folder").map((r) => refValueOf(r));
    return refs.filter((r) => {
      if (refKindOf(r) === "folder") return true;
      const filePath = folderPathOfKey(refValueOf(r));
      return !folderPaths.some((fp) => filePath === fp || filePath.startsWith(`${fp}/`));
    });
  }

  async function uploadFiles(fileList: FileList | File[]) {
    const files = Array.from(fileList);
    if (!files.length) return;
    if (files.some((f) => f.size > MEDIA_MAX_UPLOAD_BYTES)) {
      toast.error(t("media.uploadTooLarge", { size: formatBytes(MEDIA_MAX_UPLOAD_BYTES, locale) }));
      return;
    }
    setUploading(true);
    try {
      for (const file of files) {
        const form = new FormData();
        form.append("file", file);
        if (folder) form.append("folderPath", folder);
        const res = await fetch("/api/admin/media", { method: "POST", body: form });
        if (!res.ok) throw new Error(t("media.error.upload"));
      }
      toast.success(t("media.uploaded", { count: files.length }));
    } catch {
      toast.error(t("media.error.upload"));
    } finally {
      void invalidateMedia();
      setUploading(false);
      if (uploadInputRef.current) uploadInputRef.current.value = "";
    }
  }

  async function postOp(payload: Record<string, unknown>) {
    return opsMutation.mutateAsync(payload);
  }

  async function singleOp(payload: Record<string, unknown>, successMessage: string, close?: () => void) {
    setBusy(String(payload.action));
    try {
      await postOp(payload);
      toast.success(successMessage);
      setSelected([]);
      close?.();
    } catch {
      toast.error(t("media.error.operation"));
    } finally {
      void invalidateMedia();
      setBusy(null);
    }
  }

  async function submitMkdir() {
    const name = mkdirName.trim();
    if (!name) return;
    setBusy("mkdir");
    try {
      const fullPath = folder ? `${folder}/${name}` : name;
      await mkdirMutation.mutateAsync(fullPath);
      toast.success(t("media.folderCreated"));
      setMkdirOpen(false);
      setMkdirName("");
      void invalidateMedia();
    } catch {
      toast.error(t("media.error.createFolder"));
    } finally {
      setBusy(null);
    }
  }

  function openRename(item: TargetItem) {
    setRenameTarget(item);
    setRenameName(item.name);
  }

  function openMove(item: TargetItem) {
    setMoveTarget(item);
    setMoveFolder("");
  }

  function openCopy(item: TargetItem) {
    setCopyTarget(item);
    setCopyFolder("");
  }

  function confirmRename() {
    if (!renameTarget || !renameName.trim()) return;
    const payload = renameTarget.kind === "folder"
      ? { action: "rename", kind: "folder" as const, folderPath: renameTarget.folderPath, newName: renameName.trim() }
      : { action: "rename", kind: "file" as const, key: renameTarget.key, newName: renameName.trim() };
    void singleOp(payload, t("media.renamed"), () => setRenameTarget(null));
  }

  function confirmMove() {
    if (!moveTarget) return;
    const payload = moveTarget.kind === "folder"
      ? { action: "move", kind: "folder" as const, folderPath: moveTarget.folderPath, targetFolder: moveFolder }
      : { action: "move", kind: "file" as const, key: moveTarget.key, targetFolder: moveFolder };
    void singleOp(payload, t("media.moved"), () => setMoveTarget(null));
  }

  function confirmCopy() {
    if (!copyTarget) return;
    const payload = copyTarget.kind === "folder"
      ? { action: "copy", kind: "folder" as const, folderPath: copyTarget.folderPath, targetFolder: copyFolder }
      : { action: "copy", kind: "file" as const, key: copyTarget.key, targetFolder: copyFolder };
    void singleOp(payload, t("media.copied"), () => setCopyTarget(null));
  }

  async function confirmReplace() {
    if (!replaceTarget || !replaceFile) return;
    setBusy("replace");
    try {
      const form = new FormData();
      form.append("action", "replace");
      form.append("kind", "file");
      if (replaceTarget.key) form.append("key", replaceTarget.key);
      form.append("file", replaceFile);
      const res = await fetch("/api/admin/media/ops", { method: "POST", body: form });
      if (!res.ok) throw new Error(t("media.error.replace"));
      toast.success(t("media.replaced"));
      setReplaceTarget(null);
      setReplaceFile(null);
      void invalidateMedia();
    } catch {
      toast.error(t("media.error.replace"));
    } finally {
      setBusy(null);
    }
  }

  function confirmDelete() {
    if (!deleteTarget) return;
    const payload = deleteTarget.kind === "folder"
      ? { action: "delete", kind: "folder" as const, folderPath: deleteTarget.folderPath }
      : { action: "delete", kind: "file" as const, key: deleteTarget.key };
    void singleOp(payload, t("media.deleted"), () => setDeleteTarget(null));
  }

  async function moveRefs(refs: string[], target: string) {
    const effective = dedupeSelected(refs);
    const ops = effective
      .map((ref) => {
        if (refKindOf(ref) === "folder") {
          const path = refValueOf(ref);
          if (path === target || target.startsWith(`${path}/`)) return null;
          const newPath = target ? `${target}/${baseFolderName(path)}` : baseFolderName(path);
          if (newPath === path) return null;
          return { action: "move" as const, kind: "folder" as const, folderPath: path, targetFolder: target };
        }
        const key = refValueOf(ref);
        if (folderPathOfKey(key) === target) return null;
        return { action: "move" as const, kind: "file" as const, key, targetFolder: target };
      })
      .filter((op): op is NonNullable<typeof op> => Boolean(op));

    if (!ops.length) return;
    setBusy("bulk-move");
    let ok = 0;
    let failed = 0;
    try {
      for (const op of ops) {
        try {
          await postOp(op);
          ok += 1;
        } catch {
          failed += 1;
        }
      }
      setSelected((prev) => prev.filter((r) => !refs.includes(r)));
      if (ok && failed) toast.success(t("media.bulkMovedPartial", { succeeded: ok, total: ops.length }));
      else if (ok) toast.success(t("media.bulkMoved", { count: ok }));
      else toast.error(t("media.bulkMoveNone"));
      if (failed) toast.error(t("media.bulkMoveFailed", { count: failed }));
      void invalidateMedia();
    } finally {
      setBusy(null);
    }
  }

  async function bulkMove() {
    if (!selected.length) return;
    await moveRefs(selected, bulkMoveFolder);
    setBulkMoveOpen(false);
  }

  async function bulkDelete() {
    const effective = dedupeSelected(selected);
    if (!effective.length) return;
    setBusy("bulk-delete");
    let ok = 0;
    let failed = 0;
    try {
      for (const ref of effective) {
        try {
          await postOp(
            refKindOf(ref) === "folder"
              ? { action: "delete", kind: "folder" as const, folderPath: refValueOf(ref) }
              : { action: "delete", kind: "file" as const, key: refValueOf(ref) }
          );
          ok += 1;
        } catch {
          failed += 1;
        }
      }
      if (ok && failed) toast.success(t("media.bulkDeletedPartial", { succeeded: ok, total: effective.length }));
      else if (ok) toast.success(t("media.bulkDeleted", { count: ok }));
      else toast.error(t("media.bulkDeleteNone"));
      if (failed) toast.error(t("media.bulkDeleteFailed", { count: failed }));
      setBulkDeleteOpen(false);
      setSelected([]);
      void invalidateMedia();
    } finally {
      setBusy(null);
    }
  }

  const forbiddenPaths = useMemo(() => {
    if (!moveTarget || moveTarget.kind !== "folder") return new Set<string>();
    const base = moveTarget.folderPath || "";
    const set = new Set<string>([base]);
    allFolders.forEach((f) => {
      if (f.path === base || f.path.startsWith(`${base}/`)) set.add(f.path);
    });
    return set;
  }, [moveTarget, allFolders]);

  const selectionForbidden = useMemo(() => {
    const set = new Set<string>();
    for (const ref of selected) {
      if (refKindOf(ref) !== "folder") continue;
      const path = refValueOf(ref);
      if (!path) continue;
      set.add(path);
      allFolders.forEach((f) => {
        if (f.path === path || f.path.startsWith(`${path}/`)) set.add(f.path);
      });
    }
    return set;
  }, [selected, allFolders]);

  function onItemDragStart(e: React.DragEvent, ref: string) {
    e.dataTransfer.effectAllowed = "move";
    let refs = selected;
    if (!selected.includes(ref)) {
      refs = [ref];
      setSelected([ref]);
    }
    dragRefsRef.current = refs;
    try {
      e.dataTransfer.setData("application/x-zyx-media", JSON.stringify(refs));
    } catch {
      // ignore
    }
    e.dataTransfer.setData("text/plain", ref);
  }

  function onItemDragEnd() {
    dragRefsRef.current = [];
    setDropFolder(null);
  }

  function handleFolderDrop(path: string) {
    const refs = dragRefsRef.current;
    dragRefsRef.current = [];
    setDropFolder(null);
    if (!refs.length) return;
    void moveRefs(refs, path);
  }

  const getDropProps = (path: string): DropHandlers => ({
    onDragOver: (e) => {
      if (!dragRefsRef.current.length) return;
      e.preventDefault();
      e.stopPropagation();
      setDropFolder(path);
    },
    onDragLeave: (e) => {
      if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
      setDropFolder((prev) => (prev === path ? null : prev));
    },
    onDrop: (e) => {
      if (!dragRefsRef.current.length) return;
      e.preventDefault();
      e.stopPropagation();
      handleFolderDrop(path);
    },
  });

  function onListPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || !listRef.current) return;
    const target = e.target as HTMLElement;
    if (target.closest("[data-item-ref]")) return;
    if (target.closest("button, a, input, label, [role='button']")) return;
    e.preventDefault();
    const rect = listRef.current.getBoundingClientRect();
    marqueeStartRef.current = { x: e.clientX, y: e.clientY };
    setMarquee({ left: e.clientX - rect.left, top: e.clientY - rect.top, width: 0, height: 0 });
    listRef.current.setPointerCapture(e.pointerId);
  }

  function onListPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!marqueeStartRef.current || !listRef.current) return;
    const rect = listRef.current.getBoundingClientRect();
    const left = Math.min(marqueeStartRef.current.x, e.clientX) - rect.left;
    const top = Math.min(marqueeStartRef.current.y, e.clientY) - rect.top;
    setMarquee({
      left,
      top,
      width: Math.abs(e.clientX - marqueeStartRef.current.x),
      height: Math.abs(e.clientY - marqueeStartRef.current.y),
    });
  }

  function onListPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (!marqueeStartRef.current || !listRef.current) return;
    const selectionRect = {
      left: Math.min(marqueeStartRef.current.x, e.clientX),
      top: Math.min(marqueeStartRef.current.y, e.clientY),
      right: Math.max(marqueeStartRef.current.x, e.clientX),
      bottom: Math.max(marqueeStartRef.current.y, e.clientY),
    };
    const found: string[] = [];
    listRef.current.querySelectorAll<HTMLElement>("[data-item-ref]").forEach((el) => {
      if (rectsIntersect(selectionRect, el.getBoundingClientRect())) {
        const ref = el.dataset.itemRef;
        if (ref) found.push(ref);
      }
    });
    const additive = e.shiftKey || e.metaKey || e.ctrlKey;
    setSelected((prev) => (additive ? Array.from(new Set([...prev, ...found])) : found));
    marqueeStartRef.current = null;
    setMarquee(null);
    if (listRef.current.hasPointerCapture(e.pointerId)) {
      listRef.current.releasePointerCapture(e.pointerId);
    }
  }

  const selectionActions = (
    <div className="flex flex-wrap items-center gap-2 border-y border-border/60 py-2">
      <div>
        <p className="text-body-sm font-medium text-foreground">{t("media.selectedCount", { count: selected.length })}</p>
        {selectedFolderCount > 0 && (
          <p className="text-body-xs text-muted-foreground">
            {t("media.selectedFolders", { count: selectedFolderCount })}
          </p>
        )}
      </div>
      <div className="ml-auto flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          className="rounded-lg"
          onClick={() => {
            setBulkMoveFolder("");
            setBulkMoveOpen(true);
          }}
          isLoading={busy === "bulk-move"}
        >
          <Folder className="size-3.5" />
          {t("media.move")}
        </Button>
        <Button
          variant="destructive"
          size="sm"
          className="rounded-lg"
          onClick={() => setBulkDeleteOpen(true)}
          isLoading={busy === "bulk-delete"}
        >
          <Trash2 className="size-3.5" />
          {t("media.delete")}
        </Button>
        <Button variant="ghost" size="sm" className="rounded-lg" onClick={() => setSelected([])}>
          {t("media.clear")}
        </Button>
      </div>
    </div>
  );

  const headerActions = (
    <div data-media-toolbar="" className="flex w-full min-w-0 items-center justify-between gap-2 sm:w-auto">
      <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:flex-initial">
        <SearchBar
          collapsible
          value={query}
          onSearch={setQuery}
          onClear={() => setQuery("")}
          placeholder={t("media.search")}
          size="sm"
        />
        <div className="flex shrink-0 items-center gap-0.5 rounded-md bg-muted/30">
          <AdminIconAction
            variant="ghost"
            className="aria-pressed:bg-foreground/10 aria-pressed:text-foreground"
            aria-pressed={view === "grid"}
            label={t("media.gridView")}
            onClick={() => setView("grid")}
          >
            <Grid3X3 className="size-4" />
          </AdminIconAction>
          <AdminIconAction
            variant="ghost"
            className="aria-pressed:bg-foreground/10 aria-pressed:text-foreground"
            aria-pressed={view === "list"}
            label={t("media.listView")}
            onClick={() => setView("list")}
          >
            <List className="size-4" />
          </AdminIconAction>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <AdminIconAction label={t("media.reload")} variant="outline" onClick={refresh}>
          <RefreshCw className="size-4" />
        </AdminIconAction>
        <AdminIconAction label={t("media.newFolder")} variant="outline" onClick={() => setMkdirOpen(true)}>
          <FolderPlus className="size-4" />
        </AdminIconAction>
        <AdminIconAction label={t("media.upload")} onClick={() => uploadInputRef.current?.click()}>
          <UploadCloud className="size-4" />
        </AdminIconAction>
      </div>
    </div>
  );

  const renderBreadcrumb = (
    <nav className="flex min-w-0 flex-wrap items-center gap-1 text-body-sm">
      <button
        type="button"
        onClick={() => navigate("")}
        className={cn(
          "cursor-pointer font-medium transition-colors",
          folder ? "text-muted-foreground hover:text-foreground" : "text-foreground"
        )}
      >
        {t("media.rootLabel")}
      </button>
      {folder.split("/").filter(Boolean).map((part, idx, parts) => {
        const path = parts.slice(0, idx + 1).join("/");
        const last = idx === parts.length - 1;
        return (
          <Fragment key={path}>
            <ChevronRight className="text-muted-foreground/60 size-3.5 shrink-0" aria-hidden />
            <button
              type="button"
              onClick={() => !last && navigate(path)}
              className={cn(
                "max-w-[180px] min-w-0 cursor-pointer font-medium transition-colors",
                last ? "text-foreground" : "text-muted-foreground hover:text-foreground"
              )}
            >
              <MiddleTruncate text={part} />
            </button>
          </Fragment>
        );
      })}
    </nav>
  );

  const renderUploadDropzone = (
    <label
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (e.dataTransfer.files?.length) void uploadFiles(e.dataTransfer.files);
      }}
      className="flex cursor-pointer items-start gap-3 rounded-md border border-dashed border-border px-3 py-(--row-padding) transition-colors hover:bg-muted/30 focus-within:outline-2 focus-within:outline-ring"
    >
      <input
        ref={uploadInputRef}
        type="file"
        multiple
        accept={MEDIA_ACCEPT_ATTR}
        className="sr-only"
        onChange={(e) => {
          if (e.target.files?.length) void uploadFiles(e.target.files);
        }}
      />
      {uploading ? (
        <>
          <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" aria-hidden />
          <span role="status" className="text-body-sm font-medium text-foreground">{t("media.uploading")}</span>
        </>
      ) : (
        <>
          <UploadCloud className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0">
            <span className="block text-body-sm font-medium text-foreground">{t("media.uploadFiles")}</span>
            <span className="block text-body-xs text-muted-foreground">
              {t("media.fileTypes", { size: formatBytes(MEDIA_MAX_UPLOAD_BYTES, locale) })}
            </span>
          </span>
        </>
      )}
    </label>
  );

  const renderGrid = (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,160px),1fr))] gap-px overflow-hidden rounded-xl border border-border bg-border">
      {visibleItems.map((item) =>
        item.kind === "folder" ? (
          <div
            key={item.path}
            data-item-ref={item.ref}
            draggable
            onDragStart={(e) => onItemDragStart(e, item.ref)}
            onDragEnd={onItemDragEnd}
            {...getDropProps(item.path)}
            className={cn(
              "group relative min-w-0 select-none bg-card p-2 transition-colors",
              selected.includes(item.ref)
                ? "ring-1 ring-inset ring-primary"
                : "hover:bg-muted",
              dropFolder === item.path && "bg-primary/5 ring-2 ring-inset ring-primary/50"
            )}
          >
            <div className="relative">
              <div className="bg-muted flex aspect-photo-card w-full items-center justify-center rounded-lg">
                <Folder className="text-brand-primary size-10 opacity-70" aria-hidden />
              </div>
              <div className="absolute top-1.5 left-1.5 z-10">
                <Checkbox
                  checked={selected.includes(item.ref)}
                  aria-label={t("media.selectFolder", { name: item.name })}
                  onCheckedChange={() => toggleRef(item.ref)}
                />
              </div>
              <div className="absolute top-1 right-1 z-10">
                <ItemMenu
                  item={{ kind: "folder", name: item.name, folderPath: item.path }}
                  onPreview={() => navigate(item.path)}
                  onRename={() => openRename({ kind: "folder", name: item.name, folderPath: item.path })}
                  onMove={() => openMove({ kind: "folder", name: item.name, folderPath: item.path })}
                  onCopy={() => openCopy({ kind: "folder", name: item.name, folderPath: item.path })}
                  onDelete={() => setDeleteTarget({ kind: "folder", name: item.name, folderPath: item.path })}
                />
              </div>
            </div>
            <button
              type="button"
              onClick={(e) => onItemClick(e, item.ref, () => navigate(item.path))}
              className="mt-2 block w-full cursor-pointer text-left"
            >
              <MiddleTruncate as="p" lines={2} text={item.name} className="text-body-sm font-medium leading-snug text-foreground" />
              <p className="text-muted-foreground mt-1 text-body-xs">{t("media.folder")}</p>
            </button>
          </div>
        ) : (
          <div
            key={item.file.key}
            data-item-ref={item.ref}
            draggable
            onDragStart={(e) => onItemDragStart(e, item.ref)}
            onDragEnd={onItemDragEnd}
            className={cn(
              "group relative min-w-0 select-none bg-card p-2 transition-colors",
              selected.includes(item.ref) ? "ring-1 ring-inset ring-primary" : "hover:bg-muted"
            )}
          >
            <div className="relative">
              <FileThumb file={item.file} />
              <button
                type="button"
                onClick={(e) => onItemClick(e, item.ref, () => setViewerFile(item.file))}
                className="absolute inset-0 z-0 cursor-pointer"
                aria-label={t("media.openFile", { name: item.file.name })}
              />
              <div className="absolute top-1.5 left-1.5 z-10">
                <Checkbox
                  checked={selected.includes(item.ref)}
                  aria-label={t("media.selectFile", { name: item.file.name })}
                  onCheckedChange={() => toggleRef(item.ref)}
                />
              </div>
              <div className="absolute top-1 right-1 z-10">
                <ItemMenu
                  item={{ kind: "file", name: item.file.name, key: item.file.key }}
                  onPreview={() => setViewerFile(item.file)}
                  onDownload={`${item.file.url}?download=1`}
                  onRename={() => openRename({ kind: "file", name: item.file.name, key: item.file.key })}
                  onMove={() => openMove({ kind: "file", name: item.file.name, key: item.file.key })}
                  onCopy={() => openCopy({ kind: "file", name: item.file.name, key: item.file.key })}
                  onReplace={() => {
                    setReplaceTarget({ kind: "file", name: item.file.name, key: item.file.key });
                    setReplaceFile(null);
                  }}
                  onDelete={() => setDeleteTarget({ kind: "file", name: item.file.name, key: item.file.key })}
                />
              </div>
            </div>
            <button
              type="button"
              onClick={(e) => onItemClick(e, item.ref, () => setViewerFile(item.file))}
              className="mt-2 block w-full cursor-pointer text-left"
            >
              <MiddleTruncate as="p" lines={2} text={item.file.name} className="text-body-sm font-medium leading-snug text-foreground" />
              <p className="text-muted-foreground mt-1 text-body-xs">
                {formatBytes(item.file.size, locale)} · {t(`media.kind.${item.file.kind}`)}
              </p>
            </button>
          </div>
        )
      )}
    </div>
  );

  const renderTable = (
    <>
      {/* Mobile stacked rows */}
      <div data-media-list-rows="" className="divide-y divide-border/55 border-y border-border/55 md:hidden">
        {visibleItems.map((item) => {
          if (item.kind === "folder") {
            return (
              <div
                key={item.path}
                {...getDropProps(item.path)}
                className={cn(
                  "flex items-start gap-2.5 py-(--row-padding)",
                  selected.includes(item.ref) && "bg-primary/5",
                  dropFolder === item.path && "bg-brand-primary/5"
                )}
              >
                <Checkbox
                  className="mt-1.5"
                  checked={selected.includes(item.ref)}
                  aria-label={t("media.selectFolder", { name: item.name })}
                  onCheckedChange={() => toggleRef(item.ref)}
                />
                <button
                  type="button"
                  onClick={(e) => onItemClick(e, item.ref, () => navigate(item.path))}
                  className="flex min-h-10 min-w-0 flex-1 cursor-pointer items-start gap-2.5 rounded-md text-left focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <Folder className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="wrap-anywhere text-body-sm font-medium text-foreground">{item.name}</p>
                    <p className="text-body-xs text-muted-foreground">{t("media.folder")}</p>
                  </div>
                </button>
                <ItemMenu
                  item={{ kind: "folder", name: item.name, folderPath: item.path }}
                  onPreview={() => navigate(item.path)}
                  onRename={() => openRename({ kind: "folder", name: item.name, folderPath: item.path })}
                  onMove={() => openMove({ kind: "folder", name: item.name, folderPath: item.path })}
                  onCopy={() => openCopy({ kind: "folder", name: item.name, folderPath: item.path })}
                  onDelete={() => setDeleteTarget({ kind: "folder", name: item.name, folderPath: item.path })}
                />
              </div>
            );
          }

          const file = item.file;
          const FileIconComp = KIND_ICON[file.kind];
          return (
            <div
              key={file.key}
              className={cn("flex items-start gap-2.5 py-(--row-padding)", selected.includes(item.ref) && "bg-primary/5")}
            >
              <Checkbox
                className="mt-1.5"
                checked={selected.includes(item.ref)}
                aria-label={t("media.selectFile", { name: file.name })}
                onCheckedChange={() => toggleRef(item.ref)}
              />
              <button
                type="button"
                onClick={(e) => onItemClick(e, item.ref, () => setViewerFile(file))}
                className="flex min-h-10 min-w-0 flex-1 cursor-pointer items-start gap-2.5 rounded-md text-left focus-visible:outline-2 focus-visible:outline-ring"
              >
                <FileIconComp className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="wrap-anywhere text-body-sm font-medium text-foreground">{file.name}</p>
                  <p className="text-body-xs tabular-nums text-muted-foreground">
                    {formatBytes(file.size, locale)} · {new Date(file.lastModified).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" })}
                  </p>
                </div>
              </button>
              <ItemMenu
                item={{ kind: "file", name: file.name, key: file.key }}
                onPreview={() => setViewerFile(file)}
                onDownload={`${file.url}?download=1`}
                onRename={() => openRename({ kind: "file", name: file.name, key: file.key })}
                onMove={() => openMove({ kind: "file", name: file.name, key: file.key })}
                onCopy={() => openCopy({ kind: "file", name: file.name, key: file.key })}
                onReplace={() => {
                  setReplaceTarget({ kind: "file", name: file.name, key: file.key });
                  setReplaceFile(null);
                }}
                onDelete={() => setDeleteTarget({ kind: "file", name: file.name, key: file.key })}
              />
            </div>
          );
        })}
      </div>

      {/* Desktop table */}
      <div className="hidden overflow-x-auto border-y border-border md:block">
        <table className="w-full min-w-[640px] border-collapse text-left text-body-sm">
        <thead>
          <tr className="bg-muted/40 text-muted-foreground border-b">
            <th className="w-10 px-3 py-2.5 font-medium" scope="col">
              {visibleItems.length > 0 && (
                <Checkbox checked={allVisibleSelected} aria-label={t("media.selectAll")} onCheckedChange={toggleSelectAll} />
              )}
            </th>
            <th className="px-2 py-2.5 font-medium" scope="col">
              {t("media.name")}
            </th>
            <th className="px-4 py-2.5 font-medium" scope="col">
              {t("media.size")}
            </th>
            <th className="px-4 py-2.5 font-medium" scope="col">
              {t("media.modified")}
            </th>
            <th className="w-10 px-3 py-2.5 font-medium" scope="col" />
          </tr>
        </thead>
        <tbody>
          {visibleItems.map((item) => {
            if (item.kind === "folder") {
              return (
                <tr
                  key={item.path}
                  {...getDropProps(item.path)}
                  className={cn(
                    "border-border border-b last:border-b-0",
                    selected.includes(item.ref) && "bg-primary/5",
                    dropFolder === item.path && "bg-brand-primary/5"
                  )}
                >
                  <td className="px-3 py-2 align-middle">
                    <Checkbox
                      checked={selected.includes(item.ref)}
                      aria-label={t("media.selectFolder", { name: item.name })}
                      onCheckedChange={() => toggleRef(item.ref)}
                    />
                  </td>
                  <td className="px-2 py-2 align-middle">
                    <button
                      type="button"
                      onClick={(e) => onItemClick(e, item.ref, () => navigate(item.path))}
                      className="inline-flex max-w-full cursor-pointer items-center gap-2 rounded-md px-1 py-0.5 text-left"
                    >
                      <Folder className="text-brand-primary size-5 shrink-0" aria-hidden />
                      <MiddleTruncate text={item.name} className="min-w-0 flex-1 font-medium text-foreground" />
                    </button>
                  </td>
                  <td className="text-muted-foreground px-4 py-2 align-middle whitespace-nowrap">
                    <Badge variant="secondary" className="font-normal">
                      {t("media.folder")}
                    </Badge>
                  </td>
                  <td className="text-muted-foreground px-4 py-2 align-middle whitespace-nowrap">-</td>
                  <td className="px-3 py-2 align-middle">
                    <ItemMenu
                      item={{ kind: "folder", name: item.name, folderPath: item.path }}
                      onPreview={() => navigate(item.path)}
                      onRename={() => openRename({ kind: "folder", name: item.name, folderPath: item.path })}
                      onMove={() => openMove({ kind: "folder", name: item.name, folderPath: item.path })}
                      onCopy={() => openCopy({ kind: "folder", name: item.name, folderPath: item.path })}
                      onDelete={() => setDeleteTarget({ kind: "folder", name: item.name, folderPath: item.path })}
                    />
                  </td>
                </tr>
              );
            }
            const file = item.file;
            const FileIconComp = KIND_ICON[file.kind];
            return (
              <tr
                key={file.key}
                className={cn("border-border border-b last:border-b-0", selected.includes(item.ref) && "bg-primary/5")}
              >
                <td className="px-3 py-2 align-middle">
                  <Checkbox
                    checked={selected.includes(item.ref)}
                    aria-label={t("media.selectFile", { name: file.name })}
                    onCheckedChange={() => toggleRef(item.ref)}
                  />
                </td>
                <td className="px-2 py-2 align-middle">
                  <button
                    type="button"
                    onClick={(e) => onItemClick(e, item.ref, () => setViewerFile(file))}
                    className="inline-flex max-w-full cursor-pointer items-center gap-2 rounded-md px-1 py-0.5 text-left"
                  >
                    <FileIconComp className="text-brand-primary size-5 shrink-0" aria-hidden />
                    <MiddleTruncate text={file.name} className="min-w-0 flex-1 font-medium text-foreground" />
                  </button>
                </td>
                <td className="text-muted-foreground px-4 py-2 align-middle whitespace-nowrap">
                  {formatBytes(file.size, locale)}
                </td>
                <td className="text-muted-foreground px-4 py-2 align-middle whitespace-nowrap">
                  {new Date(file.lastModified).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" })}
                </td>
                <td className="px-3 py-2 align-middle">
                  <ItemMenu
                    item={{ kind: "file", name: file.name, key: file.key }}
                    onPreview={() => setViewerFile(file)}
                    onDownload={`${file.url}?download=1`}
                    onRename={() => openRename({ kind: "file", name: file.name, key: file.key })}
                    onMove={() => openMove({ kind: "file", name: file.name, key: file.key })}
                    onCopy={() => openCopy({ kind: "file", name: file.name, key: file.key })}
                    onReplace={() => {
                      setReplaceTarget({ kind: "file", name: file.name, key: file.key });
                      setReplaceFile(null);
                    }}
                    onDelete={() => setDeleteTarget({ kind: "file", name: file.name, key: file.key })}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
    </>
  );

  return (
    <div className="min-w-0 space-y-(--compact-gap)">
      {selected.length > 0 && selectionActions}

      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1 basis-full sm:basis-auto">{renderBreadcrumb}</div>
        {headerActions}
      </div>

      {renderUploadDropzone}

      <div className="flex flex-col gap-(--related-gap) lg:flex-row">
        <aside className="hidden w-48 shrink-0 self-start border-r border-border pr-3 lg:block">
          <p className="px-2 pb-1 text-body-sm font-semibold text-foreground">
            {t("media.folder")}
          </p>
          <p className="px-2 pb-2 text-body-xs text-muted-foreground">{t("media.dragToMove")}</p>
          <button
            type="button"
            onClick={() => navigate("")}
            {...getDropProps("")}
            className={cn(
              "flex w-full cursor-pointer items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-body-sm transition-colors",
              !folder ? "bg-brand-primary/10 font-medium text-brand-primary" : "text-foreground hover:bg-muted",
              dropFolder === "" && "border-brand-primary bg-brand-primary/10 ring-1 ring-brand-primary/40"
            )}
          >
            <FolderOpen className={cn("size-4 shrink-0", !folder ? "text-brand-primary" : "text-muted-foreground")} aria-hidden />
            <MiddleTruncate text={t("media.rootLabel")} className="min-w-0 flex-1" />
          </button>
          <div className="mt-1">
            {data?.tree.map((node) => (
              <FolderTreeItem
                key={node.path}
                node={node}
                depth={0}
                current={folder}
                expanded={expandedFolders}
                dropFolder={dropFolder}
                onToggle={toggleFolder}
                onNavigate={navigate}
                getDropProps={getDropProps}
              />
            ))}
          </div>
        </aside>

        <div className="min-w-0 flex-1">
          {loading ? (
            <MediaItemsSkeleton view={view} />
          ) : error ? (
            <AdminErrorState message={error} onRetry={refresh} />
          ) : visibleItems.length === 0 ? (
            <AdminEmptyState
              icon={Folder}
              title={query ? t("media.noResults") : t("media.emptyFolder")}
              description={query ? undefined : t("media.emptyHelp")}
            />
          ) : (
            <div
              ref={listRef}
              className={cn("relative", marquee && "select-none")}
              style={{ touchAction: "pan-y" }}
              onPointerDown={onListPointerDown}
              onPointerMove={onListPointerMove}
              onPointerUp={onListPointerUp}
              onPointerCancel={onListPointerUp}
            >
              {view === "grid" ? renderGrid : renderTable}
              {marquee && (
                <div
                  className="bg-brand-primary/10 pointer-events-none absolute z-20 rounded-md border border-brand-primary"
                  style={{ left: marquee.left, top: marquee.top, width: marquee.width, height: marquee.height }}
                  aria-hidden
                />
              )}
            </div>
          )}
        </div>
      </div>

      <Dialog open={mkdirOpen} onOpenChange={setMkdirOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="font-heading text-body-base font-bold text-foreground">{t("media.createFolderTitle")}</DialogTitle>
            <DialogDescription className="text-body-sm wrap-break-word">
              {t("media.createFolderHelp")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Label htmlFor="mkdir-name">{t("media.folderName")}</Label>
            <Input
              id="mkdir-name"
              value={mkdirName}
              onChange={(e) => setMkdirName(e.target.value)}
              placeholder={t("media.folderPlaceholder")}
              onKeyDown={(e) => {
                if (e.key === "Enter") void submitMkdir();
              }}
            />
            {folder && (
              <p className="text-body-xs text-muted-foreground">
                {t("media.pathLabel")}: media/{folder}/{mkdirName || "..."}
              </p>
            )}
          </div>
          <DialogFooter className="flex-row flex-wrap items-center justify-end">
            <Button variant="ghost" className="min-h-9" onClick={() => setMkdirOpen(false)}>
              {t("media.cancel")}
            </Button>
            <Button
              className="min-h-9"
              onClick={submitMkdir}
              disabled={!mkdirName.trim()}
              isLoading={busy === "mkdir"}
            >
              {t("media.create")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!renameTarget}
        onOpenChange={(open) => {
          if (!open) setRenameTarget(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="font-heading text-body-base font-bold text-foreground">{t("media.rename")}</DialogTitle>
            <DialogDescription className="text-body-sm wrap-break-word">
              {renameTarget?.kind === "folder" ? t("media.renameFolderHelp") : t("media.renameFileHelp")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Label htmlFor="rename-name">{t("media.newName")}</Label>
            <Input
              id="rename-name"
              value={renameName}
              onChange={(e) => setRenameName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") confirmRename();
              }}
            />
          </div>
          <DialogFooter className="flex-row flex-wrap items-center justify-end">
            <Button variant="ghost" className="min-h-9" onClick={() => setRenameTarget(null)}>
              {t("media.cancel")}
            </Button>
            <Button
              className="min-h-9"
              onClick={confirmRename}
              disabled={!renameName.trim()}
              isLoading={busy === "rename"}
            >
              {t("media.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!moveTarget}
        onOpenChange={(open) => {
          if (!open) setMoveTarget(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="font-heading text-body-base font-bold text-foreground">{t("media.moveTitle")}</DialogTitle>
            <DialogDescription className="text-body-sm wrap-break-word">
              {t("media.moveHelp", { name: moveTarget?.name ?? "" })}
            </DialogDescription>
          </DialogHeader>
          <FolderPicker folders={allFolders} value={moveFolder} onSelect={setMoveFolder} disabled={forbiddenPaths} rootLabel={t("media.rootLabel")} />
          <DialogFooter className="flex-row flex-wrap items-center justify-end">
            <Button variant="ghost" className="min-h-9" onClick={() => setMoveTarget(null)}>
              {t("media.cancel")}
            </Button>
            <Button
              className="min-h-9"
              onClick={confirmMove}
              isLoading={busy === "move"}
            >
              {t("media.move")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!copyTarget}
        onOpenChange={(open) => {
          if (!open) setCopyTarget(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="font-heading text-body-base font-bold text-foreground">{t("media.copyTitle")}</DialogTitle>
            <DialogDescription className="text-body-sm wrap-break-word">
              {t("media.copyHelp", { name: copyTarget?.name ?? "" })}
            </DialogDescription>
          </DialogHeader>
          <FolderPicker folders={allFolders} value={copyFolder} onSelect={setCopyFolder} disabled={forbiddenPaths} rootLabel={t("media.rootLabel")} />
          <DialogFooter className="flex-row flex-wrap items-center justify-end">
            <Button variant="ghost" className="min-h-9" onClick={() => setCopyTarget(null)}>
              {t("media.cancel")}
            </Button>
            <Button
              className="min-h-9"
              onClick={confirmCopy}
              isLoading={busy === "copy"}
            >
              {t("media.copy")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!replaceTarget}
        onOpenChange={(open) => {
          if (!open) {
            setReplaceTarget(null);
            setReplaceFile(null);
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="font-heading text-body-base font-bold text-foreground">{t("media.replaceTitle")}</DialogTitle>
            <DialogDescription className="text-body-sm wrap-break-word">
              {t("media.replaceHelp", { name: replaceTarget?.name ?? "" })}
            </DialogDescription>
          </DialogHeader>
          <label className="border-border bg-muted/40 text-muted-foreground hover:border-primary hover:text-foreground flex h-24 w-full cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed transition-colors">
            <UploadCloud className="size-5" aria-hidden />
            <MiddleTruncate
              text={replaceFile ? replaceFile.name : t("media.chooseReplacement")}
              className="max-w-full text-body-sm"
            />
            <input
              type="file"
              accept={MEDIA_ACCEPT_ATTR}
              className="sr-only"
              onChange={(e) => {
                setReplaceFile(e.target.files?.[0] || null);
              }}
            />
          </label>
          <DialogFooter className="flex-row flex-wrap items-center justify-end">
            <Button
              variant="outline"
              className="rounded-lg cursor-pointer font-bold"
              onClick={() => {
                setReplaceTarget(null);
                setReplaceFile(null);
              }}
            >
              {t("media.cancel")}
            </Button>
            <Button
              className="min-h-9"
              onClick={confirmReplace}
              disabled={!replaceFile}
              isLoading={busy === "replace"}
            >
              {t("media.replace")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={bulkMoveOpen} onOpenChange={setBulkMoveOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="font-heading text-body-base font-bold text-foreground">{t("media.moveItemsTitle")}</DialogTitle>
            <DialogDescription className="text-body-sm wrap-break-word">
              {t("media.moveItemsHelp", { count: selected.length })}
            </DialogDescription>
          </DialogHeader>
          <FolderPicker folders={allFolders} value={bulkMoveFolder} onSelect={setBulkMoveFolder} disabled={selectionForbidden} rootLabel={t("media.rootLabel")} />
          <DialogFooter className="flex-row flex-wrap items-center justify-end">
            <Button variant="ghost" className="min-h-9" onClick={() => setBulkMoveOpen(false)}>
              {t("media.cancel")}
            </Button>
            <Button
              className="min-h-9"
              onClick={bulkMove}
              disabled={!selected.length}
              isLoading={busy === "bulk-move"}
            >
              {t("media.move")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AdminConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title={deleteTarget?.kind === "folder" ? t("media.deleteFolderTitle") : t("media.deleteFileTitle")}
        description={
          deleteTarget?.kind === "folder"
            ? t("media.deleteFolderDescription", { name: deleteTarget?.name ?? "" })
            : t("media.deleteFileDescription", { name: deleteTarget?.name ?? "" })
        }
        confirmLabel={t("media.confirmDelete")}
        loading={busy === "delete"}
        onConfirm={confirmDelete}
      />

      <AdminConfirmDialog
        open={bulkDeleteOpen}
        onOpenChange={setBulkDeleteOpen}
        title={t("media.deleteSelectedTitle")}
        description={t("media.deleteSelectedDescription", { count: selected.length })}
        confirmLabel={t("media.confirmDelete")}
        loading={busy === "bulk-delete"}
        onConfirm={bulkDelete}
      />

      <DocumentViewer file={viewerFile} onClose={() => setViewerFile(null)} />
    </div>
  );
}

function ItemMenu({
  item,
  onPreview,
  onDownload,
  onRename,
  onMove,
  onCopy,
  onReplace,
  onDelete,
}: {
  item: TargetItem;
  onPreview?: () => void;
  onDownload?: string;
  onRename?: () => void;
  onMove?: () => void;
  onCopy?: () => void;
  onReplace?: () => void;
  onDelete?: () => void;
}) {
  const t = useTranslations("adminMedia");
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className="bg-background/80 text-muted-foreground hover:text-foreground rounded-md"
          aria-label={t("media.selectItemActions", { name: item.name })}
        >
          <MoreVertical className="size-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-48 p-1.5">
        <div className="space-y-0.5">
          {onPreview && <MenuButton icon={item.kind === "folder" ? Folder : FileIcon} label={t("media.open")} onClick={onPreview} />}
          {onDownload && (
            <a href={onDownload} className="block">
              <MenuButton icon={Download} label={t("media.download")} onClick={() => undefined} />
            </a>
          )}
          {onRename && <MenuButton icon={Pencil} label={t("media.renameAction")} onClick={onRename} />}
          {onMove && <MenuButton icon={Folder} label={t("media.move")} onClick={onMove} />}
          {onCopy && <MenuButton icon={Copy} label={t("media.copy")} onClick={onCopy} />}
          {onReplace && <MenuButton icon={UploadCloud} label={t("media.replaceAction")} onClick={onReplace} />}
          {onDelete && (
            <>
              <div className="border-border my-1 border-t" />
              <MenuButton icon={Trash2} label={t("media.delete")} danger onClick={onDelete} />
            </>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
