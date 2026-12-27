import { readFile, writeFile } from "node:fs/promises";
import { downloadOfficialRents, officialRentRows } from "./official-sales.mjs";
import { groupKey, summarizeRents, WHOLE_CITY } from "../app/rent-market.ts";
import { isCounted, rentRecords } from "./rent-records.mjs";
import { regions } from "./regions.mjs";
import { todayTaipei } from "./data-utils.mjs";

// 內政部租賃實價登錄 → 近一年新簽租約的行情與逐筆紀錄。
const output = new URL("../data/processed/rents.json", import.meta.url);
if (process.argv.includes("--download")) await downloadOfficialRents();

const generatedAt = todayTaipei();
const start = new Date(`${generatedAt}T00:00:00Z`);
start.setUTCFullYear(start.getUTCFullYear() - 1);
const from = start.toISOString().slice(0, 10);

const cities = new Map(regions.map((region) => [region.city, region.file[0]]));
const summary = {};
const records = {};
const excluded = {};
const count = { market: 0, social: 0 };
for (const [city, letter] of cities) {
  const result = rentRecords(await officialRentRows(letter), { from, to: generatedAt });
  for (const [reason, value] of Object.entries(result.excluded)) excluded[reason] = (excluded[reason] ?? 0) + value;
  const groups = {};
  for (const kind of ["market", "social"]) for (const { district, record } of result[kind]) {
    count[kind] += 1;
    const [, layout, building, parking, rent] = record;
    if (isCounted(record)) for (const scope of [district, WHOLE_CITY]) (((groups[scope] ??= {})[groupKey(layout, building, parking)] ??= {})[kind] ??= []).push(rent);
    if (kind === "market") (records[`${city}::${district}`] ??= []).push(record);
  }
  summary[city] = Object.fromEntries(Object.entries(groups).sort(([a], [b]) => a.localeCompare(b, "zh-Hant")).map(([district, keys]) => [district,
    Object.fromEntries(Object.entries(keys).sort(([a], [b]) => a.localeCompare(b)).map(([key, kinds]) => [key, Object.fromEntries(Object.entries(kinds).map(([kind, rents]) => [kind, summarizeRents(rents)]))]))]));
}
// 沒有人盯著的自動更新：官方檔少一截時格式仍然正確，但筆數會突然掉一大截，寧可沿用上次的
const previous = JSON.parse(await readFile(output, "utf8").catch(() => "null"));
if (previous) for (const [kind, before] of [["market", previous.marketCount], ["social", previous.socialCount]]) {
  if (count[kind] < before * 0.8) throw new Error(`${kind === "market" ? "一般租屋" : "社宅代管"}從 ${before} 筆掉到 ${count[kind]} 筆，可能沒有抓完整`);
}
const byNewest = (a, b) => b[0].localeCompare(a[0]) || a[4] - b[4] || JSON.stringify(a).localeCompare(JSON.stringify(b));
const header = {
  generatedAt, from, to: generatedAt, marketCount: count.market, socialCount: count.social, excluded,
  source: { name: "內政部不動產交易實價查詢服務網（租賃）", url: "https://plvr.land.moi.gov.tw/DownloadOpenData" },
};
// 一個分組、一筆紀錄各占一行，每次更新改了什麼一眼看得出來
const cityLines = Object.entries(summary).map(([city, districts]) => `${JSON.stringify(city)}:{\n${Object.entries(districts).map(([district, keys]) => `${JSON.stringify(district)}:${JSON.stringify(keys)}`).join(",\n")}\n}`);
const recordLines = Object.keys(records).sort().map((key) => `${JSON.stringify(key)}:[\n${records[key].sort(byNewest).map((record) => JSON.stringify(record)).join(",\n")}\n]`);
await writeFile(output, `${JSON.stringify(header).slice(0, -1)},\n"summary":{\n${cityLines.join(",\n")}\n},\n"records":{\n${recordLines.join(",\n")}\n}}\n`);
console.log(`租金行情：一般租屋 ${count.market} 筆、社宅代管 ${count.social} 筆（${from}～${generatedAt}）；不採用 ${Object.entries(excluded).map(([reason, value]) => `${reason} ${value}`).join("、")}`);
