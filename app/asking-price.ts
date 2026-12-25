import { onlySpecialSales } from './catalogue.ts';
import { MIN_PRICE_SAMPLES, type ProjectFacts } from './decision.ts';

/** 使用者抄下的報價，單位都是萬、坪；欄位沿用看屋紀錄，存的是輸入框裡的文字 */
export type Quote = { asking?: string; area?: string; parkingPrice?: string; floor?: string };
/** 一筆成交：成交日、樓層（樓中樓或整棟為 null）、不含車位坪數、每坪萬元、特別條件（見 scripts/sale-records.mjs，沒有就省略） */
export type SaleRecord = [date: string | null, floor: number | null, area: number | null, unit: number, terms?: number];
export type QuoteProject = Omit<ProjectFacts, 'price'> & {
  price?: { median: number; low: number; count: number; high?: number; earliestDate?: string | null; latestDate?: string | null } | null;
};
export type QuoteLevel = 'record' | 'higher' | 'similar' | 'lower';
export type QuoteCheck =
  | { status: 'incomplete' | 'no-sales' | 'suspicious' | 'loading' | 'unavailable'; message: string }
  | { status: 'ready'; level: QuoteLevel; difference: number; headline: string; short: string; facts: string[]; cautions: string[]; comparables: SaleRecord[] };

// 差距在成交行情的 3% 以內視為差不多：用真實成交回測，和相近樓層比本來就會有這麼大的誤差。
export const SIMILAR_RATIO = 0.03;
// 換算後離成交中位數太遠，多半是單位或欄位填錯（例如把「元」填成「萬」），先請使用者核對，不下結論。
const SUSPICIOUS_RATIO = 2.5;
export const STALE_DAYS = 365;
// 上下 3 層、坪數差兩成以內、最近 10 筆。拿官方成交回測過：誤差中位數約 25 萬，和全案中位數比則約 40 萬。
export const FLOOR_RANGE = 3;
export const AREA_RATIO = 0.2;
export const MAX_COMPARABLES = 10;
const parkingScope = { project: '本案', district: '同區', city: '同縣市' } as const;

const money = (value: number) => new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 0 }).format(Math.round(value));
const one = (value: number) => String(Math.round(value * 10) / 10);
const positive = (value?: string) => {
  const number = Number(value);
  return value?.trim() && Number.isFinite(number) && number > 0 ? number : null;
};
const period = (from?: string | null, to?: string | null) => (!to ? '' : from && from !== to ? `（${from} 到 ${to}）` : `（${to}）`);
export const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86400000;
export const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
};
const farFrom = (value: number, reference: number) => value > reference * SUSPICIOUS_RATIO || value < reference / SUSPICIOUS_RATIO;

function verdict(difference: number, base: number, aboveRecord: boolean, reference: string): { level: QuoteLevel; headline: string; short: string } {
  if (Math.abs(difference) <= base * SIMILAR_RATIO) return { level: 'similar', headline: `和${reference}差不多`, short: `開價和${reference}差不多` };
  const text = `比${reference}${difference > 0 ? '貴' : '便宜'}約 NT$${money(Math.abs(difference))} 萬`;
  return { level: difference < 0 ? 'lower' : aboveRecord ? 'record' : 'higher', headline: text, short: `開價${text}` };
}

/** lowest 是同樣條件裡最低的每坪單價：近一年滿 3 筆就看整年；不滿就只看最近 10 筆，不拿多年前的早鳥價當現在的低價 */
export type Comparables = { records: SaleRecord[]; sameFloor: boolean; sameArea: boolean; lowest: number };
/**
 * 找出能拿來比的成交，依序放寬：樓層與坪數都相近 → 只有樓層相近 → 只有坪數相近 → 其餘成交；都不到 3 筆回傳 null。
 * 不能直接用全案中位數：它混了不同坪數，會把正常的開價說成貴兩百多萬；也混了一樓，有建案因此差到三百多萬。
 * 一樓常附店面或庭院，單價和樓上差很多（混著比誤差約 140 萬），所以一樓只和一樓比，其他樓層也不拿一樓來比。
 */
