import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { normalizeName } from "./data-utils.mjs";

// 沒有人盯著的自動更新，要先擋下「格式都對、內容不對」的情況：
// 官方檔案少一截、欄位意思改變時，資料檢查會過，但成交會大量消失或房價整批跳動。
const saleCount = (projects) => projects.reduce((total, project) => total + (project.price?.count || 0), 0);

export function updateProblems(before, after) {
  const problems = [];
  const previous = new Map(before.map((project) => [project.id, project]));
  const current = new Map(after.map((project) => [project.id, project]));
  const removed = before.filter((project) => !current.has(project.id));
  if (removed.length) problems.push(`${removed.length} 個既有建案不見了，例如${removed.slice(0, 3).map((project) => project.name).join("、")}`);
  if (saleCount(after) < saleCount(before) * 0.995) problems.push(`成交總筆數從 ${saleCount(before)} 掉到 ${saleCount(after)}`);
  const lost = after.filter((project) => previous.get(project.id)?.price?.count >= 10 && !project.price);
  if (lost.length) problems.push(`${lost.length} 個原本有 10 筆以上成交的建案變成沒有成交，例如${lost.slice(0, 3).map((project) => project.name).join("、")}`);
  const compared = after.filter((project) => previous.get(project.id)?.price?.count >= 10 && project.price);
  const jumped = compared.filter((project) => Math.abs(project.price.median / previous.get(project.id).price.median - 1) > 0.15);
  if (jumped.length > Math.max(5, compared.length * 0.01)) problems.push(`${jumped.length} 個建案的房價中位數突然變動超過 15%，例如${jumped.slice(0, 3).map((project) => project.name).join("、")}`);
  const names = new Set(after.map((project) => `${project.city}${project.district}${normalizeName(project.name)}`));
  if (names.size < after.length * 0.9) problems.push("同名建案異常增加，可能重複匯入");
  return problems;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const before = JSON.parse(execFileSync("git", ["show", "HEAD:data/processed/projects.json"], { cwd: root, maxBuffer: 1024 ** 3, encoding: "utf8" })).projects;
  const after = JSON.parse(await readFile(path.join(root, "data/processed/projects.json"), "utf8")).projects;
  const problems = updateProblems(before, after);
  if (problems.length) { console.error(`變動太大，先不更新：\n- ${problems.join("\n- ")}`); process.exit(1); }
  console.log(`變動幅度正常：建案 ${before.length} → ${after.length}，成交 ${saleCount(before)} → ${saleCount(after)} 筆`);
}
