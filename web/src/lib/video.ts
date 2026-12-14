/** 브라우저 동영상 처리: 전송 전 크기·길이 측정과 미리보기(포스터) 이미지 추출 */

export interface PreparedVideo {
  blob: Blob;
  /** 원본 해상도(측정 실패 시 0) */
  w: number;
  h: number;
  /** 초 단위 길이(측정 실패 시 0) */
  duration: number;
  /** 첫 장면 미리보기 이미지. 브라우저가 이 코덱을 못 읽으면 null(재생은 받는 쪽 브라우저가 판단) */
  poster: Blob | null;
}

/** 채팅 동영상 한 개의 최대 용량(MB). storage.rules 와 같게 유지 */
export const MAX_VIDEO_MB = 100;

const POSTER_EDGE = 720;

function once(el: HTMLVideoElement, event: string, ms: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => done(new Error(`${event} 시간 초과`)), ms);
    const onOk = () => done();
    const onErr = () => done(new Error('동영상을 읽지 못했어요'));
    function done(err?: Error) {
      clearTimeout(timer);
      el.removeEventListener(event, onOk);
      el.removeEventListener('error', onErr);
      if (err) reject(err);
      else resolve();
    }
    el.addEventListener(event, onOk);
    el.addEventListener('error', onErr);
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), type, quality));
}

/** 동영상을 바꾸지 않고 그대로 보냅니다. 크기·길이를 재고, 가능하면 첫 장면을 포스터로 뽑습니다. */
export async function prepareChatVideo(file: Blob): Promise<PreparedVideo> {
  const url = URL.createObjectURL(file);
  const el = document.createElement('video');
  el.muted = true;
  el.playsInline = true;
  el.preload = 'metadata';
  el.src = url;
  let w = 0;
  let h = 0;
  let duration = 0;
  let poster: Blob | null = null;
  try {
    await once(el, 'loadedmetadata', 10_000);
    w = el.videoWidth;
    h = el.videoHeight;
    duration = Number.isFinite(el.duration) ? el.duration : 0;
    if (w && h) {
      el.currentTime = Math.min(0.1, duration / 2 || 0);
      await once(el, 'seeked', 10_000);
      const scale = Math.min(1, POSTER_EDGE / Math.max(w, h));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
      canvas.getContext('2d')!.drawImage(el, 0, 0, canvas.width, canvas.height);
      poster = await canvasToBlob(canvas, 'image/webp', 0.8);
      if (poster && !poster.type.startsWith('image/')) poster = null;
    }
  } catch {
    // 코덱을 못 읽는 브라우저(예: 일부 HEVC .mov): 포스터 없이 보냄
  } finally {
    el.removeAttribute('src');
    el.load();
    URL.revokeObjectURL(url);
  }
  return { blob: file, w, h, duration, poster };
}
