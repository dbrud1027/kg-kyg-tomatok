import { useState } from 'react';
import { Modal } from '../../components/Modal';
import { Icon } from '../../components/Icon';

const TITLE_MAX = 50;
const OPT_MAX = 20;
const MAX_OPTS = 10;

export interface PollInput {
  title: string;
  options: string[];
  multi: boolean;
}

/** 투표 만들기: 제목 50자, 항목 2~10개(각 20자), 복수 선택 */
export function PollModal({ onClose, onCreate }: { onClose: () => void; onCreate: (p: PollInput) => void }) {
  const [title, setTitle] = useState('');
  const [opts, setOpts] = useState(['', '']);
  const [multi, setMulti] = useState(false);
  const valid = title.trim() && opts.filter((o) => o.trim()).length >= 2;

  return (
    <Modal
      title="투표 만들기"
      onClose={onClose}
      footer={
        <button
          className="btn btn-primary btn-block"
          disabled={!valid}
          onClick={() => {
            onCreate({ title: title.trim(), options: opts.map((o) => o.trim()).filter(Boolean), multi });
            onClose();
          }}
        >
          투표 올리기
        </button>
      }
    >
      <div className="poll-editor">
        <label className="field">
          <span>투표 제목</span>
          <input
            className="input"
            maxLength={TITLE_MAX}
            placeholder="예) 이번 주 회식 메뉴"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            autoFocus
          />
        </label>
        <span className="field">
          <span>항목</span>
        </span>
        {opts.map((o, i) => (
          <div key={i} className="opt">
            <input
              className="input"
              maxLength={OPT_MAX}
              placeholder={`항목 ${i + 1}`}
              value={o}
              onChange={(e) => setOpts(opts.map((x, k) => (k === i ? e.target.value : x)))}
            />
            {opts.length > 2 && (
              <button className="icon-btn" onClick={() => setOpts(opts.filter((_, k) => k !== i))} aria-label="항목 삭제">
                <Icon name="close" size={18} />
              </button>
            )}
          </div>
        ))}
        {opts.length < MAX_OPTS && (
          <button className="btn btn-ghost btn-sm" onClick={() => setOpts([...opts, ''])}>
            <Icon name="plus" size={16} /> 항목 추가
          </button>
        )}
        <label className="toggle">
          <span>복수 선택 허용</span>
          <input type="checkbox" checked={multi} onChange={(e) => setMulti(e.target.checked)} />
          <span className="track" />
        </label>
      </div>
    </Modal>
  );
}
