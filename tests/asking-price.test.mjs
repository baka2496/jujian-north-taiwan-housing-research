import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { checkQuote, comparableSales } from '../app/asking-price.ts';
import { floorNumber, saleRecords } from '../scripts/sale-records.mjs';

const today = '2026-12-25';
const apartment = {
  building: { kind: 'apartment', elevator: 'yes' },
  price: { median: 50, low: 45, high: 58, count: 40, earliestDate: '2025-06-01', latestDate: '2026-09-01' },
  parking: { median: 200, low: 180, count: 20, basis: 'project' },
};
const all = (result) => [result.headline, ...result.facts, ...result.cautions].join('\n');

test('the parking price is taken out before comparing with official unit prices', () => {
  // (1,980 − 180) ÷ 32 坪 = 每坪 56.25 萬；中位數 50 × 32 = 1,600 萬 → 貴 200 萬
  const result = checkQuote({ asking: '1980', area: '32', parkingPrice: '180' }, apartment, today, []);
  assert.equal(result.status, 'ready');
  assert.equal(result.difference, 200);
  assert.equal(result.level, 'higher');
  assert.match(result.headline, /貴約 NT\$200 萬/);
  assert.match(all(result), /每坪約 56\.3 萬/);
  assert.match(all(result), /同樣坪數含車位約 1,780 萬/);
});

test('differences are written as money and never as a percentage', () => {
  for (const asking of ['1500', '1780', '1980', '2200']) {
    const result = checkQuote({ asking, area: '32', parkingPrice: '180' }, apartment, today, []);
    assert.equal(result.status, 'ready');
    assert.doesNotMatch(all(result), /%|％|成以上/);
  }
});

test('cheaper, similar, higher and record-high quotes are told apart', () => {
  const level = (asking) => checkQuote({ asking, area: '32', parkingPrice: '180' }, apartment, today, []).level;
  assert.equal(level('1500'), 'lower');
  assert.equal(level('1800'), 'similar'); // 差 20 萬，在 1,600 萬的 3% 以內
  assert.equal(level('1980'), 'higher');
  assert.equal(level('2100'), 'record'); // 每坪 60 萬，高於最高成交 58 萬
});

test('a missing parking price uses recorded sales and says so, while zero means no parking', () => {
  const guessed = checkQuote({ asking: '1980', area: '32' }, apartment, today, []);
  assert.equal(guessed.difference, 180); // 1,980 − 200 − 1,600
  assert.match(all(guessed), /沒有填車位價.*本案車位成交中位數 200 萬/);
  const none = checkQuote({ asking: '1980', area: '32', parkingPrice: '0' }, apartment, today, []);
  assert.equal(none.difference, 380);
  assert.doesNotMatch(all(none), /車位/);
  assert.equal(checkQuote({ asking: '1980', area: '32' }, { ...apartment, parking: null }, today, []).status, 'incomplete');
});

test('too few sales, missing inputs and unit mistakes never produce a verdict', () => {
  const quote = { asking: '1980', area: '32', parkingPrice: '180' };
  assert.equal(checkQuote(quote, { ...apartment, price: null }, today, []).status, 'no-sales');
  assert.equal(checkQuote(quote, { ...apartment, price: { ...apartment.price, count: 2 } }, today, []).status, 'no-sales');
  assert.equal(checkQuote({ asking: '1980' }, apartment, today, []).status, 'incomplete');
  assert.equal(checkQuote({}, apartment, today, []).status, 'incomplete');
  assert.equal(checkQuote({ ...quote, asking: '19800000' }, apartment, today, []).status, 'suspicious'); // 填成「元」
  assert.equal(checkQuote({ ...quote, parkingPrice: '1980' }, apartment, today, []).status, 'suspicious');
  assert.equal(checkQuote({ ...quote, parkingPrice: '-1' }, apartment, today, []).status, 'incomplete');
});

test('old or thin sales always carry a warning', () => {
  const quote = { asking: '1980', area: '32', parkingPrice: '180' };
  const old = checkQuote(quote, { ...apartment, price: { ...apartment.price, latestDate: '2023-07-25' } }, today, []);
  assert.match(all(old), /2023-07-25，已超過一年/);
  assert.match(old.headline, /比 2023 年以前的舊成交貴約 NT\$200 萬/); // 標題就要看得出是舊成交
  assert.match(old.cautions[0], /已超過一年/);
  assert.match(all(checkQuote(quote, { ...apartment, price: { ...apartment.price, count: 5 } }, today, [])), /只有 5 筆成交/);
  assert.doesNotMatch(all(checkQuote(quote, apartment, today, [])), /超過一年|只有/);
});

