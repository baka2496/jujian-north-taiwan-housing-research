/** 尺上的一個點。ring：空心圓，代表現在就能申請的房子；saved：使用者記住的 */
export type Dot = { key: string; value: number; ring?: boolean; saved?: boolean };
export type Placed = { dot: Dot; value: number; row: number; height: number };

const quantile = (sorted: number[], part: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * part)))];

/** 一個畫面寬要放進多大的範圍：看中間九成的點，少數特別貴的要拖過去才看得到。螢幕寬就多看一點 */
export function rulerSpan(values: number[], minimum: number, width: number) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length ? quantile(sorted, .95) - quantile(sorted, .05) : 0;
  return Math.max(minimum, middle * 1.15) * Math.min(2, Math.max(1, width / 700));
}

/** 把點疊成一欄一欄。高度放不下就把點縮小，不會疊出畫面 */
export function stackDots(dots: Dot[], { perPixel, width, height }: { perPixel: number; width: number; height: number }) {
  const plain = dots.filter((dot) => !dot.ring).sort((a, b) => a.value - b.value), rings = dots.filter((dot) => dot.ring);
  const room = height - (rings.length ? 14 + 20 * Math.min(4, rings.length) : 0);
  let cell = Math.min(18, Math.max(11, width / 60));
  for (; cell > 2.5; cell -= .5) {
    const counts = new Map<number, number>();
    let tallest = 0;
    for (const { value } of plain) { const column = Math.floor(value / (cell * perPixel)), count = (counts.get(column) ?? 0) + 1; counts.set(column, count); tallest = Math.max(tallest, count); }
    if (tallest * cell <= room) break;
  }
  const step = cell * perPixel, columns = new Map<number, number>(), ringColumns = new Map<number, number>();
  const placed: Placed[] = plain.map((dot) => {
    const column = Math.floor(dot.value / step), row = (columns.get(column) ?? 0) + 1;
    columns.set(column, row);
    return { dot, value: (column + .5) * step, row, height: 0 };
  });
  for (const dot of rings) {
    // 空心圓放在附近最高的一欄上面，才不會被蓋住
    const column = Math.floor(dot.value / step), near = Math.ceil(9 / cell), group = Math.floor(dot.value / (20 * perPixel)), row = (ringColumns.get(group) ?? 0) + 1;
    ringColumns.set(group, row);
    let top = 0;
    for (let index = column - near; index <= column + near; index++) top = Math.max(top, columns.get(index) ?? 0);
    placed.push({ dot, value: dot.value, row, height: top });
  }
  return { cell, placed };
}

/** 刻度：大格約 90 像素一個，數字取 1、2、5 的整數倍 */
export function tickStep(span: number, width: number) {
  const raw = span / width * 90, power = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].find((times) => times * power >= raw)! * power;
}

/** 租約太多會擠成一片：由便宜到貴排好，每 each 份畫一個點，形狀不變 */
export function thinOut<T>(sorted: T[], most = 240): { each: number; items: T[] } {
  const each = [1, 2, 5, 10, 20, 50, 100].find((size) => sorted.length / size <= most) ?? 200;
  return { each, items: sorted.filter((_, index) => index % each === each >> 1) };
}
