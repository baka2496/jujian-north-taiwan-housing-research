import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const readJson = async (name) => JSON.parse(await read(`data/processed/${name}`));
const format = (value) => value.toLocaleString("en-US");

// 資料更新到 2,391 案後，README 仍有好幾處停在 2,304、2,299 等舊數字。
test("README 的案數與涵蓋範圍和資料檔一致", async () => {
  const [readme, catalogue, report, quality] = await Promise.all([
    read("README.md"), readJson("projects.json"), readJson("update-report.json"), readJson("quality-evidence.json"),
  ]);
  const { projects, priceCoverage, generatedAt } = catalogue;
  const { summary, pipeline } = report;
  const total = format(projects.length);
  const inRegion = (region) => format(projects.filter((project) => project.region === region).length);
  const regions = ["林口", "A7", "桃園其他", "新北其他", "新竹市", "新竹縣", "臺北市"];

  const expected = [
    `北北桃竹_${total.replace(",", "%2C")}_案`,
    `北北桃竹 ${total} 案跨區比較`,
    `The catalogue contains ${total} identifiable`,
    `資料截至 ${generatedAt}`,
    `- ${total} 案：${regions.map((region) => `${region} ${inRegion(region)}`).join("、")}。`,
    `${format(projects.filter((project) => project.households < 20).length)} 案為少於 20 戶`,
    `全目錄有 ${format(priceCoverage.pricedProjects)} 案成交樣本`,
    `原 ${quality.summary.reviewedCount} 案品質查核與 ${quality.summary.contractEventCount} 筆契約查核`,
    `目前 ${format(pipeline.individualLocationProjects)} 案有個別道路／路口參考點`,
    `其中 ${format(pipeline.verifiedLocationProjects)} 案對到官方路口等可信位置，${format(pipeline.approximateLocationProjects)} 案是道路概略位置`,
    `共 ${format(summary.officialEligibleCount)} 筆具名住宅候選，${total} 案收錄，${format(summary.ambiguousCount)} 筆身分歧義`,
    `另有 ${format(summary.missingFromCurrentSourceCount)} 筆既有建案在這次來源中找不到`,
    `地圖只把 ${format(pipeline.individualLocationProjects)} 案`,
    `其餘 ${format(pipeline.districtOnlyLocationProjects)} 案以行政區彙整`,
  ];
  const stale = expected.filter((phrase) => !readme.includes(phrase));
  assert.deepEqual(stale, [], `README 要改成目前資料的數字：\n${stale.join("\n")}`);
});
