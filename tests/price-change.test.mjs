import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { explainPriceChange, noChangeReason, priceChange, pricePairs, priceChangeRank, priceChangeText } from '../app/price-change.ts';
import { checkQuote } from '../app/asking-price.ts';
import { missingDataLabels, onlySpecialSales } from '../app/catalogue.ts';
import { prescreenCandidate } from '../app/decision.ts';
import { saleRecords, saleTerms } from '../scripts/sale-records.mjs';
import { isMarketSale, isResettlementSale, specialSaleLabel } from '../scripts/transaction-records.mjs';

// 2026-12：同樣的房子現在比以前便宜還是貴。每一項都是實際資料裡遇過、會讓答案變成錯的情況。
const today = '2026-12-25';
const sale = (date, floor, area, unit, terms) => (terms ? [date, floor, area, unit, terms] : [date, floor, area, unit]);
const old = [sale('2025-09-01', 7, 26, 46), sale('2025-09-05', 8, 26, 46), sale('2025-09-09', 9, 26, 46)];
const cheaper = [sale('2026-08-01', 7, 26, 40), sale('2026-09-01', 8, 26, 40), sale('2026-10-01', 9, 26, 40)];
const read = async (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('the same home getting cheaper is reported in money, never in percentages', () => {
  const change = priceChange([...old, ...cheaper], today);
  assert.deepEqual(change, { level: 'cheaper', amount: -156, count: 3, agree: 3 }); // 26 坪 × 每坪少 6 萬
  assert.equal(priceChangeText(change), '比以前便宜約 NT$156 萬');
  assert.equal(priceChangeText({ level: 'dearer', amount: 1424, count: 7, agree: 7 }), '比以前貴約 NT$1,424 萬');
  const { facts, cautions } = explainPriceChange([...old, ...cheaper], today);
  const text = [...facts, ...cautions].join('');
  assert.match(text, /近一年有 3 筆成交.*其中 3 筆比較便宜/);
  assert.match(text, /2025-09-01 到 2025-09-09/);
  assert.match(text, /2025-09-01 成交的 7 樓、26 坪約 1,196 萬；2026-08-01 成交的 7 樓、26 坪約 1,040 萬，都不含車位/);
  assert.match(text, /能比的成交只有 3 筆，參考性較低/);
  assert.match(text, /官方檔案公布後才解約的成交，可能還算在裡面/);
  assert.doesNotMatch(text, /%/);
});

test('selling smaller or lower homes later does not count as a price cut', () => {
  // 先賣高樓層大戶、後賣低樓層小戶：平均單價下降，但沒有同樣的房子可以比
  const lower = [sale('2026-08-01', 2, 18, 38), sale('2026-09-01', 3, 18, 38), sale('2026-10-01', 4, 18, 38)];
  assert.equal(priceChange([...old.map(([date, , , unit]) => sale(date, 20, 40, unit)), ...lower], today), null);
  // 同一批成交再加上價格沒變的同樣房子，結論是差不多
  const unchanged = [sale('2026-08-01', 7, 26, 46), sale('2026-08-02', 8, 26, 46.5), sale('2026-08-03', 9, 26, 45.8)];
  assert.equal(priceChange([...old, ...unchanged, ...lower], today).level, 'same');
});

test('homes with different terms, ground floors and sales too close in time are never paired', () => {
  assert.equal(priceChange([...old.map((record) => [...record, 1]), ...cheaper], today), null, '含裝潢的不能和沒裝潢的比');
  assert.equal(priceChange([...old, ...cheaper].map(([date, , area, unit]) => sale(date, 1, area, unit)), today), null, '一樓常附庭院或店面');
  assert.equal(priceChange([...old.map(([, floor, area, unit]) => sale('2026-06-01', floor, area, unit)), ...cheaper], today), null, '隔不到半年');
  assert.equal(priceChange([...old, ...cheaper.map(([, floor, area, unit]) => sale('2027-02-01', floor, area, unit))], today), null, '官方偶有未來日期');
  assert.equal(priceChange([...old, ...cheaper.slice(0, 2)], today), null, '不到 3 筆');
  assert.equal(priceChange([], today), null);
});

test('a few sales must all agree, and mixed directions are not called a trend', () => {
  const mixed = [cheaper[0], cheaper[1], sale('2026-10-01', 9, 26, 47)];
  assert.equal(priceChange([...old, ...mixed], today).level, 'same');
  const many = Array.from({ length: 8 }, (_, index) => sale('2026-09-01', 8, 26, index < 6 ? 40 : 47));
  assert.equal(priceChange([...old, ...many], today).level, 'cheaper'); // 8 筆裡 6 筆
  assert.equal(priceChange([...old, ...many.map((record, index) => (index === 0 ? sale('2026-09-01', 8, 26, 47) : record))], today).level, 'same'); // 8 筆裡 5 筆
});

test('long-selling projects are compared with their latest earlier prices, not the launch price', () => {
  const launch = Array.from({ length: 6 }, (_, index) => sale(`2021-03-0${index + 1}`, 8, 26, 30));
  const recent = Array.from({ length: 5 }, (_, index) => sale(`2025-08-0${index + 1}`, 8, 26, 46));
  assert.equal(priceChange([...launch, ...recent, ...cheaper], today).level, 'cheaper');
});

test('sales signed on the same day are all used, not just the most expensive ones', () => {
  // 開賣日一天 10 筆，單價 41 到 50；現在成交價等於當時的中位數，不能因為只挑到最貴的 5 筆就說變便宜
  const opening = Array.from({ length: 10 }, (_, index) => sale('2025-09-01', 8, 26, 41 + index));
  const now = Array.from({ length: 5 }, (_, index) => sale(`2026-09-0${index + 1}`, 8, 26, 45.5));
  assert.equal(pricePairs([...opening, ...now], today)[0].before.length, 10);
  assert.equal(priceChange([...opening, ...now], today).level, 'same');
  assert.equal(priceChange([...opening].reverse().concat(now), today).amount, 0); // 和資料的排列順序無關
});

test('the size, floor and sample limits are exact', () => {
  const at = (floor, area) => priceChange([...old.map(([date, , , unit]) => sale(date, 8, 26, unit)), ...cheaper.map(([date, , , unit]) => sale(date, floor, area, unit))], today);
  assert.ok(at(11, 26) && at(5, 26), '差 3 層要能比');
  assert.equal(at(12, 26), null, '差 4 層不能比');
  assert.ok(at(8, 26.7), '26 坪差 3% 以內');
  assert.equal(at(8, 27), null, '差超過 3%');
  assert.ok(priceChange([...old.map(([date, floor, , unit]) => sale(date, floor, 8, unit)), ...cheaper.map(([date, floor, , unit]) => sale(date, floor, 8.3, unit))], today), '小坪數至少容許 0.3 坪');
  // 近一年筆數夠，但以前只有 2 筆，不能下結論
  assert.equal(priceChange([...old.slice(0, 2), ...cheaper, ...cheaper], today), null);
});

test('the example never contradicts the headline and states each size', async () => {
  // 唯一同樓層的那筆以前特別便宜：不能標題說便宜、例子卻變貴
  const before = [sale('2025-09-01', 8, 26, 35), ...[46, 46, 46, 47].map((unit, index) => sale('2025-09-0' + (index + 2), 9, 26, unit))];
  const example = explainPriceChange([...before, ...cheaper.map(([date, , area, unit]) => sale(date, 8, area, unit))], today).facts.at(-1);
  assert.match(example, /9 樓、26 坪約 1,196 萬；.*8 樓、26 坪約 1,040 萬/);
  const { projects, generatedAt } = JSON.parse(await read('data/processed/projects.json'));
  const { projects: sales } = JSON.parse(await read('data/processed/sales.json'));
  for (const { id, name } of projects) {
    const result = explainPriceChange(sales[id] ?? [], generatedAt.slice(0, 10));
    const amounts = result?.facts.find((fact) => fact.startsWith('例如'))?.match(/約 ([\d,]+) 萬；.*約 ([\d,]+) 萬/u)?.slice(1).map((value) => Number(value.replaceAll(',', '')));
    if (!amounts || result.change.level === 'same') continue;
    assert.ok(result.change.level === 'cheaper' ? amounts[1] <= amounts[0] : amounts[1] >= amounts[0], `${name} 的例子和標題相反`);
  }
  // 以前的成交都在同一天時，不寫「某日到同一日」
  const sameDay = explainPriceChange([...old.map(([, floor, area, unit]) => sale('2025-09-01', floor, area, unit)), ...cheaper], today);
  assert.ok(sameDay.facts.includes('以前的成交在 2025-09-01。'));
});

test('why there is no answer is stated correctly for each kind of project', () => {
  const priceEvidence = { statusLabel: '只有政府安置住宅成交' };
  assert.match(noChangeReason({ price: {}, building: { kind: 'townhouse' }, priceEvidence }), /透天/);
  assert.equal(noChangeReason({ price: null, building: null, priceEvidence }), '只有政府安置住宅成交');
  assert.match(noChangeReason({ price: {}, building: { kind: 'apartment' }, priceEvidence }), /不到 3 筆/);
  const shop = { 建物型態: '店面(店鋪)', 備註: '' }, resettled = { 建物型態: '住宅大樓', 備註: '1.本交易為安置住宅' }, relative = { 建物型態: '住宅大樓', 備註: '親友、員工間之交易' };
  assert.equal(specialSaleLabel([]), null);
  assert.equal(specialSaleLabel([shop]), '只有店面或辦公室成交');
  assert.equal(specialSaleLabel([shop, resettled]), '只有政府安置住宅成交');
  assert.equal(specialSaleLabel([shop, relative]), '只有親友或地主等特殊成交');
});

test('projects with only special sales are never described as having too few sales', async () => {
  // 航空城安置住宅曾經同一頁上面寫「成交不到 3 筆」、下面寫「官方有成交，但不是市場價」
  const { projects } = JSON.parse(await read('data/processed/projects.json'));
  const special = projects.filter(onlySpecialSales);
  assert.ok(special.length > 0);
  const needs = { budget: 2500, indoor: 18, maxAge: 0, elevator: false, parking: true, destinationA: '', destinationB: '', commute: 40 };
  for (const project of special) {
    const messages = [prescreenCandidate(needs, project, today).budget.detail, checkQuote({ asking: '1800', area: '30' }, project, today, []).message, noChangeReason(project)];
    for (const message of messages) {
      assert.ok(message.includes(project.priceEvidence.statusLabel), `${project.name}：${message}`);
      assert.doesNotMatch(message, /不到 3 筆|樣本不足|沒有成交/, project.name);
    }
    assert.ok(missingDataLabels({ ...project, amenity: { score: null }, quality: { status: '' } }).includes('市場行情'), project.name);
  }
  // 真的沒有成交的建案，說法不變
  const none = projects.find((project) => !project.price && !onlySpecialSales(project));
  assert.match(prescreenCandidate(needs, none, today).budget.detail, /成交樣本不足/);
});

test('dates in the explanations do not break across lines', async () => {
  for (const file of ['AskingPrice', 'PriceChange']) {
    const source = await read(`app/${file}.tsx`);
    assert.doesNotMatch(source, /<li key=\{(fact|caution)\}>\{\1\}/, file);
  }
  assert.match(await read('app/decision.css'), /\.date-text\{white-space:nowrap\}/);
});

test('many contracts signed on one day come with a warning', () => {
  // 富宇天湖 2026-11-06 一天有 27 筆，像是整批重新簽約
  const batch = Array.from({ length: 6 }, () => sale('2026-11-06', 8, 26, 40));
  assert.match(explainPriceChange([...old, ...batch], today).cautions.join(''), /有 6 筆都在 2026-11-06 成交，可能是整批簽約或重新簽約/);
  assert.doesNotMatch(explainPriceChange([...old, ...cheaper], today).cautions.join(''), /整批簽約/);
});

test('sorting puts the largest price cut first and unknown last', () => {
  const rows = [undefined, { level: 'dearer', amount: 90 }, { level: 'same', amount: -20 }, { level: 'cheaper', amount: -50 }, { level: 'cheaper', amount: -300 }];
  assert.deepEqual(rows.sort((a, b) => priceChangeRank(a) - priceChangeRank(b)).map((row) => row?.amount), [-300, -50, -20, 90, undefined]);
  assert.equal(priceChangeRank(undefined) - priceChangeRank(null), 0); // 兩個都看不出來時不能變成 NaN，排序會亂掉
});

test('official remarks that change the price are recorded on the sale', () => {
  assert.equal(saleTerms(''), 0);
  assert.equal(saleTerms('雨遮面積登記不計價'), 0);
  assert.equal(saleTerms('交易總價含下列非屬預售屋價格之費用:含傢俱設備費；'), 1);
  assert.equal(saleTerms('內含一間標配衛浴毛胚屋；'), 2);
  assert.equal(saleTerms('含裝潢費；露臺戶'), 5);
  for (const remark of ['不含裝潢', '未含露台', '不附傢俱、家電', '不包含冷氣', '無裝潢', '無家電及傢俱', '不含車位及裝潢']) assert.equal(saleTerms(remark), 0, remark);
  for (const remark of ['不含露台；含裝潢費', '不含車位、含裝潢費', '不含車位 含裝潢']) assert.equal(saleTerms(remark), 1, remark);
  assert.equal(saleTerms('不含車位、毛胚交屋'), 2);
  assert.equal(saleTerms('1.無隔間，依毛胚屋交屋。'), 2);
  assert.equal(saleTerms('無法拆分含裝潢'), 1); // 官方真的有這樣寫，意思是價格含裝潢
  const row = { 交易年月日: '1151029', 移轉層次: '八層', 建物移轉總面積平方公尺: '99.17355', 車位移轉總面積平方公尺: '0', 單價元平方公尺: '153823' };
  assert.deepEqual(saleRecords([{ ...row, 備註: '毛胚屋；' }, row]).map((record) => record.length), [5, 4]);
});

test('resettlement housing and builder-landowner deals are not market prices', async () => {
  // 航空城安置住宅每坪約 18 萬，原本被當成便宜建案推薦；閱讀台灣的地主戶每坪 29 萬，市場價 60 萬
  for (const remark of ['1.本交易為安置住宅2.本交易含露台', '合建案建商與地主間之交易；', '與地主土地買賣另附帶買回條件。']) assert.equal(isMarketSale({ 備註: remark }), false, remark);
  assert.equal(isMarketSale({ 備註: '地主自售' }), true); // 地主賣給一般人是市場交易
  assert.equal(isResettlementSale({ 備註: '1.本交易為安置住宅' }), true);
  const { projects } = JSON.parse(await read('data/processed/projects.json'));
  const special = projects.filter(onlySpecialSales);
  assert.ok(special.length > 0);
  for (const project of special) assert.equal(project.price, null, project.name);
  for (const project of projects.filter(({ name }) => /^桃園航空城.*基地$/u.test(name))) assert.equal(project.price, null, `${project.name} 是安置住宅，不能有行情`);
});

test('on real sales the answer uses only matching homes and rarely sees a trend where there is none', async () => {
  const { projects, generatedAt } = JSON.parse(await read('data/processed/projects.json'));
  const { projects: sales } = JSON.parse(await read('data/processed/sales.json'));
  const asOf = generatedAt.slice(0, 10);
  const day = (date) => Date.parse(date) / 86400000;
  let answered = 0, tried = 0, wrong = 0, seed = 5;
  const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (const { id, name } of projects) {
    const records = sales[id] ?? [];
    for (const { sale: now, before, difference } of pricePairs(records, asOf)) {
      assert.ok(records.includes(now) && now[1] > 1 && day(asOf) - day(now[0]) <= 365, name);
      assert.ok(before.length >= 1 && Number.isFinite(difference), name);
      const lastDay = before.map((record) => record[0]).sort()[0];
      assert.ok(before.filter((record) => record[0] > lastDay).length < 5, `${name} 比到太久以前的成交`);
      for (const past of before) assert.ok(day(now[0]) - day(past[0]) >= 180 && Math.abs(past[1] - now[1]) <= 3 && Math.abs(past[2] - now[2]) <= Math.max(0.31, now[2] * 0.031) && (past[4] ?? 0) === (now[4] ?? 0), name);
    }
    const explained = explainPriceChange(records, asOf);
    assert.deepEqual(explained?.change ?? null, priceChange(records, asOf), name);
    if (explained) answered += 1;
    // 同一季內的成交隨機分成「以前」和「現在」，本來就不該有漲跌；說成有漲跌就是誤判
    const quarters = new Map();
    for (const record of records) { const key = Math.floor(day(record[0]) / 120); quarters.set(key, [...(quarters.get(key) ?? []), record]); }
    for (const group of quarters.values()) {
      if (group.length < 12) continue;
      const result = priceChange(group.map((record) => [random() < 0.3 ? '2026-11-01' : '2025-06-01', ...record.slice(1)]), today);
      if (result) { tried += 1; if (result.level !== 'same') wrong += 1; }
    }
  }
  assert.ok(answered > 250, `只有 ${answered} 案看得出來`);
  assert.ok(tried > 2000 && wrong / tried < 0.05, `誤判 ${wrong}／${tried}`);
});

test('every place that shows prices also shows the change, and none of them calls special sales "no sales"', async () => {
  const [home, workspace, panel, client] = await Promise.all(['app/Home.tsx', 'app/DecisionWorkspace.tsx', 'app/PriceChange.tsx', 'scripts/build-client-data.mjs'].map(read));
  // 建案列表、地圖快速資訊、詳細頁總覽、比較表各一處，價格頁用完整說明；找房卡片與「我的清單」比較表各一處
  assert.equal(home.match(/priceChangeText\(/gu).length, 4);
  assert.match(home, /<PriceChangePanel /);
  assert.match(home, /value="cheaper">比以前便宜最多/);
  assert.equal(workspace.match(/priceChangeText\(/gu).length, 2);
  assert.match(workspace, /只看比以前便宜的/);
  assert.match(workspace, /withinCount = candidates\.filter/); // 曾經出現「21 個建案、801 個在預算內」
  assert.match(home, /onlySpecialSales\(project\)\) return "沒有市場行情"/);
  assert.match(workspace, /onlySpecialSales\(p\) \? p\.priceEvidence\.statusLabel/);
  assert.match(panel, /都不含車位/);
  for (const source of [home, workspace, panel]) assert.match(source, /noChangeReason\(/);
  // 切到「我的清單」要關掉篩選，否則清單有 3 個卻顯示 0 個
  assert.match(workspace, /setTab\('saved'\); setQuery\(''\); setOnlyCheaper\(false\)/);
  // 林口、A7 由另一支程式處理，說明要一致
  for (const name of ['refresh-regional-prices', 'refresh-project-prices']) assert.match(await read(`scripts/${name}.mjs`), /specialSaleLabel\([\s\S]*\$\{SALE_SCOPE\}|\$\{SALE_SCOPE\}[\s\S]*specialSaleLabel\(/);
  // 清單和詳細頁要用同一個日期、同一套計算
  assert.match(client, /priceChange\(sales\.projects\[id\] \?\? \[\], dataset\.generatedAt\.slice\(0, 10\)\)/);
  assert.match(home, /<PriceChangePanel [^>]*today=\{site\.generatedAt\.slice\(0, 10\)\}/);
  // 官方檔案公布後不會再補標解約，不能說成已經全部排除
  assert.match(home, /檔案公布後才解約的，可能還算在裡面/);
});
