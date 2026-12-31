// 租房頁的圖示：不用讀字也看得懂。顏色選中間的深淺，淺色和深色模式都看得清楚。

import type { ReactNode } from 'react';
import type { LatLng } from './map-geo';

const WOOD = '#a16207', SHEET = '#3b82f6', PILLOW = '#cbd5e1', GREY = '#94a3b8', GREEN = '#059669', RED = '#dc2626', GOLD = '#eab308', SKIN = '#f0a868';

type None = { none?: boolean };
/** none：同一張圖變淡、畫一條斜線，表示「沒有」；不用紅色叉叉，才不會看起來像答錯 */
const Picture = ({ box, none = false, children }: { box: string; children: ReactNode } & None) => {
  const [, , width, height] = box.split(' ').map(Number), middle = width / 2, reach = height / 2 - 2;
  return <svg className="rent-icon" viewBox={box} aria-hidden="true" focusable="false">{none ? <><g opacity=".4">{children}</g><path d={`M${middle - reach} ${height - 2} ${middle + reach} 2`} stroke={GREY} strokeWidth="4" strokeLinecap="round" /></> : children}</svg>;
};

const Bed = ({ x, y, sheet = SHEET }: { x: number; y: number; sheet?: string }) => <g transform={`translate(${x} ${y})`}>
  <rect x="0" y="0" width="3" height="18" rx="1.5" fill={WOOD} /><rect x="25" y="8" width="3" height="10" rx="1.5" fill={WOOD} />
  <rect x="4" y="5" width="8" height="5" rx="2" fill={PILLOW} /><path d="M3 10h9a3 3 0 0 1 3-3h7a3 3 0 0 1 3 3v5H3z" fill={sheet} />
</g>;
const Sofa = <g transform="translate(35 15)"><rect x="3" y="0" width="22" height="11" rx="3" fill="#f97316" /><rect x="0" y="6" width="5" height="11" rx="2.5" fill="#c2410c" /><rect x="23" y="6" width="5" height="11" rx="2.5" fill="#c2410c" /><rect x="4" y="9" width="20" height="7" rx="2" fill="#ea580c" /></g>;
const Bath = <g transform="translate(36 9)"><path d="M4 12V4a3 3 0 0 1 6 0" fill="none" stroke={GREY} strokeWidth="2" strokeLinecap="round" /><path d="M0 12h26v4a7 7 0 0 1-7 7H7a7 7 0 0 1-7-7z" fill="#22b8cf" /></g>;

/** 每一種房型長得不一樣：分租是中間隔一道牆，套房有浴缸，1 房有沙發，其他看床的數量 */
export function RoomPicture({ layout }: { layout: number }) {
  if (layout <= 1) return <Picture box="0 0 66 42"><path d="M4 15 33 2l29 13" fill="none" stroke={GREY} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /><path d="M33 13v26" stroke={GREY} strokeWidth="3" strokeLinecap="round" /><Bed x={2} y={20} /><Bed x={37} y={20} sheet={GREY} /></Picture>;
  if (layout === 2) return <Picture box="0 0 66 42"><Bed x={2} y={14} />{Bath}</Picture>;
  if (layout === 3) return <Picture box="0 0 66 42"><Bed x={2} y={14} />{Sofa}</Picture>;
  const spots = [[2, 12], [36, 12], [2, 0], [36, 0]];
  const beds = layout === 4 ? [[2, 12], [36, 12]] : layout === 5 ? [[19, 0], [2, 22], [36, 22]] : spots.map(([x, y]) => [x, y === 0 ? 0 : 22]);
  return <Picture box="0 0 66 42">{beds.map(([x, y]) => <Bed key={`${x}|${y}`} x={x} y={y} />)}</Picture>;
}

export function PeoplePicture({ count }: { count: number }) {
  const perRow = count > 4 ? Math.ceil(count / 2) : count, rows = Math.ceil(count / perRow), width = perRow * 16;
  return <Picture box={`0 0 ${Math.max(width, 48)} ${rows * 26}`}>{Array.from({ length: count }, (_, index) => {
    const x = (index % perRow) * 16 + (Math.max(width, 48) - width) / 2, y = Math.floor(index / perRow) * 26;
    return <g key={index} transform={`translate(${x} ${y})`}><circle cx="8" cy="6.5" r="5" fill={SKIN} /><path d="M1.5 24v-4a6.5 6.5 0 0 1 13 0v4z" fill={SHEET} /></g>;
  })}</Picture>;
}

export const PaperPicture = ({ none }: None) => <Picture box="0 0 40 40" none={none}><path d="M9 4h15l8 8v24H9z" fill={SHEET} /><path d="M24 4v8h8" fill={PILLOW} /><path d="M14 19h13M14 25h13M14 31h8" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" /></Picture>;

