import { SALE_SCOPE, isMarketSale, isResidentialSale, latestTransactions, saleFacts, specialSaleLabel } from "./transaction-records.mjs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fetchBytes, normalizeName, parseCsv, rocToIso, todayTaipei } from "./data-utils.mjs";
import { downloadOfficialSales, FIRST_SEASON, officialSaleRows } from "./official-sales.mjs";
import { matchSaleNames, rowsOf } from "./sale-names.mjs";
import { saleRecords, saveSales } from "./sale-records.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const projectsPath = path.join(root, "data", "processed", "projects.json");
const linkouPath = path.join(root, "data", "source", "linkou_presale_transactions.csv");
const officialBase = "https://plvr.land.moi.gov.tw";
const officialPage = `${officialBase}/DownloadOpenData`;
const linkouDatasetPage = "https://data.ntpc.gov.tw/datasets/D46D75A6-9888-44FF-BBF6-451D5279671A";
const linkouCsvUrl = "https://data.ntpc.gov.tw/api/datasets/D46D75A6-9888-44FF-BBF6-451D5279671A/csv/file";
const OFFICIAL_LABEL = "內政部預售屋實價登錄（歷史季度＋本期）";

// 新北市開放資料停在 115 年 2 月，只用來補內政部檔案裡沒有的舊成交；欄位改成內政部的名稱。
const ntpcFields = {
  鄉鎮市區: "district", 土地位置建物門牌: "rps02", 交易年月日: "rps07", 交易筆棟數: "rps08", 移轉層次: "rps09", 建物型態: "rps11", 建物移轉總面積平方公尺: "rps15_area", 車位移轉總面積平方公尺: "rps24_area", 總價元: "rps21_amountsunitdollars",
  單價元平方公尺: "rps22_amountsunitdollars", 車位總價元: "rps25_amountsunitdollars", 備註: "rps26", 編號: "rps27", 建案名稱: "rps28", 解約情形: "rps30",
};
export const fromNtpc = (row) => Object.fromEntries(Object.entries(ntpcFields).map(([name, field]) => [name, row[field] ?? ""]));

function median(numbers) {
  const middle = Math.floor(numbers.length / 2);
  return numbers.length % 2 ? numbers[middle] : (numbers[middle - 1] + numbers[middle]) / 2;
}

function roundOne(value) {
  return Math.round(value * 10) / 10;
}

function streetTokens(value = "") {
  return [...new Set(value.match(/[\p{Script=Han}0-9一二三四五六七八九十]+(?:路|街|巷)/gu) || [])].sort();
}

function summarize(rows, fields, source) {
  const prices = rows
    .map((row) => Number(row[fields.unitPrice]) * 3.305785 / 10_000)
    .filter((value) => Number.isFinite(value) && value > 0)
    .sort((a, b) => a - b);
  const dates = rows.map((row) => rocToIso(row[fields.date])).filter(Boolean).sort();
  return {
    median: roundOne(median(prices)),
    low: roundOne(prices[0]),
    high: roundOne(prices.at(-1)),
    count: prices.length,
    earliestDate: dates[0] || null,
    latestDate: dates.at(-1) || null,
    source,
  };
}

async function downloadSources() {
  const { missing } = await downloadOfficialSales();
  await writeFile(linkouPath, await fetchBytes(linkouCsvUrl));
  return missing;
}

/** 依建案名稱分組的住宅成交；rows 由舊到新，同編號以最後一次為準。 */
export function groupSales(rows, district) {
  const local = rows.filter((row) => row.鄉鎮市區 === district);
  const grouped = new Map();
  const excluded = new Map();
  for (const row of latestTransactions(local)) {
    const key = normalizeName(row.建案名稱);
    if (!key) continue;
    if (!isMarketSale(row) || !isResidentialSale(row)) { excluded.set(key, [...(excluded.get(key) ?? []), row]); continue; }
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(row);
  }
  return { grouped, excluded, reviewedCount: new Set(local.map((row) => row.編號)).size };
}

async function officialRows(letter, city) {
  const { rows, files } = await officialSaleRows(letter);
  if (!files) throw new Error(`找不到${city}預售屋成交來源，請先使用 --download`);
  return rows;
}

async function linkouTransactions() {
  const supplement = parseCsv(await readFile(linkouPath, "utf8")).map(fromNtpc);
  // 補充資料放最前面：內政部有同一筆時，一律以內政部為準
  return groupSales([...supplement, ...await officialRows("f", "新北市")], "林口區");
}

function matchedEvidence(project, rows, checkedAt, sourceUrl, addressField, method) {
  const tokens = streetTokens(project.address);
  const corroborated = tokens.filter((token) => rows.some((row) => String(row[addressField] || "").includes(token)));
  return {
    status: "matched",
    statusLabel: "官方成交已配對",
    matchMethod: method,
    addressCorroborated: corroborated.length ? true : null,
    addressTokens: corroborated,
    lastCheckedAt: checkedAt,
    sourceUrl,
  };
}

