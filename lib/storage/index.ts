export interface StorageProvider {
  upload(
    file: File | Buffer | Uint8Array,
    filename: string,
    mimeType: string,
    options?: any
  ): Promise<{ url: string; key: string; size: number }>;
  
  delete(key: string): Promise<void>;
  
  getUrl(key: string): string;
  
  exists(key: string): Promise<boolean>;

  /** Server-only ownership metadata for authorized legacy uploads. */
  inspectUploadedObject?(key: string): Promise<{ size: number; metadata: Record<string, string> } | null>;

  download?(key: string): Promise<Uint8Array>;
  
  copy(sourceKey: string, destKey: string): Promise<{ url: string; key: string }>;

  getSignedUrl?(
    key: string,
    operation: "get" | "put",
    mimeType?: string,
    expiresIn?: number,
    options?: { contentLength?: number }
  ): Promise<string>;

  rename?(key: string, newName: string): Promise<void>;

  /**
   * Lists objects under a key prefix (used by the Media Library browser).
   * Folders are derived from key segments; only leaf objects are returned.
   */
  listPage?(prefix: string, limit: number, cursor?: string): Promise<{ objects: { key: string; size: number; lastModified: Date }[]; cursor: string | null }>;

  list?(prefix: string): Promise<{ key: string; size: number; lastModified: Date }[]>;
}

import { R2Provider } from "./r2";

export const storage: StorageProvider = new R2Provider();
export const STORAGE_PROVIDER_MODE = "neon" as const;
