import { useRef, useState } from 'react';
import { api, type BgColor } from '../../lib/api';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { Modal } from '../../components/Modal';
import { prepareChatImage, squareCrop } from '../../lib/image';
import { useMe } from '../../state/auth';
import { useUi } from '../../state/ui';

const COLORS: { id: BgColor; hex: string; label: string }[] = [
  { id: 'tomato', hex: '#FF6F59', label: '토마토' },
  { id: 'peach', hex: '#FFD7A5', label: '피치' },
  { id: 'lemon', hex: '#FCFFB5', label: '레몬' },
  { id: 'mint', hex: '#CCFFC0', label: '민트' },
];

export function EditProfileModal({ onClose }: { onClose: () => void }) {
  const me = useMe();
  const { toast } = useUi();
  const [name, setName] = useState(me.displayName);
  const [status, setStatus] = useState(me.statusMessage);
  const [bgColor, setBgColor] = useState<BgColor>(me.bgColor);
  const [photoURL, setPhotoURL] = useState(me.photoURL);
  const [bgURL, setBgURL] = useState(me.bgURL);
  const [month, setMonth] = useState(me.birthday?.slice(0, 2) ?? '');
  const [day, setDay] = useState(me.birthday?.slice(3, 5) ?? '');
  const [busy, setBusy] = useState<string | null>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const bgInput = useRef<HTMLInputElement>(null);

  async function uploadPhoto(file: File) {
    setBusy('photo');
    try {
      setPhotoURL(await api.uploadProfileImage(await squareCrop(file), 'photo'));
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  async function uploadBg(file: File) {
    setBusy('bg');
    try {
      const prepared = await prepareChatImage(file, false, 1600);
      setBgURL(await api.uploadProfileImage(prepared.blob, 'bg'));
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    const m = parseInt(month, 10);
    const d = parseInt(day, 10);
    const birthday = m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null;
    setBusy('save');
    try {
      await api.updateProfile({ displayName: name.trim() || me.displayName, statusMessage: status.trim(), bgColor, photoURL, bgURL, birthday });
      toast('프로필을 저장했어요');
      onClose();
    } catch (e) {
      toast((e as Error).message);
      setBusy(null);
    }
  }

  return (
    <Modal
      title="프로필 편집"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            취소
          </button>
          <button className="btn btn-primary" onClick={save} disabled={!!busy || !name.trim()}>
            {busy === 'save' ? '저장 중…' : '저장'}
          </button>
        </>
      }
    >
      <div className="avatar-edit">
        <button onClick={() => photoInput.current?.click()} aria-label="프로필 사진 변경">
          <Avatar user={{ uid: me.uid, displayName: name || me.displayName, photoURL }} size={96} />
          <span className="cam">{busy === 'photo' ? <span className="spinner" style={{ width: 16, height: 16, borderWidth: 2 }} /> : <Icon name="camera" size={16} />}</span>
        </button>
        <input ref={photoInput} type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && uploadPhoto(e.target.files[0])} />
      </div>
      {photoURL && (
        <button className="btn btn-ghost btn-sm" style={{ justifySelf: 'center' }} onClick={() => setPhotoURL(null)}>
          기본 이미지로
        </button>
      )}

      <label className="field">
        <span>이름</span>
        <input className="input" value={name} maxLength={20} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="field">
        <span>상태메시지 ({status.length}/60)</span>
        <input className="input" value={status} maxLength={60} onChange={(e) => setStatus(e.target.value)} placeholder="지금 기분이나 소식을 남겨보세요" />
      </label>
      <div className="field">
        <span>생일 (선택)</span>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input className="input" inputMode="numeric" placeholder="월" value={month} maxLength={2} onChange={(e) => setMonth(e.target.value.replace(/\D/g, ''))} style={{ width: 80 }} />
          <span>월</span>
          <input className="input" inputMode="numeric" placeholder="일" value={day} maxLength={2} onChange={(e) => setDay(e.target.value.replace(/\D/g, ''))} style={{ width: 80 }} />
          <span>일</span>
        </div>
        <span className="hint">생일 당일 친구 목록 상단에 표시돼요</span>
      </div>
      <div className="field">
        <span>배경</span>
        <div className="swatches">
          {COLORS.map((c) => (
            <button
              key={c.id}
              className={`swatch${bgColor === c.id && !bgURL ? ' on' : ''}`}
              style={{ background: c.hex }}
              aria-label={c.label}
              title={c.label}
              onClick={() => {
                setBgColor(c.id);
                setBgURL(null);
              }}
            />
          ))}
          <button className="btn btn-sm" onClick={() => bgInput.current?.click()}>
            <Icon name="image" size={16} /> {busy === 'bg' ? '업로드 중…' : '사진'}
          </button>
          <input ref={bgInput} type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && uploadBg(e.target.files[0])} />
        </div>
        {bgURL && <div className="bg-preview" style={{ backgroundImage: `url("${bgURL}")` }} />}
      </div>
      <div className="field">
        <span>tomatok ID</span>
        <code>@{me.tomatokId}</code>
      </div>
    </Modal>
  );
}
