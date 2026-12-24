/** 地圖區塊的幾何計算：建置資料（scripts/build-map-blocks.mjs）與畫面共用。 */
export type XY = [x: number, y: number];

/** 有號面積；外環與內環方向相反，相加就會扣掉洞 */
export function ringArea(ring: XY[]) {
  let sum = 0;
  for (let i = 1; i < ring.length; i += 1) sum += (ring[i - 1][0] - ring[0][0]) * (ring[i][1] - ring[0][1]) - (ring[i][0] - ring[0][0]) * (ring[i - 1][1] - ring[0][1]);
  return sum / 2;
}

export function insideRings(rings: XY[][], x: number, y: number) {
  let inside = false;
  for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [ax, ay] = ring[i], [bx, by] = ring[j];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

function segmentDistance(x: number, y: number, a: XY, b: XY, aspect: number) {
  const dx = (b[0] - a[0]) * aspect, dy = b[1] - a[1], px = (x - a[0]) * aspect, py = y - a[1];
  const t = dx || dy ? Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy))) : 0;
  return Math.hypot(px - t * dx, py - t * dy);
}
/** 點到邊界的距離；在外面是負的。aspect 是 x 相對 y 的比例（經度比緯度短） */
export function borderDistance(rings: XY[][], x: number, y: number, aspect = 1) {
  let distance = Infinity;
  for (const ring of rings) for (let i = 1; i < ring.length; i += 1) distance = Math.min(distance, segmentDistance(x, y, ring[i - 1], ring[i], aspect));
  return insideRings(rings, x, y) ? distance : -distance;
}

/** 區塊內離邊界最遠的點：房價標籤放這裡，彎曲或有凹洞的形狀也不會放到外面 */
export function poleOfInaccessibility(rings: XY[][], aspect = 1, steps = 12) {
  const xs = rings[0].map((p) => p[0]), ys = rings[0].map((p) => p[1]);
  let left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
  let best = { x: (left + right) / 2, y: (top + bottom) / 2, radius: -Infinity };
  for (let round = 0; round < 4; round += 1) {
    const width = (right - left) / steps, height = (bottom - top) / steps;
    for (let i = 0; i <= steps; i += 1) for (let j = 0; j <= steps; j += 1) {
      const x = left + width * i, y = top + height * j, radius = borderDistance(rings, x, y, aspect);
      if (radius > best.radius) best = { x, y, radius };
    }
    [left, right, top, bottom] = [best.x - width, best.x + width, best.y - height, best.y + height];
  }
  return best;
}

/** Douglas–Peucker：去掉偏離不到 tolerance 的點，頭尾保留 */
export function simplifyLine(line: XY[], tolerance: number, aspect = 1): XY[] {
  if (line.length < 3) return line;
  const keep = new Set([0, line.length - 1]), stack: [number, number][] = [];
  const closed = line[0][0] === line.at(-1)![0] && line[0][1] === line.at(-1)![1];
  if (closed) {
    // 整圈的線頭尾相同，先挑最遠的點切成兩半
    let far = 1;
    line.forEach((point, index) => { if (Math.hypot(point[0] - line[0][0], point[1] - line[0][1]) > Math.hypot(line[far][0] - line[0][0], line[far][1] - line[0][1])) far = index; });
    keep.add(far);
    stack.push([0, far], [far, line.length - 1]);
  } else stack.push([0, line.length - 1]);
  while (stack.length) {
    const [from, to] = stack.pop()!;
    let index = -1, distance = tolerance;
    for (let i = from + 1; i < to; i += 1) {
      const next = segmentDistance(line[i][0], line[i][1], line[from], line[to], 1 / aspect);
      if (next > distance) { index = i; distance = next; }
    }
    if (index > 0) { keep.add(index); stack.push([from, index], [index, to]); }
  }
  return line.filter((_, index) => keep.has(index));
}

export type BlockShape = { city: string; district?: string; name?: string; villageCount?: number; rings: number[][]; label: XY; radius: number };
/** data/map-blocks.json：三個層級共用同一份邊界線段（arcs），負數代表反方向 */
export type MapBlocksFile = { scale: number; arcs: number[][]; city: BlockShape[]; district: BlockShape[]; block: BlockShape[] };

/** 還原成每個區塊的邊界座標（整數，除以 scale 就是經緯度） */
export function blockRings(file: Pick<MapBlocksFile, "arcs">) {
  const arcs = file.arcs.map((flat) => {
    const line: XY[] = [[flat[0], flat[1]]];
    for (let i = 2; i < flat.length; i += 2) line.push([line[line.length - 1][0] + flat[i], line[line.length - 1][1] + flat[i + 1]]);
    return line;
  });
  return (shape: BlockShape): XY[][] => shape.rings.map((refs) => refs.flatMap((ref, index) => {
    const arc = ref < 0 ? [...arcs[~ref]].reverse() : arcs[ref];
    return index ? arc.slice(1) : arc;
  }));
}
