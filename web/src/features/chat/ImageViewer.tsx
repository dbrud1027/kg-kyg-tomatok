import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ImageRef } from '../../lib/api';
import { Icon } from '../../components/Icon';

interface Props {
  images: ImageRef[];
  index: number;
  caption?: string;
  onClose: () => void;
  /** 이 사진으로 AI 수정 시작 */
  onEditAi?: (img: ImageRef) => void;
}

/** 전체 화면 사진 뷰어: ←/→ 키, 스와이프, 썸네일 스트립, 저장 */
export function ImageViewer({ images, index, caption, onClose, onEditAi }: Props) {
  const [i, setI] = useState(index);
  const touchX = useRef<number | null>(null);
  const cur = images[i];
  const go = (d: number) => setI((v) => Math.max(0, Math.min(images.length - 1, v + d)));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === 'ArrowRight') go(1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onClose, images.length]);

  if (!cur) return null;

  return createPortal(
    <div className="viewer" role="dialog" aria-modal="true" aria-label="사진 보기">
      <div className="viewer-top">
        <button className="icon-btn" onClick={onClose} aria-label="닫기">
          <Icon name="close" />
        </button>
        <span className="grow">
          {i + 1} / {images.length}
        </span>
        {onEditAi && (
          <button className="icon-btn" onClick={() => onEditAi(cur)} aria-label="AI로 수정" title="AI로 수정">
            <Icon name="wand" />
          </button>
        )}
        <a className="icon-btn" href={cur.url} download target="_blank" rel="noopener noreferrer" aria-label="저장" title="저장">
          <Icon name="download" />
        </a>
      </div>
      <div
        className="viewer-stage"
        onMouseDown={(e) => e.target === e.currentTarget && onClose()}
        onTouchStart={(e) => (touchX.current = e.touches[0].clientX)}
        onTouchEnd={(e) => {
          if (touchX.current == null) return;
          const dx = e.changedTouches[0].clientX - touchX.current;
          if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
          touchX.current = null;
        }}
      >
        <img src={cur.url} alt={`사진 ${i + 1}`} />
        {i > 0 && (
          <button className="viewer-nav prev" onClick={() => go(-1)} aria-label="이전 사진">
            <Icon name="back" />
          </button>
        )}
        {i < images.length - 1 && (
          <button className="viewer-nav next" onClick={() => go(1)} aria-label="다음 사진">
            <Icon name="chevRight" />
          </button>
        )}
      </div>
      {caption && <div className="viewer-caption">{caption}</div>}
      {images.length > 1 && (
        <div className="viewer-thumbs">
          {images.map((im, k) => (
            <button key={k} className={k === i ? 'on' : ''} onClick={() => setI(k)} aria-label={`사진 ${k + 1}`}>
              <img src={im.url} alt="" loading="lazy" />
            </button>
          ))}
        </div>
      )}
    </div>,
    document.body,
  );
}
