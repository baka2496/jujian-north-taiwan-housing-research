"use client";

import { checkQuote, type Quote, type QuoteProject, type QuoteCheck, type SaleRecord } from './asking-price';

type Sales = SaleRecord[] | null | undefined;

/** 手機上日期不要從中間斷成兩行（曾經出現「2026-03-」換行「26」） */
export function DateText({ children }: { children: string }) {
  return children.split(/(\d{4}-\d{2}-\d{2})/).map((part, index) => index % 2 ? <span key={index} className="date-text">{part}</span> : part);
}

/** 為什麼這樣說：談價可以用的數字、要留意的事、拿來比的那幾筆成交 */
export function QuoteReasons({ result }: { result: Extract<QuoteCheck, { status: 'ready' }> }) {
  return <>
    <ul>{result.facts.map(fact => <li key={fact}><DateText>{fact}</DateText></li>)}</ul>
    <ul className="quote-cautions">{result.cautions.map(caution => <li key={caution}><DateText>{caution}</DateText></li>)}</ul>
    {result.comparables.length > 0 && <details className="quote-sales"><summary>看這 {result.comparables.length} 筆成交</summary>
      <div><table><thead><tr><th>成交日</th><th>樓層</th><th>坪數</th><th>每坪</th></tr></thead>
        <tbody>{[...result.comparables].reverse().map(([date, floor, area, unit], index) => <tr key={index}><td>{date}</td><td>{floor} 樓</td><td>{area === null ? '未確認' : `${area} 坪`}</td><td>{unit.toFixed(1)} 萬</td></tr>)}</tbody></table></div>
      <p>來源：內政部預售屋實價登錄。坪數與單價都不含車位。</p>
    </details>}
  </>;
}

/** 看屋紀錄裡的開價比較；和建案的尺共用同一個計算，數字才會一致 */
export function QuoteResult({ quote, project, today, sales }: { quote: Quote; project: QuoteProject; today: string; sales: Sales }) {
  const result = checkQuote(quote, project, today, sales);
  if (result.status !== 'ready') return <p className={`quote-result quote-${result.status}`} role="status">{result.message}</p>;
  return <div className={`quote-result quote-${result.level}`} role="status"><strong>{result.headline}</strong><details><summary>為什麼</summary><QuoteReasons result={result} /></details></div>;
}
