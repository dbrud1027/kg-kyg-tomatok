import { describe, expect, it } from 'vitest';
import { parseDesktopLogin } from './desktop';

describe('데스크톱 로그인 중계 주소 검사', () => {
  const state = 'A'.repeat(32);
  it('정상 값', () => {
    expect(parseDesktopLogin(`?port=53123&state=${state}`)).toEqual({ port: 53123, state });
  });
  it('이상한 포트·state 는 거절', () => {
    expect(parseDesktopLogin(`?port=80&state=${state}`)).toBeNull();
    expect(parseDesktopLogin(`?port=70000&state=${state}`)).toBeNull();
    expect(parseDesktopLogin(`?port=5000.5&state=${state}`)).toBeNull();
    expect(parseDesktopLogin('?port=53123&state=short')).toBeNull();
    expect(parseDesktopLogin(`?port=53123&state=${'a'.repeat(30)}%3Cscript%3E`)).toBeNull();
    expect(parseDesktopLogin('')).toBeNull();
  });
});
