import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

// README 和維護手冊裡會隨資料變動的句子。更新資料後自動改寫，測試也用同一份清單檢查，不再有人手漏改。
const root = new URL("../", import.meta.url);
const readJson = async (name) => JSON.parse(await readFile(new URL(`data/processed/${name}`, root), "utf8"));
const format = (value) => value.toLocaleString("en-US");
const regionLabels = ["林口", "A7", "桃園其他", "新北其他", "新竹市", "新竹縣", "臺北市"];
const seasonText = (season) => { const [, year, quarter] = /^(\d{3})S([1-4])$/u.exec(season); return `${year} 年第 ${quarter} 季`; };

export async function readmePhrases() {
  const [catalogue, report, quality, rents] = await Promise.all(["projects.json", "update-report.json", "quality-evidence.json", "rents.json"].map(readJson));
  const { projects, priceCoverage, generatedAt } = catalogue;
  const { summary, pipeline } = report;
  const total = format(projects.length);
  const inRegion = (region) => format(projects.filter((project) => project.region === region).length);
  const readme = [
    `共收錄 ${total} 個新建案，其中 ${format(priceCoverage.pricedProjects)} 個有成交紀錄`,
    `建案資料截至 ${generatedAt}`,
    `房屋品質目前只查核 ${format(quality.summary.reviewedCount)} 案`,
  ];
  const maintenance = [
    `The catalogue contains ${total} identifiable`,
    `資料截至 ${generatedAt}`,
    `使用 ${generatedAt} 下載的官方 CSV`,
    `- ${total} 案：${regionLabels.map((region) => `${region} ${inRegion(region)}`).join("、")}。`,
    `${format(projects.filter((project) => project.households < 20).length)} 案為少於 20 戶`,
    `全目錄有 ${format(priceCoverage.pricedProjects)} 案成交樣本`,
    `取自 ${seasonText(priceCoverage.historyFrom)}到 ${seasonText(priceCoverage.historyTo)}`,
    `原 ${quality.summary.reviewedCount} 案品質查核與 ${quality.summary.contractEventCount} 筆契約查核`,
    `目前 ${format(pipeline.individualLocationProjects)} 案有個別門牌、道路或路口參考點`,
    `其中 ${format(pipeline.verifiedLocationProjects)} 案對到基地地號或官方路口等可信位置，${format(pipeline.approximateLocationProjects)} 案是門牌或道路概略位置`,
    `共 ${format(summary.officialEligibleCount)} 筆具名住宅候選，${total} 案收錄，${format(summary.ambiguousCount)} 筆身分歧義`,
    `另有 ${format(summary.missingFromCurrentSourceCount)} 筆既有建案在這次來源中找不到`,
    `地圖只把 ${format(pipeline.individualLocationProjects)} 案`,
    `其餘 ${format(pipeline.districtOnlyLocationProjects)} 案以行政區彙整`,
    `一般租屋 ${format(rents.marketCount)} 筆、社會住宅代管 ${format(rents.socialCount)} 筆（租約資料截至 ${rents.generatedAt}）`,
  ];
  return { "README.md": readme, "docs/maintenance.md": maintenance };
}

/** 把句子裡的數字換成萬用比對，用來在文件找到同一句的舊版本。 */
export function phrasePattern(phrase) {
  return new RegExp(phrase.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&").replace(/\d{4}-\d{2}-\d{2}|\d[\d,]*/gu, (token) => /^\d{4}-/u.test(token) ? "\\d{4}-\\d{2}-\\d{2}" : "\\d[\\d,]*"), "gu");
}

export function rewriteReadme(readme, phrases) {
  return phrases.reduce((text, phrase) => {
    const found = text.match(phrasePattern(phrase)) || [];
    if (!found.length) throw new Error(`文件找不到這句的舊版本：${phrase}`);
    return text.replace(phrasePattern(phrase), () => phrase);
  }, readme);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const [name, phrases] of Object.entries(await readmePhrases())) {
    const target = new URL(name, root);
    await writeFile(target, rewriteReadme(await readFile(target, "utf8"), phrases));
  }
  console.log("README 和維護手冊的案數與日期已更新");
}
