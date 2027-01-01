import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { gzipSync } from "node:zlib";
import { prescreenCandidate } from "../app/decision.ts";
import { comparableSales } from "../app/asking-price.ts";
import { miniMapTiles } from "../app/map-geo.ts";
import { sizePrices } from "../scripts/size-prices.mjs";
import { isResidentialSale, parkingAmounts, saleFacts, summarizeAmounts } from "../scripts/transaction-records.mjs";

// 2026-12 使用者問「整個 UI 和 UX 能不能做到世界第一」，實測後發現的問題，每一項都在這裡防止再犯。
const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const { projects: catalogue, generatedAt } = JSON.parse(await read("data/processed/projects.json"));
const { projects: sales } = JSON.parse(await read("data/processed/sales.json"));
const projects = catalogue.map((project) => ({ ...project, sizePrices: sizePrices(sales[project.id] ?? [], generatedAt.slice(0, 10)) }));
const commute = JSON.parse(await read("data/processed/commute.json"));
const hubs = commute.hubs.map((hub) => hub.name);
const needs = { budget: 2000, indoor: 20, maxAge: 5, elevator: true, parking: true, destinationA: "", destinationB: "", commute: 40 };
const screen = (change = {}) => projects.map((project) => ({ project, result: prescreenCandidate({ ...needs, ...change }, { ...project, commute: commute.minutes[project.id] ?? null }, "2026-12-22", hubs) }));
const screenOne = (project) => prescreenCandidate(needs, project, "2026-12-22", hubs);
const shown = (rows) => rows.filter((row) => row.result.level !== "over").length;
const within = (rows) => rows.filter((row) => row.result.level === "within").length;

test("every requirement on the form really changes the real catalogue", () => {
  const base = screen();
  assert.ok(shown(screen({ maxAge: 0 })) - shown(base) > 500, "屋齡條件沒有作用");
  assert.ok(shown(base) - shown(screen({ destinationA: "台北車站" })) > 300, "通勤條件沒有作用");
  assert.ok(within(screen({ elevator: false })) - within(base) > 50, "電梯條件沒有作用");
  assert.ok(within(screen({ parking: false })) - within(base) > 20, "車位條件沒有作用");
});

test("nothing shown as a completed home lacks an official first registration", () => {
  for (const { project, result } of screen()) if (result.level !== "over") assert.ok(project.firstRegistrationDate, project.name);
});

test("projects labelled within budget really have large enough homes sold within it", () => {
  const invented = []; let checked = 0;
  for (const { project, result } of screen()) {
    if (result.level !== "within" || project.building?.kind === "townhouse") continue;
    // 直接用逐筆成交驗證：真的有夠大（差一成以內）又買得起的戶別，不是用單價乘出一間不存在的房子
    checked += 1;
    const real = (sales[project.id] ?? []).some(([, floor, area, unit]) => floor > 1 && area >= (20 / 0.67) * 0.85 && unit * area + project.parking.median <= 2000 * 1.03);
    if (!real) invented.push(project.name);
  }
  assert.ok(checked > 300 && invented.length / checked < 0.02, `${checked} 案標成在預算內，${invented.length} 案其實買不到：${invented.slice(0, 5).join("、")}`);
});

test("the estimate and the asking-price check quote the same going rate for the same size", () => {
  // 同一頁不能出現兩種行情；分格最多差 5% 坪數，挑到的成交可能差幾筆，所以比整體而不是逐案
  const area = 20 / 0.67;
  let same = 0, compared = 0;
  for (const project of projects) {
    const match = project.building?.kind === "townhouse" ? null : comparableSales(sales[project.id] ?? [], null, area, generatedAt.slice(0, 10));
    const estimate = screenOne(project).budget;
    if (!match?.sameArea || !estimate.source?.includes("坪數相近")) continue;
    compared += 1;
    const units = match.records.map((record) => record[3]).sort((a, b) => a - b);
    const median = (units[(units.length - 1) >> 1] + units[units.length >> 1]) / 2;
    if (Math.abs(Number.parseFloat(estimate.source) - median) <= median * 0.03) same += 1;
  }
  assert.ok(compared > 1000 && same / compared > 0.95, `${compared} 案中只有 ${same} 案一致`);
});

test("parking and building facts come from residential government sales", () => {
  assert.ok(projects.filter((project) => project.parking).length / projects.length > 0.95);
  assert.ok(projects.filter((project) => project.parking?.basis === "project").length > 1300);
  assert.ok(projects.filter((project) => project.price).every((project) => project.building), "有住宅成交就要有建物型態");
  const sale = (type, deal, parking) => ({ 建物型態: type, 交易筆棟數: deal, 總價元: "20000000", 車位總價元: parking });
  assert.equal(isResidentialSale(sale("店面(店鋪)")), false);
  assert.equal(isResidentialSale(sale("住宅大樓(11層含以上有電梯)")), true);
  assert.equal(isResidentialSale({}), true); // 舊來源沒有這個欄位時不丟資料
  assert.deepEqual(parkingAmounts([sale("", "土地1建物1車位2", "4000000"), sale("", "土地1建物1車位1", "0"), sale("", "土地1建物1車位0", "0")]), [200]);
  assert.equal(saleFacts([sale("公寓(5樓含以下無電梯)")]).building.elevator, "no");
  assert.equal(saleFacts([sale("透天厝")]).building.kind, "townhouse");
  assert.equal(saleFacts([sale("透天厝")]).housePrice.median, 2000);
  assert.equal(saleFacts([{}]).building, null);
  assert.equal(summarizeAmounts([]), null);
});

