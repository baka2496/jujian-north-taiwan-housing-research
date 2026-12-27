import { readFileSync } from "node:fs";
import { blockRings, borderDistance } from "../app/map-blocks.ts";

// 行政區界線（data/map-blocks.json），用來檢查座標有沒有落在該行政區。
const file = JSON.parse(readFileSync(new URL("../data/map-blocks.json", import.meta.url), "utf8"));
const ringsOf = blockRings(file);
const districts = new Map(file.district.map((shape) => [`${shape.city}::${shape.district}`, ringsOf(shape)]));
/** 界線簡化過，靠近邊界的點容許 100 公尺誤差 */
const TOLERANCE_DEGREES = .001;

export function insideDistrict(city, district, latitude, longitude) {
  const rings = districts.get(`${city}::${district}`);
  if (!rings || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return false;
  const aspect = Math.cos(latitude * Math.PI / 180);
  return borderDistance(rings, longitude * file.scale, latitude * file.scale, aspect) >= -TOLERANCE_DEGREES * file.scale;
}
