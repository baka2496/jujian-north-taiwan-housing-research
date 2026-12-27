// 租金行情的共用規則：產生資料的程式和畫面用同一份，兩邊的數字才會一樣。

export const LAYOUTS = ['分租雅房', '分租套房', '獨立套房', '1 房', '2 房', '3 房', '4 房以上'] as const;
export const BUILDINGS = ['電梯大樓', '公寓', '透天厝'] as const;
export type Layout = (typeof LAYOUTS)[number];
export type Building = (typeof BUILDINGS)[number];

/** [簽約日, 格局, 房屋類型, 含車位, 月租, 坪數（不含車位，分不開就是 null）, 樓層, 路段, 其他：1 附傢俱、2 租金含管理費、4 沒有計入行情（見 SAME_BUILDING_LIMIT），可相加] */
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
/**
 * 同一棟（同一個門牌）同一種條件，最多只算最近幾筆。
 * 2026-12：信義區 2 房 108 筆有 86 筆在三個門牌的高價出租大樓，中位數變成 120,000，不能代表整區。
 */
export const SAME_BUILDING_LIMIT = 5;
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

/** 一打開先看哪一區、含不含車位：挑兩種租約都最多的，才有得比。換縣市時，原本的車位選項還有得比就不改。 */
export function firstView(index: RentIndex, city: string, layout: number, building: number, keepParking?: number): { district: string; parking: number } {
  const views = Object.entries(index.summary[city] ?? {}).filter(([name]) => name !== WHOLE_CITY).flatMap(([district, groups]) => [0, 1].map((parking) => {
    const group = groups[groupKey(layout, building, parking)];
    return { district, parking, count: Math.min(group?.market?.[3] ?? 0, group?.social?.[3] ?? 0) };
  }));
  views.sort((a, b) => b.count - a.count);
  const { district, parking } = views.find((view) => view.parking === keepParking && view.count >= MIN_RENTS) ?? views[0] ?? { district: WHOLE_CITY, parking: 0 };
  return { district, parking };
}

/** 租金地圖的顏色：同一個色系，越深越貴；用紫色，才不會和建案地圖的房價（橘色）搞混 */
export const RENT_COLORS = ['#b9a9ee', '#9a82e0', '#7a5bcb', '#5a3aa8', '#3a217a'];
export const areaKey = (city: string, district: string) => `${city}::${district}`;

/** 五個縣市裡，這種條件筆數夠的行政區；筆數不夠的不放，地圖上畫成灰色 */
export function districtRents(index: RentIndex, key: string, kind: keyof RentGroup) {
  return new Map(Object.entries(index.summary).flatMap(([city, districts]) => Object.entries(districts).flatMap(([district, groups]): [string, RentSummary][] => {
    const summary = groups[key]?.[kind];
    return district !== WHOLE_CITY && summary && summary[3] >= MIN_RENTS ? [[areaKey(city, district), summary]] : [];
  })));
}

/** 顏色的分界（月租）：依目前條件的各區租金分成差不多多的五級，取整到 1,000 元；雅房這類低租金取到 500 元 */
export function rentSteps(rents: number[]): number[] {
  const sorted = [...rents].sort((a, b) => a - b);
  if (sorted.length < 2) return [];
  const unit = sorted[Math.floor(sorted.length / 2)] < 12_000 ? 500 : 1000;
  const cuts = [.2, .4, .6, .8].map((part) => Math.round(sorted[Math.round((sorted.length - 1) * part)] / unit) * unit);
  return [...new Set(cuts)].filter((cut) => cut > sorted[0] && cut <= sorted[sorted.length - 1]);
}
/** 第 level 級的顏色；分不到五級時平均取用整條色階 */
export const stepColor = (level: number, steps: number[]) => RENT_COLORS[steps.length ? Math.round(level * (RENT_COLORS.length - 1) / steps.length) : 2];
export const rentColor = (rent: number, steps: number[]) => stepColor(steps.filter((step) => rent >= step).length, steps);

export const money = (value: number) => `NT$${Math.round(value).toLocaleString('en-US')}`;
