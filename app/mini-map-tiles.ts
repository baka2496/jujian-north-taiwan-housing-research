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

/** 3×2 張圖磚：左右各至少 256px、上下各至少 128px，寬卡片也不會露出灰底。 */
export function miniMapTiles(latitude: number, longitude: number, zoom = ZOOM) {
  const { x, y } = worldPixel(latitude, longitude, zoom);
  const startX = Math.floor(x / TILE) - 1;
  const tileY = Math.floor(y / TILE);
  const startY = y - tileY * TILE < TILE / 2 ? tileY - 1 : tileY;
  const tiles = [0, 1].flatMap(dy => [0, 1, 2].map(dx => ({ x: startX + dx, y: startY + dy, left: dx * TILE, top: dy * TILE })));
  return { tiles, pointX: x - startX * TILE, pointY: y - startY * TILE, zoom };
}

export function metersPerPixel(latitude: number, zoom = ZOOM) {
  return (156543.03392 * Math.cos((latitude * Math.PI) / 180)) / 2 ** zoom;
}
