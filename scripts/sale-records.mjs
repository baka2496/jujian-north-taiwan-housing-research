import { readFile, writeFile } from "node:fs/promises";
import { rocToIso } from "./data-utils.mjs";

// 每個建案的逐筆成交（日期、樓層、坪數、單價），用來和同樓層附近的成交比較。
// 由算中位數的程式順便寫出，兩邊一定是同一批成交；validate-data 會再核對筆數與中位數。
const PING = 3.305785;
const DIGITS = "一二三四五六七八九";
export const SALE_FIELDS = ["成交日", "樓層", "坪數（不含車位）", "每坪萬元", "特別條件：1 含裝潢家電、2 毛胚、4 露臺或約定專用，可相加；沒有就省略"];

// 官方備註裡會影響單價的條件：含裝潢家電、有露臺的約貴 4%，毛胚約便宜 6%。比「同樣的房子」時，條件不同的不能互相比。
const TERMS = [[1, /裝潢|裝修|家電|[傢家][俱具飾]|冷氣/u], [2, /毛[胚坯胎]/u], [4, /露[臺台]|約定專用/u]];
// 「不含露台」「不附傢俱、家電」「無裝潢」不是有；只拿掉否定詞後面緊接的那幾項，「不含車位、含裝潢費」的裝潢要留著，「無法拆分含裝潢」也不是否定
const TERM = TERMS.map(([, pattern]) => pattern.source).join("|");
const NEGATED = new RegExp(`(?:(?:不包?含|未包?含|[不未]附)[^，,；;。、\\s含附有]{0,6}?|無(?!法))(?:${TERM})(?:[、及和與或]?(?:${TERM}))*`, "gu");
export const saleTerms = (remark) => {
  const text = String(remark ?? "").replace(NEGATED, "");
  return TERMS.reduce((sum, [code, pattern]) => sum + (pattern.test(text) ? code : 0), 0);
};

/** 「十二層」→ 12。樓中樓、整棟、地下室等不是單一樓層的寫法回傳 null，不拿來比樓層。 */
export function floorNumber(value) {
  const text = String(value ?? "").trim().replace(/[層樓Ff]$/u, "");
  if (/^\d{1,2}$/u.test(text)) return Number(text) || null;
  const match = text.match(/^([一二三四五六七八九])?(十)?([一二三四五六七八九])?$/u);
  if (!text || !match) return null;
  const [, first, ten, last] = match;
  if (!ten) return first && !last ? DIGITS.indexOf(first) + 1 : null;
  return (first ? DIGITS.indexOf(first) + 1 : 1) * 10 + (last ? DIGITS.indexOf(last) + 1 : 0);
}

const round = (value, digits) => Math.round(value * 10 ** digits) / 10 ** digits;

export function saleRecords(rows) {
  return rows.map((row) => {
    const area = (Number(row.建物移轉總面積平方公尺) - (Number(row.車位移轉總面積平方公尺) || 0)) / PING;
    const terms = saleTerms(row.備註);
    return [rocToIso(row.交易年月日), floorNumber(row.移轉層次), area > 0 ? round(area, 1) : null, round(Number(row.單價元平方公尺) * PING / 10_000, 2), ...(terms ? [terms] : [])];
  }).sort((a, b) => (a[0] ?? "").localeCompare(b[0] ?? "") || (a[1] ?? 0) - (b[1] ?? 0) || a[3] - b[3]);
}

/** 更新這次算過的建案，其餘保留；目錄裡已經沒有的建案會移除。一案一行，方便看出每次更新改了什麼。 */
export async function saveSales(file, updates, projects) {
  const current = JSON.parse(await readFile(file, "utf8")).projects;
  const lines = projects.flatMap((project) => {
    // 透天比整棟總價，不比每坪單價與樓層
    const records = project.price && project.building?.kind !== "townhouse" ? updates.get(project.id) ?? current[project.id] : null;
    return records?.length ? [`${JSON.stringify(project.id)}:${JSON.stringify(records)}`] : [];
  });
  await writeFile(file, `{"fields":${JSON.stringify(SALE_FIELDS)},"projects":{\n${lines.join(",\n")}\n}}\n`);
}
