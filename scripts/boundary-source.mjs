import { inflateRawSync } from "node:zlib";

// 讀內政部國土測繪中心的村里界圖（ZIP 內的 SHP + DBF）。只用 Node 內建功能，不另外安裝套件。

/** 取出 ZIP 內的檔案，回傳 { 檔名: Buffer } */
export function readZip(buffer) {
  let end = buffer.length - 22;
  while (end >= 0 && buffer.readUInt32LE(end) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error("不是有效的 ZIP 檔");
  const files = {};
  let offset = buffer.readUInt32LE(end + 16);
  for (let index = buffer.readUInt16LE(end + 10); index > 0; index -= 1) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) throw new Error("ZIP 目錄損壞");
    const method = buffer.readUInt16LE(offset + 10), size = buffer.readUInt32LE(offset + 20);
    const nameLength = buffer.readUInt16LE(offset + 28), local = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString("utf8", offset + 46, offset + 46 + nameLength);
    const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    const body = buffer.subarray(start, start + size);
    files[name] = method === 0 ? body : inflateRawSync(body);
    offset += 46 + nameLength + buffer.readUInt16LE(offset + 30) + buffer.readUInt16LE(offset + 32);
  }
  return files;
}

/** DBF 屬性表（UTF-8） */
export function readDbf(buffer) {
  const count = buffer.readUInt32LE(4), headerSize = buffer.readUInt16LE(8), recordSize = buffer.readUInt16LE(10);
  const fields = [];
  for (let offset = 32, position = 1; buffer[offset] !== 0x0d; offset += 32) {
    const length = buffer[offset + 16];
    fields.push({ name: buffer.toString("latin1", offset, offset + 11).replace(/\0.*$/s, ""), position, length });
    position += length;
  }
  return Array.from({ length: count }, (_, row) => Object.fromEntries(fields.map(({ name, position, length }) => {
    const start = headerSize + row * recordSize + position;
    return [name, buffer.toString("utf8", start, start + length).replace(/\0/g, "").trim()];
  })));
}

/** SHP 多邊形，回傳每筆的環：[[經度, 緯度], …]（外環順時針、內環逆時針，頭尾同一點） */
export function readShpPolygons(buffer) {
  const shapes = [];
  for (let offset = 100; offset < buffer.length;) {
    const length = buffer.readUInt32BE(offset + 4) * 2, start = offset + 8;
    const type = buffer.readUInt32LE(start), rings = [];
    if (type % 10 === 5) {
      const partCount = buffer.readUInt32LE(start + 36), pointCount = buffer.readUInt32LE(start + 40);
      const pointsAt = start + 44 + partCount * 4;
      for (let part = 0; part < partCount; part += 1) {
        const from = buffer.readUInt32LE(start + 44 + part * 4);
        const to = part + 1 < partCount ? buffer.readUInt32LE(start + 48 + part * 4) : pointCount;
        rings.push(Array.from({ length: to - from }, (_, index) => [buffer.readDoubleLE(pointsAt + (from + index) * 16), buffer.readDoubleLE(pointsAt + (from + index) * 16 + 8)]));
      }
    } else if (type !== 0) throw new Error(`不支援的 SHP 類型：${type}`);
    shapes.push(rings);
    offset = start + length;
  }
  return shapes;
}
