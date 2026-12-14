import { useState, type FormEvent } from 'react';
import { api } from '../../lib/api';
import { useEmulators } from '../../lib/firebaseConfig';
import { Mascot } from '../../components/Mascot';
import { desktop } from '../../lib/desktop';

function friendlyError(e: unknown): string {
  const code = (e as { code?: string })?.code ?? '';
  if (code.includes('popup-closed') || code.includes('cancelled-popup-request')) return '로그인 창이 닫혔어요.';
  if (code.includes('popup-blocked')) return '브라우저가 로그인 창을 막았어요. 팝업을 허용한 뒤 다시 눌러 주세요.';
  if (code.includes('too-many-requests')) return '잠시 후 다시 시도해 주세요.';
  if (code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found'))
    return '이메일 또는 비밀번호가 올바르지 않아요.';
  // Firebase 콘솔에서 해당 로그인 방법이 아직 꺼져 있을 때
  if (code.includes('operation-not-allowed') || code.includes('configuration-not-found') || code.includes('admin-restricted-operation'))
    return '지금은 로그인할 수 없어요. 서비스 준비가 끝나면 다시 시도해 주세요.';
  return (e as Error)?.message || '문제가 발생했어요.';
}

/** 로컬 에뮬레이터 전용 테스트 로그인 (실서비스 빌드에는 나타나지 않음) */
function EmulatorLogin({ onError }: { onError: (msg: string) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  async function go(e: FormEvent, signUp: boolean) {
    e.preventDefault();
    onError('');
    try {
      if (signUp) await api.signUpEmail(email.trim(), password);
      else await api.signInEmail(email.trim(), password);
    } catch (err) {
      onError(friendlyError(err));
    }
  }
  return (
    <details className="emu-login">
      <summary>에뮬레이터 테스트 계정</summary>
      <form onSubmit={(e) => go(e, false)}>
        <input className="input" type="email" placeholder="이메일" aria-label="테스트 이메일" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <input className="input" type="password" placeholder="비밀번호" aria-label="테스트 비밀번호" minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} required />
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-sm">로그인</button>
          <button type="button" className="btn btn-sm" onClick={(e) => go(e, true)}>
            만들기
          </button>
        </div>
      </form>
    </details>
  );
}

export function LoginPage() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function google() {
    setError('');
    setBusy(true);
    try {
      if (desktop) {
        // 데스크톱 앱: 기본 브라우저에서 Google 로그인 → 받은 토큰으로 앱 안에서 로그인
        const idToken = await desktop.googleSignIn();
        await api.signInWithGoogleIdToken(idToken);
      } else {
        await api.signInGoogle();
      }
    } catch (err) {
      const msg = (err as Error)?.message ?? '';
      if (msg.includes('cancelled')) setError('');
      else if (msg.includes('timeout')) setError('시간이 지나 로그인을 취소했어요. 다시 눌러 주세요.');
      else setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-brand">
          <Mascot />
          <h1>tomatok</h1>
          <p>빠르게 주고받고, 한눈에 읽히는 메신저</p>
        </div>

        {api.mode === 'demo' && (
          <div className="demo-banner">
            <b>데모 모드</b> — Firebase 설정 전이라 브라우저 안에서만 동작해요. 아래 버튼을 눌러 둘러보세요.
          </div>
        )}

        <button type="button" className="btn btn-primary btn-lg btn-block" onClick={google} disabled={busy}>
          {busy ? (desktop ? '브라우저에서 로그인을 마쳐 주세요…' : '잠시만요…') : 'Google 계정으로 시작하기'}
        </button>
        {desktop && busy && (
          <button type="button" className="btn btn-soft btn-block" onClick={() => desktop?.cancelGoogleSignIn()}>
            로그인 취소
          </button>
        )}
        <p className="auth-note">
          {desktop
            ? '기본 브라우저가 열리면 거기서 Google 로그인을 마쳐 주세요. 끝나면 이 앱으로 자동으로 들어와요.'
            : '처음이면 Google 계정으로 바로 가입돼요. 이메일 가입은 받지 않아요.'}
        </p>
        {error && <p className="err-text">{error}</p>}
        {api.mode === 'demo' && (
          <button type="button" className="btn btn-soft btn-block" onClick={() => api.signInGoogle()}>
            🍅 데모로 바로 시작하기
          </button>
        )}
        {api.mode !== 'demo' && useEmulators && <EmulatorLogin onError={setError} />}
      </div>
    </div>
  );
}
