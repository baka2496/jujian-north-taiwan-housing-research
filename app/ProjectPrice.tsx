"use client";

import { useMemo, useState } from 'react';
import PriceBars from './PriceBars';
import { QuoteReasons } from './AskingPrice';
import { checkQuote, median, type Quote, type QuoteProject, type SaleRecord } from './asking-price';

type Props = { project: QuoteProject; saved?: Quote; today: string; sales: SaleRecord[] | null | undefined };
const fields = [['asking', '業務開的總價', '萬'], ['area', '權狀 不含車位', '坪'], ['parkingPrice', '其中車位', '萬'], ['floor', '樓層', '樓']] as const;
const number = (value?: string) => { const parsed = Number(value?.replace(/,/g, '')); return value?.trim() && Number.isFinite(parsed) && parsed >= 0 ? parsed : null; };

/** 每一筆成交落在哪個價格。填業務開價，就標出那個價格在哪裡 */
export default function ProjectPrice({ project, saved, today, sales }: Props) {
  const [quote, setQuote] = useState<Quote>({ asking: saved?.asking, area: saved?.area, parkingPrice: saved?.parkingPrice, floor: saved?.floor });
  const townhouse = project.building?.kind === 'townhouse';
  const units = useMemo(() => (sales ?? []).map((sale) => sale[3]), [sales]);
  const middle = townhouse ? project.housePrice?.median : units.length ? median(units) : project.price?.median;
  if (!middle) return <p className="price-none">{project.priceEvidence?.statusLabel ?? '成交不足'} 沒有行情可以比</p>;
  const result = checkQuote(quote, project, today, sales);
  const asking = number(quote.asking), area = number(quote.area), parking = number(quote.parkingPrice) ?? project.parking?.median ?? 0;
  const offered = result.status !== 'ready' || !asking ? null : townhouse ? asking : area ? (asking - parking) / area : null;
  const filled = Boolean(quote.asking?.trim() && (townhouse || quote.area?.trim()));
  return <section className="price-check">
    <h3>{townhouse ? `整棟 ${middle.toLocaleString('en-US')} 萬` : `每坪 ${middle.toFixed(1)} 萬`}</h3>
    <p>{townhouse ? `透天整棟成交 ${project.housePrice!.count} 筆的中間價` : sales === undefined ? '讀取成交中…' : sales === null ? '成交沒有載入成功 請重新整理' : `${units.length} 筆歷史成交的中間價 不是開價`}</p>
    {!townhouse && units.length > 2 && <PriceBars values={units} value={offered} step={.5} label="每坪價格" unit="萬" />}
    <details className="price-quote" open={filled || undefined}>
      <summary>業務開價貴不貴</summary>
      <div className="price-fields">{fields.filter(([key]) => !townhouse || key === 'asking').map(([key, name, unit]) => <label key={key}><span>{name}</span><input inputMode="decimal" autoComplete="off" value={quote[key] ?? ''} placeholder={key === 'parkingPrice' ? '沒有填 0' : ''} onChange={(event) => setQuote((old) => ({ ...old, [key]: event.target.value }))} /><small>{unit}</small></label>)}</div>
      {filled && <p className="price-answer" role="status">{result.status === 'ready' ? result.headline : result.message}</p>}
      {filled && result.status === 'ready' && <details><summary>為什麼</summary><QuoteReasons result={result} /></details>}
    </details>
    {!townhouse && sales && sales.length > 0 && <details className="quote-sales"><summary>看 {sales.length} 筆成交</summary><div><table><thead><tr><th>成交日</th><th>樓層</th><th>坪數</th><th>每坪</th></tr></thead>
      <tbody>{[...sales].sort((a, b) => (b[0] ?? '').localeCompare(a[0] ?? '')).map(([date, floor, size, unit], index) => <tr key={index}><td>{date ?? '未確認'}</td><td>{floor ? `${floor} 樓` : '未確認'}</td><td>{size === null ? '未確認' : `${size} 坪`}</td><td>{unit.toFixed(1)} 萬</td></tr>)}</tbody></table></div></details>}
  </section>;
}
