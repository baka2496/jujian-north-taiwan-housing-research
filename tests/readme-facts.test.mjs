import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { readmePhrases, rewriteReadme } from "../scripts/readme-facts.mjs";

// 資料更新到 2,391 案後，README 仍有好幾處停在 2,304、2,299 等舊數字。
test("README 的案數與涵蓋範圍和資料檔一致", async () => {
  const readme = await readFile(new URL("../README.md", import.meta.url), "utf8");
  const stale = (await readmePhrases()).filter((phrase) => !readme.includes(phrase));
  assert.deepEqual(stale, [], `README 要改成目前資料的數字（執行 node scripts/readme-facts.mjs）：\n${stale.join("\n")}`);
});

test("自動改寫 README 只動數字，找不到原句時會報錯", () => {
  assert.equal(rewriteReadme("前文 2,391 案收錄，截至 2026-11-17。", ["2,414 案收錄", "截至 2026-12-25"]), "前文 2,414 案收錄，截至 2026-12-25。");
  assert.throws(() => rewriteReadme("沒有這句", ["2,414 案收錄"]), /找不到/);
});
