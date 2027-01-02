import { access, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { inflateRawSync } from "node:zlib";
import { fetchBytes, parseCsv } from "./data-utils.mjs";
import { regions } from "./regions.mjs";

// 內政部預售屋成交要三種檔案合起來才沒有缺口：
//   1. 季度檔（110S1 起）
//   2. 過去各期（每 10 天一期，官方保留約 8 期）
//   3. 本期
// 2026-12 以前只用 1＋3，季度檔出來之前的成交會被下一次更新蓋掉（大河吾疆 12 筆成交因此消失）。
const root = new URL("../", import.meta.url);
const officialBase = "https://plvr.land.moi.gov.tw";
const historyDirectory = new URL("data/source/presale-history/", root);
const releaseDirectory = new URL("data/source/presale-releases/", root);
const currentDirectory = new URL("data/source/current-transactions/", root);
const rentHistoryDirectory = new URL("data/source/rent-history/", root);
const rentReleaseDirectory = new URL("data/source/rent-releases/", root);
const snapshotDirectory = new URL("data/source/lvr_landcsv/", root);
export const FIRST_SEASON = "110S1";
export const saleLetters = [...new Set(regions.map((region) => region.file[0]))];
const requiredFields = ["建案名稱", "鄉鎮市區", "單價元平方公尺", "編號"];
const rentFields = ["租賃年月日", "鄉鎮市區", "出租型態", "租賃住宅服務", "總額元", "編號"];

const exists = (url) => access(url).then(() => true, () => false);
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const hasFields = (bytes, fields = requiredFields) => { const header = bytes.toString("utf8").split("\n", 1)[0]; return fields.every((field) => header.includes(field)); };

/** 從 ZIP 取出指定檔名的內容；只讀清單上的檔案，不會把壓縮檔裡的路徑寫到硬碟。 */
export function readZipEntries(zip, wanted) {
  const names = new Set(wanted);
  let end = zip.length - 22;
  while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error("下載的壓縮檔不完整");
  const entries = new Map();
  let offset = zip.readUInt32LE(end + 16);
  for (let index = 0; index < zip.readUInt16LE(end + 10); index += 1) {
    if (zip.readUInt32LE(offset) !== 0x02014b50) throw new Error("壓縮檔目錄損壞");
    const method = zip.readUInt16LE(offset + 10);
    const size = zip.readUInt32LE(offset + 20);
    const nameLength = zip.readUInt16LE(offset + 28);
    const name = zip.toString("utf8", offset + 46, offset + 46 + nameLength);
    const local = zip.readUInt32LE(offset + 42);
    if (names.has(name)) {
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const data = zip.subarray(start, start + size);
      if (![0, 8].includes(method)) throw new Error(`${name} 的壓縮方式不支援`);
      entries.set(name, method === 8 ? inflateRawSync(data) : Buffer.from(data));
    }
    offset += 46 + nameLength + zip.readUInt16LE(offset + 30) + zip.readUInt16LE(offset + 32);
  }
  return entries;
}

export const seasonsIn = (html) => [...new Set([...html.matchAll(/<option value="(\d{3}S[1-4])">/gu)].map((match) => match[1]))].filter((season) => season >= FIRST_SEASON).sort();
/**
 * 新一季的季度檔剛公布時，官方會把「過去各期」清空（2027-01-02 第一次遇到），因為都併進季度檔了。
 * 只有最新一季就是剛結束的那一季時，空清單才正常；其他時候就是漏抓。
 */
export function emptyReleasesExpected(seasons, today = new Date()) {
  const taipei = new Date(today.getTime() + 8 * 3600_000);
  const quarter = Math.floor(taipei.getUTCMonth() / 3); // 剛結束的那一季：0 代表去年第 4 季
  return seasons.at(-1) === `${taipei.getUTCFullYear() - 1911 - (quarter ? 0 : 1)}S${quarter || 4}`;
}
export const releasesIn = (html) => [...new Set([...html.matchAll(/downloadLast\('(20\d{6})'\)/gu)].map((match) => match[1]))].sort();

async function downloadSeasons() {
  const seasons = seasonsIn((await fetchBytes(`${officialBase}/DownloadSeason_ajax_list`, { method: "POST" })).toString("utf8"));
  if (!seasons.length) throw new Error("官方歷史季度清單沒有回傳可用資料");
  const recent = new Set(seasons.slice(-2)); // 最近兩季官方仍可能補登或解約，每次重抓
  const missing = [];
  let fetched = 0;
  for (const season of seasons) for (const letter of saleLetters) {
    const target = new URL(`${season}_${letter.toUpperCase()}_lvr_land_B.csv`, historyDirectory);
    if (!recent.has(season) && await exists(target)) continue;
    let bytes = null;
    for (let attempt = 1; attempt <= 3 && !bytes; attempt += 1) {
      await pause(attempt === 1 ? 300 : 3000 * attempt); // 對官方伺服器保持間隔
      const body = await fetchBytes(`${officialBase}/DownloadSeason?${new URLSearchParams({ season, fileName: `${letter.toUpperCase()}_lvr_land_B.csv` })}`);
      if (hasFields(body)) bytes = body;
      else if (!body.toString("utf8").includes("系統訊息")) throw new Error(`${season} ${letter} 季度檔欄位無效`);
    }
    // 官方對部分季度只回「系統訊息」空白頁；記錄缺口，不中斷更新、不假裝有資料
    if (!bytes) { missing.push(`${season}_${letter.toUpperCase()}`); continue; }
    await writeFile(target, bytes);
    fetched += 1;
  }
  return { seasons, missing, fetched };
}

/** 過去各期的壓縮檔裡，預售成交（b）和租賃（c）一次取出，同一個檔案不用抓兩次。 */
async function downloadReleases(seasons) {
  const releases = releasesIn((await fetchBytes(`${officialBase}/DownloadHistory_ajax_list`, { method: "POST" })).toString("utf8"));
  if (!releases.length && !emptyReleasesExpected(seasons)) throw new Error("官方過去各期清單沒有回傳可用資料；少了它會漏掉最近幾個月的成交");
  for (const release of releases) {
    const targets = saleLetters.flatMap((letter) => [
      [`${letter}_lvr_land_b.csv`, new URL(`${release}_${letter.toUpperCase()}_lvr_land_B.csv`, releaseDirectory), requiredFields],
      [`${letter}_lvr_land_c.csv`, new URL(`${release}_${letter.toUpperCase()}_lvr_land_C.csv`, rentReleaseDirectory), rentFields],
    ]);
    if ((await Promise.all(targets.map(([, target]) => exists(target)))).every(Boolean)) continue;
    await pause(1000);
    const zip = await fetchBytes(`${officialBase}/DownloadHistory?${new URLSearchParams({ type: "history", fileName: release })}`, { signal: AbortSignal.timeout(180_000) });
    const entries = readZipEntries(zip, targets.map(([name]) => name));
    for (const [name, target, fields] of targets) {
      const bytes = entries.get(name);
      if (!bytes || !hasFields(bytes, fields)) throw new Error(`${release} 期的 ${name} 缺少或欄位無效`);
      await writeFile(target, bytes);
    }
  }
  return releases;
}

/** 下載季度、過去各期與本期；回傳這次涵蓋的範圍與官方沒有提供的檔案。 */
export async function downloadOfficialSales() {
  for (const directory of [historyDirectory, releaseDirectory, rentReleaseDirectory, currentDirectory]) await mkdir(directory, { recursive: true });
  const { seasons, missing, fetched } = await downloadSeasons();
  const releases = await downloadReleases(seasons);
  for (const letter of saleLetters) {
    const bytes = await fetchBytes(`${officialBase}/Download?fileName=${letter}_lvr_land_b.csv`);
    if (!hasFields(bytes)) throw new Error(`本期 ${letter} 成交檔欄位無效`);
    await writeFile(new URL(`${letter}_lvr_land_b.csv`, currentDirectory), bytes);
  }
  console.log(`已下載 ${fetched} 個季度檔（${seasons[0]}–${seasons.at(-1)}）、過去 ${releases.length} 期（${releases[0] ?? "已併入季度檔"}–${releases.at(-1) ?? ""}）與本期${missing.length ? `；官方未提供：${missing.join("、")}` : ""}`);
  return { seasons, releases, missing };
}

/** 租賃紀錄：最近幾季＋過去各期＋本期。最近兩季官方仍會補登，每次重抓。 */
export async function downloadOfficialRents(seasonCount = 5) {
  for (const directory of [rentHistoryDirectory, rentReleaseDirectory, releaseDirectory, currentDirectory]) await mkdir(directory, { recursive: true });
  const published = seasonsIn((await fetchBytes(`${officialBase}/DownloadSeason_ajax_list`, { method: "POST" })).toString("utf8"));
  if (!published.length) throw new Error("官方歷史季度清單沒有回傳可用資料");
  const seasons = published.slice(-seasonCount);
  const recent = new Set(seasons.slice(-2));
  for (const season of seasons) for (const letter of saleLetters) {
    const name = `${letter.toUpperCase()}_lvr_land_C.csv`;
    const target = new URL(`${season}_${name}`, rentHistoryDirectory);
    if (!recent.has(season) && await exists(target)) continue;
    let bytes = null;
    for (let attempt = 1; attempt <= 3 && !bytes; attempt += 1) {
      await pause(attempt === 1 ? 300 : 3000 * attempt); // 對官方伺服器保持間隔
      const body = await fetchBytes(`${officialBase}/DownloadSeason?${new URLSearchParams({ season, fileName: name })}`);
      if (hasFields(body, rentFields)) bytes = body;
    }
    // 少一季會讓租金行情悄悄變舊，所以直接停下來，不像預售歷史檔可以略過
    if (!bytes) throw new Error(`${season} ${letter} 租賃季度檔抓不到或欄位無效`);
    await writeFile(target, bytes);
  }
  const releases = await downloadReleases(published);
  for (const letter of saleLetters) {
    const bytes = await fetchBytes(`${officialBase}/Download?fileName=${letter}_lvr_land_c.csv`);
    if (!hasFields(bytes, rentFields)) throw new Error(`本期 ${letter} 租賃檔欄位無效`);
    await writeFile(new URL(`${letter}_lvr_land_c.csv`, currentDirectory), bytes);
  }
  console.log(`已下載租賃紀錄 ${seasons[0]}–${seasons.at(-1)}、過去 ${releases.length} 期（${releases[0]}–${releases.at(-1)}）與本期`);
}

const listFiles = async (directory, pattern) => (await exists(directory)) ? (await readdir(directory)).filter((name) => pattern.test(name)).sort() : [];

/** 某縣市的全部成交列，由舊到新排列（同一筆以最後一次為準，解約才蓋得掉舊紀錄）。 */
export async function officialSaleRows(letter, { snapshot = false } = {}) {
  const code = letter.toUpperCase();
  const seasons = await listFiles(historyDirectory, new RegExp(`^\\d{3}S[1-4]_${code}_lvr_land_B\\.csv$`, "u"));
  const releases = snapshot ? [] : await listFiles(releaseDirectory, new RegExp(`^\\d{8}_${code}_lvr_land_B\\.csv$`, "u"));
  const current = new URL(`${letter}_lvr_land_b.csv`, snapshot ? snapshotDirectory : currentDirectory);
  const files = [...seasons.map((name) => new URL(name, historyDirectory)), ...releases.map((name) => new URL(name, releaseDirectory)), ...(await exists(current) ? [current] : [])];
  const rows = [];
  for (const file of files) {
    const text = await readFile(file, "utf8");
    if (!["建案名稱", "鄉鎮市區", "單價元平方公尺"].every((field) => text.split("\n")[0].includes(field))) throw new Error(`${file.pathname} 成交欄位無效`);
    // 寬鬆模式下仍檢查截斷：最後一列欄位數必須和標題一致
    const width = text.split("\n", 1)[0].split(",").length;
    if (text.trimEnd().split("\n").at(-1).split(",").length < width - 1) throw new Error(`${file.pathname} 最後一列欄位不足，可能為截斷下載`);
    rows.push(...parseCsv(text, { singleLineFields: true }));
  }
  return { rows, files: files.length, seasons: [...new Set(seasons.map((name) => name.slice(0, 5)))], releases: releases.map((name) => name.slice(0, 8)) };
}

/** 某縣市的全部租賃列，由舊到新；同一個編號以最後一次為準。 */
export async function officialRentRows(letter) {
  const code = letter.toUpperCase();
  const files = [
    ...(await listFiles(rentHistoryDirectory, new RegExp(`^\\d{3}S[1-4]_${code}_lvr_land_C\\.csv$`, "u"))).map((name) => new URL(name, rentHistoryDirectory)),
    ...(await listFiles(rentReleaseDirectory, new RegExp(`^\\d{8}_${code}_lvr_land_C\\.csv$`, "u"))).map((name) => new URL(name, rentReleaseDirectory)),
    new URL(`${letter}_lvr_land_c.csv`, currentDirectory),
  ];
  const rows = new Map();
  for (const file of files) {
    const text = await readFile(file, "utf8");
    const header = text.split("\n", 1)[0];
    if (!rentFields.every((field) => header.includes(field))) throw new Error(`${file.pathname} 租賃欄位無效`);
    if (text.trimEnd().split("\n").at(-1).split(",").length < header.split(",").length - 1) throw new Error(`${file.pathname} 最後一列欄位不足，可能為截斷下載`);
    // 第二列是英文欄名，租賃年月日不是數字
    for (const row of parseCsv(text, { singleLineFields: true })) if (/^\d{6,7}$/u.test(row.租賃年月日)) rows.set(row.編號, row);
  }
  return [...rows.values()];
}
