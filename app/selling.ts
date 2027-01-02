/**
 * 現在還在賣嗎。沒有官方的在售清單，所以看內政部的預售簽約：最近還有人簽約，而且還沒賣完，就當作還在賣。
 * 完工登記之後不會再有預售簽約，看不出還剩多少，不列入。
 */
export type Selling = { level: 'active'; latest: string; sold: number } | { level: 'new'; declared: string };
type Source = {
  households: number; declaredDate: string | null; firstRegistrationDate: string | null;
  price: { count: number; latestDate: string | null } | null; priceEvidence: { statusLabel: string };
};
export const SELLING_DAYS = 180;
/** 地主分到的戶別不會出現在預售簽約裡，賣到九成就當作差不多賣完 */
export const SOLD_OUT_RATIO = 0.9;

export function sellingStatus(project: Source, asOf: string): Selling | null {
  if (project.firstRegistrationDate) return null;
  const recent = (date: string | null) => { const days = (Date.parse(asOf) - Date.parse(date ?? '')) / 86400000; return days >= 0 && days <= SELLING_DAYS; };
  const { price } = project;
  if (price) {
    if (!price.latestDate || !recent(price.latestDate)) return null;
    if (project.households > 0 && price.count / project.households >= SOLD_OUT_RATIO) return null;
    return { level: 'active', latest: price.latestDate, sold: price.count };
  }
  // 只有安置住宅、親友等特殊交易的不算剛開賣
  if (project.priceEvidence.statusLabel.startsWith('只有') || !recent(project.declaredDate)) return null;
  return { level: 'new', declared: project.declaredDate! };
}

const month = (date: string) => `${Number(date.slice(5, 7))} 月`;
export const sellingText = (selling: Selling) => selling.level === 'active' ? `${month(selling.latest)}有人簽約` : `${month(selling.declared)}備查 還沒有成交`;
/** 本站抓不到開價（售屋網站不准自動抓取），給一個搜尋連結讓人自己看 */
export const askingSearchUrl = (project: { name: string; city: string; district: string }) => `https://www.google.com/search?q=${encodeURIComponent(`${project.name} ${project.city}${project.district === project.city ? '' : project.district} 建案 開價`)}`;
