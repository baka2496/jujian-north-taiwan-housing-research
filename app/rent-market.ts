// 租金行情的共用規則：產生資料的程式和畫面用同一份，兩邊的數字才會一樣。

export const LAYOUTS = ['分租雅房', '分租套房', '獨立套房', '1 房', '2 房', '3 房', '4 房以上'] as const;
export const BUILDINGS = ['電梯大樓', '公寓', '透天厝'] as const;
export type Layout = (typeof LAYOUTS)[number];
export type Building = (typeof BUILDINGS)[number];

/** [簽約日, 格局, 房屋類型, 含車位, 月租, 坪數（不含車位，分不開就是 null）, 樓層, 路段, 其他：1 附傢俱、2 租金含管理費，可相加] */
export type RentRecord = [string, number, number, 0 | 1, number, number | null, number | null, string | null, number];
/** [中位數, 較便宜的四分之一, 較貴的四分之一, 筆數] */
export type RentSummary = [median: number, low: number, high: number, count: number];
export type RentGroup = { market?: RentSummary; social?: RentSummary };
export type RentIndex = {
  generatedAt: string; from: string; to: string;
  marketCount: number; socialCount: number; excluded: Record<string, number>;
  source: { name: string; url: string };
  /** 縣市 → 行政區（「全部」是整個縣市）→ 「格局|房屋類型|含車位」 */
  summary: Record<string, Record<string, Record<string, RentGroup>>>;
};

/** 少於 5 筆不給數字；5–29 筆會註明樣本少。 */
export const MIN_RENTS = 5;
export const FEW_RENTS = 30;
export const WHOLE_CITY = '全部';

export const groupKey = (layout: number, building: number, parking: number) => `${layout}|${building}|${parking}`;

export function summarizeRents(rents: number[]): RentSummary {
  const sorted = [...rents].sort((a, b) => a - b);
  const at = (position: number) => sorted[Math.round((sorted.length - 1) * position)];
  const middle = (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
  return [Math.round(middle), at(.25), at(.75), sorted.length];
}

export type RentAnswer = { scope: 'district' | 'city'; summary: RentSummary; few: boolean };

/** 行政區筆數不夠就改看整個縣市，並由畫面寫清楚；整個縣市也不夠就回傳 null。 */
export function rentAnswer(index: RentIndex, city: string, district: string, key: string, kind: keyof RentGroup): RentAnswer | null {
  const byDistrict = index.summary[city];
  const pick = (name: string, scope: RentAnswer['scope']): RentAnswer | null => {
    const summary = byDistrict?.[name]?.[key]?.[kind];
    return summary && summary[3] >= MIN_RENTS ? { scope, summary, few: summary[3] < FEW_RENTS } : null;
  };
  return (district === WHOLE_CITY ? null : pick(district, 'district')) ?? pick(WHOLE_CITY, 'city');
}

/**
 * 一般租屋和社宅代管差多少，只在同一個行政區比。
 * 2026-12：整個臺北市一起看是 55,000 和 28,000，看起來便宜一半，其實是兩種房子集中在不同的區。
 */
export function rentGap(market: RentAnswer | null, social: RentAnswer | null): number | null {
  if (market?.scope !== 'district' || social?.scope !== 'district') return null;
  // 中位數相減只是大概，寫到個位數會讓人以為很準
  return Math.round((market.summary[0] - social.summary[0]) / 100) * 100;
}

/** 一打開先看哪一區、含不含車位：挑兩種租約都最多的，才有得比。 */
export function firstView(index: RentIndex, city: string, layout: number, building: number): { district: string; parking: number } {
  const views = Object.entries(index.summary[city] ?? {}).filter(([name]) => name !== WHOLE_CITY).flatMap(([district, groups]) => [0, 1].map((parking) => {
    const group = groups[groupKey(layout, building, parking)];
    return { district, parking, count: Math.min(group?.market?.[3] ?? 0, group?.social?.[3] ?? 0) };
  }));
  return views.sort((a, b) => b.count - a.count)[0] ?? { district: WHOLE_CITY, parking: 0 };
}

export const money = (value: number) => `NT$${Math.round(value).toLocaleString('en-US')}`;
