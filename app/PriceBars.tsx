"use client";

import { useMemo, type CSSProperties } from 'react';
import { barPlace, priceBars } from './price-bars';

type Props = { values: number[]; value: number | null; step: number; label: string; unit: string; onValue?: (value: number, done: boolean) => void };
/** 直條是有多少筆在這個價格。給 onValue 就能拖動；沒給就只標出位置 */
export default function PriceBars({ values, value, step, label, unit, onValue }: Props) {
  const chart = useMemo(() => priceBars(values, step), [values, step]);
  if (!chart) return null;
  const place = value === null ? null : barPlace(chart, value), tallest = Math.max(...chart.bars);
  return <div className="bars">
    <div className="bars-chart" aria-hidden="true">{chart.bars.map((count, index) => <i key={index} data-in={place === null || (index + .5) / chart.bars.length <= place || undefined} style={{ '--tall': count ? Math.max(.06, count / tallest) : 0 } as CSSProperties} />)}{!onValue && place !== null && <b style={{ left: `${place * 100}%` }} />}</div>
    {onValue && value !== null && <input type="range" aria-label={label} aria-valuetext={`${value.toLocaleString('en-US')} ${unit}`} min={chart.low} max={chart.high} step={step} value={Math.min(chart.high, Math.max(chart.low, value))}
      onChange={(event) => onValue(Number(event.target.value), false)} onPointerUp={(event) => onValue(Number(event.currentTarget.value), true)} onKeyUp={(event) => onValue(Number(event.currentTarget.value), true)} />}
    <p><span>{chart.low.toLocaleString('en-US')} {unit}</span><span>{chart.high.toLocaleString('en-US')} {unit}</span></p>
  </div>;
}