function unmatchedEvidence(checkedAt, sourceUrl) {
  return {
    status: "official-no-match",
    statusLabel: "官方尚無已發布成交",
    matchMethod: "官方成交建案名稱未找到可安全歸戶紀錄；地號與地址不足以單獨判定同案",
    addressCorroborated: false,
    addressTokens: [],
    lastCheckedAt: checkedAt,
    sourceUrl,
  };
}

async function refreshPrices(missing) {
  const payload = JSON.parse(await readFile(projectsPath, "utf8"));
  const checkedAt = todayTaipei();
  const a7 = groupSales(await officialRows("h", "桃園市"), "龜山區");
  const linkou = await linkouTransactions();
  const sales = new Map();
  const aliasesIn = (source, city, district) => matchSaleNames(payload.projects.filter((project) => project.city === city && project.district === district), new Map([...new Set([...source.grouped.keys(), ...source.excluded.keys()])].map((name) => [name, [...(source.grouped.get(name) ?? []), ...(source.excluded.get(name) ?? [])].map((row) => ({ ...row, 縣市: city }))])));
  const aliases = new Map([...aliasesIn(a7, "桃園市", "龜山區"), ...aliasesIn(linkou, "新北市", "林口區")]);
  const regionStats = { A7: { matched: 0, unmatched: 0 }, 林口: { matched: 0, unmatched: 0 } };

  for (const project of payload.projects) {
    if (!["林口", "A7"].includes(project.region)) continue;
    const source = project.region === "A7" ? a7 : linkou;
    const ambiguousName = payload.projects.filter((item) => item.city === project.city && item.district === project.district && normalizeName(item.name) === normalizeName(project.name)).length > 1;
    const rows = ambiguousName ? [] : rowsOf(project, source.grouped, aliases);
    const sourceUrl = officialPage;
    Object.assign(project, saleFacts(rows));
    sales.set(project.id, saleRecords(rows));
    if (rows.length) {
      project.price = summarize(rows, { unitPrice: "單價元平方公尺", date: "交易年月日" }, OFFICIAL_LABEL);
      project.priceEvidence = matchedEvidence(project, rows, checkedAt, sourceUrl, "土地位置建物門牌", `建案名稱相符，寫法不同時另外核對路名；${SALE_SCOPE}`);
      project.dataCompleteness = Math.max(project.dataCompleteness || 0, 90);
      regionStats[project.region].matched += 1;
    } else {
      project.price = null;
      project.priceEvidence = unmatchedEvidence(checkedAt, sourceUrl);
      const special = specialSaleLabel(rowsOf(project, source.excluded, aliases));
      if (special) Object.assign(project.priceEvidence, { statusLabel: special, matchMethod: `建案名稱正規化完全相符；${SALE_SCOPE}` });
      if (ambiguousName) { project.priceEvidence.status = "source-no-match"; project.priceEvidence.statusLabel = "同名建案待人工歸戶"; }
      project.dataCompleteness = Math.min(project.dataCompleteness || 70, 70);
      regionStats[project.region].unmatched += 1;
    }
  }

  payload.generatedAt = checkedAt;
  payload.priceCoverage = {
    ...payload.priceCoverage,
    pricedProjects: payload.projects.filter((project) => project.price).length,
    totalProjects: payload.projects.length,
    linkouMatchedProjects: regionStats.林口.matched,
    linkouOfficialNoMatchProjects: regionStats.林口.unmatched,
    linkouOfficialRecordsReviewed: linkou.reviewedCount,
    a7MatchedProjects: regionStats.A7.matched,
    a7OfficialNoMatchProjects: regionStats.A7.unmatched,
    a7OfficialRecordsReviewed: a7.reviewedCount,
    historyFrom: FIRST_SEASON,
    checkedAt,
    ...(missing ? { unavailableSeasonFiles: missing } : {}),
  };
  for (const source of payload.sources || []) {
    if (source.name?.startsWith("內政部預售屋實價登錄")) Object.assign(source, { name: OFFICIAL_LABEL, url: officialPage, role: "110 年起歷史季度、過去各期與本期成交單價、筆數及最新交易" });
    if (source.url === linkouDatasetPage) source.role = "只用來補內政部檔案沒有的林口舊成交（資料停在 115 年 2 月）";
  }
  await writeFile(projectsPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  await saveSales(path.join(root, "data", "processed", "sales.json"), sales, payload.projects);
  return { ...payload.priceCoverage };
}

const result = await refreshPrices(process.argv.includes("--download") ? await downloadSources() : null);
console.log(`價格完成：${result.pricedProjects}/${result.totalProjects} 案有官方成交；林口 ${result.linkouMatchedProjects}、A7 ${result.a7MatchedProjects}`);
