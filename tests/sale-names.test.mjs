import test from "node:test";
import assert from "node:assert/strict";
import { matchSaleNames, placeTokens, rowsOf } from "../scripts/sale-names.mjs";
import { mergeRenamed, sameProject } from "../scripts/scan-project-updates.mjs";
import { emptyReleasesExpected } from "../scripts/official-sales.mjs";
import { normalizeName } from "../scripts/data-utils.mjs";

const project = (id, name, address, patch = {}) => ({ id, name, address, city: "桃園市", district: "中壢區", households: 100, buildingLand: "測試段1地號", ...patch });
const sales = (...names) => new Map(names.map(([name, address, count = 3]) => [normalizeName(name), Array.from({ length: count }, () => ({ 縣市: "桃園市", 鄉鎮市區: "中壢區", 土地位置建物門牌: address }))]));
const match = (projects, rows) => Object.fromEntries(matchSaleNames(projects, rows));

// 2027-01-02：約 6,000 筆簽約因為名稱寫法不同沒配到建案，這些建案看起來像沒有人買
test("sales written under another spelling of the name reach the right project", () => {
  assert.deepEqual(match([project("a", "逸偉Ａ＋", "園航路")], sales(["逸偉A+", "別的地方"])), { a: [normalizeName("逸偉A+")] }, "只差全形半形時不必對地址");
  assert.deepEqual(match([project("b", "宜雄耀綻", "松勤路與松勇路交叉口")], sales(["耀綻", "桃園市中壢區松勤路、松勇路交叉口"])), { b: ["耀綻"] });
  assert.deepEqual(match([project("c", "□左岸", "興北一路、和豐街")], sales(["宜誠?左岸", "桃園市中壢區興北一路、和豐街"])), { c: ["宜誠□左岸"] });
});

test("another phase, another road or two possible projects are never merged", () => {
  const road = "桃園市中壢區松勤路";
  assert.deepEqual(match([project("a", "雙子城", "松勤路")], sales(["雙子城二期", road], ["雙子城B區", road], ["雙子城3", road])), {});
  assert.deepEqual(match([project("a", "宜雄耀綻", "青埔路")], sales(["耀綻", road])), {});
  assert.deepEqual(match([project("a", "世界芯A棟", "松勤路"), project("b", "世界芯甲館", "松勤路")], sales(["世界芯", road])), {});
  assert.deepEqual(match([project("a", "宜雄耀綻", "松勤路", { households: 10 })], sales(["耀綻", road, 30])), {}, "比總戶數還多");
  assert.deepEqual([...placeTokens("桃園市中壢區松勤路二段5號、測試段12地號", "桃園市", "中壢區")], ["松勤路", "測試段"]);
});

test("sales under a former name still count", () => {
  const rows = sales(["舊名", "甲路"], ["新名", "甲路"]);
  assert.equal(rowsOf(project("a", "新名", "甲路", { formerNames: ["舊名"] }), rows, new Map()).length, 6);
});

test("a refiled or renamed project is recognised, and conflicting papers are not", () => {
  const base = { name: "和典永峰", builder: "甲建設", permitNo: "112中建字第00073號", buildingLand: "秀山段272地號" };
  assert.ok(sameProject(base, { ...base, name: "秀山晴", buildingLand: "秀山段256地號" }));
  assert.ok(sameProject(base, { ...base, permitNo: "112中建字第00073-02號" }));
  assert.ok(!sameProject(base, { ...base, permitNo: "別張", name: "別案" }));
  const row = { ...base, sourceKey: "k", households: 50, declaredDate: "2025-01-01" };
  const [only, ...rest] = mergeRenamed([row, { ...row, name: "新名", declaredDate: "2026-01-01" }]);
  assert.equal(rest.length, 0);
  assert.deepEqual([only.name, only.formerNames], ["新名", ["和典永峰"]]);
});

// 2027-01-02：第 4 季的季度檔公布後，官方把「過去各期」清空，更新程式因此停下來
test("an empty list of past releases is only accepted right after the quarter closes", () => {
  const at = (date) => new Date(`${date}T04:00:00Z`);
  assert.ok(emptyReleasesExpected(["115S3", "115S4"], at("2027-01-02")));
  assert.ok(emptyReleasesExpected(["115S4", "116S1"], at("2027-04-02")));
  assert.ok(!emptyReleasesExpected(["115S3"], at("2027-01-02")));
  assert.ok(!emptyReleasesExpected([], at("2027-01-02")));
});
