/** Cloud Storage 헬퍼 — AI 결과 저장 / 원본·마스크 읽기 */
import { randomUUID } from 'node:crypto';
import { getStorage } from 'firebase-admin/storage';

const MAX_SOURCE_BYTES = 50 * 1024 * 1024;

/**
 * 웹 앱과 같은 버킷을 씁니다. STORAGE_BUCKET(functions/.env)이 있으면 그 이름을,
 * 없으면 배포 시점의 기본 버킷을 씁니다. 버킷을 함수 배포 뒤에 만들면 기본값이 비어 있을 수 있어 이름을 고정합니다.
 */
function appBucket() {
  const name = process.env.STORAGE_BUCKET?.trim();
  return name ? getStorage().bucket(name) : getStorage().bucket();
}

export class StoragePathError extends Error {}

/** 허용 경로: users/{uid}/ai-src/* 또는 rooms/{roomId}/** */
export function assertReadablePath(path: string, ctx: { uid: string; roomId: string }): void {
  if (typeof path !== 'string' || path.length === 0 || path.length > 512) throw new StoragePathError('잘못된 파일 경로입니다.');
  if (path.includes('..') || path.startsWith('/') || path.includes('\\') || path.includes('//')) {
    throw new StoragePathError('잘못된 파일 경로입니다.');
  }
  const allowed = path.startsWith(`users/${ctx.uid}/ai-src/`) || path.startsWith(`rooms/${ctx.roomId}/`);
  if (!allowed) throw new StoragePathError('이 파일에 접근할 수 없습니다.');
}

export async function readImage(path: string, ctx: { uid: string; roomId: string }): Promise<Buffer> {
  assertReadablePath(path, ctx);
  const file = appBucket().file(path);
  const [meta] = await file.getMetadata();
  const size = Number(meta.size ?? 0);
  if (size > MAX_SOURCE_BYTES) throw new StoragePathError('원본 이미지가 너무 큽니다(최대 50MB).');
  const [buf] = await file.download();
  return buf;
}

export function downloadUrl(bucket: string, path: string, token: string): string {
  const encoded = encodeURIComponent(path);
  const emulator = process.env.FIREBASE_STORAGE_EMULATOR_HOST;
  const origin = emulator ? `http://${emulator.replace(/^https?:\/\//, '')}` : 'https://firebasestorage.googleapis.com';
  return `${origin}/v0/b/${bucket}/o/${encoded}?alt=media&token=${token}`;
}

export async function saveAiImage(roomId: string, image: Buffer, meta: Record<string, string>): Promise<{ path: string; url: string }> {
  const bucket = appBucket();
  const id = randomUUID();
  const token = randomUUID();
  const path = `rooms/${roomId}/ai/${id}.png`;
  await bucket.file(path).save(image, {
    resumable: false,
    contentType: 'image/png',
    metadata: {
      cacheControl: 'public,max-age=31536000',
      metadata: { firebaseStorageDownloadTokens: token, ...meta },
    },
  });
  return { path, url: downloadUrl(bucket.name, path, token) };
}
