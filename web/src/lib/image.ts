/** 브라우저 이미지 처리: 전송 전 압축(WebP), 정사각 크롭, AI 수정용 PNG 변환 */

export interface PreparedImage {
  blob: Blob;
  w: number;
  h: number;
}

async function loadBitmap(src: Blob): Promise<ImageBitmap> {
  return await createImageBitmap(src, { imageOrientation: 'from-image' });
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('이미지 변환 실패'))), type, quality),
  );
}

/**
 * 채팅 전송용 압축. original=true면 원본 그대로(크기만 측정).
 * 기본: 긴 변 2048px, WebP 0.86 — 화질 대비 용량이 작아 묶어보내기가 빠르다.
 */
export async function prepareChatImage(file: Blob, original = false, maxEdge = 2048): Promise<PreparedImage> {
  const bmp = await loadBitmap(file);
  const { width, height } = bmp;
  if (original || (file.type === 'image/gif')) {
    bmp.close();
    return { blob: file, w: width, h: height };
  }
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  const w = Math.round(width * scale);
  const h = Math.round(height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const blob = await canvasToBlob(canvas, 'image/webp', 0.86);
  // 압축 결과가 더 크면 원본 사용
  return blob.size < file.size ? { blob, w, h } : { blob: file, w: width, h: height };
}

/** 프로필 사진: 중앙 정사각 크롭 512px */
export async function squareCrop(file: Blob, size = 512): Promise<Blob> {
  const bmp = await loadBitmap(file);
  const s = Math.min(bmp.width, bmp.height);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  canvas
    .getContext('2d')!
    .drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, size, size);
  bmp.close();
  return canvasToBlob(canvas, 'image/webp', 0.9);
}

/** AI 수정 원본: PNG, 긴 변 최대 2048px, 16의 배수로 맞춤(마스크와 동일 크기 보장) */
export async function prepareAiSource(file: Blob, maxEdge = 2048): Promise<PreparedImage & { canvas: HTMLCanvasElement }> {
  const bmp = await loadBitmap(file);
  const scale = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height));
  const w = Math.max(16, Math.floor((bmp.width * scale) / 16) * 16);
  const h = Math.max(16, Math.floor((bmp.height * scale) / 16) * 16);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const blob = await canvasToBlob(canvas, 'image/png');
  return { blob, w, h, canvas };
}

export async function blobFromUrl(url: string): Promise<Blob> {
  const res = await fetch(url);
  if (!res.ok) throw new Error('이미지를 불러오지 못했습니다');
  return await res.blob();
}

export function exportCanvasPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return canvasToBlob(canvas, 'image/png');
}

export function aspectOf(w: number, h: number): 'square' | 'landscape' | 'portrait' {
  const r = w / h;
  if (r > 1.2) return 'landscape';
  if (r < 0.83) return 'portrait';
  return 'square';
}
