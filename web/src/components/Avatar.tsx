import type { Profile } from '../lib/api';

/**
 * 프로필 사진이 없는 사용자의 기본 이미지 3종 (얼굴 없는 토마토 실루엣, 배경만 피치·레몬·민트).
 * ChatGPT로 만든 원본 1장에서 배경색만 팔레트 값으로 바꿔 생성 — web/public/avatars/
 */
export const DEFAULT_AVATARS = ['/avatars/default-1.webp', '/avatars/default-2.webp', '/avatars/default-3.webp'] as const;

function hash(uid: string): number {
  let h = 0;
  for (let i = 0; i < uid.length; i++) h = (h * 31 + uid.charCodeAt(i)) >>> 0;
  return h;
}

/** 같은 사용자는 어디서나 같은 기본 이미지 */
export function defaultAvatarFor(uid: string): string {
  return DEFAULT_AVATARS[hash(uid) % DEFAULT_AVATARS.length];
}

export function Avatar({ user, size = 44, ring = false }: { user?: Pick<Profile, 'uid' | 'displayName' | 'photoURL'>; size?: number; ring?: boolean }) {
  const style = { width: size, height: size, fontSize: Math.round(size * 0.4) };
  if (!user) return <span className="avatar" style={style} />;
  return (
    <span className={`avatar${ring ? ' ring' : ''}`} style={style} title={user.displayName}>
      <img src={user.photoURL || defaultAvatarFor(user.uid)} alt="" loading="lazy" draggable={false} />
    </span>
  );
}

/** 그룹 채팅방: 최대 4명 합성 아바타 */
export function GroupAvatar({ users, size = 44 }: { users: (Profile | undefined)[]; size?: number }) {
  const list = users.filter(Boolean).slice(0, 4) as Profile[];
  if (list.length <= 1) return <Avatar user={list[0]} size={size} />;
  return (
    <span className={`avatar avatar-group n${list.length}`} style={{ width: size, height: size }}>
      {list.map((u) => (
        <Avatar key={u.uid} user={u} size={size / 2} />
      ))}
    </span>
  );
}
