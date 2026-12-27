import { medianValue } from "./catalogue.ts";
import { blockRings, insideRings, poleOfInaccessibility, type BlockShape, type MapBlocksFile, type XY } from "./map-blocks.ts";
import { worldPixel, type LatLng, type Size } from "./map-geo.ts";

// 2026-12 使用者：「還是有點亂，幫我畫成區塊，一個區塊一個房價，這樣比較直觀」

/** 每坪單價（萬）的顏色分級：同一個色系，越深越貴 */
export const PRICE_STEPS = [
  { below: 30, color: "#fcd3b6" }, { below: 40, color: "#f7a878" }, { below: 50, color: "#ea7a43" },
  { below: 65, color: "#cb5120" }, { below: 90, color: "#983612" }, { below: Infinity, color: "#5f1d08" },
];
export const priceColor = (median: number) => PRICE_STEPS.find((step) => median < step.below)!.color;
/** 不到這個數量的區塊畫淡一點並寫出案數；和詳細頁「區域中位數」的門檻相同 */
export const MIN_SAMPLE = 3;

export type AreaLevel = "city" | "district" | "block";
export type MapLevel = AreaLevel | "project";
/** 拉遠看縣市，拉近依序是行政區、區塊，最近才是單一建案 */
export function levelAt(zoom: number, scope: { oneCity: boolean; oneDistrict: boolean }): MapLevel {
  if (zoom >= 16) return "project";
  if (zoom >= 13 || scope.oneDistrict) return "block";
  return zoom >= 10 || scope.oneCity ? "district" : "city";
}

type AreaProject = { id: string; city: string; district: string; block: number | null; price: { median: number } | null };
export type MapAreaInfo = {
  key: string; level: AreaLevel; city: string; district: string | null;
  /** 地圖上的短名稱（區塊用建案最多的里）與完整名稱（寫出共有幾個里） */
  name: string; title: string;
  rings: LatLng[][]; world: XY[][]; anchor: XY; radius: number;
  /** 區塊內各建案成交中位單價的中位數，以及有成交價的建案數 */
  median: number | null; count: number;
};
export type MapAreas = Record<AreaLevel, MapAreaInfo[]> & { keyOf(level: AreaLevel, project: Pick<AreaProject, "city" | "district" | "block">): string | null };

/** 把區塊檔的形狀換成地圖用的邊界、標籤位置和可放標籤的半徑 */
export function areaGeometry(file: MapBlocksFile) {
  const ringsOf = blockRings(file);
  const toWorld = ([latitude, longitude]: LatLng): XY => { const point = worldPixel(latitude, longitude, 0); return [point.x, point.y]; };
  return (shape: BlockShape): Pick<MapAreaInfo, "rings" | "world" | "anchor" | "radius"> => {
    const rings = ringsOf(shape).map((ring) => ring.map(([x, y]): LatLng => [y / file.scale, x / file.scale]));
    const anchor: LatLng = [shape.label[1] / file.scale, shape.label[0] / file.scale];
    const [x, y] = toWorld(anchor), [, edge] = toWorld([anchor[0] + shape.radius / file.scale, anchor[1]]);
    return { rings, world: rings.map((ring) => ring.map(toWorld)), anchor: [x, y], radius: y - edge };
  };
}

/** 房價一律用全部建案計算，不受篩選影響：篩「50 萬以下」時，區塊行情不會跟著變便宜 */
export function buildAreas(file: MapBlocksFile, projects: AreaProject[]): MapAreas {
  const geometryOf = areaGeometry(file);
  const blocksIn = Map.groupBy(file.block.map((block, index) => ({ index, key: `${block.city}::${block.district}` })), (block) => block.key);
  const keyOf: MapAreas["keyOf"] = (level, project) => {
    if (level === "city") return project.city;
    const district = `${project.city}::${project.district}`;
    if (level === "district") return district;
    // 整個行政區只有一塊時，沒有參考位置的建案也確定在這一塊
    const blocks = blocksIn.get(district);
    const block = project.block ?? (blocks?.length === 1 ? blocks[0].index : null);
    return block === null ? null : `block:${block}`;
  };
  const build = (level: AreaLevel) => {
    const prices = new Map<string, number[]>();
    for (const project of projects) {
      const key = keyOf(level, project);
      if (key && project.price) prices.set(key, [...(prices.get(key) ?? []), project.price.median]);
    }
    return file[level].map((shape, index): MapAreaInfo => {
      const { city, district = null } = shape;
      const key = level === "city" ? city : level === "district" ? `${city}::${district}` : `block:${index}`;
      const whole = level === "block" && blocksIn.get(`${city}::${district}`)!.length === 1;
      const name = level === "city" ? city : level === "district" || whole ? district! : shape.name!;
      const full = district && district !== city ? `${city}${district}` : city;
      const values = prices.get(key) ?? [];
      return {
        key, level, city, district, name, title: level === "block" && !whole ? `${full}・${name}${shape.villageCount! > 1 ? `等 ${shape.villageCount} 個里` : ""}` : full,
        ...geometryOf(shape), median: medianValue(values), count: values.length,
      };
    });
  };
  return { city: build("city"), district: build("district"), block: build("block"), keyOf };
}

