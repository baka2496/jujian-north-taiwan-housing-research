import test from 'node:test';
import assert from 'node:assert/strict';
import { assessCandidate } from '../app/decision.ts';

const needs = { budget: 2000, indoor: 20, maxAge: 5, elevator: true, destinationA: '台北車站', destinationB: '', commute: 40 };
test('historical prices and first registration never prove a home meets purchase requirements', () => {
  const result = assessCandidate(needs, {}, '2026-11-11');
  assert.equal(result.status, 'unknown');
  assert.equal(result.checks.filter(c => c.state === 'pass').length, 0);
  assert.ok(result.checks.some(c => c.key === 'availability' && c.state === 'unknown'));
});
test('a recorded over-budget asking price excludes a candidate and an old sale claim expires', () => {
  const result = assessCandidate(needs, { asking: '2100', source: '接待中心現場', date: '2026-11-10', availability: 'yes' }, '2026-11-11');
  assert.equal(result.status, 'fail');
  assert.equal(result.checks.find(c => c.key === 'budget').state, 'fail');
  assert.equal(result.checks.find(c => c.key === 'availability').state, 'pass');
  assert.equal(assessCandidate(needs, { availability: 'yes', source: '接待中心', date: '2026-10-01' }, '2026-11-11').checks[0].state, 'unknown');
});
test('complete sourced observations can meet requirements but changed commute destinations need rechecking', () => {
  const visit = { asking: '1900', indoor: '22', completed: '2022-01-01', elevator: 'yes', availability: 'yes', minutesA: '35', destinationA: '台北車站', source: '2026 現場看屋', date: '2026-11-10' };
  assert.equal(assessCandidate(needs, visit, '2026-11-11').status, 'pass');
  assert.equal(assessCandidate({ ...needs, destinationA: '新竹車站' }, visit, '2026-11-11').checks.find(c => c.key === 'commuteA').state, 'unknown');
  assert.equal(assessCandidate(needs, { ...visit, completed: '2021-11-10' }, '2026-11-11').checks.find(c => c.key === 'age').state, 'fail');
  assert.equal(assessCandidate(needs, { ...visit, date: '2026-12-01' }, '2026-11-11').status, 'unknown');
});
test('empty or invalid requirements do not create a false pass or exclusion', () => {
  const result = assessCandidate({ ...needs, budget: 0, indoor: -1, commute: 0 }, { asking: '1800', indoor: '15', minutesA: '30', destinationA: '台北車站', source: '驗收', date: '2026-11-11' }, '2026-11-11');
  for (const key of ['budget', 'indoor', 'commuteA']) assert.equal(result.checks.find(c => c.key === key).state, 'unknown');
});

