import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { AREA_RATIO, FLOOR_RANGE, MAX_COMPARABLES, SIMILAR_RATIO } from "../app/asking-price.ts";
import { MIN_PRICE_SAMPLES } from "../app/decision.ts";
import { readmePhrases, rewriteReadme } from "../scripts/readme-facts.mjs";

// 資料更新到 2,391 案後，README 仍有好幾處停在 2,304、2,299 等舊數字。
test("README 和維護手冊的案數與涵蓋範圍和資料檔一致", async () => {
  const stale = [];
  for (const [name, phrases] of Object.entries(await readmePhrases())) {
    const text = await readFile(new URL(`../${name}`, import.meta.url), "utf8");
    stale.push(...phrases.filter((phrase) => !text.includes(phrase)).map((phrase) => `${name}：${phrase}`));
  }
  assert.deepEqual(stale, [], `文件要改成目前資料的數字（執行 node scripts/readme-facts.mjs）：\n${stale.join("\n")}`);
});

test("自動改寫 README 只動數字，找不到原句時會報錯", () => {
  assert.equal(rewriteReadme("前文 2,391 案收錄，截至 2026-11-17。", ["2,414 案收錄", "截至 2026-12-25"]), "前文 2,414 案收錄，截至 2026-12-25。");
  assert.throws(() => rewriteReadme("沒有這句", ["2,414 案收錄"]), /找不到/);
});

test("維護手冊的漲跌說明和實際算法一致", async () => {
  const [readme, code] = await Promise.all(["../docs/maintenance.md", "../app/price-change.ts"].map((name) => readFile(new URL(name, import.meta.url), "utf8")));
  const row = readme.split("\n").find((line) => line.startsWith("| 比以前便宜"));
  const constant = (name) => Number(code.match(new RegExp(`const ${name} = ([\\d.]+);`, "u"))[1]);
  for (const text of [`${constant("GAP_DAYS")} 天以前`, `坪數差 ${Math.round(constant("SAME_AREA") * 100)}% 以內`, `上下 ${FLOOR_RANGE} 層`, `最近 ${constant("MAX_BEFORE")} 筆`, `超過 ${Math.round(SIMILAR_RATIO * 100)}%`, `${constant("AGREE_RATIO") * 100}% 以上`, `不到 ${constant("FEW")} 筆要全部一致`, `不到 ${MIN_PRICE_SAMPLES} 筆`]) assert.ok(row.includes(text), text);
});

test("維護手冊的估計總價說明和實際算法一致", async () => {
  // 2026-12：算法改成看坪數相近的成交後，README 差點還寫著全案中位數
  const row = (await readFile(new URL("../docs/maintenance.md", import.meta.url), "utf8")).split("\n").find((line) => line.startsWith("| 總預算（含車位）"));
  assert.ok(row.includes(`±${Math.round(AREA_RATIO * 100)}%`), "坪數範圍");
  assert.ok(row.includes(`滿 ${MIN_PRICE_SAMPLES} 筆`), "最少筆數");
  assert.ok(row.includes(`最近 ${MAX_COMPARABLES} 筆`), "最多筆數");
});
