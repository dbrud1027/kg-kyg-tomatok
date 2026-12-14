/** 공감 토글: 이모지별 독립 토글, 한 사람당 최대 6개까지 동시에 남길 수 있다. */
export const MAX_REACTIONS_PER_USER = 6;

export function toggleReactionMap(
  cur: Record<string, string[]>,
  emoji: string,
  uid: string,
): Record<string, string[]> {
  const next: Record<string, string[]> = {};
  for (const [k, list] of Object.entries(cur)) if (list.length) next[k] = [...list];
  const had = next[emoji]?.includes(uid);
  if (had) {
    next[emoji] = next[emoji].filter((u) => u !== uid);
    if (!next[emoji].length) delete next[emoji];
    return next;
  }
  const mine = Object.values(next).filter((l) => l.includes(uid)).length;
  if (mine >= MAX_REACTIONS_PER_USER) return next; // 한도 초과 시 무시
  next[emoji] = [...(next[emoji] ?? []), uid];
  return next;
}
