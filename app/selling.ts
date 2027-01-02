/**
 * 現在還在賣嗎。沒有官方的在售清單，所以看內政部的預售簽約和備查：
 * - active：最近還有人簽約，而且還沒賣完
 * - new：一年內備查，還沒有成交
 * - slow：半年到一年沒人簽約，但帳面上還有剩
 * - finished：兩年內完工，預售只賣掉不到七成，可能有餘屋
 * 前兩種預設列出；後兩種只能說「可能」，由使用者按「可能還有」才加進來。
 */
export type Selling = { level: 'active' | 'slow'; latest: string; sold: number } | { level: 'new'; declared: string } | { level: 'finished'; registered: string; sold: number };
type Source = {
  households: number; declaredDate: string | null; firstRegistrationDate: string | null;
  price: { count: number; latestDate: string | null } | null; priceEvidence: { statusLabel: string };
};
const ACTIVE_DAYS = 180, YEAR = 365;
/** 地主分到的戶別不會出現在預售簽約裡，所以「不確定」的兩種要剩得夠多才列 */
const SLOW_SOLD = 0.9, FINISHED_SOLD = 0.7;
/** 預售成交 2021 年 7 月起才全部要登錄，更早開賣的建案看起來會像沒賣掉 */
const COMPLETE_RECORDS_FROM = '2021-07-01';
export const isMaybe = (selling?: Selling) => selling?.level === 'slow' || selling?.level === 'finished';

export function sellingStatus(project: Source, asOf: string): Selling | null {
  const age = (date: string | null) => { const days = (Date.parse(asOf) - Date.parse(date ?? '')) / 86400000; return days >= 0 ? days : Infinity; };
  const { price, households, firstRegistrationDate: registered } = project;
  const sold = price?.count ?? 0, share = households > 0 ? sold / households : 0;
  // 只有安置住宅、親友等特殊交易，或同名分不出是哪一案
  const unclear = !price && /^(?:只有|同名)/u.test(project.priceEvidence.statusLabel);
  if (registered) {
    const likely = !unclear && households > 0 && share < FINISHED_SOLD && age(registered) <= YEAR * 2 && (project.declaredDate ?? '') >= COMPLETE_RECORDS_FROM;
    return likely ? { level: 'finished', registered, sold } : null;
  }
  if (!price) return !unclear && age(project.declaredDate) <= YEAR ? { level: 'new', declared: project.declaredDate! } : null;
  const quiet = age(price.latestDate);
  if (quiet <= ACTIVE_DAYS && share < 1) return { level: 'active', latest: price.latestDate!, sold };
  return quiet > ACTIVE_DAYS && quiet <= YEAR && share < SLOW_SOLD ? { level: 'slow', latest: price.latestDate!, sold } : null;
}

const month = (date: string) => `${Number(date.slice(0, 4))} 年 ${Number(date.slice(5, 7))} 月`;
export function sellingText(selling: Selling) {
  if (selling.level === 'new') return `${month(selling.declared)}備查 還沒有成交`;
  if (selling.level === 'finished') return `${month(selling.registered)}完工 可能有餘屋`;
  return `${month(selling.latest)}${selling.level === 'slow' ? '後沒人簽約 可能還有' : '有人簽約'}`;
}
/** 本站抓不到開價（售屋網站不准自動抓取），給一個搜尋連結讓人自己看 */
export const askingSearchUrl = (project: { name: string; city: string; district: string }) => `https://www.google.com/search?q=${encodeURIComponent(`${project.name} ${project.city}${project.district === project.city ? '' : project.district} 建案 開價`)}`;
