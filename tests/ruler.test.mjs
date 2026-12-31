import assert from "node:assert/strict";
import test from "node:test";
import { rulerSpan, stackDots, thinOut, tickStep } from "../app/ruler-layout.ts";

const spread = (count, from, to) => Array.from({ length: count }, (_, index) => ({ key: `p${index}`, value: from + (to - from) * index / count }));

test("every project gets a dot, close to its real price and inside the picture", () => {
  for (const [count, width, height] of [[3, 390, 340], [300, 390, 340], [1200, 390, 180], [1200, 1280, 260]]) {
    const dots = spread(count, 800, 4000), perPixel = rulerSpan(dots.map(({ value }) => value), 1500, width) / width;
    const { cell, placed } = stackDots(dots, { perPixel, width, height });
    assert.equal(placed.length, count);
    for (const { dot, value, row } of placed) {
      assert.ok(Math.abs(value - dot.value) <= cell * perPixel / 2 + 1e-6, "點最多偏半格");
      assert.ok(row * cell <= height, "不會疊出畫面");
    }
    assert.equal(new Set(placed.map(({ value, row }) => `${value}/${row}`)).size, count, "兩個點不會疊在同一格");
  }
});

test("homes you can apply for sit above the dots, never behind them", () => {
  const dots = [...spread(200, 9000, 11000), { key: "home", value: 10000, ring: true }, { key: "home2", value: 10010, ring: true }];
  const { placed } = stackDots(dots, { perPixel: 40, width: 390, height: 340 });
  const homes = placed.filter(({ dot }) => dot.ring), near = Math.max(...placed.filter(({ dot }) => !dot.ring && Math.abs(dot.value - 10000) < 200).map(({ row }) => row));
  assert.ok(homes.every(({ height }) => height >= near));
  assert.notEqual(homes[0].row, homes[1].row);
});

test("the scale uses round numbers and a few outliers do not squash everyone else", () => {
  for (const [span, width] of [[1500, 390], [3000, 1280], [10, 390], [18000, 390], [90000, 1280]]) {
    const step = tickStep(span, width);
    assert.match(step.toExponential(), /^[125]e/);
    assert.ok(step / span * width >= 90 - 1e-9 && step / span * width <= 230);
  }
  const usual = spread(100, 1000, 2000).map(({ value }) => value);
  assert.ok(rulerSpan([...usual, 30000, 40000], 500, 390) < 1500);
  assert.equal(rulerSpan([], 1500, 390), 1500);
});

test("too many leases are thinned evenly, so the shape stays", () => {
  const leases = spread(5000, 5000, 50000).map(({ value }) => value), { each, items } = thinOut(leases);
  assert.ok(items.length <= 240 && Math.abs(items.length - 5000 / each) <= 1);
  const below = (list) => list.filter((value) => value < 20000).length / list.length;
  assert.ok(Math.abs(below(leases) - below(items)) < .02);
  assert.deepEqual(thinOut([1, 2, 3]), { each: 1, items: [1, 2, 3] });
});
