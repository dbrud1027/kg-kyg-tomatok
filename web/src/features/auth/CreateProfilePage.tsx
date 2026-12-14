import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../../lib/api';
import { Mascot } from '../../components/Mascot';
import { useAuth } from '../../state/auth';

const ID_RE = /^[a-z0-9_.]{4,20}$/;

export function CreateProfilePage() {
  const { user } = useAuth();
  const [name, setName] = useState(user?.displayName ?? '');
  const [id, setId] = useState('');
  const [idState, setIdState] = useState<'idle' | 'checking' | 'ok' | 'taken' | 'invalid'>('idle');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const v = id.trim().toLowerCase();
    if (!v) return setIdState('idle');
    if (!ID_RE.test(v)) return setIdState('invalid');
    setIdState('checking');
    const t = setTimeout(async () => {
      try {
        setIdState((await api.isTomatokIdAvailable(v)) ? 'ok' : 'taken');
      } catch {
        setIdState('idle');
      }
    }, 350);
    return () => clearTimeout(t);
  }, [id]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (idState !== 'ok' || !name.trim()) return;
    setBusy(true);
    setError('');
    try {
      await api.createProfile({ displayName: name.trim(), tomatokId: id.trim().toLowerCase() });
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  const hint = {
    idle: '영문 소문자·숫자·_ · . 4~20자. 친구가 이 ID로 나를 찾아요.',
    checking: '확인 중…',
    ok: '사용할 수 있는 ID예요 ✓',
    taken: '이미 사용 중인 ID예요.',
    invalid: '영문 소문자, 숫자, _ , . 만 4~20자로 입력해 주세요.',
  }[idState];

  return (
    <div className="auth-page">
      <form className="auth-card" onSubmit={submit}>
        <div className="auth-brand">
          <Mascot mood="wink" />
          <h1>반가워요!</h1>
          <p>tomatok에서 사용할 프로필을 만들어 주세요</p>
        </div>
        <label className="field">
          <span>이름</span>
          <input className="input" maxLength={20} value={name} onChange={(e) => setName(e.target.value)} placeholder="친구에게 보일 이름" required />
        </label>
        <label className="field">
          <span>tomatok ID</span>
          <input
            className="input"
            value={id}
            onChange={(e) => setId(e.target.value.toLowerCase())}
            placeholder="예: tomato_lover"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
          />
          <span className={`hint ${idState === 'ok' ? 'ok' : idState === 'taken' || idState === 'invalid' ? 'err' : ''}`}>{hint}</span>
        </label>
        {error && <p className="err-text">{error}</p>}
        <button className="btn btn-primary btn-lg btn-block" disabled={busy || idState !== 'ok' || !name.trim()}>
          시작하기
        </button>
        <button type="button" className="btn btn-ghost btn-block" onClick={() => api.signOut()}>
          다른 계정으로 로그인
        </button>
      </form>
    </div>
  );
}
