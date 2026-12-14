import type { Api } from './types';
import { isDemoMode } from '../firebaseConfig';

/**
 * 백엔드 선택: 데모 모드면 메모리 백엔드, 아니면 Firebase.
 * 동적 import로 데모 모드에서는 Firebase SDK를 초기화하지 않는다.
 */
export const api: Api = isDemoMode
  ? (await import('./demoApi')).demoApi
  : (await import('./firebaseApi')).firebaseApi;

export * from './types';
