import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { checkQuote } from '../app/asking-price.ts';

const today = '2026-12-25';
const apartment = {
  building: { kind: 'apartment', elevator: 'yes' },
  price: { median: 50, low: 45, high: 58, count: 40, earliestDate: '2025-06-01', latestDate: '2026-09-01' },
  parking: { median: 200, low: 180, count: 20, basis: 'project' },
};
const all = (result) => [result.headline, ...result.facts, ...result.cautions].join('\n');

test('the parking price is taken out before comparing with official unit prices', () => {
  // (1,980 − 180) ÷ 32 坪 = 每坪 56.25 萬；中位數 50 × 32 = 1,600 萬 → 貴 200 萬
  const result = checkQuote({ asking: '1980', area: '32', parkingPrice: '180' }, apartment, today);
  assert.equal(result.status, 'ready');
  assert.equal(result.difference, 200);
  assert.equal(result.level, 'higher');
  assert.match(result.headline, /貴約 NT\$200 萬/);
  assert.match(all(result), /每坪約 56\.3 萬/);
  assert.match(all(result), /同樣坪數含車位約 1,780 萬/);
});

test('differences are written as money and never as a percentage', () => {
  for (const asking of ['1500', '1780', '1980', '2200']) {
    const result = checkQuote({ asking, area: '32', parkingPrice: '180' }, apartment, today);
    assert.equal(result.status, 'ready');
    assert.doesNotMatch(all(result), /%|％|成以上/);
  }
});

test('cheaper, similar, higher and record-high quotes are told apart', () => {
  const level = (asking) => checkQuote({ asking, area: '32', parkingPrice: '180' }, apartment, today).level;
  assert.equal(level('1500'), 'lower');
  assert.equal(level('1800'), 'similar'); // 差 20 萬，在 1,600 萬的 3% 以內
  assert.equal(level('1980'), 'higher');
  assert.equal(level('2100'), 'record'); // 每坪 60 萬，高於最高成交 58 萬
});

test('a missing parking price uses recorded sales and says so, while zero means no parking', () => {
  const guessed = checkQuote({ asking: '1980', area: '32' }, apartment, today);
  assert.equal(guessed.difference, 180); // 1,980 − 200 − 1,600
  assert.match(guessed.cautions[0], /沒有填車位價.*本案車位成交中位數 200 萬/);
  const none = checkQuote({ asking: '1980', area: '32', parkingPrice: '0' }, apartment, today);
  assert.equal(none.difference, 380);
  assert.doesNotMatch(all(none), /車位/);
  assert.equal(checkQuote({ asking: '1980', area: '32' }, { ...apartment, parking: null }, today).status, 'incomplete');
});

test('too few sales, missing inputs and unit mistakes never produce a verdict', () => {
  const quote = { asking: '1980', area: '32', parkingPrice: '180' };
  assert.equal(checkQuote(quote, { ...apartment, price: null }, today).status, 'no-sales');
  assert.equal(checkQuote(quote, { ...apartment, price: { ...apartment.price, count: 2 } }, today).status, 'no-sales');
  assert.equal(checkQuote({ asking: '1980' }, apartment, today).status, 'incomplete');
  assert.equal(checkQuote({}, apartment, today).status, 'incomplete');
  assert.equal(checkQuote({ ...quote, asking: '19800000' }, apartment, today).status, 'suspicious'); // 填成「元」
  assert.equal(checkQuote({ ...quote, parkingPrice: '1980' }, apartment, today).status, 'suspicious');
  assert.equal(checkQuote({ ...quote, parkingPrice: '-1' }, apartment, today).status, 'incomplete');
});

test('old or thin sales always carry a warning', () => {
  const quote = { asking: '1980', area: '32', parkingPrice: '180' };
  const old = checkQuote(quote, { ...apartment, price: { ...apartment.price, latestDate: '2023-07-25' } }, today);
  assert.match(all(old), /2023-07-25，已超過一年/);
  assert.match(old.headline, /比 2023 年以前的舊成交貴約 NT\$200 萬/); // 標題就要看得出是舊成交
  assert.match(old.cautions[0], /已超過一年/);
  assert.match(all(checkQuote(quote, { ...apartment, price: { ...apartment.price, count: 5 } }, today)), /只有 5 筆成交/);
  assert.doesNotMatch(all(checkQuote(quote, apartment, today)), /超過一年|只有/);
});

test('townhouses compare whole-building prices without asking for area or parking', () => {
  const townhouse = { building: { kind: 'townhouse', elevator: null }, housePrice: { median: 2500, low: 2200, count: 12 }, price: { median: 40, low: 35, count: 12, latestDate: '2026-08-01' } };
  const result = checkQuote({ asking: '2800' }, townhouse, today);
  assert.equal(result.difference, 300);
  assert.match(all(result), /透天整棟成交 12 筆/);
  assert.equal(checkQuote({ asking: '2800' }, { ...townhouse, housePrice: null }, today).status, 'no-sales');
});

test('every project in the catalogue gives a sound answer at, above and below its own median', async () => {
  const { projects } = JSON.parse(await readFile(new URL('../data/processed/projects.json', import.meta.url), 'utf8'));
  let compared = 0;
  for (const project of projects) {
    const townhouse = project.building?.kind === 'townhouse';
    const samples = townhouse ? project.housePrice?.count ?? 0 : project.price?.count ?? 0;
    const base = townhouse ? project.housePrice?.median : project.price && project.price.median * 30;
    const parking = townhouse ? 0 : 200;
    const ask = (extra) => checkQuote({ asking: String(base + parking + extra), area: '30', parkingPrice: '200' }, project, today);
    if (samples < 3) { assert.equal(checkQuote({ asking: '2000', area: '30', parkingPrice: '200' }, project, today).status, 'no-sales', project.name); continue; }
    compared += 1;
    assert.equal(ask(0).level, 'similar', project.name);
    assert.ok(Math.abs(ask(base * 0.2).difference - base * 0.2) < 0.01, project.name);
    assert.ok(['higher', 'record'].includes(ask(base * 0.2).level), project.name);
    assert.equal(ask(-base * 0.2).level, 'lower', project.name);
  }
  assert.ok(compared > 1500, `只有 ${compared} 案可以比較`);
});

test('the visit record, detail page and comparison table share one calculation', async () => {
  const [workspace, home, component] = await Promise.all(['DecisionWorkspace.tsx', 'Home.tsx', 'AskingPrice.tsx'].map((name) => readFile(new URL(`../app/${name}`, import.meta.url), 'utf8')));
  assert.match(workspace, /<QuoteResult quote=\{draft\}/);
  assert.match(workspace, /開價和成交比/);
  assert.match(home, /<AskingPrice key=\{active\.id\}/);
  assert.match(component, /checkQuote\(quote, project, today\)/);
});

test('the visit record window stays centred on phones', async () => {
  const css = await readFile(new URL('../app/decision.css', import.meta.url), 'utf8');
  assert.match(css, /\.decision-dialog\{margin:auto\}/); // 沒有這行時，手機上會貼在左上角
});
