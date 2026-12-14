import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, type AuthUser, type Profile } from '../lib/api';

interface AuthState {
  loading: boolean;
  user: AuthUser | null;
  profile: Profile | null;
  /** 로그인은 했지만 tomatok 프로필(이름/ID)을 아직 만들지 않음 */
  needsProfile: boolean;
}

const Ctx = createContext<AuthState>({ loading: true, user: null, profile: null, needsProfile: false });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileReady, setProfileReady] = useState(false);

  useEffect(
    () =>
      api.onAuth((u) => {
        setUser(u);
        setAuthReady(true);
        if (!u) {
          setProfile(null);
          setProfileReady(true);
        }
      }),
    [],
  );

  useEffect(() => {
    if (!user) return;
    setProfileReady(false);
    return api.watchProfile(user.uid, (p) => {
      setProfile(p);
      setProfileReady(true);
    });
  }, [user]);

  const loading = !authReady || (!!user && !profileReady);
  return (
    <Ctx.Provider value={{ loading, user, profile, needsProfile: !!user && profileReady && !profile }}>
      {children}
    </Ctx.Provider>
  );
}

export function useAuth() {
  return useContext(Ctx);
}

/** 로그인 + 프로필 완료 이후 화면에서만 사용 */
export function useMe(): Profile {
  const { profile } = useAuth();
  if (!profile) throw new Error('profile not ready');
  return profile;
}
