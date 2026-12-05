import "server-only";
import { detectFormFileMime } from "@/lib/forms/file-types";
import { storage } from "@/lib/storage";
import { assertSafeKey, buildMediaKey, existingMediaFolderPath, leafFilename, isMediaKey, INVALID_OBJECT_KEY } from "@/lib/storage/keys";
import { matchesCourseVideoUploadHeader } from "@/lib/video/upload-policy";

const sniffCandidates = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "video/x-matroska",
  "video/x-m4v",
] as const;

async function sniffedMediaMime(file: File): Promise<string> {
  try {
    const declared = (file.type || "").trim().toLowerCase();
    const headerBytes = new Uint8Array(await file.slice(0, 32).arrayBuffer());
    if (declared && matchesCourseVideoUploadHeader(headerBytes, declared)) return declared;
    const detected = await detectFormFileMime(file);
    if (detected) return detected;
    for (const candidate of sniffCandidates) {
      if (matchesCourseVideoUploadHeader(headerBytes, candidate)) return candidate;
    }
  } catch {
    // Files without readable bytes keep their declared type, as before.
  }
  return file.type;
}

export async function uploadMediaLibraryFile(file: File, folderPath: string | null) {
  const folder = existingMediaFolderPath(folderPath);
  const key = buildMediaKey({ folderPath: folder, filename: file.name, preserveFolderPath: true });
  const mimeType = await sniffedMediaMime(file);
  const uploaded = await storage.upload(file, file.name, mimeType, { key });
  return { key: uploaded.key, url: storage.getUrl(uploaded.key), size: uploaded.size, folderPath: folder };
}

export async function replaceMediaLibraryFile(file: File, key: string) {
  assertSafeKey(key);
  if (!isMediaKey(key)) throw new Error(INVALID_OBJECT_KEY);
  const mimeType = await sniffedMediaMime(file);
  await storage.upload(file, leafFilename(key), mimeType, { key });
  return { key };
}
