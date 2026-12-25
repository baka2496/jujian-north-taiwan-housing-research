"use client";

import { useState } from 'react';
import { checkQuote, type Quote, type QuoteProject } from './asking-price';

/** 開價和成交紀錄的比較結果；看屋紀錄與詳細頁共用，數字才會一致 */
export function QuoteResult({ quote, project, today }: { quote: Quote; project: QuoteProject; today: string }) {
  const result = checkQuote(quote, project, today);
  if (result.status !== 'ready') return <p className={`quote-result quote-${result.status}`} role="status">{result.message}</p>;
  return <div className={`quote-result quote-${result.level}`} role="status">
    <span>這個開價</span>
    <strong>{result.headline}</strong>
    <h4>談價時可以拿出來的數字</h4>
    <ul>{result.facts.map(fact => <li key={fact}>{fact}</li>)}</ul>
    <h4>先留意</h4>
    <ul className="quote-cautions">{result.cautions.map(caution => <li key={caution}>{caution}</li>)}</ul>
  </div>;
}

const fields = [
  ['asking', '開價總價', '萬元', '例如 1980'],
  ['area', '權狀坪數，不含車位', '坪', '例如 32.5'],
  ['parkingPrice', '其中車位價，沒有填 0', '萬元', '不知道可空白'],
] as const;

/** 詳細頁的試算：抄下業務報價就能比，不必先建立看屋紀錄 */
export default function AskingPrice({ project, saved, today }: { project: QuoteProject; saved?: Quote; today: string }) {
  const [quote, setQuote] = useState<Quote>({ asking: saved?.asking, area: saved?.area, parkingPrice: saved?.parkingPrice });
  const townhouse = project.building?.kind === 'townhouse';
  const enoughSales = checkQuote({}, project, today).status !== 'no-sales';
  return <section className="quote-check" aria-labelledby="quote-heading">
    <h4 id="quote-heading">業務開多少？看看貴多少錢</h4>
    {enoughSales && <div className="quote-fields">{fields.filter(([key]) => !townhouse || key === 'asking').map(([key, label, unit, placeholder]) => <label key={key}><span>{label}</span><div><input type="number" inputMode="decimal" min="0" step="any" placeholder={placeholder} value={quote[key] ?? ''} onChange={event => setQuote(value => ({ ...value, [key]: event.target.value }))} /><small>{unit}</small></div></label>)}</div>}
    <QuoteResult quote={quote} project={project} today={today} />
    {enoughSales && <p className="quote-hint">{saved?.asking ? '已帶入你的看屋紀錄；在這裡修改只是試算，不會存回去。' : '這裡只是試算，不會保存。要留下來，請到建案卡片按「記錄看屋」。'}</p>}
  </section>;
}
