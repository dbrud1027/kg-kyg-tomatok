/**
 * 묶어보내기 이미지 그리드 레이아웃.
 * 한 줄 최대 3장, 나머지가 1장이 되면 마지막 두 줄을 2+2로 나눠 빈칸 없이 채운다.
 *  1 → [1]  2 → [2]  3 → [3]  4 → [2,2]  5 → [3,2]  6 → [3,3]
 *  7 → [3,2,2]  8 → [3,3,2]  9 → [3,3,3]  10 → [3,3,2,2] ...
 */
export function gridRows(n: number): number[] {
  if (n <= 0) return [];
  if (n <= 3) return [n];
  if (n === 4) return [2, 2];
  const rows: number[] = [];
  let rest = n;
  while (rest > 0) {
    if (rest === 4) {
      rows.push(2, 2);
      break;
    }
    if (rest === 2) {
      rows.push(2);
      break;
    }
    rows.push(3);
    rest -= 3;
    if (rest === 1) {
      // 3 + 1 → 2 + 2 로 재분배
      rows[rows.length - 1] = 2;
      rows.push(2);
      break;
    }
  }
  return rows;
}

/** 단일 이미지 표시 크기 (최대 폭/높이 안에서 비율 유지) */
export function fitSize(w: number, h: number, maxW = 240, maxH = 320): { w: number; h: number } {
  if (!w || !h) return { w: maxW, h: maxW };
  const r = Math.min(maxW / w, maxH / h, 1);
  return { w: Math.round(w * r), h: Math.round(h * r) };
}
