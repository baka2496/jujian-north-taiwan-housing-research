import { areaGeometry } from "./map-areas.ts";
import { insideRings, type XY } from "./map-blocks.ts";
import { worldPixel, type LatLng } from "./map-geo.ts";
import type { MapEngine } from "./map-engine";
import type { loadMapBlocks } from "./site-data";

/**
 * iPhone 動態島那一排不給網頁畫東西，只會塗上地圖最上緣的底色。
 * 2027-01 使用者：「動態導可不可以融入網站」——原本塗到 Google 地圖的預設灰色，看起來像斷開；
 * 改成跟著地圖最上緣：海是海的顏色，陸地是陸地的顏色。顏色量自實際底圖，不讀取圖磚內容。
 */
export const EDGE_COLORS = {
  google: { sea: "#90daee", hills: "#ccf1db", town: "#eeeded" },
  leaflet: { sea: "#aad3df", hills: "#f2efe9", town: "#f2efe9" },
} as const;

/** 縣市輪廓裡面是陸地；rings 是 zoom 0 的全域像素座標 */
export function edgeColor(kind: MapEngine["kind"], top: LatLng[], zoom: number, cities: XY[][][]) {
  const onLand = top.filter(([latitude, longitude]) => {
    const { x, y } = worldPixel(latitude, longitude, 0);
    return cities.some((rings) => insideRings(rings, x, y));
  }).length;
  const colors = EDGE_COLORS[kind];
  return onLand * 2 <= top.length ? colors.sea : zoom < 12 ? colors.hills : colors.town;
}

export function landOf(file: Awaited<ReturnType<typeof loadMapBlocks>>): XY[][][] {
  const geometryOf = areaGeometry(file);
  return file.city.map((shape) => geometryOf(shape).world);
}
