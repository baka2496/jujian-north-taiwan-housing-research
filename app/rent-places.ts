// 租房頁的「房子」：住都中心的社會住宅和臺北市的包租代管，用同一種形狀放進清單和地圖。

import { BUILDINGS, FEW_RENTS, groupKey, LAYOUTS, MIN_RENTS, WHOLE_CITY, type RentIndex, type RentSummary } from './rent-market.ts';
import { highestRent, type OpenBuilding, type Opening, type OpeningRoom, type RentHome, type RoomPicture } from './rent-openings.ts';

/** 每個縣市一個顏色，按鈕和地圖一樣。順序照地圖上誰和誰相鄰，相鄰的顏色色盲也分得出來；地圖上都直接寫名字，不只靠顏色 */
export const CITY_COLORS: Record<string, string> = { 臺北市: '#257de0', 新北市: '#f47230', 桃園市: '#00b894', 新竹縣: '#f2a600', 新竹市: '#ee7fac' };

/** 「要幾個房間」的大按鈕；layout 對應 LAYOUTS 的位置 */
export const ROOM_CHOICES = [
  { layout: 1, name: '分租一間', note: '跟別人一起住' }, { layout: 2, name: '套房', note: '一間房加浴室' }, { layout: 3, name: '1 房', note: '一間房加客廳' },
  { layout: 4, name: '2 房', note: '兩間房加客廳' }, { layout: 5, name: '3 房', note: '三間房加客廳' }, { layout: 6, name: '4 房以上', note: '很多人一起住' },
] as const;
export const roomName = (layout: number) => ROOM_CHOICES.find((choice) => choice.layout === layout)?.name ?? LAYOUTS[layout];

/** 公告和官網的房型寫法換成 LAYOUTS 的位置；「三房型以上」有可能是 3 房，也可能更大。看不懂的寫法不猜。 */
export function layoutsOf(name: string): number[] {
  if (/雅房/.test(name)) return [1, 0];
  if (/分租/.test(name)) return [1];
  if (/套房/.test(name)) return [2];
  const count = ['一', '二', '三', '四', '五'].findIndex((digit, index) => name.startsWith(`${digit}房`) || name.startsWith(`${index + 1}房`) || name.startsWith(`${index + 1} 房`)) + 1;
  if (!count) return [];
  const layout = Math.min(count + 2, 6);
  return name.includes('以上') && layout < 6 ? Array.from({ length: 7 - layout }, (_, index) => layout + index) : [layout];
}

/** layouts 由小到大：「三房型以上」是 [3 房, 4 房以上]，比價時用比較小的那一種，才不會說得太便宜 */
/** rent：一般家庭最低的月租。社會住宅看收入，highest 是一般家庭最高，certificate 是有低收或中低收證明的最低 */
export type PlaceRoom = { layouts: number[]; rent: number; highest?: number; certificate?: number; onlyFor?: OpeningRoom['onlyFor'] };
export type Place = {
  id: string; city: string; district: string; title: string; latitude: number | null; longitude: number | null;
  rooms: PlaceRoom[]; building: number;
  opening?: Opening; home?: RentHome;
  /** 社會住宅的照片，和照片是哪一棟的 */
  pictures?: RoomPicture[]; picturesOf?: string;
};

/** 一般家庭最低的那一級月租；有低收或中低收證明的更低，畫面要寫出來，不能把這個數字說成「最低」 */
export const lowestRent = (room: OpeningRoom) => room.rent.level2[0];

export const openingPlace = (opening: Opening): Place => ({
  id: opening.id, city: opening.city, district: opening.district, title: opening.name, latitude: opening.latitude, longitude: opening.longitude,
  rooms: opening.rooms.map((room) => ({ layouts: layoutsOf(room.name), rent: lowestRent(room), highest: highestRent(room), certificate: room.rent.level1[0], onlyFor: room.onlyFor })), building: 0, opening,
});
/** 加上官網那一棟的照片 */
export function withRoomPictures(place: Place, buildings: OpenBuilding[]): Place {
  const building = buildings.find(({ no }) => no === place.opening?.photoBuilding);
  return building?.pictures?.length ? { ...place, pictures: building.pictures, picturesOf: building.name } : place;
}
/** 官網清單只寫「三房型以上」，每一戶的頁面才寫清楚幾間；知道幾間就不要同時放進 3 房和 4 房以上 */
export function homeLayouts(home: RentHome): number[] {
  const layouts = layoutsOf(home.layout), exact = home.detail ? Math.min(home.detail.bedrooms + 2, 6) : 0;
  return layouts.length > 1 && layouts.includes(exact) ? [exact] : layouts;
}
export const homePlace = (home: RentHome): Place => ({
  id: `home-${home.city === '臺北市' ? '' : 'ty-'}${home.id}`, city: home.city, district: home.district, title: home.road ?? home.district, latitude: home.latitude, longitude: home.longitude,
  rooms: [{ layouts: homeLayouts(home), rent: home.rent }], building: BUILDINGS.indexOf(home.building as (typeof BUILDINGS)[number]), home,
});

