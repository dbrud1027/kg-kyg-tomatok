/**
 * 음성 입력(받아쓰기) — 브라우저 내장 Web Speech API(SpeechRecognition).
 * Chrome·Edge·Safari(iOS 14.5+)에서 동작. Chrome은 음성을 Google 음성 인식 서버로 보내 글자로 바꾼다.
 * 지원하지 않는 브라우저(예: Firefox)에서는 speechSupported() 가 false.
 */
interface RecognitionResultLike {
  isFinal: boolean;
  0: { transcript: string };
}
interface RecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<RecognitionResultLike>;
}
interface RecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: RecognitionEventLike) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionCtor = new () => RecognitionLike;

function ctor(): RecognitionCtor | null {
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function speechSupported(): boolean {
  // 데스크톱 앱(Electron)에는 Google 음성 인식 서버 연결이 없어 항상 실패 → 지원 안 함으로 처리
  if (typeof window === 'undefined' || 'tomatokDesktop' in window) return false;
  return ctor() !== null;
}

export function speechErrorText(code: string): string {
  if (code === 'not-allowed' || code === 'service-not-allowed') return '마이크 사용을 허용해 주세요. 주소창 왼쪽 자물쇠에서 바꿀 수 있어요.';
  if (code === 'no-speech') return '말소리가 들리지 않았어요. 다시 눌러 말해 주세요.';
  if (code === 'audio-capture') return '마이크를 찾지 못했어요.';
  if (code === 'network') return '음성 인식 서버에 연결하지 못했어요.';
  return '음성 입력을 하지 못했어요.';
}

export interface Dictation {
  stop(): void;
}

/** 받아쓰기 시작. onText(확정된 글, 아직 듣는 중인 글) 를 계속 부른다 */
export function startDictation(opts: {
  lang?: string;
  onText: (finalText: string, interim: string) => void;
  onError: (code: string) => void;
  onEnd: () => void;
}): Dictation | null {
  const C = ctor();
  if (!C) return null;
  const rec = new C();
  rec.lang = opts.lang ?? 'ko-KR';
  rec.continuous = true;
  rec.interimResults = true;
  let finalText = '';
  rec.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) finalText += r[0].transcript;
      else interim += r[0].transcript;
    }
    opts.onText(finalText, interim);
  };
  rec.onerror = (e) => {
    if (e.error !== 'aborted') opts.onError(e.error);
  };
  rec.onend = () => opts.onEnd();
  try {
    rec.start();
  } catch {
    return null;
  }
  return { stop: () => rec.stop() };
}

/** 입력창의 기존 글 뒤에 받아쓴 글을 붙임 */
export function joinDictation(base: string, spoken: string): string {
  const s = spoken.trim();
  if (!s) return base;
  if (!base) return s;
  return /\s$/.test(base) ? base + s : `${base} ${s}`;
}
