// 官方招租：哪些還在受理、還剩幾天。截止日是人工讀公告填的，過期就自動不顯示。

export type RentRange = [low: number, high: number];
export type OpeningRoom = {
  name: string; units: number | null; area: RentRange; minPeople: number;
  /** 這個房型不收一般家庭時，寫只收誰；一般家庭可以申請就是 null。short 放清單，detail 放細節 */
  onlyFor?: { short: string; detail: string } | null;
  /** level1 要有低收入戶或中低收入戶證明；其他是一般家庭，數字越大收入越高。中央社宅分 3 級，新北市自己的社宅分 4 階 */
  rent: { level4?: RentRange; level3: RentRange; level2: RentRange; level1: RentRange };
};
export type Opening = {
  id: string; buildings: string[]; city: string; district: string; name: string; address: string;
  /** 官方門牌檔的位置；公告只寫路口時是那個路口 */
  latitude: number; longitude: number;
  opensAt: string; closesAt: string; drawDate: string | null; moveInFrom: string | null;
  /** 排候補：有人退租才通知，不是現在就有空屋 */
  waitlist: boolean; units: number | null;
  /** 公告的第 2 級每人每月所得上限；公告沒有寫、或這處社宅不是這樣分，就是 null，不推估租金級別 */
  level2Below: number | null; rooms: OpeningRoom[]; notes: string[];
  source: { title: string; url: string }; applyUrl: string; checkedAt: string;
  /** 縣市自己的社會住宅：哪個單位、電話、除了線上還能去哪裡交件。沒有就是住都中心的 */
  office?: OpeningOffice;
  /** 官網哪一棟的介紹頁有房間照片；縣市自己的社會住宅沒有 */
  photoBuilding: string | null;
  /** 官網照片右下角的小字寫「實品屋示意圖（出租不含家具）」；字太小看不到，畫面要另外寫清楚 */
  showroom: boolean;
  /** 公告第 9 點：在哪些縣市上班上學、但戶籍不在那裡的人要多附證明 */
  workProofArea: string;
  /** 公告第 9 點：所得清單要哪一年 */
  incomeYear: string;
  /** 文件要在哪一天以後申請的；沒有寫就照住都中心的規定 */
  papersFrom?: string;
};
/** 縣市自己的社會住宅沒有在招租時寫的那一行 */
export type IdleCity = { text: string; url: string; checkedAt: string };
export type OpeningOffice = { name: string; phone: string; hours: string; places: { name: string; address: string; phone: string }[] };
/** 住都中心的公告第 6 點都一樣：只收線上申請，問問題打這支電話 */
export const HOUSING_CENTRE: OpeningOffice = { name: '住都中心', places: [], phone: '02-8979-1799', hours: '上班日 8:30–12:00、13:30–18:00' };
/** 0800、0809 免付費電話不能加國碼，加了會打不通 */
export const telLink = (phone: string) => { const [number, extension] = phone.split('#'); return number.startsWith('080') ? `tel:${number.replace(/\D/g, '')}` : `tel:+886${number.replace(/\D/g, '').slice(1)}${extension ? `,${extension}` : ''}`; };
/** 02-23685670 太長不好念，分成 02-2368-5670 */
export const spokenPhone = (phone: string) => phone.replace(/^(0\d{1,3})-(\d{3,4})(\d{4})(?=#|$)/, '$1-$2-$3').replace('#', ' 轉 ');
export const buildingPage = (no: string) => `https://www.socialhousing.tw/portal/BuildDetail?BuildingType=Normal&BuildingNo=${no}`;
/** 官網的檔名（不存照片）和大小；plan 是格局圖 */
export type RoomPicture = { room: string; file: string; kb: number; plan?: true };
export type OpenBuilding = { no: string; city: string; district: string; name: string; rooms: { name: string; units: number | null }[]; pictures?: RoomPicture[] };
export type RentHome = { id: number; city: string; district: string; road: string | null; layout: string; building: string; area: number | null; rent: number; /** 桃園市官網沒有寫刊登日期 */ postedAt: string | null; url: string;
  /** 概略位置（取到小數第三位，約 100 公尺內）；官網座標不在該行政區內時是 null，只列在清單 */
  latitude: number | null; longitude: number | null;
  /** 官網照片的編號；沿用舊資料時可能沒有 */
  photos?: string[];
  /** 官網每一戶頁面上的內容；讀不到時是 null，畫面改放官網連結 */
  detail?: HomeDetail | null };
export type HomeDetail = { agency: string; phone: string; caseNo: string | null; bedrooms: number; halls: number | null; baths: number | null; floor: number | null; floors: number | null; age: number | null; features: string[];
  /** 桃園市才有：管理費（官網沒寫有沒有含在月租裡），和 [包租, 代管] 兩種評定租金 */
  fee?: number; rents?: [number, number] };
/** 直接讀官網的照片。桃園市的編號是 22 個字加 ==，只有一種尺寸；臺北市已經縮好：480 給縮圖，960 給大圖；住都中心（有資料夾的）只有一種尺寸 */
export const photoUrl = (id: string, width: 480 | 960) => id.endsWith('==') ? `https://housing.tycg.gov.tw/TYRentAgent/ImageHandler_RentObj_Photo.ashx?ObjID=${encodeURIComponent(id)}&mod=SN` : id.includes('/') ? `https://www.socialhousing.tw/portal/Room/${id}` : `https://leasing-and-management.udd.gov.taipei/housephotos/${id}_${width}.webp`;
export type Listing<T> = { fetchedAt: string; source: { name: string; url: string; license: string }; items: T[]; /** 桃園市：租金還在評定、先不列出來的有幾間 */ pending?: number };

const DAY = 86_400_000;
/** 房源幾乎每天在變，超過這個天數就不再列出單一房子，只留官方連結 */
export const LISTING_STALE_DAYS = 14;

const taipeiDay = (date: Date) => Math.floor((date.getTime() + 8 * 3_600_000) / DAY);
export const daysSince = (day: string, now: Date) => taipeiDay(now) - taipeiDay(new Date(`${day}T00:00:00+08:00`));
export const isStale = (listing: Pick<Listing<unknown>, 'fetchedAt'>, now: Date) => daysSince(listing.fetchedAt, now) > LISTING_STALE_DAYS;

export function openingState(opening: Pick<Opening, 'opensAt' | 'closesAt'>, now: Date): 'before' | 'open' | 'closed' {
  if (now < new Date(opening.opensAt)) return 'before';
  return now <= new Date(opening.closesAt) ? 'open' : 'closed';
}

/**
 * 每天自動抓到、還沒有人讀過公告的新招租。臺北市讀得到受理期間；其他是政府新聞的標題，只知道哪一天發的。
 * 照公告填進 openings，或看過那天之後（checkedAt）的新聞，就不再列出來。
 */
export type OpeningAlert = { city: string; title: string; url: string; opensAt: string | null; closesAt: string | null; /** 新聞日期 */ day: string | null };
export const NEWS_DAYS = 30;
export function currentAlerts(alerts: OpeningAlert[], data: { openings: Pick<Opening, 'office' | 'city' | 'closesAt'>[]; idle: Record<string, Pick<IdleCity, 'checkedAt'>>; centralCheckedAt: string }, now: Date) {
  return alerts.filter(({ city, closesAt, day }) => {
    if (closesAt) return now <= new Date(closesAt) && !data.openings.some((opening) => opening.office && opening.city === city && opening.closesAt.slice(0, 10) === closesAt.slice(0, 10));
    return Boolean(day) && day! > (data.idle[city]?.checkedAt ?? data.centralCheckedAt) && daysSince(day!, now) <= NEWS_DAYS;
  }).sort((a, b) => (a.closesAt ?? '9999').localeCompare(b.closesAt ?? '9999') || (b.day ?? '').localeCompare(a.day ?? ''));
}

/** 一般家庭最高的那一級月租 */
export const highestRent = ({ rent }: OpeningRoom) => (rent.level4 ?? rent.level3)[1];

/** 用日曆天算，和一般人說「還剩幾天」一樣：12/27 看 12/29 截止是剩 2 天。 */
export function deadlineText(closesAt: string, now: Date): { text: string; soon: boolean } {
  const days = taipeiDay(new Date(closesAt)) - taipeiDay(now);
  return { text: days <= 0 ? '今天截止' : days === 1 ? '明天截止' : `剩 ${days} 天`, soon: days <= 7 };
}

/**
 * 某縣市現在能看到的招租：讀過公告的照截止日排；
 * 官網標示招租中、但沒有讀過公告的，列在 unconfirmed。
 * 讀過的公告已經截止、官網在截止後仍標示招租中的，列在 ended；官網資料比截止日早就不列，那只是還沒更新。
 */
export function currentOpenings(openings: Opening[], buildings: Pick<Listing<OpenBuilding>, 'fetchedAt' | 'items'>, city: string, now: Date) {
  const listed = openings.filter((opening) => opening.city === city && openingState(opening, now) !== 'closed')
    .sort((a, b) => a.closesAt.localeCompare(b.closesAt) || (b.units ?? 0) - (a.units ?? 0));
  const covered = new Set(listed.flatMap((opening) => opening.buildings));
  const others = buildings.items.filter((building) => building.city === city && !covered.has(building.no));
  const closedOn = (building: OpenBuilding) => openings.filter((opening) => opening.buildings.includes(building.no)).map((opening) => opening.closesAt.slice(0, 10)).sort().at(-1);
  return {
    listed,
    unconfirmed: others.filter((building) => !closedOn(building)),
    ended: others.filter((building) => (closedOn(building) ?? '9999') < buildings.fetchedAt),
  };
}

/** 「12/29（二）23:59」 */
export function deadlineLabel(closesAt: string) {
  const local = new Date(new Date(closesAt).getTime() + 8 * 3_600_000);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${local.getUTCMonth() + 1}/${local.getUTCDate()}（${'日一二三四五六'[local.getUTCDay()]}）${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}`;
}

/**
 * 新北市住都中心的網站擋自動程式，讀不到公告。2026 年在 6 月和 12 月各招一次，
 * 所以上一次截止滿 4 個月、還沒有人補新的一筆，就回傳上一次的截止日，提醒人去看。
 */
const NEXT_ROUND_DAYS = 120;
export function overdueRound(openings: Pick<Opening, 'city' | 'office' | 'closesAt'>[], city: string, now: Date) {
  const last = openings.filter((opening) => opening.office && opening.city === city).map((opening) => opening.closesAt.slice(0, 10)).sort().at(-1);
  return last && daysSince(last, now) > NEXT_ROUND_DAYS ? last : null;
}
