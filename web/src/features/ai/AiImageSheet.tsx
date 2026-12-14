import { useEffect, useRef, useState } from 'react';
import { type AiAspect, type AiStyle, type Room } from '../../lib/api';
import { Modal } from '../../components/Modal';
import { Icon } from '../../components/Icon';
import { useUi } from '../../state/ui';
import { useAiJobs } from '../../state/aiJobs';
import { prepareAiSource } from '../../lib/image';
import { MaskCanvas, type MaskCanvasHandle } from './MaskCanvas';

export type AiMode = 'generate' | 'edit';

/** 수정 원본: 채팅 속 사진(Storage 경로 보유) 또는 기기에서 고른 파일 */
export interface AiSource {
  url: string;
  w: number;
  h: number;
  path?: string;
  blob?: Blob;
}

export interface AiSheetInit {
  mode: AiMode;
  source?: AiSource;
  prompt?: string;
  style?: AiStyle;
}

const STYLES: { id: AiStyle; label: string }[] = [
  { id: 'auto', label: '자동' },
  { id: 'photo', label: '사진' },
  { id: 'illustration', label: '일러스트' },
  { id: '3d', label: '3D' },
  { id: 'anime', label: '애니메' },
  { id: 'watercolor', label: '수채화' },
  { id: 'cinematic', label: '시네마틱' },
  { id: 'sticker', label: '스티커' },
  { id: 'minimal', label: '미니멀' },
];

const ASPECTS: { id: AiAspect; label: string }[] = [
  { id: 'square', label: '1:1 정사각' },
  { id: 'portrait', label: '세로' },
  { id: 'landscape', label: '가로' },
];

const EXAMPLES: Record<AiMode, string[]> = {
  generate: [
    '노을 지는 한강에서 피크닉하는 친구들',
    '창가에서 졸고 있는 치즈 고양이, 아침 햇살',
    '우주복 입은 토마토 캐릭터가 달에서 손 흔드는 모습',
    '비 오는 밤 네온사인 골목의 작은 라멘집',
    '케이크와 풍선이 있는 파스텔톤 생일 카드',
  ],
  edit: [
    '배경을 벚꽃 핀 공원으로 바꿔줘',
    '칠한 부분을 지우고 자연스럽게 채워줘',
    '하늘을 노을빛으로 바꿔줘',
    '따뜻한 수채화 그림처럼 바꿔줘',
    '옷 색깔을 민트색으로 바꿔줘',
  ],
};