export function comparableSales(sales: SaleRecord[], floor: number | null, area: number, today: string): Comparables | null {
  const usable = sales.filter(([date, level]) => date && date <= today && level !== null && (floor === 1 ? level === 1 : level > 1));
  const near = floor ? usable.filter(([, level]) => Math.abs(level! - floor) <= FLOOR_RANGE) : [];
  const similar = (records: SaleRecord[]) => records.filter(([, , size]) => size !== null && Math.abs(size - area) <= area * AREA_RATIO + 1e-9);
  const steps: Omit<Comparables, 'lowest'>[] = [
    { records: similar(near), sameFloor: true, sameArea: true },
    { records: near, sameFloor: true, sameArea: false },
    { records: similar(usable), sameFloor: false, sameArea: true },
    { records: usable, sameFloor: false, sameArea: false },
  ];
  const step = steps.find(({ records }) => records.length >= MIN_PRICE_SAMPLES);
  if (!step) return null;
  const recent = step.records.filter(([date]) => daysBetween(date!, today) <= STALE_DAYS);
  const enough = recent.length >= MIN_PRICE_SAMPLES;
  const records = [...(enough ? recent : step.records)].sort((x, y) => x[0]!.localeCompare(y[0]!)).slice(-MAX_COMPARABLES);
  return { ...step, records, lowest: Math.min(...(enough ? recent : records).map(record => record[3])) };
}

/**
 * 把業務的開價換成「比本案政府登錄成交貴或便宜多少錢」。
 * 官方的每坪單價已經扣掉車位的價格與坪數，所以開價也要先扣車位，再除以不含車位的權狀坪數，兩邊才能比。
 * 比較對象由 comparableSales 挑選，挑不到就不下結論。sales：undefined 表示還在下載，null 表示下載失敗。
 */
