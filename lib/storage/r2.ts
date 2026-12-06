import { 
  S3Client, 
  PutObjectCommand, 
  DeleteObjectCommand, 
  HeadObjectCommand, 
  CopyObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  type _Object
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { StorageProvider } from "./index";
import { assertSafeKey, extractStorageKey, INVALID_OBJECT_KEY } from "./keys";

export function getS3StorageConfig(_mode: "neon" = "neon") {
  const { NEON_STORAGE_BUCKET, AWS_ENDPOINT_URL_S3, AWS_REGION, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY } = process.env;
  if (!NEON_STORAGE_BUCKET || !AWS_ENDPOINT_URL_S3 || !AWS_REGION || !AWS_ACCESS_KEY_ID || !AWS_SECRET_ACCESS_KEY) {
    throw new Error("NEON_STORAGE_CONFIG_REQUIRED");
  }
  return {
    bucket: NEON_STORAGE_BUCKET,
    publicUrl: "",
    client: {
      region: AWS_REGION,
      endpoint: AWS_ENDPOINT_URL_S3,
      forcePathStyle: true,
      credentials: { accessKeyId: AWS_ACCESS_KEY_ID, secretAccessKey: AWS_SECRET_ACCESS_KEY },
    },
  };
}

export class R2Provider implements StorageProvider {
  private _s3: S3Client | null = null;
  private _bucket: string | null = null;

  constructor(_mode: "neon" = "neon") {}

  private ensureClient(): { s3: S3Client; bucket: string } {
    if (!this._s3 || !this._bucket) {
      const config = getS3StorageConfig("neon");
      this._bucket = config.bucket;
      this._s3 = new S3Client(config.client);
    }
    return { s3: this._s3, bucket: this._bucket };
  }

  private get s3(): S3Client {
    return this.ensureClient().s3;
  }

  private get bucket(): string {
    return this.ensureClient().bucket;
  }

  async upload(
    file: File | Buffer | Uint8Array,
    filename: string,
    mimeType: string,
    options?: any
  ): Promise<{ url: string; key: string; size: number }> {
    // Keys are structured (`{domain}/{entity-slug}/{subfolder...}/{leaf}`); the
    // caller must always pass an explicit safe key.
    const key = options?.key;
    if (!key) throw new Error(INVALID_OBJECT_KEY);
    assertSafeKey(key);
    
    let body: Uint8Array;
    let size: number;
    
    if (file instanceof Uint8Array) {
      body = file;
      size = file.byteLength;
    } else if (typeof Buffer !== "undefined" && Buffer.isBuffer(file)) {
      body = new Uint8Array(file);
      size = file.byteLength;
    } else {
      const f = file as File;
      const arrayBuffer = await f.arrayBuffer();
      body = new Uint8Array(arrayBuffer);
      size = f.size;
    }

    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: key,
      Body: body,
      ContentType: mimeType,
      Metadata: options?.metadata || {},
    });

    await this.s3.send(command);

    // Condition: only return/store the key in the database!
    // Storing key as the url so ufsUrl / fileUrl holds only the key.
    return {
      url: key,
      key,
      size,
    };
  }

  async delete(key: string): Promise<void> {
    assertSafeKey(key);
    const command = new DeleteObjectCommand({
      Bucket: this.bucket,
      Key: key,
    });
    await this.s3.send(command);
  }

  getUrl(key: string): string {
    if (!key) return "";
    if (key.startsWith("http://") || key.startsWith("https://")) {
      const legacyBase = process.env.R2_PUBLIC_URL?.trim().replace(/\/+$/, "");
      if (legacyBase && key.startsWith(`${legacyBase}/`)) {
        const objectKey = extractStorageKey(key);
        if (objectKey) {
          assertSafeKey(objectKey);
          const url = new URL(key);
          return `/api/storage/file/${objectKey.split("/").map(encodeURIComponent).join("/")}${url.search}${url.hash}`;
        }
      }
      return key;
    }
    // Use relative path for Next.js to dynamically resolve to the active origin
    return `/api/storage/file/${key}`;
  }

  async exists(key: string): Promise<boolean> {
    assertSafeKey(key);
    try {
      const command = new HeadObjectCommand({
        Bucket: this.bucket,
        Key: key,
      });
      await this.s3.send(command);
      return true;
    } catch (err: any) {
      // Check if it's a 404/Not Found
      if (err.name === "NotFound" || err.$metadata?.httpStatusCode === 404) {
        return false;
      }
      throw err;
    }
  }

  async inspectUploadedObject(key: string): Promise<{ size: number; metadata: Record<string, string> } | null> {
    assertSafeKey(key);
    try {
      const head = await this.s3.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      if (!Number.isSafeInteger(head.ContentLength) || (head.ContentLength ?? 0) < 1) return null;
      return { size: head.ContentLength!, metadata: Object.fromEntries(Object.entries(head.Metadata ?? {}).map(([name, value]) => [name.toLowerCase(), value])) };
    } catch (err) {
      const error = err as { name?: string; $metadata?: { httpStatusCode?: number } };
      if (error.name === "NotFound" || error.$metadata?.httpStatusCode === 404) return null;
      throw err;
    }
  }

  async download(key: string): Promise<Uint8Array> {
    assertSafeKey(key);

    try {
      const command = new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
      });
      const response = await this.s3.send(command);
      if (!response.Body) throw new Error(`R2_DOWNLOAD_FAILED:${key}`);
      return response.Body.transformToByteArray();
    } catch (s3Error: any) {
      console.error("[StorageProvider.download] S3 GetObject failed:", {
        key,
        bucket: this.bucket,
        code: s3Error?.name ?? s3Error?.Code,
        status: s3Error?.$metadata?.httpStatusCode,
        message: s3Error?.message,
      });
      throw new Error(`STORAGE_DOWNLOAD_FAILED:${key}`, { cause: s3Error });
    }
  }

  async copy(sourceKey: string, destKey: string): Promise<{ url: string; key: string }> {
    assertSafeKey(sourceKey);
    assertSafeKey(destKey);
    const command = new CopyObjectCommand({
      Bucket: this.bucket,
      Key: destKey,
      CopySource: `${this.bucket}/${sourceKey}`,
    });
    
    await this.s3.send(command);
    
    return {
      url: destKey,
      key: destKey,
    };
  }

  // Helper method for generating presigned URLs (Signed URL requirement)
  async getSignedUrl(
    key: string,
    operation: "get" | "put",
    mimeType?: string,
    expiresIn = 3600,
    options?: { contentLength?: number }
  ): Promise<string> {
    assertSafeKey(key);
    if (operation === "get") {
      const command = new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
      });
      return getSignedUrl(this.s3, command, { expiresIn });
    } else {
      const command = new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ContentType: mimeType,
        ...(options?.contentLength != null ? { ContentLength: options.contentLength } : {}),
      });
      return getSignedUrl(this.s3, command, { expiresIn });
    }
  }

  async listPage(prefix: string, limit: number, cursor?: string): Promise<{ objects: { key: string; size: number; lastModified: Date }[]; cursor: string | null }> {
    assertSafeKey(prefix.endsWith("/") ? prefix.slice(0, -1) : prefix);
    if (!Number.isInteger(limit) || limit < 1 || limit > 1000) throw new Error("INVALID_LIST_LIMIT");
    const response = await this.s3.send(new ListObjectsV2Command({ Bucket: this.bucket, Prefix: prefix, MaxKeys: Math.min(1000, Math.max(1, limit)), ContinuationToken: cursor }));
    return { objects: (response.Contents || []).filter(obj => obj.Key).map(obj => ({ key: obj.Key!, size: obj.Size || 0, lastModified: obj.LastModified || new Date(0) })), cursor: response.IsTruncated ? response.NextContinuationToken ?? null : null };
  }

  async list(prefix: string): Promise<{ key: string; size: number; lastModified: Date }[]> {
    // An empty prefix lists every object (admin storage browser); it is not a
    // key and cannot traverse. Every non-empty prefix is asserted like listPage.
    if (prefix !== "") assertSafeKey(prefix.endsWith("/") ? prefix.slice(0, -1) : prefix);
    const objects: _Object[] = [];
    let continuationToken: string | undefined;

    do {
      const command = new ListObjectsV2Command({
        Bucket: this.bucket,
        Prefix: prefix,
        ContinuationToken: continuationToken,
      });
      const response = await this.s3.send(command);
      objects.push(...(response.Contents || []));
      continuationToken = response.IsTruncated ? response.NextContinuationToken : undefined;
    } while (continuationToken);

    return objects
      .filter((obj) => obj.Key && !obj.Key.endsWith("/"))
      .map((obj) => ({
        key: obj.Key as string,
        size: obj.Size || 0,
        lastModified: obj.LastModified || new Date(0),
      }));
  }
}
