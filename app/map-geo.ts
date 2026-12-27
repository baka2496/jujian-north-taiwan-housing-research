export const ZOOM = 15;
const TILE = 256;

/** 經緯度換成 zoom 15 的全域像素座標（Web Mercator）。 */
export function worldPixel(latitude: number, longitude: number, zoom = ZOOM) {
  const scale = TILE * 2 ** zoom;
  const x = ((longitude + 180) / 360) * scale;
  const sin = Math.sin((latitude * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale;
  return { x, y };
}

/** worldPixel 的反運算 */
export function fromWorldPixel(x: number, y: number, zoom: number): LatLng {
  const scale = TILE * 2 ** zoom;
  return [(Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / scale))) * 180) / Math.PI, (x / scale) * 360 - 180];
}

/** 3×2 張圖磚：左右各至少 256px、上下各至少 128px，寬卡片也不會露出灰底。 */
export function miniMapTiles(latitude: number, longitude: number, zoom = ZOOM) {
  const { x, y } = worldPixel(latitude, longitude, zoom);
  const startX = Math.floor(x / TILE) - 1;
  const tileY = Math.floor(y / TILE);
  const startY = y - tileY * TILE < TILE / 2 ? tileY - 1 : tileY;
  const tiles = [0, 1].flatMap(dy => [0, 1, 2].map(dx => ({ x: startX + dx, y: startY + dy, left: dx * TILE, top: dy * TILE })));
  return { tiles, pointX: x - startX * TILE, pointY: y - startY * TILE, zoom };
}

/** Google 圖片版地圖（Maps Static API）；scale=2 讓高解析度螢幕清楚，實際圖片是兩倍尺寸。 */
export function staticMapUrl(apiKey: string, latitude: number, longitude: number, size: { width: number; height: number }) {
  return `https://maps.googleapis.com/maps/api/staticmap?${new URLSearchParams({ center: `${latitude},${longitude}`, zoom: String(ZOOM), size: `${size.width}x${size.height}`, scale: "2", language: "zh-TW", region: "TW", key: apiKey })}`;
}

export function metersPerPixel(latitude: number, zoom = ZOOM) {
  return (156543.03392 * Math.cos((latitude * Math.PI) / 180)) / 2 ** zoom;
}

export type LatLng = [latitude: number, longitude: number];
export type Size = { width: number; height: number };

/** 經緯度 → 地圖容器內的像素位置；Google 與 OpenStreetMap 都是 256px 圖磚的 Web Mercator，算法相同。 */
export function containerPoint(point: LatLng, center: LatLng, zoom: number, size: Size) {
  const target = worldPixel(point[0], point[1], zoom), origin = worldPixel(center[0], center[1], zoom);
  return { x: target.x - origin.x + size.width / 2, y: target.y - origin.y + size.height / 2 };
}

/** 是否在畫面內；pad 0.12 代表四周多算 12%。 */
export function insideContainer(point: { x: number; y: number }, size: Size, pad = 0) {
  return point.x >= -size.width * pad && point.x <= size.width * (1 + pad) && point.y >= -size.height * pad && point.y <= size.height * (1 + pad);
}

/** 找出能放下所有點的中心與整數縮放層級。 */
export function fitCamera(points: LatLng[], size: Size, padding: [x: number, y: number], maxZoom: number, minZoom = 8): { center: LatLng; zoom: number } {
  const pixels = points.map(([latitude, longitude]) => worldPixel(latitude, longitude, 0));
  const xs = pixels.map((p) => p.x), ys = pixels.map((p) => p.y);
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const usable = { width: Math.max(1, size.width - padding[0] * 2), height: Math.max(1, size.height - padding[1] * 2) };
  const scale = Math.min(usable.width / Math.max(right - left, 1e-12), usable.height / Math.max(bottom - top, 1e-12));
  const zoom = Math.max(minZoom, Math.min(maxZoom, Math.floor(Math.log2(scale))));
  const x = (left + right) / 2, y = (top + bottom) / 2;
  return { center: fromWorldPixel(x, y, 0), zoom };
}

/** 縮放不變，只移動「剛好夠」的距離讓這些點都在畫面內；margin 是標籤本身要佔的空間。放不下時對準它們的中間。 */
export function centerToShow(points: LatLng[], center: LatLng, zoom: number, size: Size, margin: { x: number; top: number; bottom: number }): LatLng {
  if (!points.length) return center;
  const shift = (values: number[], start: number, end: number) => {
    const low = Math.min(...values), high = Math.max(...values);
    if (high - low > end - start) return (low + high - start - end) / 2;
    return low < start ? low - start : high > end ? high - end : 0;
  };
  const placed = points.map((point) => containerPoint(point, center, zoom, size));
  const dx = shift(placed.map((p) => p.x), margin.x, size.width - margin.x), dy = shift(placed.map((p) => p.y), margin.top, size.height - margin.bottom);
  if (!dx && !dy) return center;
  const origin = worldPixel(center[0], center[1], zoom);
  return fromWorldPixel(origin.x + dx, origin.y + dy, zoom);
}

/** 租房地圖對準時的留白：標籤本身要佔的空間；far、near 是最遠和最近的縮放層級 */
export type ViewMargin = { x: number; y: number; near: number; far?: number };
/** 把這些點都放進沒有被面板蓋住的地方。left：左邊被面板蓋住的寬度 */
export function viewCamera(points: LatLng[], whole: Size, left: number, { x, y, near, far }: ViewMargin): { center: LatLng; zoom: number } {
  const { center, zoom } = fitCamera(points, { width: whole.width - left, height: whole.height }, [x, y], near, far);
  const pixel = worldPixel(center[0], center[1], zoom);
  return { center: fromWorldPixel(pixel.x - left / 2, pixel.y, zoom), zoom };
}

/** 縮放不變，只移動到看得見這一點；已經看得見就回傳 null，不動地圖 */
export function revealPoint(point: LatLng, camera: { center: LatLng; zoom: number }, whole: Size, left: number, margin: { x: number; top: number; bottom: number }): LatLng | null {
  const { center, zoom } = camera, pixel = worldPixel(center[0], center[1], zoom);
  const open = fromWorldPixel(pixel.x + left / 2, pixel.y, zoom), next = centerToShow([point], open, zoom, { width: whole.width - left, height: whole.height }, margin);
  if (next === open) return null;
  const moved = worldPixel(next[0], next[1], zoom);
  return fromWorldPixel(moved.x - left / 2, moved.y, zoom);
}
