import test from "node:test";
import assert from "node:assert/strict";
import { askingSearchUrl, sellingStatus, sellingText } from "../app/selling.ts";
import { prescreenCandidate } from "../app/decision.ts";

const asOf = "2026-12-25";
const project = (patch = {}) => ({ households: 100, declaredDate: "2025-01-01", firstRegistrationDate: null, price: { count: 50, latestDate: "2026-11-20" }, priceEvidence: { statusLabel: "官方成交已配對" }, ...patch });

// 2027-01-02 使用者：「我就是要現在還在賣的阿」
test("a project counts as selling only with a recent contract and homes left", () => {
  assert.deepEqual(sellingStatus(project(), asOf), { level: "active", latest: "2026-11-20", sold: 50 });
  assert.equal(sellingStatus(project({ price: { count: 50, latestDate: "2026-06-01" } }), asOf), null, "超過 180 天沒人簽約");
  assert.equal(sellingStatus(project({ price: { count: 90, latestDate: "2026-11-20" } }), asOf), null, "賣到九成");
  assert.equal(sellingStatus(project({ firstRegistrationDate: "2026-12-01" }), asOf), null, "完工後看不出來");
  assert.equal(sellingStatus(project({ households: 0 }), asOf)?.level, "active", "戶數不明不當成賣完");
});

test("a newly declared project without contracts is new, unless only special sales exist", () => {
  const fresh = { price: null, declaredDate: "2026-10-05" };
  assert.equal(sellingText(sellingStatus(project(fresh), asOf)), "10 月備查 還沒有成交");
  assert.equal(sellingStatus(project({ ...fresh, declaredDate: "2026-01-05" }), asOf), null);
  assert.equal(sellingStatus(project({ ...fresh, declaredDate: null }), asOf), null);
  assert.equal(sellingStatus(project({ ...fresh, priceEvidence: { statusLabel: "只有安置住宅成交" } }), asOf), null);
});

test("looking for selling projects replaces the age limit, which would hide every presale", () => {
  const needs = { budget: 2000, indoor: 20, maxAge: 5, elevator: false, parking: false, destinationA: "", destinationB: "", commute: 40 };
  const selling = sellingStatus(project(), asOf);
  assert.deepEqual(prescreenCandidate({ ...needs, selling: true }, { selling }, asOf).overReasons, []);
  assert.deepEqual(prescreenCandidate({ ...needs, selling: true }, { firstRegistrationDate: "2026-01-01" }, asOf).overReasons, ["selling"]);
  assert.deepEqual(prescreenCandidate(needs, { selling }, asOf).overReasons, ["age"]);
  assert.equal(new URL(askingSearchUrl({ name: "甲&乙", city: "新竹市", district: "新竹市" })).searchParams.get("q"), "甲&乙 新竹市 建案 開價");
});
