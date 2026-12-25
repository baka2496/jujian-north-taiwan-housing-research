import { mkdir, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { readAddressFile, roadFamily } from "./house-numbers.mjs";
import { citySubdistricts } from "./nlsc-intersections.mjs";

/** 五縣市民政單位公開的門牌座標檔，都是政府資料開放授權條款第 1 版。 */
export const addressDatasets = {
  臺北市: { id: 155472 },
  新北市: { id: 168887 },
  桃園市: { id: 157689, latestOnly: true },
  新竹市: { id: 157547 },
  新竹縣: { id: 172380, encoding: "big5" },
};

// 門牌檔用的行政區代碼；2026-12-25 已逐一用國土測繪中心點位查詢核對過區名。
const townNames = {
  臺北市: ["松山區", "信義區", "大安區", "中山區", "中正區", "大同區", "萬華區", "文山區", "南港區", "內湖區", "士林區", "北投區"],
  新北市: ["板橋區", "三重區", "中和區", "永和區", "新莊區", "新店區", "樹林區", "鶯歌區", "三峽區", "淡水區", "汐止區", "瑞芳區", "土城區", "蘆洲區", "五股區",
    "泰山區", "林口區", "深坑區", "石碇區", "坪林區", "三芝區", "石門區", "八里區", "平溪區", "雙溪區", "貢寮區", "金山區", "萬里區", "烏來區"],
  桃園市: ["桃園區", "中壢區", "大溪區", "楊梅區", "蘆竹區", "大園區", "龜山區", "八德區", "龍潭區", "平鎮區", "新屋區", "觀音區", "復興區"],
  新竹縣: ["竹北市", "竹東鎮", "新埔鎮", "關西鎮", "湖口鄉", "新豐鄉", "芎林鄉", "橫山鄉", "北埔鄉", "寶山鄉", "峨眉鄉", "尖石鄉", "五峰鄉"],
  新竹市: ["東區", "北區", "香山區"],
};
const townCodeFormats = {
  臺北市: (order) => `63000${order}0`,
  新北市: (order) => `65000${order}0`,
  桃園市: (order) => `680${order}00`,
  新竹縣: (order) => `10004${order}`,
  新竹市: (order) => `10018${order}`,
};

export function addressTownCodes(city, district, address = "") {
  const names = townNames[city];
  if (!names) return [];
  const code = (name) => townCodeFormats[city](String(names.indexOf(name) + 1).padStart(2, "0"));
  if (names.includes(district)) return [code(district)];
  if (!citySubdistricts[city]) return [];
  const rest = address.normalize("NFKC").trim().replace(city, "");
  const named = names.find((name) => rest.startsWith(name));
  return named ? [code(named)] : names.map(code);
}

/** 桃園市每個月多放一個檔，只取最新一期；其他縣市取全部 CSV。 */
export function pickAddressFiles(distribution, latestOnly = false) {
  const csv = distribution.filter((item) => item.resourceFormat === "CSV" && item.resourceDownloadUrl);
  if (!latestOnly) return csv.map((item) => item.resourceDownloadUrl);
  const dated = csv.flatMap((item) => {
    const matched = (item.resourceDescription || "").normalize("NFKC").match(/([0-9]{3})年\s*([0-9]{1,2})月/u);
    return matched ? [{ url: item.resourceDownloadUrl, month: Number(matched[1]) * 12 + Number(matched[2]) }] : [];
  });
  return dated.length ? [dated.reduce((latest, item) => (item.month > latest.month ? item : latest)).url] : [];
}

const MAX_AGE_DAYS = 45;

async function freshEnough(filePath) {
  try {
    const info = await stat(filePath);
    return info.size > 0 && Date.now() - info.mtimeMs < MAX_AGE_DAYS * 86_400_000;
  } catch {
    return false;
  }
}

async function downloadCity(city, directory) {
  const { id, latestOnly } = addressDatasets[city];
  const response = await fetch(`https://data.gov.tw/api/v2/rest/dataset/${id}`, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`${city}門牌資料集 ${response.status}`);
  const urls = pickAddressFiles((await response.json()).result?.distribution || [], latestOnly);
  if (!urls.length) throw new Error(`${city}門牌資料集沒有 CSV`);
  return Promise.all(urls.map(async (url, order) => {
    const filePath = path.join(directory, `${id}-${order + 1}.csv`);
    if (await freshEnough(filePath)) return filePath;
    const file = await fetch(url, { signal: AbortSignal.timeout(600_000) });
    if (!file.ok) throw new Error(`${city}門牌檔 ${file.status}`);
    // 先寫暫存檔再改名，下載到一半中斷時不會留下看起來正常的半個檔案。
    await writeFile(`${filePath}.part`, file.body);
    await rename(`${filePath}.part`, filePath);
    return filePath;
  }));
}

/**
 * 只下載有需要的縣市，並只留下指定道路的門牌。
 * 某個縣市的網站連不上時略過該縣市並回報，不讓整個更新失敗。
 */
export async function loadHouseRows(cities, wantedRoads, directory) {
  await mkdir(directory, { recursive: true });
  const failedCities = new Set();
  const loaded = await Promise.all(cities.map(async (city) => {
    try {
      const files = await downloadCity(city, directory);
      const rows = await Promise.all(files.map((filePath) => readAddressFile(filePath, {
        encoding: addressDatasets[city].encoding,
        keep: (row) => wantedRoads.has(roadFamily(row.town, row.road)),
      })));
      return rows.flat();
    } catch (error) {
      failedCities.add(city);
      console.warn(`${city}門牌資料無法使用，這次先略過：${error.message}`);
      return [];
    }
  }));
  return { rows: loaded.flat(), failedCities };
}
