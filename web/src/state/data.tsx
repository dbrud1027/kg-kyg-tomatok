import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, TOMATO_ID, type FriendEdge, type Profile, type Room, type RoomPrefs } from '../lib/api';
import { useMe } from './auth';

export const TOMATO_PROFILE: Profile = {
  uid: TOMATO_ID,
  displayName: '토마토',
  tomatokId: 'tomato',
  photoURL: '/tomato-ai.webp?v=3',
  bgURL: null,
  bgColor: 'mint',
  statusMessage: '무엇이든 물어봐 🍅 그림도 그려줄게!',
  birthday: null,
  createdAt: 0,
  profileUpdatedAt: 0,
};

const DEFAULT_PREFS: RoomPrefs = { pinned: false, pinnedAt: null, muted: false, hidden: false, clearedAt: null };

interface DataState {
  friends: FriendEdge[];
  rooms: Room[];
  prefs: Record<string, RoomPrefs>;
  users: Map<string, Profile>;
  user(uid: string): Profile | undefined;
  prefsOf(roomId: string): RoomPrefs;
  roomTitle(room: Room): string;
  /** 목록에 보일 방 (나간 1:1 방은 새 메시지가 오기 전까지 숨김), 고정 → 최신순 */
  visibleRooms: Room[];
  totalUnread: number;
  friendOf(uid: string): FriendEdge | undefined;
}

const Ctx = createContext<DataState | null>(null);

export function DataProvider({ children }: { children: ReactNode }) {
  const me = useMe();
  const [friends, setFriends] = useState<FriendEdge[]>([]);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [prefs, setPrefs] = useState<Record<string, RoomPrefs>>({});
  const [userList, setUserList] = useState<Profile[]>([]);

  useEffect(() => api.watchFriends(setFriends), []);
  // 나를 추가한 사람·내가 추가한 사람을 양쪽 목록에 맞춤 (실패해도 앱 사용에는 지장 없음)
  useEffect(() => {
    api.syncFriends().catch((e) => console.warn('[tomatok] 친구 목록 맞추기 실패', e));
  }, [me.uid]);
  useEffect(() => api.watchRooms(setRooms), []);
  useEffect(() => api.watchRoomPrefs(setPrefs), []);

  // 필요한 사용자 프로필만 구독 (친구 + 방 멤버)
  const neededKey = useMemo(() => {
    const set = new Set<string>([me.uid]);
    friends.forEach((f) => set.add(f.uid));
    rooms.forEach((r) => r.members.forEach((m) => set.add(m)));
    set.delete(TOMATO_ID);
    return [...set].sort().join(',');
  }, [friends, rooms, me.uid]);

  useEffect(() => api.watchUsers(neededKey.split(',').filter(Boolean), setUserList), [neededKey]);

  const users = useMemo(() => {
    const m = new Map<string, Profile>();
    userList.forEach((u) => m.set(u.uid, u));
    m.set(me.uid, me);
    m.set(TOMATO_ID, TOMATO_PROFILE);
    return m;
  }, [userList, me]);

  const user = useCallback((uid: string) => users.get(uid), [users]);
  const prefsOf = useCallback((roomId: string) => prefs[roomId] ?? DEFAULT_PREFS, [prefs]);
  const friendMap = useMemo(() => new Map(friends.map((f) => [f.uid, f])), [friends]);
  const friendOf = useCallback((uid: string) => friendMap.get(uid), [friendMap]);

  const roomTitle = useCallback(
    (room: Room) => {
      if (room.type === 'self') return me.displayName;
      if (room.type === 'ai') return TOMATO_PROFILE.displayName;
      if (room.name) return room.name;
      const others = room.members.filter((m) => m !== me.uid);
      if (!others.length) return '대화상대 없음';
      const names = others.slice(0, 4).map((u) => users.get(u)?.displayName ?? '알 수 없음');
      return names.join(', ') + (others.length > 4 ? ` 외 ${others.length - 4}명` : '');
    },
    [users, me],
  );

  const visibleRooms = useMemo(() => {
    const list = rooms.filter((r) => {
      const p = prefs[r.id];
      if (!p?.hidden) return true;
      return p.clearedAt != null && r.lastMessageAt > p.clearedAt && r.lastMessage?.senderId !== me.uid;
    });
    return list.sort((a, b) => {
      const pa = prefs[a.id]?.pinned ? 1 : 0;
      const pb = prefs[b.id]?.pinned ? 1 : 0;
      if (pa !== pb) return pb - pa;
      if (pa && pb) return (prefs[b.id]?.pinnedAt ?? 0) - (prefs[a.id]?.pinnedAt ?? 0);
      return b.lastMessageAt - a.lastMessageAt;
    });
  }, [rooms, prefs, me.uid]);

  const totalUnread = useMemo(
    () => visibleRooms.reduce((s, r) => s + (prefs[r.id]?.muted ? 0 : (r.unread[me.uid] ?? 0)), 0),
    [visibleRooms, prefs, me.uid],
  );

  const value: DataState = { friends, rooms, prefs, users, user, prefsOf, roomTitle, visibleRooms, totalUnread, friendOf };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useData(): DataState {
  const v = useContext(Ctx);
  if (!v) throw new Error('DataProvider missing');
  return v;
}
