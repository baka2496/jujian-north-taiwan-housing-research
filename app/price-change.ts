import { daysBetween, FLOOR_RANGE, median, SIMILAR_RATIO, STALE_DAYS, type SaleRecord } from './asking-price.ts';
import { MIN_PRICE_SAMPLES } from './decision.ts';

/** 同樣的房子現在比以前便宜還是貴；amount 是每戶差多少萬（不含車位，便宜是負的），agree 是方向一致的筆數 */
export type PriceChange = { level: 'cheaper' | 'same' | 'dearer'; amount: number; count: number; agree: number };
/** 近一年的一筆成交，和它以前的同樣房子；unit 是以前那幾筆的每坪中位數 */
export type PricePair = { sale: SaleRecord; before: SaleRecord[]; unit: number; difference: number };

// 隔半年以上才算「以前」：同一批開賣的房子互相比，看不出後來有沒有調價。
const GAP_DAYS = 180;
// 坪數差 3% 以內（至少 0.3 坪）視為同樣大小，通常就是同一種戶型。
const SAME_AREA = 0.03;
// 以前的成交只取最近 5 筆：銷售多年的建案，要和最近一次的價格比，不是和剛開賣時比。
// 同一天的要一起算：開賣日常有十幾筆，只挑其中 5 筆會固定挑到樓層高、單價高的，誤以為後來變便宜。
const MAX_BEFORE = 5;
// 差距超過 3%，而且四分之三以上的成交方向一致才下結論；不到 5 筆就要全部一致。
// 拿同一段時間的成交隨機分兩組驗算（本來就不該有漲跌），誤判約 2%；只看差多少錢會到 17%。
const AGREE_RATIO = 0.75;
const FEW = 5;

const money = (value: number) => new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 0 }).format(Math.round(Math.abs(value)));
const terms = (record: SaleRecord) => record[4] ?? 0;
const sameHome = (a: SaleRecord, b: SaleRecord) => Math.abs(a[2]! - b[2]!) <= Math.max(0.3, b[2]! * SAME_AREA) + 1e-9
  && Math.abs(a[1]! - b[1]!) <= FLOOR_RANGE && terms(a) === terms(b);

/**
 * 不直接比每年的平均單價：先賣高樓層、後賣低樓層，平均就會下降，但沒有任何一戶變便宜。
 * 所以近一年的每一筆，都只和半年以前「大小相同、樓層上下 3 層、裝潢條件相同」的成交比。一樓不算。
 */
export function pricePairs(sales: SaleRecord[], today: string): PricePair[] {
  const usable = sales.filter(([date, floor, area]) => date && date <= today && floor !== null && floor > 1 && area)
    .sort((a, b) => a[0]!.localeCompare(b[0]!));
  return usable.filter(([date]) => daysBetween(date!, today) <= STALE_DAYS).flatMap(sale => {
    const matched = usable.filter(old => daysBetween(old[0]!, sale[0]!) >= GAP_DAYS && sameHome(old, sale));
    if (!matched.length) return [];
    const since = matched[Math.max(0, matched.length - MAX_BEFORE)][0]!;
    const before = matched.filter(([date]) => date! >= since);
    const unit = median(before.map(record => record[3]));
    return [{ sale, before, unit, difference: (sale[3] - unit) * sale[2]! }];
  });
}

function summarize(pairs: PricePair[]): PriceChange | null {
  if (pairs.length < MIN_PRICE_SAMPLES || new Set(pairs.flatMap(pair => pair.before)).size < MIN_PRICE_SAMPLES) return null;
  const amount = Math.round(median(pairs.map(pair => pair.difference)));
  const agree = pairs.filter(pair => Math.sign(pair.difference) === Math.sign(amount)).length;
  const clear = Math.abs(median(pairs.map(pair => pair.sale[3] / pair.unit - 1))) > SIMILAR_RATIO && agree >= pairs.length * (pairs.length < FEW ? 1 : AGREE_RATIO);
  return { level: !clear || !amount ? 'same' : amount < 0 ? 'cheaper' : 'dearer', amount, count: pairs.length, agree };
}

