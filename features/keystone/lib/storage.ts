import { mkdirSync } from "node:fs";
import path from "node:path";
import type { StorageConfig } from "@keystone-6/core/types";
import { s3ForcePathStyle } from "./s3-storage";

/**
 * Client profile photos. An S3-compatible bucket when one is configured; otherwise the server's
 * own disk, so uploads work with no settings at all.
 *
 * On disk the files live in UPLOAD_DIR (default `.runtime/uploads` under the app), never in
 * `public/` and never in the build output, and are served by /api/uploads after a session check.
 * Point UPLOAD_DIR at a folder that outlives a redeploy (a mounted volume).
 */
export const LOCAL_UPLOAD_ROOT = path.resolve(process.env.UPLOAD_DIR || path.join(process.cwd(), ".runtime", "uploads"));
export const IMAGE_FOLDER = "images";

export function s3Configured(env: NodeJS.ProcessEnv = process.env) {
  return Boolean(env.S3_BUCKET_NAME && env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY);
}

export function storageConfig(): Record<string, StorageConfig> {
  if (s3Configured()) {
    const endpoint = process.env.S3_ENDPOINT || undefined;
    return {
      my_images: {
        kind: "s3", type: "image", bucketName: process.env.S3_BUCKET_NAME!, region: process.env.S3_REGION || "auto",
        accessKeyId: process.env.S3_ACCESS_KEY_ID, secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
        ...(endpoint ? { endpoint, forcePathStyle: s3ForcePathStyle(endpoint) } : {}), signed: { expiry: 5000 },
      } as StorageConfig,
    };
  }
  const storagePath = path.join(LOCAL_UPLOAD_ROOT, IMAGE_FOLDER);
  // Keystone writes into this folder but never creates it; without it every upload fails with ENOENT.
  mkdirSync(storagePath, { recursive: true });
  return { my_images: { kind: "local", type: "image", storagePath, serverRoute: null, generateUrl: (file: string) => `/api/uploads/${IMAGE_FOLDER}${file}` } as StorageConfig };
}