export function AiImageSheet({ room, roomTitle, init, onClose }: { room: Room; roomTitle: string; init: AiSheetInit; onClose: () => void }) {
  const { toast } = useUi();
  const jobs = useAiJobs();
  const [mode, setMode] = useState<AiMode>(init.mode);
  const [prompt, setPrompt] = useState(init.prompt ?? '');
  const [style, setStyle] = useState<AiStyle>(init.style ?? 'auto');
  const [aspect, setAspect] = useState<AiAspect>('square');
  const [enhance, setEnhance] = useState(true);
  const [source, setSource] = useState<AiSource | null>(init.source ?? null);
  const [maskOn, setMaskOn] = useState(false);
  const [brush, setBrush] = useState(36);
  const [hasMask, setHasMask] = useState(false);
  const [starting, setStarting] = useState(false);
  const mask = useRef<MaskCanvasHandle>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const objectUrls = useRef<string[]>([]);

  useEffect(() => () => objectUrls.current.forEach((u) => URL.revokeObjectURL(u)), []);

  async function pickFile(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith('image/')) return toast('이미지 파일만 고를 수 있어요');
    try {
      const prepared = await prepareAiSource(file);
      const url = URL.createObjectURL(prepared.blob);
      objectUrls.current.push(url);
      setSource({ url, w: prepared.w, h: prepared.h, blob: prepared.blob });
      setMaskOn(false);
    } catch {
      toast('이미지를 열 수 없어요');
    }
  }

  async function run() {
    const text = prompt.trim();
    if (!text) return;
    if (mode === 'edit' && !source) return toast('수정할 사진을 먼저 골라 주세요');
    if (jobs.guardBusy()) return;
    setStarting(true);
    try {
      // 마스크 캔버스는 창을 닫으면 사라지므로 먼저 뽑아 둔다
      const maskBlob = mode === 'edit' && maskOn && hasMask ? ((await mask.current?.exportMask()) ?? null) : null;
      const started = jobs.start(room, roomTitle, {
        mode,
        prompt: text,
        style,
        aspect,
        enhance,
        source: mode === 'edit' && source ? { path: source.path, blob: source.blob } : undefined,
        mask: maskBlob,
      });
      if (started) {
        toast('그리기 시작했어요. 다 되면 채팅방에 바로 보낼게요');
        onClose();
      }
    } finally {
      setStarting(false);
    }
  }

  const canRun = !!prompt.trim() && (mode === 'generate' || !!source) && !starting;

  let body;
  let footer;
  {
    body = (
      <div style={{ display: 'grid', gap: 14 }}>
        <div className="seg" role="tablist">
          <button className={mode === 'generate' ? 'on' : ''} onClick={() => setMode('generate')} role="tab" aria-selected={mode === 'generate'}>
            ✨ 새로 만들기
          </button>
          <button className={mode === 'edit' ? 'on' : ''} onClick={() => setMode('edit')} role="tab" aria-selected={mode === 'edit'}>
            🪄 사진 수정
          </button>
        </div>

        {mode === 'edit' && (
          <>
            <div className="ai-source">
              {source ? (
                <div style={{ position: 'relative', display: 'inline-block', lineHeight: 0 }}>
                  <img
                    src={source.url}
                    alt="수정할 원본"
                    style={{ width: 'auto', maxWidth: '100%', maxHeight: 300, display: 'block' }}
                    draggable={false}
                  />
                  {maskOn && <MaskCanvas ref={mask} width={source.w} height={source.h} brush={brush} onChange={setHasMask} />}
                </div>
              ) : (
                <button className="pick" onClick={() => fileInput.current?.click()}>
                  <Icon name="image" size={28} />
                  수정할 사진 고르기
                  <span style={{ color: 'var(--ink-3)' }}>채팅방 사진은 길게 눌러 ‘AI로 수정’을 고르세요</span>
                </button>
              )}
            </div>
            {source && (
              <div className="mask-tools">
                <button className={`chip${maskOn ? ' active' : ''}`} onClick={() => setMaskOn((v) => !v)}>
                  <Icon name="brush" size={15} /> 부분만 수정
                </button>
                {maskOn ? (
                  <>
                    <input type="range" min={10} max={90} value={brush} onChange={(e) => setBrush(+e.target.value)} aria-label="브러시 크기" />
                    <button className="icon-btn sm" onClick={() => mask.current?.undo()} aria-label="되돌리기" title="되돌리기">
                      <Icon name="undo" size={16} />
                    </button>
                    <button className="icon-btn sm" onClick={() => mask.current?.clear()} aria-label="모두 지우기" title="모두 지우기">
                      <Icon name="trash" size={16} />
                    </button>
                  </>
                ) : (
                  <span style={{ flex: 1 }}>칠하지 않으면 사진 전체를 다듬어요</span>
                )}
                <button className="btn btn-sm btn-ghost" onClick={() => fileInput.current?.click()}>
                  다른 사진
                </button>
              </div>
            )}
            <input ref={fileInput} type="file" accept="image/*" hidden onChange={(e) => pickFile(e.target.files?.[0])} />
          </>
        )}

        <label className="field">
          <span>{mode === 'generate' ? '어떤 그림을 그릴까요?' : '어떻게 바꿀까요?'}</span>
          <textarea
            className="textarea"
            maxLength={1000}
            value={prompt}
            placeholder={mode === 'generate' ? '장면, 분위기, 주인공을 자유롭게 적어 주세요' : '바꾸고 싶은 부분과 결과를 적어 주세요'}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && canRun) run();
            }}
            autoFocus
          />
        </label>
        <div className="ai-examples">
          {EXAMPLES[mode].map((ex) => (
            <button key={ex} className="chip" onClick={() => setPrompt(ex)}>
              {ex}
            </button>
          ))}
        </div>

        <div className="field">
          <span>스타일</span>
          <div className="chips">
            {STYLES.map((s) => (
              <button key={s.id} className={`chip${style === s.id ? ' active' : ''}`} onClick={() => setStyle(s.id)}>
                {s.label}
              </button>
            ))}
          </div>
        </div>

        {mode === 'generate' && (
          <div className="field">
            <span>비율</span>
            <div className="chips">
              {ASPECTS.map((a) => (
                <button key={a.id} className={`chip${aspect === a.id ? ' active' : ''}`} onClick={() => setAspect(a.id)}>
                  {a.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <label className="toggle">
          <span>
            <b style={{ display: 'block' }}>프롬프트 자동 보강</b>
            <span style={{ fontSize: 'var(--fs-s)', color: 'var(--ink-3)' }}>
              조명·구도·질감을 덧붙이고, 검수 점수가 낮으면 한 번 더 그려요. 완성되면 확인 없이 바로 채팅방에 보내요
            </span>
          </span>
          <input type="checkbox" checked={enhance} onChange={(e) => setEnhance(e.target.checked)} />
          <span className="track" />
        </label>
      </div>
    );
    footer = (
      <button className="btn btn-primary btn-block" disabled={!canRun} onClick={run}>
        <Icon name={mode === 'generate' ? 'sparkle' : 'wand'} size={18} />
        {mode === 'generate' ? '그려서 보내기' : '수정해서 보내기'}
      </button>
    );
  }

  return (
    <Modal title={mode === 'generate' ? 'AI 이미지 만들기' : 'AI 사진 수정'} onClose={onClose} footer={footer} wide>
      {body}
    </Modal>
  );
}