export const roomText = ({ layouts }: PlaceRoom) => layouts.length ? `${roomName(layouts[0])}${layouts.length > 1 && layouts[0] > 1 ? '以上' : ''}` : '房型未確認';
const cheapest = (rooms: PlaceRoom[]) => rooms.length ? rooms.reduce((best, room) => room.rent < best.rent ? room : best) : null;
/** 這個房子裡，要的那種房型最便宜的一間；沒有就是 null */
export const roomFor = (place: Place, layout: number) => cheapest(place.rooms.filter((room) => room.layouts.includes(layout)));
/** 要給人看的那一間：有要的房型就是它，沒有就是整個房子最便宜的 */
export const shownRoom = (place: Place, layout: number) => roomFor(place, layout) ?? cheapest(place.rooms)!;

/**
 * 2026-12-28 使用者看不到照片：那時把官網整頁嵌進來，那一頁第一次打開要下載 119 MB，畫面一直停在「照片打開中」。
 * 官網的原圖一張 4～16 MB，超過這個大小的不自動打開，先寫清楚多大，按了才下載。
 */
export const BIG_PICTURE_KB = 500;
export type Photo = { id: string; caption?: string; plan?: boolean };
/** 清單縮圖和細節最上面的照片；社會住宅只放要看的那種房型 */
export function placePhotos(place: Place, layout: number): { photos: Photo[]; big: Photo[]; bigMb: number } {
  if (place.home) return { photos: (place.home.photos ?? []).map((id) => ({ id })), big: [], bigMb: 0 };
  const { layouts } = shownRoom(place, layout);
  const pictures = (place.pictures ?? []).filter(({ room }) => layoutsOf(room).some((value) => layouts.includes(value)));
  const photo = ({ file, plan }: RoomPicture): Photo => ({ id: file, plan, caption: plan ? '格局圖' : place.opening?.showroom ? '示範屋，租的時候沒有家具' : undefined });
  const big = pictures.filter(({ kb }) => kb > BIG_PICTURE_KB);
  return { photos: pictures.filter(({ kb }) => kb <= BIG_PICTURE_KB).map(photo), big: big.map(photo), bigMb: Math.max(1, Math.round(big.reduce((total, { kb }) => total + kb, 0) / 1024)) };
}

/** 先看要的房型；這個縣市一個都沒有，就列出其他房型，並由畫面講清楚。快截止的排前面，再來由便宜到貴 */
export function placesFor(places: Place[], city: string, layout: number): { shown: Place[]; matched: boolean } {
  const closes = (place: Place) => place.opening?.closesAt ?? '9999';
  const inCity = places.filter((place) => place.city === city && place.rooms.length)
    .sort((a, b) => closes(a).localeCompare(closes(b)) || shownRoom(a, layout).rent - shownRoom(b, layout).rent);
  const matching = inCity.filter((place) => roomFor(place, layout));
  return matching.length ? { shown: matching, matched: true } : { shown: inCity, matched: false };
}

/**
 * 沒有問「電梯還是公寓、要不要車位」，所以要替使用者選一種，並寫在金額下面：
 * 電梯大樓不含車位筆數夠就用它，不夠就用筆數最多的那一種（例如新竹縣 2 房多半含車位）。
 */
export function commonCondition(index: RentIndex, city: string, layout: number): { building: number; parking: number } {
  const count = (building: number, parking: number) => index.summary[city]?.[WHOLE_CITY]?.[groupKey(layout, building, parking)]?.market?.[3] ?? 0;
  if (count(0, 0) >= FEW_RENTS) return { building: 0, parking: 0 };
  return BUILDINGS.flatMap((_, building) => [0, 1].map((parking) => ({ building, parking }))).reduce((best, next) => count(next.building, next.parking) > count(best.building, best.parking) ? next : best);
}

/** 同一區、同房型、同一種房子，一般租多少；筆數少的不拿來比 */
export function usualRent(index: RentIndex, place: Place, layout: number): RentSummary | null {
  const summary = index.summary[place.city]?.[place.district]?.[groupKey(layout, place.building, 0)]?.market;
  return summary && summary[3] >= FEW_RENTS ? summary : null;
}

/** 各區由便宜到貴 */
export const districtRanking = (index: RentIndex, city: string, key: string) => Object.entries(index.summary[city] ?? {})
  .flatMap(([name, groups]) => { const summary = groups[key]?.market; return name !== WHOLE_CITY && name !== city && summary && summary[3] >= MIN_RENTS ? [{ name, summary }] : []; })
  .sort((a, b) => a.summary[0] - b.summary[0]);