/** 能比的成交不到 3 筆就回傳 null，不下結論 */
export const priceChange = (sales: SaleRecord[], today: string) => summarize(pricePairs(sales, today));

export function priceChangeText({ level, amount }: PriceChange) {
  return level === 'same' ? '和以前差不多' : `比以前${level === 'cheaper' ? '便宜' : '貴'}約 NT$${money(amount)} 萬`;
}

/** 看不出漲跌的原因；詳細頁與兩張比較表共用，透天和沒有行情的建案不能說成「成交太少」 */
export function noChangeReason(project: { price?: unknown; building?: { kind: string } | null; priceEvidence: { statusLabel: string } }) {
  if (project.building?.kind === 'townhouse') return '透天每戶的地坪和建坪不同，沒有「同樣的房子」可以比';
  if (!project.price) return project.priceEvidence.statusLabel;
  return '近一年的成交，找得到以前同樣大小、樓層差不多的不到 3 筆';
}

/** 排序用：便宜最多的在前，看不出來的在最後 */
export const priceChangeRank = (change?: PriceChange | null) => (!change ? Number.MAX_SAFE_INTEGER : change.level === 'same' ? 0 : change.amount);

/** 詳細頁的說明；標題和清單用同一套計算，同一個建案不會出現兩種答案 */
export function explainPriceChange(sales: SaleRecord[], today: string) {
  const pairs = pricePairs(sales, today);
  const change = summarize(pairs);
  if (!change) return null;
  const { amount, count, agree, level } = change;
  const dates = pairs.flatMap(pair => pair.before.map(record => record[0]!)).sort();
  // 舉一個看得懂的例子：差距最接近整體，樓層和坪數也最接近。方向和標題相反的不能拿來舉例（曾經標題說貴 172 萬，例子卻是變便宜）
  const price = ([, , area, unit]: SaleRecord) => unit * area!;
  const example = pairs.flatMap(({ sale, before }) => before.map(old => {
    const gap = price(sale) - price(old);
    return { sale, old, gap, off: Math.abs(gap - amount) + Math.abs(sale[1]! - old[1]!) * 10 + Math.abs(sale[2]! - old[2]!) * 50 };
  })).filter(({ gap }) => level === 'same' || Math.sign(gap) === Math.sign(amount)).sort((a, b) => a.off - b.off)[0];
  const describe = (record: SaleRecord) => `${record[0]} 成交的 ${record[1]} 樓、${record[2]} 坪約 ${money(price(record))} 萬`;
  const byDay = new Map<string, number>();
  for (const { sale } of pairs) byDay.set(sale[0]!, (byDay.get(sale[0]!) ?? 0) + 1);
  const [busiestDay, sameDay] = [...byDay].sort((a, b) => b[1] - a[1])[0];
  const direction = { cheaper: `其中 ${agree} 筆比較便宜`, dearer: `其中 ${agree} 筆比較貴`, same: '差距很小，或有漲有跌' }[level];
  return {
    change, pairs,
    facts: [
      `近一年有 ${count} 筆成交，找得到以前同樣大小、樓層差不多的成交來比，${direction}。`,
      `以前的成交在 ${dates[0]}${dates[0] === dates.at(-1) ? '' : ` 到 ${dates.at(-1)}`}。`,
      ...(example ? [`例如 ${describe(example.old)}；${describe(example.sale)}，都不含車位。`] : []),
    ],
    cautions: [
      ...(sameDay >= 5 && sameDay >= count / 2 ? [`有 ${sameDay} 筆都在 ${busiestDay} 成交，可能是整批簽約或重新簽約，單獨買一戶不一定有同樣的價格。`] : []),
      ...(count < FEW ? [`能比的成交只有 ${count} 筆，參考性較低。`] : []),
      '面向和格局沒有算進去。官方檔案公布後才解約的成交，可能還算在裡面。',
      ...(level === 'dearer' ? ['以前到現在變貴，不代表之後會繼續漲。'] : []),
    ],
  };
}