test('townhouses compare whole-building prices without asking for area or parking', () => {
  const townhouse = { building: { kind: 'townhouse', elevator: null }, housePrice: { median: 2500, low: 2200, count: 12 }, price: { median: 40, low: 35, count: 12, latestDate: '2026-08-01' } };
  const result = checkQuote({ asking: '2800' }, townhouse, today, []);
  assert.equal(result.difference, 300);
  assert.match(all(result), /透天整棟成交 12 筆/);
  assert.equal(checkQuote({ asking: '2800' }, { ...townhouse, housePrice: null }, today, []).status, 'no-sales');
});

test('every project in the catalogue gives a sound answer at, above and below its own median', async () => {
  const { projects } = JSON.parse(await readFile(new URL('../data/processed/projects.json', import.meta.url), 'utf8'));
  let compared = 0;
  for (const project of projects) {
    const townhouse = project.building?.kind === 'townhouse';
    const samples = townhouse ? project.housePrice?.count ?? 0 : project.price?.count ?? 0;
    const base = townhouse ? project.housePrice?.median : project.price && project.price.median * 30;
    const parking = townhouse ? 0 : 200;
    const ask = (extra) => checkQuote({ asking: String(base + parking + extra), area: '30', parkingPrice: '200' }, project, today, []);
    if (samples < 3) { assert.equal(checkQuote({ asking: '2000', area: '30', parkingPrice: '200' }, project, today, []).status, 'no-sales', project.name); continue; }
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
  assert.match(workspace, /<QuoteResult quote=\{draft\}[^>]* sales=\{salesOf\(active\.id\)\}/);
  assert.match(workspace, /開價和成交比/);
  assert.match(home, /<AskingPrice key=\{active\.id\}[^>]* sales=\{detail\?\.sales/);
  assert.match(component, /checkQuote\(quote, project, today, sales\)/);
  // 卡片和比較表都要經過 quoteOf，漏傳逐筆成交時同一戶會出現兩種答案
  assert.equal(workspace.match(/checkQuote\(/g).length, 1);
  assert.equal(workspace.match(/quoteOf\(p\)/g).length, 2);
});

test('the visit record window stays centred on phones', async () => {
  const css = await readFile(new URL('../app/decision.css', import.meta.url), 'utf8');
  assert.match(css, /\.decision-dialog\{margin:auto\}/); // 沒有這行時，手機上會貼在左上角
});

const quote = { asking: '1980', area: '32', parkingPrice: '180' };
const sale = (date, floor, area, unit) => [date, floor, area, unit];
const recent = [sale('2026-05-01', 7, 31, 52), sale('2026-06-01', 8, 32, 54), sale('2026-07-01', 9, 33, 56), sale('2026-08-01', 20, 32, 70), sale('2026-08-02', 2, 32, 40)];

test('a quote with a floor is compared with recent sales on nearby floors', () => {
  // 7、8、9 樓中位數 54 萬 × 32 坪 = 1,728 萬；開價扣車位 1,800 萬 → 貴 72 萬。20 樓和 2 樓不能算進來
  const result = checkQuote({ ...quote, floor: '8' }, apartment, today, recent);
  assert.equal(result.difference, 72);
  assert.equal(result.headline, '比相近樓層的近期成交貴約 NT$72 萬');
  assert.match(all(result), /本案 7 到 9 樓、坪數相近的最近 3 筆成交，中位數每坪 54 萬，最低 52、最高 56 萬（2026-05-01 到 2026-07-01）/);
  assert.match(all(result), /全案 40 筆成交的中位數是每坪 50 萬，但混了不同坪數和樓層/);
  assert.deepEqual(result.comparables.map(record => record[1]), [7, 8, 9]);
  assert.doesNotMatch(all(result), /樓層、面向|還沒算進樓層/);
});

test('without a floor similar-sized homes are used and the visitor is told how to improve it', () => {
  // 沒填樓層就比坪數相近的：7、8、9、20 樓與 2 樓都是 32 坪上下，中位數 54 萬
  const result = checkQuote(quote, apartment, today, recent);
  assert.equal(result.headline, '比坪數相近的近期成交貴約 NT$72 萬');
  assert.match(all(result), /還沒算進樓層。填入樓層/);
  assert.equal(result.comparables.length, 5);
  // 2026-12 回歸：小坪數單價本來就高，只看全案中位數會把正常開價說成貴 200 多萬
  const small = [5, 9, 14].map(floor => sale('2026-06-01', floor, 26.3, 80));
  const large = [5, 9, 14, 15].map(floor => sale('2026-06-02', floor, 45, 65));
  const fair = checkQuote({ asking: '2292', area: '26.26', parkingPrice: '220' }, { ...apartment, price: { ...apartment.price, median: 70.5, high: 104.6 } }, today, [...small, ...large]);
  assert.equal(fair.level, 'similar');
  assert.equal(fair.headline, '和坪數相近的近期成交差不多');
});

test('ground floors are only compared with ground floors', () => {
  const ground = [sale('2026-05-01', 1, 32, 80), sale('2026-06-01', 1, 32, 82), sale('2026-07-01', 1, 32, 84)];
  const mixed = [...ground, ...[2, 3, 4].map(floor => sale('2026-08-01', floor, 32, 50))];
  assert.deepEqual(comparableSales(mixed, 1, 32, today).records.map(record => record[1]), [1, 1, 1]);
  assert.deepEqual(comparableSales(mixed, 2, 32, today).records.map(record => record[1]), [2, 3, 4]);
  assert.match(checkQuote({ ...quote, asking: '2900', floor: '1' }, apartment, today, mixed).headline, /同為 1 樓的近期成交/);
  // 沒有 1 樓成交時不能拿樓上的來湊，寧可不下結論
  assert.equal(checkQuote({ ...quote, floor: '1' }, apartment, today, recent).status, 'no-sales');
  assert.ok(comparableSales(mixed, null, 32, today).records.every(record => record[1] > 1));
});

test('recent sales win over old ones and old comparisons say so', () => {
  const old = [1, 2, 3].map(month => sale(`2023-0${month}-01`, 8, 32, 40));
  assert.ok(comparableSales([...old, ...recent], 8, 32, today).records.every(record => record[0] >= '2026-01-01'));
  // 全案最近仍有成交，但相近樓層只有舊成交：標題要跟著實際拿來比的那幾筆
  const stale = checkQuote({ ...quote, floor: '8' }, apartment, today, old);
  assert.match(stale.headline, /比 2023 年以前相近樓層的舊成交貴約/);
  assert.match(all(stale), /相近樓層的最近一筆成交在 2023-03-01，已超過一年/);
  const partly = checkQuote({ ...quote, floor: '8' }, apartment, today, [...old, recent[1]]);
  assert.doesNotMatch(partly.headline, /近期/);
  assert.match(all(partly), /有些已超過一年/);
  // 只留最近 10 筆，未來日期（官方偶有登錄錯誤）不採用
  const many = Array.from({ length: 28 }, (_, index) => sale(`2026-02-${String(index + 1).padStart(2, '0')}`, 8, 32, 50));
  const picked = comparableSales([...many, sale('2027-01-01', 8, 32, 99)], 8, 32, today).records;
  assert.equal(picked.length, 10);
  assert.equal(picked.at(-1)[0], '2026-02-28');
});

test('different unit sizes are only mixed in when there is no choice, with a note', () => {
  const small = [sale('2026-05-01', 8, 15, 60), sale('2026-06-01', 8, 15, 62), sale('2026-07-01', 8, 15, 64)];
  assert.ok(comparableSales([...small, ...recent], 8, 32, today).records.every(record => record[2] > 25));
  const result = checkQuote({ ...quote, floor: '8' }, apartment, today, small);
  assert.match(all(result), /坪數相近的成交不到 3 筆，這裡也算進了不同坪數/);
  assert.doesNotMatch(result.facts.join(''), /坪數相近的最近/);
});

test('waiting, failed downloads and wrong floors never show a floor comparison', () => {
  for (const floor of ['', '8']) assert.equal(checkQuote({ ...quote, floor }, apartment, today, undefined).status, 'loading');
  // 下載失敗時不能退回全案中位數，那個數字會把正常開價說成貴兩百多萬
  const failed = checkQuote({ ...quote, floor: '8' }, apartment, today, null);
  assert.equal(failed.status, 'unavailable');
  assert.match(failed.message, /沒有載入成功，暫時不能比較/);
  for (const floor of ['8.5', '-3', '0']) assert.equal(checkQuote({ ...quote, floor }, apartment, today, recent).status, 'incomplete', floor);
  assert.match(all(checkQuote({ ...quote, floor: '88' }, apartment, today, recent)), /88 樓上下 3 層的成交不到 3 筆，所以改和其他樓層、坪數相近的成交比/);
});

test('official floor wording is read correctly and anything unclear is left out', () => {
  const cases = { 一層: 1, 九層: 9, 十層: 10, 十一層: 11, 二十層: 20, 二十三層: 23, 四十二層: 42, 14: 14, '12F': 12 };
  for (const [text, floor] of Object.entries(cases)) assert.equal(floorNumber(text), floor, text);
  for (const text of ['全', '', '三層，四層', '1+2層', '1、2F', '一層，一層夾層', '地下一層', '二十三層及二十四層', '一~二層', '0', undefined]) assert.equal(floorNumber(text), null, String(text));
  const [record] = saleRecords([{ 交易年月日: '1151029', 移轉層次: '八層', 建物移轉總面積平方公尺: '125.42', 車位移轉總面積平方公尺: '27.19', 單價元平方公尺: '153823' }]);
  assert.deepEqual(record, ['2026-10-29', 8, 29.7, 50.85]);
});

test('on real sales, nearby floors predict the price better than the whole-project median', async () => {
  const { projects } = JSON.parse(await readFile(new URL('../data/processed/sales.json', import.meta.url), 'utf8'));
  const middle = (values) => { const sorted = [...values].sort((a, b) => a - b); return (sorted[(sorted.length - 1) >> 1] + sorted[sorted.length >> 1]) / 2; };
  const near = [], sized = [], whole = [];
  for (const sales of Object.values(projects)) {
    if (sales.length < 30) continue;
    for (let index = 20; index < sales.length; index += Math.ceil(sales.length / 8)) {
      const [date, floor, area, unit] = sales[index];
      if (!floor || !area) continue;
      const past = sales.filter(record => record[0] < date);
      const match = past.length >= 5 && comparableSales(past, floor, area, date);
      if (!match) continue;
      near.push(Math.abs(unit - middle(match.records.map(record => record[3]))) * area);
      const size = comparableSales(past, null, area, date);
      if (size) sized.push(Math.abs(unit - middle(size.records.map(record => record[3]))) * area);
      whole.push(Math.abs(unit - middle(past.map(record => record[3]))) * area);
    }
  }
  assert.ok(near.length > 3000, `只驗算了 ${near.length} 筆`);
  assert.ok(middle(sized) < middle(whole) - 4, `坪數相近誤差 ${middle(sized).toFixed(1)} 萬，全案 ${middle(whole).toFixed(1)} 萬`);
  assert.ok(middle(near) < middle(whole) - 8, `相近樓層誤差 ${middle(near).toFixed(1)} 萬，全案 ${middle(whole).toFixed(1)} 萬`);
});

test('every project answers its own latest sale from its own records without mixing floors or dates', async () => {
  const read = async (name) => JSON.parse(await readFile(new URL(`../data/processed/${name}.json`, import.meta.url), 'utf8'));
  const [{ projects }, { projects: sales }] = await Promise.all([read('projects'), read('sales')]);
  let compared = 0;
  for (const project of projects) {
    const records = sales[project.id] ?? [];
    const latest = records.findLast(record => record[1] && record[2]);
    if (records.length < 3 || !latest) continue;
    const [, floor, area, unit] = latest;
    const result = checkQuote({ asking: String(area * unit + 200), area: String(area), parkingPrice: '200', floor: String(floor) }, project, today, records);
    if (result.status !== 'ready') { assert.ok(floor === 1 || result.status === 'suspicious', project.name); continue; }
    compared += 1;
    for (const record of result.comparables) {
      assert.ok(records.includes(record) && record[0] <= today, project.name);
      assert.equal(record[1] === 1, floor === 1, `${project.name} 把一樓和樓上混在一起`);
    }
    if (result.comparables.length) assert.match(result.headline, /相近樓層|同為 1 樓|坪數相近/, project.name);
    assert.doesNotMatch(all(result), /NaN|undefined|null|Infinity|%/, project.name);
  }
  assert.ok(compared > 1400, `只有 ${compared} 案可以比較`);
});