export function checkQuote(quote: Quote, project: QuoteProject, today: string, sales: SaleRecord[] | null | undefined): QuoteCheck {
  const { price, housePrice, parking } = project;
  const townhouse = project.building?.kind === 'townhouse';
  const samples = (townhouse ? housePrice?.count : price?.count) ?? 0;
  if (onlySpecialSales(project)) return { status: 'no-sales', message: `本案${project.priceEvidence!.statusLabel}，價格和一般買方買住宅不同，不能拿來判斷開價高低。` };
  if (samples < MIN_PRICE_SAMPLES) return { status: 'no-sales', message: `本案政府登錄的成交不到 ${MIN_PRICE_SAMPLES} 筆，還不能判斷開價高低。` };

  const asking = positive(quote.asking);
  if (townhouse && housePrice) {
    const latest = price?.latestDate;
    const stale = Boolean(latest) && daysBetween(latest!, today) > STALE_DAYS;
    // 只有舊成交時，標題就要寫出年份，不能讓人以為是跟現在的行情比
    const reference = stale ? ` ${latest!.slice(0, 4)} 年以前的舊成交` : '成交中位數';
    if (!asking) return { status: 'incomplete', message: '填入開價，就能和本案透天的整棟成交價比較。' };
    if (farFrom(asking, housePrice.median)) return { status: 'suspicious', message: `本案透天成交中位數約 ${money(housePrice.median)} 萬，和你填的 ${money(asking)} 萬差很多。請確認單位是「萬元」。` };
    const difference = asking - housePrice.median;
    return {
      status: 'ready', difference, ...verdict(difference, housePrice.median, false, reference),
      facts: [`本案透天整棟成交 ${housePrice.count} 筆，中位數約 ${money(housePrice.median)} 萬${period(price?.earliestDate, latest)}。`],
      comparables: [],
      cautions: [...(stale ? [`最近一筆成交在 ${latest}，已超過一年，行情可能已經不同。`] : []), ...(samples < 10 ? [`只有 ${samples} 筆成交，參考性較低。`] : []), '透天每戶的地坪和建坪不同，這裡只比整棟總價，要再核對坪數。'],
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
  const floor = positive(quote.floor);
  if (quote.floor?.trim() && !Number.isInteger(floor)) return { status: 'incomplete', message: '樓層請填整數，例如 8。' };
  if (sales === undefined) return { status: 'loading', message: '正在讀取本案的逐筆成交…' };
  // 不退回全案中位數：坪數不同時可能差兩百多萬，寧可先不給答案
  if (sales === null) return { status: 'unavailable', message: '成交紀錄沒有載入成功，暫時不能比較開價。重新整理後可以再試。' };

  const matched = comparableSales(sales, floor, area, today);
  if (!matched) return { status: 'no-sales', message: floor === 1
    ? `本案 1 樓的成交不到 ${MIN_PRICE_SAMPLES} 筆。1 樓常附庭院或店面，單價和樓上差很多，不能拿樓上的成交來比。`
    : `本案 2 樓以上能拿來比的成交不到 ${MIN_PRICE_SAMPLES} 筆，還不能判斷開價高低。` };
  const near = describeComparables(matched, floor === 1, today);
  // 和實際拿來比的成交核對；用全案中位數的話，銷售多年、已經漲價的建案會把合理開價當成填錯
  if (farFrom(unit, near.median)) return { status: 'suspicious', message: `換算後每坪 ${one(unit)} 萬，和${near.reference.trim()}每坪 ${one(near.median)} 萬差很多。請確認單位是「萬元」，坪數是「權狀坪」。` };
  const expected = near.median * area;
  const difference = asking - parkingPrice - expected;
  const aboveRecord = price.high !== undefined && unit > price.high;
  const cautions = [...near.cautions];
  if (floor && !matched.sameFloor) cautions.push(`本案 ${floor} 樓上下 ${FLOOR_RANGE} 層的成交不到 ${MIN_PRICE_SAMPLES} 筆，所以改和其他樓層的成交比。`);
  if (typed === null) cautions.push(`你沒有填車位價，先用${parkingScope[parking!.basis]}車位成交中位數 ${money(parkingPrice)} 萬計算；填入實際車位價會更準。`);
  if (project.building?.kind === 'mixed') cautions.push('本案同時有大樓和透天，單價可能混在一起。');
  if (!floor) cautions.push('還沒算進樓層。填入樓層，就會改和相近樓層的成交比。');
  cautions.push(`${matched.sameFloor || !floor ? '' : '樓層、'}面向、格局和裝潢也會影響價格，這裡沒有算進去。`);
  return {
    status: 'ready', difference, comparables: matched.records, ...verdict(difference, expected, aboveRecord, near.reference),
    facts: [
      `這一戶${parkingPrice > 0 ? '扣掉車位後，' : ''}每坪約 ${one(unit)} 萬。`,
      near.fact,
      ...(aboveRecord ? ['這個開價的單價，比本案每一筆登錄成交都高。'] : []),
      `照這個中位數換算，同樣坪數${parkingPrice > 0 ? '含車位' : ''}約 ${money(expected + parkingPrice)} 萬。`,
      `全案 ${price.count} 筆成交的中位數是每坪 ${one(price.median)} 萬，但混了不同坪數和樓層。`,
    ],
    cautions,
  };
}

/** 把挑出來的成交寫成一句話；標題與提醒要跟著這批成交的日期走，不能沿用全案的日期 */
function describeComparables({ records, sameFloor, sameArea }: Comparables, groundFloor: boolean, today: string) {
  const units = records.map(record => record[3]);
  const floors = records.map(record => record[1]!);
  const [low, high] = [Math.min(...floors), Math.max(...floors)];
  const [oldest, latest] = [records[0][0]!, records.at(-1)![0]!];
  const stale = daysBetween(latest, today) > STALE_DAYS;
  const allRecent = daysBetween(oldest, today) <= STALE_DAYS;
  const where = groundFloor ? '同為 1 樓' : sameFloor ? '相近樓層' : sameArea ? '坪數相近' : '不同坪數';
  const middle = median(units);
  return {
    median: middle,
    reference: stale ? ` ${latest.slice(0, 4)} 年以前${where}的舊成交` : `${where}的${allRecent ? '近期' : ''}成交`,
    fact: `本案 ${low === high ? low : `${low} 到 ${high}`} 樓${sameArea ? '、坪數相近' : ''}的最近 ${records.length} 筆成交，中位數每坪 ${one(middle)} 萬，最低 ${one(Math.min(...units))}、最高 ${one(Math.max(...units))} 萬${period(oldest, latest)}。`,
    cautions: [
      ...(stale ? [`${where}的最近一筆成交在 ${latest}，已超過一年，行情可能已經不同。`] : allRecent ? [] : ['這幾筆有些已超過一年，行情可能已經不同。']),
      ...(records.length < 5 ? [`${where}的成交只有 ${records.length} 筆，參考性較低。`] : []),
      ...(sameArea ? [] : [`坪數相近的成交不到 ${MIN_PRICE_SAMPLES} 筆，這裡也算進了不同坪數的成交。`]),
    ],
  };
}
