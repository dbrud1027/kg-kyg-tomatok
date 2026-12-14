const env = import.meta.env;

export const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY as string,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN as string,
  projectId: env.VITE_FIREBASE_PROJECT_ID as string,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET as string,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID as string,
  appId: env.VITE_FIREBASE_APP_ID as string,
};

/** 이름 있는 Firestore DB를 쓰는 프로젝트면 그 ID, 기본 DB면 빈 값 */
export const firestoreDatabaseId = (env.VITE_FIRESTORE_DATABASE_ID as string) || undefined;
export const functionsRegion = (env.VITE_FUNCTIONS_REGION as string) || 'asia-northeast3';
export const useEmulators = env.VITE_USE_EMULATORS === 'true';

/** Firebase 설정이 비어 있으면 데모 모드로 실행 */
export const isFirebaseConfigured = Boolean(firebaseConfig.apiKey && firebaseConfig.appId && firebaseConfig.projectId);
export const isDemoMode = env.VITE_DEMO_MODE === 'true' || (!isFirebaseConfigured && !useEmulators);
