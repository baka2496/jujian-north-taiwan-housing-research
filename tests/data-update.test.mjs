import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { deflateRawSync } from "node:zlib";
import { updateProblems } from "../scripts/check-update-size.mjs";
import { carryOverRoutes, needsOfficialLookup, needsRetry, reusableAmenity } from "../scripts/enrich-amenities.mjs";
import { referencePeakDate } from "../scripts/enrich-route-times.mjs";
import { emptyReleasesExpected, readZipEntries, releasesIn, seasonsIn } from "../scripts/official-sales.mjs";
import { latestTransactions } from "../scripts/transaction-records.mjs";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const { projects, priceCoverage } = JSON.parse(await read("data/processed/projects.json"));

// 最小的 ZIP：只有這個測試需要的欄位
function zipOf(files) {
  const parts = []; const directory = []; let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = deflateRawSync(Buffer.from(text)); const label = Buffer.from(name);
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(data.length, 18); local.writeUInt16LE(label.length, 26);
    const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(8, 10); central.writeUInt32LE(data.length, 20); central.writeUInt16LE(label.length, 28); central.writeUInt32LE(offset, 42);
    parts.push(local, label, data); directory.push(central, label); offset += 30 + label.length + data.length;
  }
  const end = Buffer.alloc(22); const size = directory.reduce((total, part) => total + part.length, 0);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(size, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, ...directory, end]);
}

// 2026-12：季度檔只到 8 月、本期只有 10 天，中間的成交每次更新都被蓋掉（大河吾疆 12 筆成交消失）。
test("sales between the last season file and the current release are not lost", () => {
  // 季度檔剛公布時官方會清空過去各期，這時最新一季要是剛結束的那一季
  assert.ok(priceCoverage.releases?.length >= 1 || emptyReleasesExpected([priceCoverage.historyTo], new Date(`${priceCoverage.checkedAt}T04:00:00Z`)), "沒有合併過去各期的成交");
  const months = new Set(projects.map((project) => project.price?.latestDate?.slice(0, 7)).filter(Boolean));
  const latest = [...months].sort().at(-1);
  for (let back = 0; back < 4; back += 1) {
    const date = new Date(`${latest}-15T00:00:00Z`); date.setUTCMonth(date.getUTCMonth() - back);
    const month = date.toISOString().slice(0, 7);
    assert.ok(months.has(month), `${month} 完全沒有成交，可能又漏抓一段時間`);
  }
  assert.ok(projects.find((project) => project.name === "大河吾疆")?.price?.count >= 11);
});

test("official release lists and zip files are parsed strictly", () => {
  assert.deepEqual(releasesIn(`downloadLast('20261011') downloadLast('20261001') downloadLast('20261011')`), ["20261001", "20261011"]);
  assert.deepEqual(seasonsIn(`<option value="109S4"><option value="115S3"><option value="110S1">`), ["110S1", "115S3"]);
  const entries = readZipEntries(zipOf({ "h_lvr_land_b.csv": "建案名稱\n甲", "../evil.csv": "x" }), ["h_lvr_land_b.csv"]);
  assert.deepEqual([...entries.keys()], ["h_lvr_land_b.csv"]);
  assert.equal(entries.get("h_lvr_land_b.csv").toString("utf8"), "建案名稱\n甲");
  assert.throws(() => readZipEntries(Buffer.from("系統訊息：施工中，請稍後再試"), ["a"]), /不完整/);
});

test("a later cancellation still removes the earlier sale", () => {
  const sale = { 編號: "A1", 解約情形: "", 單價元平方公尺: "200000" };
  assert.equal(latestTransactions([sale, { ...sale, 解約情形: "全部解約1150901" }]).length, 0);
});

// 2026-12：新北市開放資料停在 115 年 2 月，林口的房價因此十個月沒更新（九揚華都只用 19 筆算，實際有 287 筆）。
test("Linkou prices are as recent as the other districts", () => {
  const latest = (region) => projects.filter((project) => region(project.region)).map((project) => project.price?.latestDate || "").sort().at(-1);
  const gapDays = (Date.parse(latest((name) => name !== "林口")) - Date.parse(latest((name) => name === "林口"))) / 86_400_000;
  assert.ok(gapDays <= 45, `林口最新成交比其他地區晚了 ${gapDays} 天`);
});

