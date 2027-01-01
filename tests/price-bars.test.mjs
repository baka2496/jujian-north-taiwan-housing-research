import assert from "node:assert/strict";
import test from "node:test";
import { barPlace, priceBars } from "../app/price-bars.ts";

test("every sale is counted once, and a few extreme ones do not squeeze the rest", () => {
  const values = [...Array.from({ length: 200 }, (_, index) => 1000 + index * 10), 90000];
  const chart = priceBars(values, 50);
  assert.equal(chart.bars.reduce((sum, count) => sum + count, 0), values.length);
  assert.ok(chart.high < 4000, `${chart.high}`);
  assert.equal(priceBars([], 50), null);
  assert.ok(priceBars([48.2], .5).high > 48.2, "只有一筆也要有寬度");
});

test("a price marks the same place the bars use, and never leaves the chart", () => {
  const chart = priceBars([10, 20, 30, 40, 50], 1);
  assert.ok(barPlace(chart, 20) < barPlace(chart, 30));
  assert.deepEqual([barPlace(chart, -5), barPlace(chart, 9999)], [0, 1]);
});