export const CoinsPicture = ({ count, none }: { count: number } & None) => <Picture box="0 0 66 36" none={none}>{Array.from({ length: count }, (_, stack) => Array.from({ length: stack + 1 }, (_, coin) =>
  <ellipse key={`${stack}|${coin}`} cx={33 + (stack - (count - 1) / 2) * 17} cy={30 - coin * 6} rx="7.5" ry="4" fill={GOLD} stroke={WOOD} strokeWidth="1.4" />))}</Picture>;

export const YesPicture = () => <Picture box="0 0 40 40"><circle cx="20" cy="20" r="18" fill={GREEN} /><path d="m11 20.5 6.5 6.500L29.5 14" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" /></Picture>;
export const NoPicture = () => <Picture box="0 0 40 40"><circle cx="20" cy="20" r="18" fill={RED} /><path d="m13 13 14 14m0-14L13 27" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" /></Picture>;
export const UnsurePicture = () => <Picture box="0 0 40 40"><circle cx="20" cy="20" r="18" fill={GREY} /><path d="M14 15.500a6 6 0 1 1 8.5 5.500c-1.7.8-2.5 1.9-2.5 3.6" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" /><circle cx="20" cy="30.5" r="2.5" fill="#fff" /></Picture>;

export const HousePicture = ({ none }: None) => <Picture box="0 0 40 40" none={none}><path d="M4 20 20 6l16 14" fill="none" stroke={RED} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" /><path d="M8 20 20 10l12 10v14H8z" fill={GOLD} /><rect x="16.5" y="23" width="7" height="11" rx="1" fill={WOOD} /></Picture>;
export const TowerPicture = () => <Picture box="0 0 40 40"><rect x="9" y="4" width="22" height="31" rx="2" fill={SHEET} />{[9, 16, 23].flatMap((y) => [13, 22].map((x) => <rect key={`${x}|${y}`} x={x} y={y} width="5" height="4" rx="1" fill="#fff" />))}<rect x="17" y="29" width="6" height="6" fill={WOOD} /></Picture>;
export const CoinPicture = () => <Picture box="0 0 40 40"><circle cx="20" cy="20" r="16" fill={GOLD} stroke={WOOD} strokeWidth="2.5" /><path d="M20 10v20m6-15.500c-1.2-2-3.2-3-6-3-3.5 0-6 1.5-6 4.2 0 6 12 2.6 12 8.6 0 2.7-2.5 4.2-6 4.2-2.8 0-5-1-6-3" fill="none" stroke={WOOD} strokeWidth="2.5" strokeLinecap="round" /></Picture>;

const Line = ({ d }: { d: string }) => <svg className="ui-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
export const BackArrow = () => <Line d="M20 12H4m7-7-7 7 7 7" />;
export const NextArrow = () => <Line d="m9 5 7 7-7 7" />;
export const PhoneMark = () => <Line d="M6 3h3l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v3a3 3 0 0 1-3 3A15 15 0 0 1 3 6a3 3 0 0 1 3-3Z" />;
export const PrevArrow = () => <Line d="m15 5-7 7 7 7" />;
export const CloseMark = () => <Line d="M6 6l12 12M18 6 6 18" />;
export const DownArrow = () => <Line d="m5 9 7 7 7-7" />;
export const UpArrow = () => <Line d="m5 15 7-7 7 7" />;

/** 縣市的形狀，和地圖上的色塊同一份界線；縮成按鈕大小，太密的點省略 */
export function CityPicture({ rings, color }: { rings: LatLng[][] | undefined; color: string }) {
  if (!rings) return <Picture box="0 0 40 40"><circle cx="20" cy="20" r="14" fill={color} /></Picture>;
  // 只畫本島最大的一塊，旁邊的小島縮小後只會像髒點
  const outer = rings.reduce((best, ring) => ring.length > best.length ? ring : best);
  const xs = outer.map((point) => point[1] * .906), ys = outer.map((point) => -point[0]);
  const left = Math.min(...xs), top = Math.min(...ys), scale = 40 / Math.max(Math.max(...xs) - left, Math.max(...ys) - top);
  const offset = { x: (40 - (Math.max(...xs) - left) * scale) / 2, y: (40 - (Math.max(...ys) - top) * scale) / 2 };
  const path: [x: number, y: number][] = [];
  for (let index = 0; index < outer.length; index += 1) {
    const x = (xs[index] - left) * scale + offset.x, y = (ys[index] - top) * scale + offset.y, last = path.at(-1);
    if (!last || Math.hypot(x - last[0], y - last[1]) >= .7) path.push([x, y]);
  }
  return <Picture box="-1 -1 42 42"><path d={`M${path.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z`} fill={color} /></Picture>;
}
export const PhonePicture = () => <Picture box="0 0 40 40"><rect x="10" y="3" width="20" height="34" rx="4" fill={SHEET} /><rect x="13" y="8" width="14" height="21" rx="1.5" fill="#fff" /><circle cx="20" cy="33" r="1.8" fill="#fff" /></Picture>;
