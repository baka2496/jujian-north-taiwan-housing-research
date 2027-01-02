import { readFile, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const snapshot = process.argv.includes("--snapshot");
const sourceFlag = snapshot ? "--snapshot" : "--download";
const acceptArgs = process.argv.filter((arg) => arg.startsWith("--accept="));
// --relocate：定位規則改進時用，不下載新資料，只重新定位並補算位置有變的建案
// --retry-unlocated：同上，但只重查「位置未確認」的建案，已有位置的不動
const retryUnlocated = process.argv.includes("--retry-unlocated");
// --parcels：只用基地地號補準還在賣的建案（--parcels=all 為全部建案），其他位置不動
const parcels = process.argv.find((arg) => arg.startsWith("--parcels"));
const relocate = retryUnlocated || Boolean(parcels) || process.argv.includes("--relocate");
const amenityMode = relocate ? "new" : process.argv.includes("--amenities") ? "all" : process.argv.includes("--amenities-new") ? "new" : null;
const scripts = [
  ...(relocate ? [] : [
    ["scan-project-updates.mjs", sourceFlag, ...acceptArgs],
    ...(!snapshot ? [["refresh-project-prices.mjs", "--download"]] : process.argv.includes("--legacy-cache") ? [["refresh-project-prices.mjs"]] : []),
    // 成交檔已由 refresh-project-prices 下載，這裡直接讀，避免同一批檔案抓兩次
    ["refresh-regional-prices.mjs", ...(snapshot ? ["--snapshot"] : [])],
    ["sync-regional-amenities.mjs"],
  ]),
  // --amenities 全部重查；--amenities-new 只處理新建案與地址有改的建案（自動更新用）
  ...(amenityMode ? [["enrich-amenities.mjs", ...(amenityMode === "new" ? ["--new-only"] : []), ...(parcels ? [parcels] : retryUnlocated ? ["--retry-unlocated"] : relocate ? ["--relocate"] : [])], ["enrich-route-times.mjs"], ["enrich-commute.mjs"]] : []),
  ["build-quality-evidence.mjs"],
  ["build-regional-supply.mjs"],
];
// 租房資料另外處理：抓不到就沿用上次的，不讓它擋下建案和成交的更新。畫面會寫出資料日期，太舊時資料檢查會擋下。
const rentScripts = snapshot || relocate ? [] : [["build-rent-market.mjs", "rents.json", "--download"], ["refresh-rent-listings.mjs", "rent-listings.json"]];
// Preserve the last coherent release if a source, generator or validation fails.
const backupNames = ["projects.json", "amenities.json", "quality-evidence.json", "regional-supply.json", "update-report.json", "commute.json", "sales.json", "rents.json", "rent-listings.json"];
const backups = new Map(await Promise.all(backupNames.map(async (name) => [name, await readFile(path.join(root, "data/processed", name))])));

for (const [script, ...arguments_] of scripts) {
  console.log(`\n▶ ${script}`);
  const result = spawnSync(process.execPath, ["--experimental-strip-types", "--disable-warning=ExperimentalWarning", path.join(root, "scripts", script), ...arguments_], {
    cwd: root,
    stdio: "inherit",
  });
  if (result.status !== 0) {
    for (const [name, content] of backups) await writeFile(path.join(root, "data/processed", name), content);
    console.error("更新失敗：已還原所有 processed 資料至更新前版本，下載快取保留供排查。");
    process.exit(result.status ?? 1);
  }
}

for (const [script, file, ...arguments_] of rentScripts) {
  console.log(`\n▶ ${script}`);
  const result = spawnSync(process.execPath, ["--experimental-strip-types", "--disable-warning=ExperimentalWarning", path.join(root, "scripts", script), ...arguments_], { cwd: root, stdio: "inherit" });
  if (result.status !== 0) {
    await writeFile(path.join(root, "data/processed", file), backups.get(file));
    console.error(`⚠ ${file} 這次沒有更新，沿用上次的內容`);
  }
}

const processed = path.join(root, "data", "processed");
const reportPath = path.join(processed, "update-report.json");
const [report, projects, amenities, quality, regionalSupply] = await Promise.all([
  readFile(reportPath, "utf8").then(JSON.parse),
  readFile(path.join(processed, "projects.json"), "utf8").then(JSON.parse),
  readFile(path.join(processed, "amenities.json"), "utf8").then(JSON.parse),
  readFile(path.join(processed, "quality-evidence.json"), "utf8").then(JSON.parse),
  readFile(path.join(processed, "regional-supply.json"), "utf8").then(JSON.parse),
]);
report.pipeline = {
  status: "complete",
  sourceMode: relocate ? report.pipeline.sourceMode : snapshot ? "local-snapshot" : "download",
  amenityMode: amenityMode === "new" ? "new-projects-only" : amenityMode ? "official-intersections-and-enabled-region-routes-refreshed" : "preserved-reviewed-data-new-projects-pending",
  pricedProjects: projects.priceCoverage.pricedProjects,
  totalProjects: projects.projects.length,
  individualLocationProjects: Object.values(amenities.projects).filter((project) => !["region-center", "catalogue-fallback"].includes(project.location.method)).length,
  verifiedLocationProjects: Object.values(amenities.projects).filter((project) => ["high", "medium"].includes(project.location.confidence)).length,
  approximateLocationProjects: Object.values(amenities.projects).filter((project) => project.location.confidence === "low").length,
  districtOnlyLocationProjects: Object.values(amenities.projects).filter((project) => project.location.confidence === "estimated").length,
  amenityScoredProjects: Object.values(amenities.projects).filter((project) => project.score !== null).length,
  locationUpdatedAt: amenities.generatedAt,
  qualityQueuedCount: quality.summary.queuedCount,
  qualityReviewedCount: quality.summary.reviewedCount,
  regionalSupplyPeriod: regionalSupply.latestPeriod,
};
await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");

console.log("\n▶ validate-data.mjs");
const validation = spawnSync(process.execPath, [path.join(root, "scripts", "validate-data.mjs")], {
  cwd: root,
  stdio: "inherit",
});
if (validation.status !== 0) {
  for (const [name, content] of backups) await writeFile(path.join(root, "data/processed", name), content);
  console.error("更新失敗：已還原所有 processed 資料至更新前版本，下載快取保留供排查。");
  process.exit(validation.status ?? 1);
}
const readme = spawnSync(process.execPath, [path.join(root, "scripts", "readme-facts.mjs")], { cwd: root, stdio: "inherit" });
if (readme.status !== 0) console.error("README 和維護手冊的數字沒有自動更新，請手動核對。");
console.log("\n安全更新完成；請查看 data/processed/update-report.json 的變更報告。");
