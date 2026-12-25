"use client";

import { DateText } from './AskingPrice';
import type { SaleRecord } from './asking-price';
import type { Project } from './site-data';
import { explainPriceChange, noChangeReason, priceChangeText } from './price-change';

const wan = (value: number) => new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 0 }).format(Math.round(value));
const SHOWN = 20;

/** 詳細頁：同樣的房子和以前比。標題用清單那一份結果，明細下載失敗時仍然看得到結論 */
export default function PriceChangePanel({ project, sales, today }: { project: Project; sales: SaleRecord[] | null | undefined; today: string }) {
  const change = project.priceChange;
  const detail = change && sales ? explainPriceChange(sales, today) : null;
  const pairs = detail ? [...detail.pairs].reverse() : [];
  return <section className="quote-check" aria-labelledby="change-heading">
    <h4 id="change-heading">同樣的房子，比以前便宜還是貴？</h4>
    {!change ? <p className="change-empty">{noChangeReason(project)}，所以看不出變便宜或變貴。</p>
      : <div className={`quote-result change-${change.level}`}>
        <span>近一年成交的房子</span>
        <strong>{priceChangeText(change)}</strong>
        {!detail && <p>{sales === null ? '逐筆成交沒有載入成功，暫時看不到明細。重新整理後可以再試。' : '正在讀取逐筆成交…'}</p>}
        {detail && <>
          <h4>怎麼看出來的</h4>
          <ul>{detail.facts.map(fact => <li key={fact}><DateText>{fact}</DateText></li>)}</ul>
          <h4>先留意</h4>
          <ul className="quote-cautions">{detail.cautions.map(caution => <li key={caution}><DateText>{caution}</DateText></li>)}</ul>
        </>}
      </div>}
    {pairs.length > 0 && <details className="quote-sales change-sales"><summary>看每一筆怎麼比</summary>
      <div><table><thead><tr><th>成交日</th><th>樓層</th><th>坪數</th><th>成交價</th><th>以前</th></tr></thead>
        <tbody>{pairs.slice(0, SHOWN).map(({ sale: [date, floor, area, price], unit }, index) => <tr key={index}><td>{date}</td><td>{floor}</td><td>{area}</td><td>{wan(price * area!)}</td><td>{wan(unit * area!)}</td></tr>)}</tbody></table></div>
      <p>{pairs.length > SHOWN ? `只列最近 ${SHOWN} 筆，全部 ${pairs.length} 筆都有算進去。` : ''}「以前」是半年以前、坪數差 3% 以內、樓層上下 3 層的最近 5 筆（同一天的一起算），取中位數換算成同樣坪數。價格單位是萬元，都不含車位。來源：內政部預售屋實價登錄。</p>
    </details>}
  </section>;
}
