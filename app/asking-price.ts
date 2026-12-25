import { MIN_PRICE_SAMPLES, type ProjectFacts } from './decision.ts';

/** 使用者抄下的報價，單位都是萬、坪；欄位沿用看屋紀錄，存的是輸入框裡的文字 */
export type Quote = { asking?: string; area?: string; parkingPrice?: string };
export type QuoteProject = Omit<ProjectFacts, 'price'> & {
  price?: { median: number; low: number; count: number; high?: number; earliestDate?: string | null; latestDate?: string | null } | null;
};
export type QuoteLevel = 'record' | 'higher' | 'similar' | 'lower';
export type QuoteCheck =
  | { status: 'incomplete' | 'no-sales' | 'suspicious'; message: string }
  | { status: 'ready'; level: QuoteLevel; difference: number; headline: string; short: string; facts: string[]; cautions: string[] };

// 差距在成交行情的 3% 以內視為差不多：同一個建案不同樓層的差價通常就超過這個幅度。
export const SIMILAR_RATIO = 0.03;
// 換算後離成交中位數太遠，多半是單位或欄位填錯（例如把「元」填成「萬」），先請使用者核對，不下結論。
const SUSPICIOUS_RATIO = 2.5;
const STALE_DAYS = 365;
const parkingScope = { project: '本案', district: '同區', city: '同縣市' } as const;

const money = (value: number) => new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 0 }).format(Math.round(value));
const one = (value: number) => String(Math.round(value * 10) / 10);
const positive = (value?: string) => {
  const number = Number(value);
  return value?.trim() && Number.isFinite(number) && number > 0 ? number : null;
};
const period = (from?: string | null, to?: string | null) => (!to ? '' : from && from !== to ? `（${from} 到 ${to}）` : `（${to}）`);
const farFrom = (value: number, reference: number) => value > reference * SUSPICIOUS_RATIO || value < reference / SUSPICIOUS_RATIO;

function verdict(difference: number, base: number, aboveRecord: boolean, reference: string): { level: QuoteLevel; headline: string; short: string } {
  if (Math.abs(difference) <= base * SIMILAR_RATIO) return { level: 'similar', headline: `和${reference}差不多`, short: `開價和${reference}差不多` };
  const text = `比${reference}${difference > 0 ? '貴' : '便宜'}約 NT$${money(Math.abs(difference))} 萬`;
  return { level: difference < 0 ? 'lower' : aboveRecord ? 'record' : 'higher', headline: text, short: `開價${text}` };
}

/**
 * 把業務的開價換成「比本案政府登錄成交貴或便宜多少錢」。
 * 官方的每坪單價已經扣掉車位的價格與坪數，所以開價也要先扣車位，再除以不含車位的權狀坪數，兩邊才能比。
 */
export function checkQuote(quote: Quote, project: QuoteProject, today: string): QuoteCheck {
  const { price, housePrice, parking } = project;
  const townhouse = project.building?.kind === 'townhouse';
  const samples = (townhouse ? housePrice?.count : price?.count) ?? 0;
  if (samples < MIN_PRICE_SAMPLES) return { status: 'no-sales', message: `本案政府登錄的成交不到 ${MIN_PRICE_SAMPLES} 筆，還不能判斷開價高低。` };

  const asking = positive(quote.asking);
  const latest = price?.latestDate;
  const dates = period(price?.earliestDate, latest);
  const cautions: string[] = [];
  const stale = Boolean(latest) && (Date.parse(today) - Date.parse(latest!)) / 86400000 > STALE_DAYS;
  // 只有舊成交時，標題就要寫出年份，不能讓人以為是跟現在的行情比
  const reference = stale ? ` ${latest!.slice(0, 4)} 年以前的舊成交` : '成交中位數';
  if (stale) cautions.push(`最近一筆成交在 ${latest}，已超過一年，行情可能已經不同。`);
  if (samples < 10) cautions.push(`只有 ${samples} 筆成交，參考性較低。`);

  if (townhouse && housePrice) {
    if (!asking) return { status: 'incomplete', message: '填入開價，就能和本案透天的整棟成交價比較。' };
    if (farFrom(asking, housePrice.median)) return { status: 'suspicious', message: `本案透天成交中位數約 ${money(housePrice.median)} 萬，和你填的 ${money(asking)} 萬差很多。請確認單位是「萬元」。` };
    const difference = asking - housePrice.median;
    return {
      status: 'ready', difference, ...verdict(difference, housePrice.median, false, reference),
      facts: [`本案透天整棟成交 ${housePrice.count} 筆，中位數約 ${money(housePrice.median)} 萬${dates}。`],
      cautions: [...cautions, '透天每戶的地坪和建坪不同，這裡只比整棟總價，要再核對坪數。'],
    };
  }

  if (!price) return { status: 'no-sales', message: '本案沒有可以比較的成交單價。' };
  const area = positive(quote.area);
  if (!asking || !area) return { status: 'incomplete', message: '填入開價和權狀坪數，就能和本案的成交紀錄比較。' };
  // 車位價空白時用成交行情代替並寫明；填 0 代表這一戶不含車位
  const typed = quote.parkingPrice?.trim() ? Number(quote.parkingPrice) : null;
  if (typed !== null && !(Number.isFinite(typed) && typed >= 0)) return { status: 'incomplete', message: '車位價請填數字；沒有車位就填 0。' };
  if (typed === null && !parking) return { status: 'incomplete', message: '請填車位價；沒有車位就填 0。' };
  const parkingPrice = typed ?? parking!.median;
  if (parkingPrice >= asking) return { status: 'suspicious', message: '車位價不會比總價高，請確認兩個數字有沒有填反。' };

  const unit = (asking - parkingPrice) / area;
  if (farFrom(unit, price.median)) return { status: 'suspicious', message: `換算後每坪 ${one(unit)} 萬，和成交中位數每坪 ${one(price.median)} 萬差很多。請確認單位是「萬元」，坪數是「權狀坪」。` };
  const expected = price.median * area;
  const difference = asking - parkingPrice - expected;
  const aboveRecord = price.high !== undefined && unit > price.high;
  if (typed === null) cautions.push(`你沒有填車位價，先用${parkingScope[parking!.basis]}車位成交中位數 ${money(parkingPrice)} 萬計算；填入實際車位價會更準。`);
  if (project.building?.kind === 'mixed') cautions.push('本案同時有大樓和透天，單價可能混在一起。');
  cautions.push('樓層、面向和裝潢也會影響價格，這裡沒有算進去。');
  return {
    status: 'ready', difference, ...verdict(difference, expected, aboveRecord, reference),
    facts: [
      `這一戶${parkingPrice > 0 ? '扣掉車位後，' : ''}每坪約 ${one(unit)} 萬。`,
      `本案 ${price.count} 筆成交，中位數每坪 ${one(price.median)} 萬${price.high === undefined ? '' : `，最低 ${one(price.low)}、最高 ${one(price.high)} 萬`}${dates}。`,
      ...(aboveRecord ? ['這個開價的單價，比本案每一筆登錄成交都高。'] : []),
      `照中位數換算，同樣坪數${parkingPrice > 0 ? '含車位' : ''}約 ${money(expected + parkingPrice)} 萬。`,
    ],
    cautions,
  };
}
