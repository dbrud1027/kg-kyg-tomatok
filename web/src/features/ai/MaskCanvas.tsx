import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { exportCanvasPng } from '../../lib/image';

export interface MaskCanvasHandle {
  /** 원본과 같은 크기의 PNG 마스크: 칠한 곳은 투명(=수정 영역), 나머지는 불투명 */
  exportMask(): Promise<Blob | null>;
  undo(): void;
  clear(): void;
}

interface Props {
  /** 원본 이미지의 실제 픽셀 크기 */
  width: number;
  height: number;
  /** 화면 기준 브러시 지름(px) */
  brush: number;
  onChange: (hasMask: boolean) => void;
}

// 불투명하게 칠하고 캔버스 자체를 반투명하게 보여준다(겹쳐 칠해도 농도가 일정, 마스크 경계가 깔끔)
const PAINT = '#FF6F59';

/**
 * 이미지 위에 겹쳐 그리는 마스크 브러시.
 * 캔버스는 원본 해상도로 유지하고 CSS로만 축소해서, 내보낸 마스크가 원본 크기와 정확히 일치한다.
 * (원본 이미지를 캔버스에 그리지 않으므로 Storage CORS 설정 없이도 동작)
 */
export const MaskCanvas = forwardRef<MaskCanvasHandle, Props>(function MaskCanvas({ width, height, brush, onChange }, ref) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const history = useRef<ImageData[]>([]);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const painted = useRef(false);

  useEffect(() => {
    history.current = [];
    painted.current = false;
    onChange(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [width, height]);

  const ctx = () => canvas.current?.getContext('2d', { willReadFrequently: true }) ?? null;

  function toLocal(e: React.PointerEvent) {
    const c = canvas.current!;
    const r = c.getBoundingClientRect();
    const scale = c.width / r.width;
    return { x: (e.clientX - r.left) * scale, y: (e.clientY - r.top) * scale, scale };
  }

  function stroke(from: { x: number; y: number }, to: { x: number; y: number }, scale: number) {
    const g = ctx();
    if (!g) return;
    g.globalCompositeOperation = 'source-over';
    g.strokeStyle = PAINT;
    g.fillStyle = PAINT;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.lineWidth = brush * scale;
    g.beginPath();
    g.moveTo(from.x, from.y);
    g.lineTo(to.x, to.y);
    g.stroke();
  }

  useImperativeHandle(ref, () => ({
    async exportMask() {
      const c = canvas.current;
      if (!c || !painted.current) return null;
      const out = document.createElement('canvas');
      out.width = width;
      out.height = height;
      const g = out.getContext('2d')!;
      g.fillStyle = '#000';
      g.fillRect(0, 0, width, height);
      g.globalCompositeOperation = 'destination-out';
      g.drawImage(c, 0, 0);
      return exportCanvasPng(out);
    },
    undo() {
      const g = ctx();
      const prev = history.current.pop();
      if (!g) return;
      if (prev) g.putImageData(prev, 0, 0);
      else g.clearRect(0, 0, width, height);
      painted.current = history.current.length > 0;
      onChange(painted.current);
    },
    clear() {
      ctx()?.clearRect(0, 0, width, height);
      history.current = [];
      painted.current = false;
      onChange(false);
    },
  }));

  return (
    <canvas
      ref={canvas}
      width={width}
      height={height}
      style={{ inset: 0, width: '100%', height: '100%', opacity: 0.5 }}
      aria-label="수정할 영역을 칠하세요"
      onPointerDown={(e) => {
        const g = ctx();
        if (!g) return;
        (e.target as HTMLCanvasElement).setPointerCapture(e.pointerId);
        if (history.current.length >= 15) history.current.shift();
        history.current.push(g.getImageData(0, 0, width, height));
        drawing.current = true;
        const p = toLocal(e);
        last.current = p;
        stroke(p, { x: p.x + 0.01, y: p.y }, p.scale);
      }}
      onPointerMove={(e) => {
        if (!drawing.current || !last.current) return;
        const p = toLocal(e);
        stroke(last.current, p, p.scale);
        last.current = p;
      }}
      onPointerUp={() => {
        if (drawing.current) {
          drawing.current = false;
          last.current = null;
          painted.current = true;
          onChange(true);
        }
      }}
      onPointerCancel={() => {
        drawing.current = false;
        last.current = null;
      }}
    />
  );
});
