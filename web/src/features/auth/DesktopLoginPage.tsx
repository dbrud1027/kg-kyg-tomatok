import { useState } from 'react';
import { api } from '../../lib/api';
import { parseDesktopLogin } from '../../lib/desktop';
import { Mascot } from '../../components/Mascot';

/**
 * 데스크톱 앱 로그인 중계 페이지 (기본 브라우저에서 열림).
 * Google 은 앱 안에 넣은 브라우저에서의 로그인을 막기 때문에, 데스크톱 앱이 이 페이지를 기본 브라우저로 열고
 * 여기서 Google 로그인 → Google ID 토큰을 이 컴퓨터(127.0.0.1)에서 기다리는 데스크톱 앱에만 넘긴다.
 */
export function DesktopLoginPage() {
  const target = parseDesktopLogin(window.location.search);
  const [step, setStep] = useState<'ready' | 'busy' | 'sending' | 'error'>('ready');
  const [error, setError] = useState('');

  async function go() {
    if (!target) return;
    setStep('busy');
    setError('');
    try {
      const idToken = await api.googleIdTokenForDesktop();
      setStep('sending');
      // https → http(127.0.0.1) 로 보낼 때 브라우저 기본 설정은 출처(Origin)를 'null'로 숨김 →
      // 이 페이지 출처만 알리도록 바꿔서 앱이 웹앱에서 온 요청인지 확인할 수 있게 (전체 주소는 보내지 않음)
      const meta = document.createElement('meta');
      meta.name = 'referrer';
      meta.content = 'origin';
      document.head.appendChild(meta);
      // 주소는 항상 이 컴퓨터(127.0.0.1)로 고정 — 다른 곳으로는 보내지 않음
      const form = document.createElement('form');
      form.method = 'POST';
      form.action = `http://127.0.0.1:${target.port}/callback`;
      for (const [name, value] of [
        ['state', target.state],
        ['idToken', idToken],
      ]) {
        const input = document.createElement('input');
        input.type = 'hidden';
        input.name = name;
        input.value = value;
        form.appendChild(input);
      }
      document.body.appendChild(form);
      form.submit();
    } catch (e) {
      const code = (e as { code?: string })?.code ?? '';
      setError(code.includes('popup-closed') ? '로그인 창이 닫혔어요. 다시 눌러 주세요.' : (e as Error)?.message || '로그인하지 못했어요.');
      setStep('error');
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-brand">
          <Mascot />
          <h1>tomatok 데스크톱</h1>
          <p>바탕화면 토마토 앱에 로그인해요</p>
        </div>
        {!target ? (
          <p className="err-text">잘못된 로그인 주소예요. tomatok 데스크톱 앱에서 로그인 버튼을 다시 눌러 주세요.</p>
        ) : (
          <>
            <button type="button" className="btn btn-primary btn-lg btn-block" onClick={go} disabled={step === 'busy' || step === 'sending'}>
              {step === 'busy' ? 'Google 로그인 중…' : step === 'sending' ? '앱으로 보내는 중…' : 'Google 계정으로 앱에 로그인'}
            </button>
            <p className="auth-note">로그인 정보는 이 컴퓨터에서 실행 중인 tomatok 데스크톱 앱에만 전달돼요. 직접 앱에서 로그인을 누른 게 아니라면 이 창을 닫아 주세요.</p>
            {error && <p className="err-text">{error}</p>}
          </>
        )}
      </div>
    </div>
  );
}
