import test from "node:test";
import assert from "node:assert/strict";
import { askingSearchUrl, isMaybe, sellingStatus, sellingText } from "../app/selling.ts";
import { prescreenCandidate } from "../app/decision.ts";

const asOf = "2026-12-25";
const project = (patch = {}) => ({ households: 100, declaredDate: "2025-01-01", firstRegistrationDate: null, price: { count: 50, latestDate: "2026-11-20" }, priceEvidence: { statusLabel: "官方成交已配對" }, ...patch });

// 2027-01-02 使用者：「我就是要現在還在賣的阿」
test("a recent contract with homes left counts as selling", () => {
  assert.deepEqual(sellingStatus(project(), asOf), { level: "active", latest: "2026-11-20", sold: 50 });
  assert.equal(sellingStatus(project({ price: { count: 95, latestDate: "2026-11-20" } }), asOf).level, "active", "快賣完但還有人簽約");
  assert.equal(sellingStatus(project({ price: { count: 100, latestDate: "2026-11-20" } }), asOf), null, "賣完");
  assert.equal(sellingStatus(project({ households: 0 }), asOf)?.level, "active", "戶數不明不當成賣完");
});

// 2027-01-02 使用者：「這麼少嗎，你能仔細找嗎」
test("projects that may still have homes are kept apart from the ones still signing", () => {
  const quiet = sellingStatus(project({ price: { count: 50, latestDate: "2026-03-01" } }), asOf);
  assert.equal(sellingText(quiet), "2026 年 3 月後沒人簽約 可能還有");
  assert.equal(sellingStatus(project({ price: { count: 50, latestDate: "2025-11-01" } }), asOf), null, "一年沒人簽約");
  assert.equal(sellingStatus(project({ price: { count: 92, latestDate: "2026-03-01" } }), asOf), null);
  const finished = sellingStatus(project({ firstRegistrationDate: "2026-05-01" }), asOf);
  assert.equal(sellingText(finished), "2026 年 5 月完工 可能有餘屋");
  assert.equal(sellingStatus(project({ firstRegistrationDate: "2024-05-01" }), asOf), null, "完工太久");
  assert.equal(sellingStatus(project({ firstRegistrationDate: "2026-05-01", declaredDate: "2021-03-01" }), asOf), null, "登錄不全的舊案");
  assert.equal(sellingStatus(project({ firstRegistrationDate: "2026-05-01", price: { count: 80, latestDate: "2025-01-01" } }), asOf), null);
  assert.ok(isMaybe(quiet) && isMaybe(finished) && !isMaybe(sellingStatus(project(), asOf)));
});

test("a newly declared project without contracts is new, unless its sales are unclear", () => {
  const fresh = { price: null, declaredDate: "2026-10-05" };
  assert.equal(sellingText(sellingStatus(project(fresh), asOf)), "2026 年 10 月備查 還沒有成交");
  assert.equal(sellingStatus(project({ ...fresh, declaredDate: "2025-10-05" }), asOf), null);
  assert.equal(sellingStatus(project({ ...fresh, declaredDate: null }), asOf), null);
  for (const statusLabel of ["只有政府安置住宅成交", "同名建案待人工歸戶"]) assert.equal(sellingStatus(project({ ...fresh, priceEvidence: { statusLabel } }), asOf), null);
});

test("looking for selling projects replaces the age limit, which would hide every presale", () => {
  const needs = { budget: 2000, indoor: 20, maxAge: 5, elevator: false, parking: false, destinationA: "", destinationB: "", commute: 40 };
  const selling = sellingStatus(project(), asOf);
  assert.deepEqual(prescreenCandidate({ ...needs, selling: true }, { selling }, asOf).overReasons, []);
  assert.deepEqual(prescreenCandidate({ ...needs, selling: true }, { firstRegistrationDate: "2026-01-01" }, asOf).overReasons, ["selling"]);
  const maybe = { selling: sellingStatus(project({ firstRegistrationDate: "2026-05-01" }), asOf) };
  assert.deepEqual(prescreenCandidate({ ...needs, selling: true }, maybe, asOf).overReasons, ["selling"]);
  assert.deepEqual(prescreenCandidate({ ...needs, selling: true, maybe: true }, maybe, asOf).overReasons, []);
  assert.deepEqual(prescreenCandidate(needs, { selling }, asOf).overReasons, ["age"]);
  assert.equal(new URL(askingSearchUrl({ name: "甲&乙", city: "新竹市", district: "新竹市" })).searchParams.get("q"), "甲&乙 新竹市 建案 開價");
});
