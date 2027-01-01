/** 價格分布圖的計算：最便宜和最貴的少數幾筆併進兩端，中間才看得清楚 */
export type Bars = { low: number; high: number; bars: number[] };
export function priceBars(values: number[], step: number, count = 28): Bars | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b), at = (part: number) => sorted[Math.round((sorted.length - 1) * part)];
  const neat = (value: number) => Math.round(value * 10) / 10;
  const low = neat(Math.floor(at(.01) / step) * step);
  const high = neat(Math.max(low + step * 10, Math.ceil(at(.97) / step) * step));
  const bars = Array<number>(count).fill(0);
  for (const value of sorted) bars[Math.min(count - 1, Math.max(0, Math.floor((value - low) / (high - low) * count)))] += 1;
  return { low, high, bars };
}
/** 這個價格在圖上的位置，0 到 1 */
export const barPlace = ({ low, high }: Bars, value: number) => Math.min(1, Math.max(0, (value - low) / (high - low)));