// 使用者回報：底線（預算、坪數、屋齡）完全不會影響候選，704 個看起來都一樣。以下確保預判真的生效。
import { prescreenCandidate, compareByPrescreen, SIZE_BASE, SIZE_RATIO, SIZE_STEPS } from '../app/decision.ts';
import { sizePrices } from '../scripts/size-prices.mjs';
// 每種坪數都有成交、單價都一樣的建案
const everySize = (median, low) => Array.from({ length: SIZE_STEPS }, (_, step) => [step, Math.round(SIZE_BASE * SIZE_RATIO ** step * 10) / 10, median, low, 10]);
const facts = (median, low, count = 20, firstRegistrationDate = '2025-03-01') => ({ price: { median, low, count }, sizePrices: count >= 3 ? everySize(median, low) : [], firstRegistrationDate });
test('budget and indoor size pre-screen candidates using historical prices without passing them', () => {
  // 20 坪室內 ÷ (1 − 33%) ≈ 29.85 坪權狀
  assert.equal(prescreenCandidate(needs, facts(60, 50), '2026-11-17').level, 'within'); // 中位 ≈ 1,791 萬
  assert.equal(prescreenCandidate(needs, facts(70.1, 60), '2026-11-17').level, 'tight'); // 最低 ≈ 1,791、中位 ≈ 2,092 萬
  const over = prescreenCandidate(needs, facts(90, 80), '2026-11-17'); // 最低 ≈ 2,388 萬
  assert.equal(over.level, 'over');
  assert.match(over.budget.detail, /2,390 萬起/);
  assert.match(over.budget.detail, /未含車位/);
  // 預算放寬後同一個建案就不再超出
  assert.notEqual(prescreenCandidate({ ...needs, budget: 3000 }, facts(90, 80), '2026-11-17').level, 'over');
  // 要的坪數變大，原本在預算內的會變成超出
  assert.equal(prescreenCandidate({ ...needs, indoor: 40 }, facts(60, 50), '2026-11-17').level, 'over');
  // 估算絕不會讓任何條件變成「符合」
  const assessed = assessCandidate(needs, {}, '2026-11-17', facts(60, 50));
  assert.equal(assessed.checks.filter(c => c.state === 'pass').length, 0);
  assert.match(assessed.checks.find(c => c.key === 'budget').detail, /估算約 1,790 萬/);
});
test('too few sales or missing inputs leave the estimate unknown instead of guessing', () => {
  assert.equal(prescreenCandidate(needs, facts(40, 30, 2), '2026-11-17').level, 'unknown');
  assert.equal(prescreenCandidate(needs, { price: null, firstRegistrationDate: '2025-03-01' }, '2026-11-17').level, 'unknown');
  assert.equal(prescreenCandidate({ ...needs, budget: 0 }, facts(40, 30), '2026-11-17').level, 'unknown');
});
test('first registration older than the age limit marks a candidate as over, newer stays unknown', () => {
  assert.equal(prescreenCandidate(needs, facts(40, 30, 20, '2021-10-29'), '2026-11-17').level, 'over');
  const recent = prescreenCandidate(needs, facts(40, 30, 20, '2023-05-01'), '2026-11-17');
  assert.equal(recent.age.level, 'unknown');
  assert.equal(recent.level, 'within');
  assert.equal(prescreenCandidate({ ...needs, maxAge: 0 }, facts(40, 30, 20, '2015-01-01'), '2026-11-17').age, null);
});
test('candidates sort by fit first, then by most recent sale', () => {
  const make = (name, median, low, latestDate) => { const project = { name, price: { median, low, count: 10, latestDate }, sizePrices: median ? everySize(median, low) : [], firstRegistrationDate: '2025-03-01' }; return { project, prescreen: prescreenCandidate(needs, project, '2026-11-17') }; };
  const order = [make('超出', 90, 80, '2026-10-01'), make('無資料', 0, 0, null), make('接近', 70.1, 60, '2026-01-01'), make('預算內舊', 50, 45, '2024-01-01'), make('預算內新', 55, 50, '2026-09-01')].sort(compareByPrescreen).map(x => x.project.name);
  assert.deepEqual(order, ['預算內新', '預算內舊', '接近', '無資料', '超出']);
});

// 2026-12 實測：選「只考慮 5 年內成屋」，前 20 名全是還沒有首次登記的建案；選或不選幾乎沒差。
test('a project without first registration is not treated as a completed home', () => {
  const pending = prescreenCandidate(needs, facts(40, 30, 20, null), '2026-12-22');
  assert.equal(pending.level, 'over');
  assert.deepEqual(pending.overReasons, ['age']);
  assert.equal(pending.badge, '尚無完工登記');
  assert.doesNotMatch(pending.age.detail, /預售屋/); // 沒有登記不等於一定是預售屋，不能亂寫
  assert.equal(prescreenCandidate({ ...needs, maxAge: 0 }, facts(40, 30, 20, null), '2026-12-22').level, 'within');
});
// 2026-12 實測：預算寫「含車位」，估價卻不含車位，超過預算的建案被標成「估計在預算內」。
test('the estimate includes parking whenever the budget does', () => {
  const project = { ...facts(60, 50), parking: { median: 220, low: 180, count: 35, basis: 'project' } }; // 不含車位 ≈ 1,791 萬
  const withParking = prescreenCandidate(needs, project, '2026-12-22');
  assert.equal(withParking.level, 'tight');
  assert.equal(withParking.budget.total, '約 1,670–2,010 萬');
  assert.equal(withParking.budget.note, '含車位');
  assert.match(withParking.budget.detail, /已含車位約 220 萬（本案 35 筆成交）/);
  const without = prescreenCandidate({ ...needs, parking: false }, project, '2026-12-22');
  assert.equal(without.level, 'within');
  assert.equal(without.budget.note, '不含車位');
  assert.match(prescreenCandidate(needs, { ...project, parking: { ...project.parking, basis: 'district' } }, '2026-12-22').budget.detail, /同區 35 筆/);
});
test('townhouses use whole-house prices instead of the apartment public-area formula', () => {
  const house = { ...facts(26.7, 25), building: { kind: 'townhouse', elevator: null }, housePrice: { median: 1425, low: 1398, count: 4 } };
  const result = prescreenCandidate({ ...needs, elevator: false }, house, '2026-12-22');
  assert.equal(result.level, 'within');
  assert.equal(result.budget.total, '約 1,430 萬');
  assert.equal(result.budget.note, '透天整棟');
  assert.equal(prescreenCandidate(needs, { ...house, housePrice: { median: 1425, low: 1398, count: 2 } }, '2026-12-22').budget.level, 'unknown');
});
// 2026-12 實測：「一定要有電梯」開或關，結果一個都沒變。
test('the elevator requirement changes results using the official building type', () => {
  const type = elevator => prescreenCandidate(needs, { ...facts(40, 30), building: { kind: 'apartment', elevator } }, '2026-12-22');
  assert.equal(type('yes').level, 'within');
  assert.deepEqual([type('no').level, type('no').badge], ['over', '沒有電梯']);
  assert.deepEqual([type(null).level, type(null).badge], ['unknown', '電梯未確認']);
  assert.equal(prescreenCandidate({ ...needs, elevator: false }, { ...facts(40, 30), building: { kind: 'apartment', elevator: 'no' } }, '2026-12-22').level, 'within');
});
// 2026-12 實測：加上通勤條件，結果一個都沒變。
test('the commute limit changes results for listed destinations and never invents a time', () => {
  const hubs = ['台北車站', '新竹科學園區'];
  const at = (commute, extra = {}) => prescreenCandidate({ ...needs, ...extra }, { ...facts(40, 30), commute }, '2026-12-22', hubs);
  assert.equal(at([25, 70]).level, 'within');
  assert.deepEqual([at([55, 70]).level, at([55, 70]).badge], ['over', '車程太遠']);
  assert.match(at([55, 70]).short, /開車到台北車站約 55 分/);
  assert.equal(at([25, 70], { destinationB: '新竹科學園區' }).level, 'over');
  assert.deepEqual([at(null).level, at(null).badge], ['unknown', '車程未確認']);
  assert.equal(at([55, 70], { destinationA: '我家附近的公司' }).level, 'within'); // 沒有車程資料的地點只記錄
  assert.equal(at([25, 70]).overReasons.length, 0);
});