/** 只留下畫面內的部分（Sutherland–Hodgman） */
function clipToView(ring: XY[], size: Size, inset: number): XY[] {
  const edges: [axis: 0 | 1, limit: number, sign: 1 | -1][] = [[0, inset, 1], [0, size.width - inset, -1], [1, inset, 1], [1, size.height - inset, -1]];
  return edges.reduce<XY[]>((points, [axis, limit, sign]) => {
    const inside = (point: XY) => (point[axis] - limit) * sign >= 0;
    return points.flatMap((point, index) => {
      const previous = points[(index + points.length - 1) % points.length];
      if (inside(point) === inside(previous)) return inside(point) ? [point] : [];
      const t = (limit - previous[axis]) / (point[axis] - previous[axis]);
      const crossing: XY = [previous[0] + (point[0] - previous[0]) * t, previous[1] + (point[1] - previous[1]) * t];
      return inside(point) ? [crossing, point] : [crossing];
    });
  }, ring);
}

/**
 * 標籤放在哪裡（畫面像素）。區塊中心在畫面內就放中心；放大後中心跑到畫面外時，改放在看得到的那一部分中間，
 * 所以每個看得到的區塊都有自己的房價。完全看不到或只露出一小角時回傳 null。
 */
export function labelSpot(area: Pick<MapAreaInfo, "world" | "anchor" | "radius">, origin: { x: number; y: number }, zoom: number, size: Size, inset = 30) {
  const scale = 2 ** zoom, toView = ([x, y]: XY): XY => [x * scale - origin.x, y * scale - origin.y];
  const [x, y] = toView(area.anchor);
  if (x >= inset && x <= size.width - inset && y >= inset && y <= size.height - inset) return { x, y, radius: area.radius * scale };
  const outer = area.world[0].map(toView);
  const xs = outer.map((point) => point[0]), ys = outer.map((point) => point[1]);
  if (Math.max(...xs) < inset || Math.min(...xs) > size.width - inset || Math.max(...ys) < inset || Math.min(...ys) > size.height - inset) return null;
  const visible = clipToView(outer, size, inset);
  if (visible.length < 3) return null;
  const spot = poleOfInaccessibility([[...visible, visible[0]]], 1, 8);
  return spot.radius >= 16 && insideRings([outer], spot.x, spot.y) ? spot : null;
}

export type AreaLabel = { key: string; x: number; y: number; radius: number; weight: number; nameWidth: number; priceWidth: number };
export const LABEL_HEIGHT = { full: 36, price: 20 };
export type PlacedLabel = { key: string; mode: "full" | "price"; x: number; y: number; width: number; height: number };
/**
 * 先讓每一塊都有房價（建案多的優先），再把放得下的加上地名；標籤絕不互相重疊。
 * blocked 是圖例、按鈕佔住的範圍，標籤會避開，不會被蓋住。
 * 只有房價的標籤不會移出自己的區塊，否則會被看成隔壁的價格；有寫地名的才可以稍微往外移。
 */
export function placeAreaLabels(labels: AreaLabel[], blocked: Blocked[] = []): PlacedLabel[] {
  const ordered = labels.filter((label) => label.radius >= 5).sort((a, b) => b.weight - a.weight || (a.key < b.key ? -1 : 1));
  let best = placeInOrder(ordered, blocked);
  // 看全部縣市時標籤很少，每個都該有名稱；案數多的先排可能擠掉鄰居，就讓被擠掉的先排再試一次
  if (ordered.length > FEW_LABELS) return best;
  const named = (placed: PlacedLabel[]) => placed.filter((label) => label.mode === "full").length;
  for (const first of ordered) {
    if (named(best) === ordered.length) break;
    const next = placeInOrder([first, ...ordered.filter((label) => label !== first)], blocked);
    if (named(next) > named(best)) best = next;
  }
  return best;
}
type Blocked = Pick<PlacedLabel, "x" | "y" | "width" | "height">;
const FEW_LABELS = 6;
function placeInOrder(ordered: AreaLabel[], blocked: Blocked[]): PlacedLabel[] {
  const placed = new Map<string, PlacedLabel>();
  const place = (label: AreaLabel, mode: PlacedLabel["mode"], shifts: [x: number, y: number][]) => {
    const width = mode === "full" ? Math.max(label.nameWidth, label.priceWidth) : label.priceWidth, height = LABEL_HEIGHT[mode];
    for (const [dx, dy] of shifts) {
      const x = label.x + dx, y = label.y + dy;
      const clear = (other: (typeof blocked)[number]) => Math.abs(other.x - x) >= (other.width + width) / 2 + 2 || Math.abs(other.y - y) >= (other.height + height) / 2 + 1;
      const free = blocked.every(clear) && [...placed.values()].every((other) => other.key === label.key || clear(other));
      if (free) { placed.set(label.key, { key: label.key, mode, x, y, width, height }); return; }
    }
  };
  for (const label of ordered) { const r = label.radius * .8; place(label, "price", [[0, 0], [0, -r], [0, r], [-r, 0], [r, 0]]); }
  for (const label of ordered) {
    const r = Math.max(10, label.radius * .8), near = [0, -8, 8, -r / 2, r / 2, -r, r], far = placed.has(label.key) ? [] : [[0, -24], [0, 24], [-label.nameWidth * .6, 0], [label.nameWidth * .6, 0]] as [number, number][];
    const shifts = near.flatMap((dx) => near.map((dy): [number, number] => [dx, dy])).sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
    place(label, "full", [...shifts, ...far]);
  }
  return ordered.flatMap((label) => placed.get(label.key) ?? []);
}
