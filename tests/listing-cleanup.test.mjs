import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { displayBuilder, INDIVIDUAL_BUILDER, isMinorListing, sameBuilder, matchesSearch, missingDataLabels } from "../app/catalogue.ts";
import { isResidentialUse } from "../scripts/scan-project-updates.mjs";
import { normalizeName } from "../scripts/data-utils.mjs";

// 2026-11 使用者回報：畫面太亂。以下規則確保卡片只顯示有用的資訊。
test("builder names drop people's names and agent notes from official records", () => {
  assert.equal(displayBuilder("昭揚開發股份有限公司:王愛國"), "昭揚開發股份有限公司");
  assert.equal(displayBuilder("築禾建設股份有限公司 起造人：黃劍輝"), "築禾建設股份有限公司");
  assert.equal(displayBuilder("家?開發地產有限公司 黃玉雪：如附表"), "家?開發地產有限公司");
  assert.equal(displayBuilder("九誠建設股份有限公司"), "九誠建設股份有限公司");
  assert.equal(displayBuilder("寶臨國際股份有限公司、元邑建築股份有限公司"), "寶臨國際股份有限公司、元邑建築股份有限公司"); // 合建不能少一家
});

test("tiny projects and parcel-numbered entries are treated as minor listings", () => {
  assert.equal(isMinorListing({ name: "康豐 ATM", households: 2 }), true);
  assert.equal(isMinorListing({ name: "楊富段1317、1317-1地號", households: 40 }), true);
  assert.equal(isMinorListing({ name: "九揚華樂", households: 10 }), false);
  assert.equal(isMinorListing({ name: "戶數未知", households: 0 }), false);
});

test("cards list missing data in one line instead of a placeholder per field", () => {
  assert.deepEqual(missingDataLabels({ price: null, amenity: { score: null }, quality: { status: "queued" } }), ["成交價", "生活機能", "品質查核"]);
  assert.deepEqual(missingDataLabels({ price: { median: 50 }, amenity: { score: 70 }, quality: { status: "reviewed" } }), []);
});

test("no displayed builder in the catalogue still contains a person or agent note", async () => {
  const { projects } = JSON.parse(await readFile(new URL("../data/processed/projects.json", import.meta.url), "utf8"));
  const leaked = projects.map((project) => displayBuilder(project.builder)).filter((name) => /[:：]|起造人|代理|負責人|董事長|[局處]長|等.{1,3}[人名]$/u.test(name) && !/中心等/u.test(name));
  assert.deepEqual(leaked, []);
});

// 2026-12：起造人是一般個人時，網站直接顯示了真名。
test("private individuals who build a project are never named", async () => {
  for (const name of ["王小明", "王小明、陳小華", "王小明等五人", "王小明等2名(王小明、陳小華)", "王小明 法定監護人"]) assert.equal(displayBuilder(name), INDIVIDUAL_BUILDER, name);
  assert.equal(displayBuilder("某某中心(代理董事長:王小明).甲乙建設股份有限公司"), "某某中心.甲乙建設股份有限公司");
  assert.equal(displayBuilder("交通部民用航空局局長王小明"), "交通部民用航空局");
  assert.equal(displayBuilder("甲建築經理股份有限公司(乙建設股份有限公司)"), "甲建築經理股份有限公司(乙建設股份有限公司）");
  assert.equal(displayBuilder("笙鋐建設"), "笙鋐建設");
  assert.equal(sameBuilder(INDIVIDUAL_BUILDER, INDIVIDUAL_BUILDER), false, "不同的個人不可以算成同一家建商");
  assert.match(await readFile(new URL("../scripts/build-client-data.mjs", import.meta.url), "utf8"), /builder: displayBuilder\(project\.builder\)/, "姓名不可以送到網頁");
});

// 2026-12：只收「住宅」兩個字，漏掉寫「住家用」「住商用」的案子，臺北市少了八成。
test("every official wording for housing is included and hotels, offices and factories are not", () => {
  for (const use of ["集合住宅", "住家用", "住商用", "店鋪、住家", "H2集合住?", "H2-供特定人長期住宿之場所，G3-店鋪", "住家用+健身服務業之營業性浴室"]) assert.equal(isResidentialUse(use), true, use);
  for (const use of ["商業用", "C2作業廠房", "一般事務所", "B4-供不特定人士休息住宿之場所", "旅館", "", undefined]) assert.equal(isResidentialUse(use), false, String(use));
});

// 分母是官方檔的全部列數，不看用途；如果拿自己的篩選結果當分母，篩選寫太窄時永遠看不出來
test("each city's catalogue covers nearly all rows in the official file", async () => {
  const { coverage } = JSON.parse(await readFile(new URL("../data/processed/update-report.json", import.meta.url), "utf8"));
  assert.deepEqual(Object.keys(coverage).sort(), ["臺北市", "新北市", "桃園市", "新竹縣", "新竹市"].sort());
  for (const [city, { officialRows, catalogue }] of Object.entries(coverage)) assert.ok(catalogue / officialRows > 0.85, `${city}官方有 ${officialRows} 筆，網站只收 ${catalogue} 案`);
  const { projects } = JSON.parse(await readFile(new URL("../data/processed/projects.json", import.meta.url), "utf8"));
  // 四個曾經漏收的大案
  for (const name of ["宏國大道城B區", "城心曜曜", "大同莊園III", "弘峻理享城"]) assert.ok(projects.some((project) => project.name === name), name);
});

test("names with characters missing from the official file are marked and still searchable", async () => {
  assert.equal(normalizeName("鉑?"), "鉑□");
  assert.equal(normalizeName("鉑\uFFFD"), "鉑□");
  assert.equal(matchesSearch("璞園□里東", [], "璞園滙里東"), true);
  assert.equal(matchesSearch("璞園□里東", [], "璞園滙"), true);
  assert.equal(matchesSearch("鉑□", [], "鉑金"), true);
  assert.equal(matchesSearch("站前新□", ["中壢區"], "新店"), false);
  assert.equal(matchesSearch("享JIA", [], "jia"), true);
  assert.equal(matchesSearch("遠雄", ["林口區"], "林口"), true);
  assert.equal(matchesSearch("遠雄", [], "遠東"), false);
  const { projects } = JSON.parse(await readFile(new URL("../data/processed/projects.json", import.meta.url), "utf8"));
  assert.deepEqual(projects.filter((project) => /[?\uFFFD]/u.test(project.name)).map((project) => project.name), []);
});