// 2026-12 使用者同意一起改：估計總價原本用全案中位數，小坪數單價較高時會低估兩百多萬，把超出預算的房子標成在預算內。
const saleOf = (month, floor, area, unit) => [`2026-${String(month).padStart(2, '0')}-01`, floor, area, unit];
const withSales = (sales, extra = {}) => ({ ...facts(70.5, 62), sizePrices: sizePrices(sales, '2026-12-25'), ...extra });
test('the estimate uses sales of a similar size instead of the whole-project median', () => {
  const sales = [...[1, 2, 3].map(month => saleOf(month, 8, 28, 80)), ...[4, 5, 6].map(month => saleOf(month, 8, 45, 65))];
  const { budget } = prescreenCandidate({ ...needs, indoor: 18.76 }, withSales(sales), '2026-12-25'); // 權狀 28 坪 × 80 萬
  assert.equal(budget.total, '2,240 萬起');
  // 坪數已經固定，接近上限時不能再說「可能只剩小戶」
  const tight = prescreenCandidate({ ...needs, indoor: 18.76, budget: 2300 }, withSales([...sales, saleOf(7, 4, 28, 86), saleOf(8, 9, 28, 86), saleOf(9, 6, 28, 86)]), '2026-12-25').budget;
  assert.equal(tight.level, 'tight');
  assert.doesNotMatch(tight.detail, /小戶/);
  assert.equal(budget.level, 'over'); // 用全案 70.5 萬會算成 1,974 萬，誤標成在預算內
  assert.match(budget.source, /^80 萬\/坪 · 坪數相近 3 筆成交$/);
  assert.match(budget.detail, /用坪數相近的最近 3 筆成交估算，中位數每坪 80 萬/);
});
test('a project that only sells larger homes is priced at a size that exists', () => {
  const sales = [1, 2, 3].map(month => saleOf(month, 8, 60, 50));
  const { budget, level } = prescreenCandidate(needs, withSales(sales), '2026-12-25'); // 要室內 20 坪，只有權狀 60 坪
  assert.equal(budget.total, '3,000 萬起'); // 以前會用 29.9 坪算成 1,490 萬
  assert.equal(level, 'over');
  assert.equal(budget.size, '最接近的戶別約室內 40 坪');
  assert.match(budget.detail, /本案沒有室內約 20 坪的成交，改用最接近的戶別：權狀約 60 坪/);
  assert.equal(prescreenCandidate({ ...needs, budget: 3500 }, withSales(sales), '2026-12-25').budget.total, '約 3,000 萬');
});
test('a project that only sells smaller homes is flagged instead of given an invented price', () => {
  const result = prescreenCandidate({ ...needs, indoor: 35 }, withSales([1, 2, 3].map(month => saleOf(month, 8, 24, 60))), '2026-12-25');
  assert.equal(result.budget.total, undefined);
  assert.deepEqual([result.level, result.badge], ['unknown', '坪數可能太小']); // 不隱藏：成交紀錄沒有，不代表一定沒有
  assert.match(result.budget.detail, /成交較多的大戶別約權狀 24 坪（室內約 16 坪/);
  // 有 1–2 筆夠大的成交時，不能說本案的戶別都比較小
  const fewLarge = withSales([...[1, 2, 3].map(month => saleOf(month, 8, 24, 60)), saleOf(4, 8, 55, 58)]);
  const few = prescreenCandidate({ ...needs, indoor: 35 }, fewLarge, '2026-12-25').budget.detail;
  assert.match(few, /室內 35 坪以上的成交太少/);
  assert.doesNotMatch(few, /比你要的/);
});
// 以下三個是 Neon 審查找到、用真實成交證實的漏洞
test('a home up to a fifth larger or smaller is not priced as if it were the wanted size', () => {
  const only = (area, unit) => withSales([1, 2, 3].map(month => saleOf(month, 8, area, unit)));
  // 要室內 20 坪（權狀 29.9 坪），只賣權狀 36 坪：總價要用 36 坪算
  const larger = prescreenCandidate(needs, only(36, 60), '2026-12-25').budget;
  assert.deepEqual([larger.total, larger.level, larger.size], ['2,160 萬起', 'over', '最接近的戶別約室內 24 坪']);
  // 要室內 21 坪（權狀 31.3 坪），只賣權狀 24.5 坪：不能算出一間不存在的 21 坪
  const smaller = prescreenCandidate({ ...needs, indoor: 21 }, only(24.5, 60), '2026-12-25');
  assert.deepEqual([smaller.budget.total, smaller.badge, smaller.budget.short], [undefined, '坪數可能太小', '坪數可能太小']);
  // 差一成以內照樣算坪數相近
  assert.match(prescreenCandidate(needs, only(31, 60), '2026-12-25').budget.source, /坪數相近/);
});
test('small-home unit prices are never multiplied by a large home', () => {
  const small = Array.from({ length: 9 }, (_, index) => saleOf(index + 1, 8, 25, 80));
  const large = [1, 2, 3, 4, 5].map(month => saleOf(month, 8, 35, 60));
  // 25 坪每坪 80 萬、35 坪每坪 60 萬：要 29.9 坪時是 35 × 60，不是 35 × 80 = 2,800 萬
  const { budget } = prescreenCandidate({ ...needs, budget: 5000 }, withSales([...small, ...large]), '2026-12-25');
  assert.equal(budget.total, '約 2,100 萬');
  // 只有 1 戶 35 坪時，不能靠小戶湊滿筆數硬算
  const one = prescreenCandidate({ ...needs, budget: 5000 }, withSales([...small, large[0]]), '2026-12-25');
  assert.deepEqual([one.budget.total, one.badge], [undefined, '坪數可能太小']);
});
test('years-old early prices are not shown as the current low price', () => {
  const early = Array.from({ length: 12 }, (_, index) => [`2020-${String(index + 1).padStart(2, '0')}-01`, 8, 30, 40]);
  const later = Array.from({ length: 10 }, (_, index) => [`2025-${String(index % 9 + 1).padStart(2, '0')}-01`, 8, 30, 80]);
  const { budget } = prescreenCandidate({ ...needs, budget: 1500 }, withSales([...early, ...later]), '2026-12-25');
  assert.equal(budget.level, 'over'); // 用 2020 年的 40 萬會說成 1,190 萬起、接近上限
  assert.equal(budget.total, '2,390 萬起');
});
test('sizes beyond the table never borrow a smaller home', () => {
  const huge = withSales([1, 2, 3].map(month => saleOf(month, 8, 250, 100)));
  assert.equal(prescreenCandidate({ ...needs, indoor: 900, budget: 99999 }, huge, '2026-12-25').budget.total, undefined);
  assert.equal(prescreenCandidate({ ...needs, indoor: 170, budget: 99999 }, huge, '2026-12-25').budget.total, '約 25,370 萬');
});
test('ground floors, old prices and thin samples do not set the estimate', () => {
  const shops = [1, 2, 3, 4].map(month => saleOf(month, 1, 30, 120));
  assert.deepEqual(sizePrices(shops, '2026-12-25'), []);
  assert.deepEqual(sizePrices([saleOf(1, 5, 30, 50), saleOf(2, 6, 30, 50)], '2026-12-25'), []);
  const old = [1, 2, 3].map(month => [`2020-0${month}-01`, 8, 30, 38]);
  const recent = [saleOf(3, 8, 30, 80), saleOf(4, 8, 30, 84), saleOf(5, 8, 30, 82)];
  for (const [, , median, low, count] of sizePrices([...shops, ...old, ...recent], '2026-12-25')) assert.deepEqual([median, low, count], [82, 80, 3]);
});