test("an unattended update is stopped when sales vanish or prices jump", () => {
  const make = (count, median, length = 100) => Array.from({ length }, (_, index) => ({ id: `p${index}`, name: `建案${index}`, city: "桃園市", district: "中壢區", price: count ? { count, median } : null }));
  assert.deepEqual(updateProblems(make(20, 40), make(21, 41)), []);
  assert.match(updateProblems(make(20, 40), make(20, 40, 98)).join(), /不見了/);
  assert.match(updateProblems(make(20, 40), make(15, 40)).join(), /掉到/);
  assert.match(updateProblems(make(20, 40), make(20, 80)).join(), /突然變動/);
  assert.match(updateProblems(make(20, 40), make(0, 40)).join(), /變成沒有成交/);
});

test("routes are reused only when the location and the facility are unchanged", () => {
  const routes = { walking: { durationMinutes: 5 }, driving: { durationMinutes: 2 }, peakDriving: { durationMinutes: 3 } };
  const location = { latitude: 25, longitude: 121, confidence: "low" };
  const poi = { id: "n1", latitude: 25.001, longitude: 121 };
  const previous = { location, scoreReliability: "approximate", distanceScore: 60, score: 72, nearest: { park: { ...poi, routes } } };
  assert.deepEqual(carryOverRoutes(previous, location, { park: poi }, true).park.routes, routes);
  assert.equal(carryOverRoutes(previous, { ...location, latitude: 25.01 }, { park: poi }, true).park.routes, undefined);
  assert.equal(carryOverRoutes(previous, location, { park: { ...poi, id: "n2" } }, true).park.routes, undefined);
  assert.equal(reusableAmenity(previous, location).score, 60, "沿用時要還原成直線分數，否則會重複加權");
  assert.equal(reusableAmenity(previous, { ...location, longitude: 121.1 }), null);
  assert.equal(referencePeakDate("2026-11-19", "2026-12-25"), "2026-11-19");
  assert.equal(referencePeakDate("2026-11-19", "2027-07-01"), "2027-07-02");
  assert.equal(needsOfficialLookup({ method: "region-center" }, true), true);
  assert.equal(needsOfficialLookup({ method: "region-center", officialLookup: "no-match" }, true), false);
  assert.equal(needsOfficialLookup({ method: "nlsc-road-extent" }, true), false);
  assert.equal(needsOfficialLookup({ method: "official-house-number" }, true), false);
  const missed = { method: "region-center", officialLookup: "no-match" };
  const project = (address) => ({ city: "桃園市", district: "新屋區", address });
  assert.deepEqual(["三民路一段873號旁", "後庄21號旁", "中山路與民生路口", "三民路一段"].map((address) => needsRetry(project(address), missed)), [true, true, true, false], "只重查寫了門牌或路口的建案");
  assert.equal(needsRetry(project("三民路一段873號旁"), { method: "official-house-number" }), false, "已有位置的不動");
});

// 2026-12：分享到 LINE 的說明與圖片寫了「環境風險」「建商售後」，但網站沒有這些資料。
test("public descriptions only mention features the site really has", async () => {
  const [page, metadata, home] = await Promise.all([read("app/page.tsx"), read("app/site-metadata.ts"), read("app/Home.tsx")]);
  assert.doesNotMatch(page + metadata, /環境風險|淹水|液化/u);
  if (/售後處理<\/span><strong>資料不足/u.test(home)) assert.doesNotMatch(page + metadata, /售後/u);
  assert.match(page, /實價登錄估算總價/u);
});

test("the scheduled update runs every check before it touches main", async () => {
  const workflow = await read(".github/workflows/data-update.yml");
  const publish = workflow.indexOf("git push origin HEAD:main");
  assert.ok(publish > 0);
  for (const step of ["check-update-size.mjs", "npm run typecheck", "npm run lint", "npm run data:check", "npm test"]) {
    const index = workflow.indexOf(step);
    assert.ok(index > 0 && index < publish, `${step} 必須在更新 main 之前執行`);
  }
  assert.doesNotMatch(workflow, /continue-on-error/);
});

test("the site is published only from a main that passed its checks", async () => {
  const [deploy, update] = await Promise.all([read(".github/workflows/deploy.yml"), read(".github/workflows/data-update.yml")]);
  assert.match(deploy, /workflows: \[CI, 自動更新資料, 每天更新租屋\]/);
  assert.match(deploy, /workflow_run\.conclusion == 'success' && github\.event\.workflow_run\.event != 'pull_request'/);
  assert.ok(deploy.indexOf("npm test") > 0 && deploy.indexOf("npm test") < deploy.indexOf("wrangler deploy"));
  assert.match(deploy, /group: deploy-production\s+cancel-in-progress: false/);
  // 只有一個地方會發布，資料更新和 PR 合併才不會互相蓋掉
  assert.doesNotMatch(update, /wrangler deploy/);
});
