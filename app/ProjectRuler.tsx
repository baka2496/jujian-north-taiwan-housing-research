"use client";

import { useMemo, useState } from 'react';
import Ruler from './Ruler';
import { QuoteReasons } from './AskingPrice';
import { checkQuote, median, type Quote, type QuoteProject, type SaleRecord } from './asking-price';

type Props = { project: QuoteProject; saved?: Quote; today: string; sales: SaleRecord[] | null | undefined; total: string | null };
const fields = [['asking', '總價'], ['area', '權狀'], ['parkingPrice', '價格'], ['floor', '幾']] as const;
const number = (value?: string) => { const parsed = Number(value?.replace(/,/g, '')); return value?.trim() && Number.isFinite(parsed) && parsed >= 0 ? parsed : null; };

/** 建案的尺：一個點是一筆成交，單位是每坪萬元。填業務開價，紅線就停在那個價格 */
export default function ProjectRuler({ project, saved, today, sales, total }: Props) {
  const [quote, setQuote] = useState<Quote>({ asking: saved?.asking, area: saved?.area, parkingPrice: saved?.parkingPrice, floor: saved?.floor });
  const [moved, setMoved] = useState<number | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const townhouse = project.building?.kind === 'townhouse';
  const dots = useMemo(() => (sales ?? []).map((sale, index) => ({ key: String(index), value: sale[3] })), [sales]);
  const middle = townhouse ? project.housePrice?.median : dots.length ? median(dots.map((dot) => dot.value)) : project.price?.median;
  if (!middle) return <p className="ruler-none">{project.priceEvidence?.statusLabel ?? '成交不足'}，沒有行情可以比。</p>;
  const result = checkQuote(quote, project, today, sales);
  const asking = number(quote.asking), area = number(quote.area), parking = number(quote.parkingPrice) ?? project.parking?.median ?? 0;
  const offered = result.status !== 'ready' || !asking ? null : townhouse ? asking : area ? (asking - parking) / area : null;
  const step = townhouse ? 10 : .1, value = Math.round((moved ?? offered ?? middle) / step) * step;
  const chosen = picked === null ? undefined : sales?.[Number(picked)];
  const within = dots.filter((dot) => dot.value <= value + 1e-9).length;
  const filled = Boolean(quote.asking?.trim() && (townhouse || quote.area?.trim()));
  const answer = chosen ? [chosen[0] ?? '日期不明', chosen[1] && `${chosen[1]} 樓`, chosen[2] && `${chosen[2]} 坪`, `每坪 ${chosen[3].toFixed(1)} 萬`].filter(Boolean).join('　')
    : filled && moved === null ? result.status === 'ready' ? result.headline : result.message
      : townhouse ? `透天整棟成交 ${project.housePrice!.count} 筆的中位數` : sales === undefined ? '讀取成交中…' : sales === null ? '成交沒有載入成功，請重新整理' : `${dots.length} 筆成交，${within} 筆在這個價格以內`;
  return <Ruler dots={dots} value={value} step={step} max={Math.max(middle * 1.8, value, ...dots.map((dot) => dot.value * 1.1))} minSpan={Math.max(townhouse ? middle : 10, offered === null ? 0 : Math.abs(offered - middle) * 2.6)} unit={townhouse ? '萬' : '萬／坪'} label={townhouse ? '整棟價格' : '每坪價格'} mark={offered} picked={picked} onPick={setPicked} onValue={(next) => setMoved(next)}>
    <p className="ruler-big" role="status">{answer}</p>
    <p className="ruler-quote">業務開{fields.filter(([key]) => !townhouse || key === 'asking').map(([key, hint]) => <label key={key}>{key === 'parkingPrice' && '車位'}<input inputMode="decimal" autoComplete="off" aria-label={{ asking: '業務開的總價（萬）', area: '權狀坪數，不含車位', parkingPrice: '其中車位價（萬），沒有填 0', floor: '樓層' }[key]} placeholder={hint} value={quote[key] ?? ''} onChange={(event) => { setQuote((old) => ({ ...old, [key]: event.target.value })); setMoved(null); setPicked(null); }} />{townhouse ? '萬' : { asking: '萬，', area: '坪，', parkingPrice: '萬，', floor: '樓' }[key]}</label>)}</p>
    {filled && result.status === 'ready' && moved === null && <details className="ruler-why"><summary>為什麼</summary><QuoteReasons result={result} /></details>}
    <p className="ruler-fine">歷史成交，不是開價{total && `。估計總價${total}`}</p>
  </Ruler>;
}
