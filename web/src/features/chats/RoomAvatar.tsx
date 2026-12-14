import type { Room } from '../../lib/api';
import { Avatar, GroupAvatar } from '../../components/Avatar';
import { useMe } from '../../state/auth';
import { TOMATO_PROFILE, useData } from '../../state/data';

export function RoomAvatar({ room, size = 48 }: { room: Room; size?: number }) {
  const me = useMe();
  const { user } = useData();
  if (room.type === 'ai') return <Avatar user={TOMATO_PROFILE} size={size} />;
  if (room.type === 'self') return <Avatar user={me} size={size} />;
  const others = room.members.filter((m) => m !== me.uid);
  if (room.type === 'direct') return <Avatar user={user(others[0])} size={size} />;
  return <GroupAvatar users={others.map((u) => user(u))} size={size} />;
}
