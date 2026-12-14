import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { api, type AiAspect, type AiImageStage, type AiStyle, type Room } from '../lib/api';
import { useUi } from './ui';

/**
 * AI 이미지 작업 — 화면(모달·채팅방)과 상관없이 앱 전체에서 1개씩 뒤에서 진행.
 * 완성되면 서버가 바로 채팅방에 보낸다(post: true). 서버도 사용자당 1개만 허용(aiUsage/lock_{uid}).
 */
export const AI_BUSY_MESSAGE = '아직 만들고 있는 이미지가 있어요. 끝나면 다시 시도해 주세요.';

export interface AiJobInput {
  mode: 'generate' | 'edit';
  prompt: string;
  style: AiStyle;
  aspect: AiAspect;
  enhance: boolean;
  /** 수정 원본: 채팅 속 사진(Storage 경로) 또는 기기에서 고른 파일 */
  source?: { path?: string; blob?: Blob };
  mask?: Blob | null;
}

export interface AiJob {
  roomId: string;
  roomTitle: string;
  mode: 'generate' | 'edit';
  prompt: string;
  stage: AiImageStage | 'uploading';
  attempt: number;
  startedAt: number;
}

interface AiJobsState {
  job: AiJob | null;
  /** 시작했으면 true. 이미 작업 중이면 안내 문구를 띄우고 false */
  start(room: Room, roomTitle: string, input: AiJobInput): boolean;
  /** 작업 중이면 안내 문구를 띄우고 true */
  guardBusy(): boolean;
}

const Ctx = createContext<AiJobsState | null>(null);

export const AI_STAGE_LABEL: Record<AiJob['stage'], string> = {
  uploading: '원본 올리는 중',
  planning: '프롬프트 설계',
  generating: '그리는 중',
  reviewing: '품질 검수',
  refining: '보완해서 다시 그리는 중',
  saving: '보내는 중',
};

function errorText(e: unknown): string {
  const code = (e as { code?: string })?.code ?? '';
  const msg = (e as { message?: string })?.message ?? '';
  if (code.endsWith('failed-precondition') && !msg) return '서버에 OpenAI API 키가 설정되지 않았어요.';
  if (code.endsWith('already-exists')) return AI_BUSY_MESSAGE;
  if (code.endsWith('resource-exhausted')) return msg || '오늘 사용할 수 있는 AI 이미지 횟수를 모두 썼어요.';
  return msg ? `AI 이미지를 만들지 못했어요: ${msg}` : '이미지를 만들지 못했어요. 잠시 후 다시 시도해 주세요.';
}

export function AiJobsProvider({ children }: { children: ReactNode }) {
  const { toast } = useUi();
  const [job, setJob] = useState<AiJob | null>(null);
  const running = useRef(false);

  const guardBusy = useCallback(() => {
    if (!running.current) return false;
    toast(AI_BUSY_MESSAGE);
    return true;
  }, [toast]);

  const start = useCallback(
    (room: Room, roomTitle: string, input: AiJobInput) => {
      if (guardBusy()) return false;
      running.current = true;
      const base: AiJob = {
        roomId: room.id,
        roomTitle,
        mode: input.mode,
        prompt: input.prompt,
        stage: input.mode === 'edit' && (input.source?.blob || input.mask) ? 'uploading' : 'planning',
        attempt: 1,
        startedAt: Date.now(),
      };
      setJob(base);
      void (async () => {
        try {
          let sourcePath: string | undefined;
          let maskPath: string | undefined;
          if (input.mode === 'edit') {
            sourcePath = input.source?.path ?? (input.source?.blob ? await api.uploadAiSource(input.source.blob, 'source') : undefined);
            if (!sourcePath) throw new Error('원본 이미지를 올리지 못했어요.');
            if (input.mask) maskPath = await api.uploadAiSource(input.mask, 'mask');
          }
          await api.generateAiImage(
            { roomId: room.id, mode: input.mode, prompt: input.prompt, style: input.style, aspect: input.aspect, sourcePath, maskPath, enhance: input.enhance, post: true },
            (stage, attempt) => setJob((j) => (j ? { ...j, stage, attempt } : j)),
          );
          toast(`AI 이미지를 ‘${roomTitle}’에 보냈어요`);
        } catch (e) {
          toast(errorText(e));
        } finally {
          running.current = false;
          setJob(null);
        }
      })();
      return true;
    },
    [guardBusy, toast],
  );

  return <Ctx.Provider value={{ job, start, guardBusy }}>{children}</Ctx.Provider>;
}

export function useAiJobs(): AiJobsState {
  const v = useContext(Ctx);
  if (!v) throw new Error('AiJobsProvider missing');
  return v;
}
