"use client";

import { useState } from 'react';
import { checkQuote, type Quote, type QuoteProject, type SaleRecord } from './asking-price';

type Sales = SaleRecord[] | null | undefined;

/** 手機上日期不要從中間斷成兩行（曾經出現「2026-03-」換行「26」） */
export function DateText({ children }: { children: string }) {
  return children.split(/(\d{4}-\d{2}-\d{2})/).map((part, index) => index % 2 ? <span key={index} className="date-text">{part}</span> : part);
}

/** 開價和成交紀錄的比較結果；看屋紀錄與詳細頁共用，數字才會一致 */
export function QuoteResult({ quote, project, today, sales }: { quote: Quote; project: QuoteProject; today: string; sales: Sales }) {
  const result = checkQuote(quote, project, today, sales);
  if (result.status !== 'ready') return <p className={`quote-result quote-${result.status}`} role="status">{result.message}</p>;
  return <><div className={`quote-result quote-${result.level}`} role="status">
    <span>這個開價</span>
    <strong>{result.headline}</strong>
    <h4>談價時可以拿出來的數字</h4>
    <ul>{result.facts.map(fact => <li key={fact}><DateText>{fact}</DateText></li>)}</ul>
    <h4>先留意</h4>
    <ul className="quote-cautions">{result.cautions.map(caution => <li key={caution}><DateText>{caution}</DateText></li>)}</ul>
  </div>
    {result.comparables.length > 0 && <details className="quote-sales"><summary>看這 {result.comparables.length} 筆成交</summary>
      <div><table><thead><tr><th>成交日</th><th>樓層</th><th>坪數</th><th>每坪</th></tr></thead>
        <tbody>{[...result.comparables].reverse().map(([date, floor, area, unit], index) => <tr key={index}><td>{date}</td><td>{floor} 樓</td><td>{area === null ? '未確認' : `${area} 坪`}</td><td>{unit.toFixed(1)} 萬</td></tr>)}</tbody></table></div>
      <p>來源：內政部預售屋實價登錄。坪數與單價都不含車位。</p>
    </details>}
  </>;
}

const fields = [
  ['asking', '開價總價', '萬元', '例如 1980'],
  ['area', '權狀坪數，不含車位', '坪', '例如 32.5'],
  ['parkingPrice', '其中車位價，沒有填 0', '萬元', '不知道可空白'],
  ['floor', '樓層', '樓', '例如 8'],
] as const;

/** 詳細頁的試算：抄下業務報價就能比，不必先建立看屋紀錄 */
export default function AskingPrice({ project, saved, today, sales }: { project: QuoteProject; saved?: Quote; today: string; sales: Sales }) {
  const [quote, setQuote] = useState<Quote>({ asking: saved?.asking, area: saved?.area, parkingPrice: saved?.parkingPrice, floor: saved?.floor });
  const townhouse = project.building?.kind === 'townhouse';
  const enoughSales = checkQuote({}, project, today, null).status !== 'no-sales';
  return <section className="quote-check" aria-labelledby="quote-heading">
    <h4 id="quote-heading">業務開多少？看看貴多少錢</h4>
    {enoughSales && <div className="quote-fields">{fields.filter(([key]) => !townhouse || key === 'asking').map(([key, label, unit, placeholder]) => <label key={key}><span>{label}</span><div><input type="number" inputMode="decimal" min="0" step="any" placeholder={placeholder} value={quote[key] ?? ''} onChange={event => setQuote(value => ({ ...value, [key]: event.target.value }))} /><small>{unit}</small></div></label>)}</div>}
    <QuoteResult quote={quote} project={project} today={today} sales={sales} />
    {enoughSales && <p className="quote-hint">{saved?.asking ? '已帶入你的看屋紀錄；在這裡修改只是試算，不會存回去。' : '這裡只是試算，不會保存。要留下來，請到建案卡片按「記錄看屋」。'}</p>}
  </section>;
}