test("the first load stays light and project details load on demand", async () => {
  for (const file of (await readdir(new URL("../app/", import.meta.url))).filter((name) => /\.tsx?$/.test(name))) {
    assert.doesNotMatch(await read(`app/${file}`), /data\/processed/, `${file} 不可以直接載入整份資料，請用 site-data`);
  }
  const assets = new URL("../dist/client/assets/", import.meta.url);
  let total = 0;
  for (const name of (await readdir(assets)).filter((name) => name.endsWith(".js"))) total += gzipSync(await readFile(new URL(name, assets))).length;
  assert.ok(total < 900 * 1024, `首頁程式壓縮後 ${Math.round(total / 1024)} KB，超過 900 KB`);
  const details = await readdir(new URL("../dist/client/data/detail/", import.meta.url));
  let count = 0;
  for (const name of details) count += Object.keys(JSON.parse(await readFile(new URL(`../dist/client/data/detail/${name}`, import.meta.url), "utf8"))).length;
  assert.equal(count, projects.length, "每個建案都要有細節檔");
});

test("a shared project link names the project, and unknown ids fall back safely", async () => {
  const { default: worker } = await import(`${new URL("../dist/server/index.js", import.meta.url).href}?share=${Date.now()}`);
  const open = async (query) => (await worker.fetch(new Request(`http://localhost/${query}`, { headers: { accept: "text/html" } }), { ASSETS: { fetch: async () => new Response("", { status: 404 }) } }, { waitUntil() {}, passThroughOnException() {} })).text();
  const sample = projects.find((project) => project.id === "a7-06-08ce9d");
  const html = await open(`?project=${encodeURIComponent(sample.id)}`);
  assert.ok(html.includes(`<title>${sample.name}｜${sample.city}${sample.district}｜居鑑</title>`));
  assert.match(html, /property="og:title" content="[^"]+｜居鑑"/);
  // 分頁圖示要連到真的存在的檔案
  for (const icon of ["hg-icon-96.png", "hg-icon-dark-96.png", "hg-apple-touch-icon.png"]) {
    assert.ok(html.includes(`href="/${icon}"`), icon);
    assert.ok((await readFile(new URL(`../dist/client/${icon}`, import.meta.url))).length > 500, icon);
  }
  for (const bad of ["?project=does-not-exist", "?project=constructor", "?project=%3Cscript%3E"]) assert.match(await open(bad), /<title>居鑑｜看屋前，先看懂取捨<\/title>/);
});

test("opening a project has its own address, the back button closes it, and it is the one clicked", async () => {
  const home = await read("app/Home.tsx");
  assert.match(home, /pushState\(\{ \.\.\.window\.history\.state, jujianDetail: true \}, "", urlForProject\(openProjectId\)\)/);
  assert.match(home, /addEventListener\("popstate", followUrl\)/);
  assert.match(home, /const active = \(detailOpen \? projectById\.get\(selectedId\) : undefined\) \|\|/);
  assert.match(home, /onClick=\{shareProject\}/);
  // 詳細頁、地圖快速資訊與比較表都要有和卡片同一個估計總價
  assert.ok((home.match(/估計總價/g) ?? []).length >= 4);
  // 沒有坪數相近的成交時會改用更大的戶別，每一處都要寫出實際是幾坪
  assert.ok((home.match(/estimateScope\(/g) ?? []).length >= 4);
  assert.doesNotMatch(home, /估計總價<\/span>.*室內 \{buyer/);
  // 無法估算時每一處都要說出來，不能整塊消失（地圖快速資訊曾漏掉）
  assert.doesNotMatch(home, /budget\.total && <div/);
  // 無法估算時，打開那一行也要說明原因
  assert.match(home, /<summary><span>估計總價<\/span><b>\{activeEstimate\.budget\.total \?\? "無法估算"\}<\/b><\/summary>\s*<p>\{activeEstimate\.budget\.detail\}/);
});

test("unreviewed quality is never coloured like a pass", async () => {
  const home = await read("app/Home.tsx");
  assert.doesNotMatch(home, /activeQualityAttention \? "attention" : "clear"/);
});

test("the requirements are native menus behind one pill, so results are on the first screen", async () => {
  const workspace = await read("app/DecisionWorkspace.tsx");
  const sentence = workspace.slice(workspace.indexOf('<div className="needs">'), workspace.indexOf('className="map-chips"'));
  for (const label of ["縣市", "行政區", "室內坪數", "屋齡", "車位", "電梯", "單程最多幾分鐘"]) assert.ok(sentence.includes(` label="${label}"`), label);
  assert.equal(sentence.match(/<input/g).length, 2, "只有案名和預算要打字");
  assert.match(await read("app/Pick.tsx"), /<select aria-label=\{label\}/);
});

const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16) / 255).map((value) => value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (light + 0.05) / (dark + 0.05); };
test("secondary text and accent buttons meet the 4.5 readability guideline", async () => {
  const css = await read("app/globals.css");
  const token = (name) => css.match(new RegExp(`--ui-${name}:(#[0-9a-f]{6})`))[1];
  assert.ok(contrast(token("sub"), token("bg")) >= 4.5);
  assert.ok(contrast(token("sub"), "#eef0f3") >= 4.5, "分頁膠囊的灰底");
  assert.ok(contrast(token("accent"), "#ffffff") >= 4.5);
  assert.doesNotMatch(css, /background:#f47a2e; color:white/); // 橘底白字只有 2.7
});

test("the card map always covers the whole card without grey strips", () => {
  for (const project of [[25.0477, 121.517], [24.8014, 120.9717], [25.2, 121.65], [24.95332, 121.22616]]) {
    const { tiles, pointX, pointY } = miniMapTiles(...project);
    assert.equal(tiles.length, 6);
    assert.ok(pointX >= 256 && 768 - pointX >= 256 && pointY >= 128 && 512 - pointY >= 128);
  }
});
