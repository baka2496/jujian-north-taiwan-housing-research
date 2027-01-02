import { regionFor } from "./regions.mjs";
import { houseMethodNames } from "./locate-by-houses.mjs";
import { insideDistrict } from "./district-shapes.mjs";
import { FEATURES, TAOYUAN_FEATURES } from "./home-features.mjs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readJson = async (name) => JSON.parse(await readFile(path.join(root, "data", "processed", name), "utf8"));
const readManualJson = async (name) => JSON.parse(await readFile(path.join(root, "data", "manual", name), "utf8"));
const projects = await readJson("projects.json");
const amenities = await readJson("amenities.json");
const quality = await readJson("quality-evidence.json");
const report = await readJson("update-report.json");
const regionalSupply = await readJson("regional-supply.json");
const commute = await readJson("commute.json");
const sales = await readJson("sales.json");
const rents = await readJson("rents.json");
const rentListings = await readJson("rent-listings.json");
const openingAlerts = await readJson("opening-alerts.json");
const { openings, idle, centralCheckedAt } = await readManualJson("social-housing-openings.json");
const { cities: managedCities } = await readManualJson("managed-agencies.json");
const qualityAudits = await readManualJson("quality-audits.json");
const regionalSupplySource = await readManualJson("regional-supply-source.json");
const errors = [];
const fail = (condition, message) => { if (!condition) errors.push(message); };

const ids = projects.projects.map((project) => project.id);
const sourceKeys = projects.projects.map((project) => project.sourceKey);
const expectedIds = [...ids].sort();
fail(new Set(ids).size === ids.length, "建案 ID 有重複");
fail(sourceKeys.every(Boolean) && new Set(sourceKeys).size === sourceKeys.length, "官方來源識別碼缺少或重複");
fail(JSON.stringify(Object.keys(amenities.projects).sort()) === JSON.stringify(expectedIds), "生活機能資料與建案目錄不同步");
fail(JSON.stringify(Object.keys(quality.projects).sort()) === JSON.stringify(expectedIds), "品質資料與建案目錄不同步");
fail(report.summary.catalogueAfter === projects.projects.length, "更新報告的建案數不同步");
// 2026-12：用途篩選寫太窄，臺北市 638 筆只收 85 案，資料檢查卻一直通過
for (const [city, { officialRows, catalogue }] of Object.entries(report.coverage || {})) fail(catalogue / officialRows > 0.85, `${city}官方檔有 ${officialRows} 筆，目錄只收 ${catalogue} 案，請檢查匯入條件`);
fail(projects.priceCoverage.totalProjects === projects.projects.length, "價格涵蓋率的建案數不同步");
// 2026-11：只用本期快照時僅 13% 建案有價格；改用完整歷史後約 82%。低於 70% 代表歷史季度沒有讀到。
fail(projects.priceCoverage.pricedProjects / projects.projects.length >= 0.7, `價格涵蓋率過低（${projects.priceCoverage.pricedProjects}/${projects.projects.length}），可能沒有讀到歷史季度成交`);
for (const city of new Set(projects.projects.map((project) => project.city))) {
  const inCity = projects.projects.filter((project) => project.city === city);
  fail(inCity.filter((project) => project.price).length / inCity.length >= 0.5, `${city} 價格涵蓋率低於一半，可能缺少該縣市的歷史季度檔`);
}
fail(projects.projects.every((project) => !project.price?.source?.includes("本期快照")), "仍有建案只使用本期快照價格");
fail(Object.keys(qualityAudits.projects).every((id) => ids.includes(id)), "人工品質查核包含不存在的建案 ID");
fail((qualityAudits.reviewedProjectIds || []).every((id) => ids.includes(id)), "品質查核範圍包含不存在的建案 ID");
const expectedReviewedCount = qualityAudits.reviewedProjectIds?.length ?? Object.keys(qualityAudits.projects).length;
fail(quality.summary.reviewedCount === expectedReviewedCount, "品質查核完成數與人工查核資料不同步");
const amenityCategories = Object.keys(amenities.categories);
const amenityProjects = Object.values(amenities.projects);
const individualLocationProjects = amenityProjects.filter((project) => !["region-center", "catalogue-fallback"].includes(project.location.method)).length;
const verifiedLocationProjects = amenityProjects.filter((project) => ["high", "medium"].includes(project.location.confidence)).length;
const approximateLocationProjects = amenityProjects.filter((project) => project.location.confidence === "low").length;
const districtOnlyLocationProjects = amenityProjects.filter((project) => project.location.confidence === "estimated").length;
fail(amenityCategories.length === 10, "生活機能應包含 10 類設施");
fail(["market", "park", "pharmacy", "parking"].every((category) => amenityCategories.includes(category)), "生活機能缺少市場、公園、藥局或停車場");
fail(amenities.routeCoverage?.routedProjects === Object.values(amenities.projects).filter((project) => project.score !== null).length, "道路路線時間涵蓋數異常");
fail(report.pipeline?.individualLocationProjects === individualLocationProjects, "更新報告的個別定位數不同步");
fail(report.pipeline?.verifiedLocationProjects === verifiedLocationProjects, "更新報告的可信定位數不同步");
fail(report.pipeline?.approximateLocationProjects === approximateLocationProjects, "更新報告的概略位置案數不同步");
fail(report.pipeline?.districtOnlyLocationProjects === districtOnlyLocationProjects, "更新報告的行政區彙整數不同步");
fail(report.pipeline?.amenityScoredProjects === amenities.routeCoverage?.routedProjects, "更新報告的機能評估數不同步");
fail(Object.keys(amenities.methodology?.profiles || {}).length === 4, "生活機能評分情境不完整");
fail(amenities.methodology?.scoreFormula?.version === 2, "生活機能評分公式尚未升級");
fail(Object.keys(amenities.methodology?.densityRules || {}).length === 10, "生活機能選擇數量規則不完整");
fail(quality.summary.publishedEventCount === quality.summary.defectEventCount + quality.summary.contractEventCount, "品質事件分類計數不同步");
fail(regionalSupply.latestPeriod === regionalSupplySource.latestPeriod, "區域供給資料期別與單一來源檔不同步");
fail(regionalSupply.national?.units === regionalSupplySource.national.units, "全台待售新成屋數與來源資料不一致");
fail(projects.projects.every((project) => regionalSupply.regions?.[project.region]), "每個建案區域都要有區域供給資料");
fail(/不推論單一建案/.test(regionalSupply.methodology?.interpretation || ""), "區域供給資料必須禁止推論單一建案銷售狀況");
fail(/^https:\/\/www\.moi\.gov\.tw\//.test(regionalSupply.sources?.bulletin?.url || ""), "區域供給資料必須連回內政部來源");
for (const [region, mapping] of Object.entries(regionalSupplySource.regionMapping)) {
  const district = regionalSupplySource.districts.find((record) => record.county === mapping.county && record.district === mapping.district && record.period === regionalSupplySource.latestPeriod);
  const county = regionalSupplySource.counties.find((record) => record.county === mapping.county);
  const expected = district || county;
  fail(Boolean(expected), `${region} 在來源檔找不到可使用的行政區或縣市資料`);
  fail(regionalSupply.regions?.[region]?.units === expected?.units, `${region} 的區域供給戶數沒有依來源檔產生`);
  fail(regionalSupply.regions?.[region]?.sourceLevel === (district ? "district" : "county"), `${region} 的區域供給層級標示錯誤`);
}

// 逐筆成交和中位數必須來自同一批資料，否則同一頁會出現兩種互相矛盾的行情
const saleMedian = (records) => { const units = records.map((record) => record[3]).sort((a, b) => a - b); return (units[Math.floor((units.length - 1) / 2)] + units[Math.floor(units.length / 2)]) / 2; };
for (const project of projects.projects) {
  const records = sales.projects[project.id];
  const expected = project.price && project.building?.kind !== "townhouse" ? project.price.count : 0;
  fail((records?.length ?? 0) === expected, `${project.name} 逐筆成交 ${records?.length ?? 0} 筆，和行情的 ${expected} 筆不同步`);
  if (records?.length === expected && expected) fail(Math.abs(saleMedian(records) - project.price.median) < 0.11, `${project.name} 逐筆成交的中位數和行情不一致`);
}
fail(Object.keys(sales.projects).every((id) => ids.includes(id)), "逐筆成交包含不存在的建案 ID");
const allSales = Object.values(sales.projects).flat();
fail(allSales.filter((record) => record[1] !== null).length >= allSales.length * 0.95, "超過二十分之一的成交讀不出樓層，官方欄位可能改了寫法");

fail(allSales.filter((record) => record[2] > 0).length >= allSales.length * 0.95, "超過二十分之一的成交讀不出坪數，官方欄位可能改了名稱");
fail(allSales.every((record) => record[2] === null || record[2] > 0), "逐筆成交的坪數只能是正數，或 null（未確認）");
fail(allSales.every((record) => /^\d{4}-\d{2}-\d{2}$/u.test(record[0] ?? "") && Number.isFinite(record[3]) && record[3] > 0), "逐筆成交有缺日期或單價不是正數的紀錄");

const validAmount = (value) => value.median > 0 && value.low > 0 && value.low <= value.median && value.count > 0;
const parkingMedians = projects.projects.flatMap((project) => project.parking ? [project.parking.median] : []).sort((a, b) => a - b);
const parkingMiddle = parkingMedians[Math.floor(parkingMedians.length / 2)];
fail(!parkingMedians.length || (parkingMiddle >= 100 && parkingMiddle <= 350), `全部建案的車位中位數 ${parkingMiddle} 萬不合理`);
fail(commute.hubs.length >= 10 && commute.hubs.every((hub) => hub.name && Number.isFinite(hub.latitude) && Number.isFinite(hub.longitude)), "通勤目的地資料不完整");
fail(Object.entries(commute.minutes).every(([id, minutes]) => ids.includes(id) && minutes.length === commute.hubs.length && minutes.every((value) => value === null || value > 0)), "通勤車程資料與建案或目的地不同步");

for (const project of projects.projects) {
  // 車位（萬／格）：只抓單位或格數算錯。下限不能太高，官方真的有申報 10 萬的機械車位（青山博舍 3 筆）
  fail(!project.parking || (validAmount(project.parking) && project.parking.median >= 5 && project.parking.median <= 800 && ["project", "district", "city"].includes(project.parking.basis)), `${project.name} 的車位行情異常`);
  fail(!project.housePrice || (validAmount(project.housePrice) && project.building?.kind === "townhouse"), `${project.name} 的透天整棟價格異常`);
  fail(!project.building || ["yes", "no", null].includes(project.building.elevator), `${project.name} 的電梯資料格式無效`);
  fail(regionFor(project)?.city === project.city, `${project.name} 分區與縣市不一致`);
  fail(Boolean(project.priceEvidence?.status), `${project.name} 缺少價格查核狀態`);
  fail(project.firstRegistrationDate === null || /^\d{4}-\d{2}-\d{2}$/u.test(project.firstRegistrationDate), `${project.name} 的首次登記日期格式無效`);
  if (project.sourceIntegrity?.status === "repaired-unquoted-commas") {
    fail(/地號/u.test(project.buildingLand), `${project.name} 修復後的基地欄位仍無效`);
    fail(Boolean(project.permitDate) && !/^\d{4}-\d{2}-\d{2}$/u.test(project.permitNo), `${project.name} 修復後的建照欄位仍錯位`);
  }
  fail(!project.price || project.price.count > 0, `${project.name} 的價格樣本數無效`);
  const amenity = amenities.projects[project.id];
  fail(Number.isFinite(amenity?.location?.latitude) && Number.isFinite(amenity?.location?.longitude), `${project.name} 缺少有效座標`);
  fail(amenity?.location?.confidence !== "estimated" || amenity.score === null, `${project.name} 的估算位置不應顯示機能分數`);
  if (amenity?.location?.officialReference?.radiusMeters || amenity?.location?.method === "nlsc-road-extent" || houseMethodNames.has(amenity?.location?.method)) {
    const radius = amenity.location.officialReference?.radiusMeters;
    fail(radius > 0 && radius <= 500 && amenity.location.label.includes(`${radius} 公尺`), `${project.name} 的概略位置未標明誤差範圍`);
    fail(amenity.scoreReliability !== "verified", `${project.name} 的概略位置不可標為已核對`);
  }
  fail(Object.keys(amenity?.categoryScores || {}).length === 10, `${project.name} 的生活機能分類分數不完整`);
  fail(Object.keys(amenity?.routeScores || {}).length === 10, `${project.name} 的生活機能路線分數不完整`);
  fail(Object.keys(amenity?.densityScores || {}).length === 10, `${project.name} 的生活機能數量分數不完整`);
  fail(Object.keys(amenity?.nearbyCounts || {}).length === 10, `${project.name} 的附近設施數量不完整`);
  fail(amenity?.scoreFormulaVersion === 2, `${project.name} 尚未使用新版生活機能公式`);
  if (amenity?.score !== null) {
    fail(amenityCategories.every((category) => !amenity.nearest[category] || amenity.nearest[category].routes?.walking), `${project.name} 缺少道路步行時間`);
    fail(amenityCategories.every((category) => !amenity.nearest[category] || amenity.nearest[category].routes?.driving), `${project.name} 缺少道路開車時間`);
    fail(amenityCategories.every((category) => !amenity.nearest[category] || amenity.nearest[category].routes?.peakDriving), `${project.name} 缺少平日尖峰路線時間`);
    // 2026-11 曾把「好市多觀音物流中心」當成最近分店，且只用直線距離挑分店。
    const costco = amenity.nearest.costco;
    if (costco) {
      fail(!/物流|倉儲|倉庫|配送|辦公|總部/u.test(costco.name), `${project.name} 的最近好市多不是賣場：${costco.name}`);
      fail(costco.chosenBy === "peak-driving" && costco.alternativesChecked >= 2, `${project.name} 的好市多沒有比較各分店實際車程`);
    }
  }
  fail(Array.isArray(quality.projects[project.id]?.events), `${project.name} 的品質事件格式無效`);
  fail(quality.projects[project.id]?.publishedEventCount === quality.projects[project.id]?.events.length, `${project.name} 的品質事件計數不同步`);
  fail(quality.projects[project.id]?.defectEventCount === quality.projects[project.id]?.events.filter((event) => event.eventType === "defect").length, `${project.name} 的實際瑕疵計數不同步`);
  fail(quality.projects[project.id]?.contractEventCount === quality.projects[project.id]?.events.filter((event) => event.eventType === "contract").length, `${project.name} 的契約查核計數不同步`);
  fail(quality.projects[project.id]?.events.every((event) => event.sources?.every((source) => /^https:\/\//.test(source.url))), `${project.name} 的品質事件缺少官方來源連結`);
}

// 租房：一般租屋和社宅代管要分開，資料不能悄悄變舊，招租公告要有出處
const cities = ["臺北市", "新北市", "桃園市", "新竹市", "新竹縣"];
const day = (value) => Date.parse(`${value.slice(0, 10)}T00:00:00Z`) / 86_400_000;
const rentRows = Object.entries(rents.records);
fail(cities.every((city) => rents.summary[city]?.["全部"]), "租金行情缺少縣市");
fail(rents.marketCount > 10_000 && rents.socialCount > 10_000, `租金行情筆數過少（一般 ${rents.marketCount}、社宅 ${rents.socialCount}）`);
fail(rentRows.reduce((total, [, list]) => total + list.length, 0) === rents.marketCount, "逐筆租約和一般租屋筆數不同步");
fail(["續租", "社宅包租轉租"].every((reason) => rents.excluded[reason] > 0), "續租或社宅包租沒有排除，一般行情會失真");
fail(day(projects.generatedAt) - day(rents.generatedAt) <= 45, `租金行情停在 ${rents.generatedAt}，已超過 45 天沒有更新`);
for (const [key, list] of rentRows) {
  fail(list.every(([date, layout, building, parking, rent]) => date >= rents.from && date <= rents.to && layout >= 0 && layout < 7 && building >= 0 && building < 3 && (parking === 0 || parking === 1) && rent > 0), `${key} 的租約欄位無效`);
  // 別人現在住的地方：只能到路段，不能出現巷弄號樓
  fail(list.every((record) => !record[7] || !/[巷弄號樓]/u.test(record[7])), `${key} 的租約位置寫得太細`);
}
const phoneOk = (phone) => /^0\d{1,3}-(\d{5,8}|\d{3}-\d{3})(#\d+)?$/u.test(phone);
fail(rentListings.homes.items.every((home) => home.rent > 0 && /^https:\/\/leasing-and-management\.udd\.gov\.taipei\/house\/\d+$/u.test(home.url)), "臺北市包租代管房源缺少租金或官方連結");
fail(rentListings.taoyuan.items.every((home) => home.city === "桃園市" && home.rent > 0 && /^https:\/\/housing\.tycg\.gov\.tw\/TYRentAgent\/HomeInfo\?SN=[\w%]+$/u.test(home.url)), "桃園市包租代管房源缺少租金或官方連結");
fail(rentListings.taoyuan.items.every((home) => home.photos.every((id) => /^[\w+/]{22}==$/u.test(id))), "桃園市包租代管房源的照片編號無效");
fail(rentListings.taoyuan.items.every(({ road, detail }) => !/[巷弄號樓]/u.test(road ?? "") && (!detail || (detail.agency && phoneOk(detail.phone) && detail.bedrooms > 0 && detail.features.every((name) => TAOYUAN_FEATURES.includes(name))))), "桃園市包租代管房源的位置寫得太細，或電話、房間數、設備無效");
fail(/^\d{4}-\d{2}-\d{2}$/u.test(openingAlerts.checkedAt) && openingAlerts.items.every(({ city, title, url, closesAt, day }) => (city === "中央" || cities.includes(city)) && title && url.startsWith("https://") && (closesAt ? Number.isFinite(Date.parse(closesAt)) : /^\d{4}-\d{2}-\d{2}$/u.test(day))), "自動抓到的新招租缺少名稱、連結或日期");
fail(rentListings.homes.items.every((home) => (home.photos ?? []).every((id) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu.test(id))), "包租代管房源的照片編號無效");
fail(rentListings.homes.items.every(({ detail }) => !detail || (detail.agency && /^0\d{1,3}-\d{5,8}(#\d+)?$/u.test(detail.phone) && detail.bedrooms > 0 && detail.features.every((name) => FEATURES.includes(name)))), "包租代管房源的電話、房間數或設備無效");
fail(openings.every((opening) => opening.workProofArea && opening.incomeYear && typeof opening.showroom === "boolean"), "社宅招租缺少公告第 9 點的文件說明（workProofArea、incomeYear），或沒寫照片是不是示範屋（showroom）");
for (const city of cities) {
  const managed = managedCities[city];
  fail(managed?.agencies.length && [...managed.agencies, ...(managed.central ?? [])].every(({ name, phone }) => name && phoneOk(phone)), `${city}缺少包租代管業者或電話格式不對`);
  fail(/^\d{4}-\d{2}-\d{2}$/u.test(managed?.checkedAt) && managed?.source.url.startsWith("https://"), `${city}的包租代管業者名單缺少出處或核對日期`);
  fail(idle[city]?.text && idle[city].url.startsWith("https://") && /^\d{4}-\d{2}-\d{2}$/u.test(idle[city].checkedAt), `${city}沒有寫目前有沒有自辦社宅招租（idle）`);
}
// 住都中心只寫「版權所有」，只能記官網的檔名和大小，不能存照片
fail(rentListings.buildings.items.every((building) => (building.pictures ?? []).every(({ room, file, kb }) => room && /^\d+\/[\w.-]+\.(jpe?g|png)$/iu.test(file) && kb > 0)), "社會住宅照片的檔名或大小無效");
fail(openings.every((opening) => opening.office ? opening.photoBuilding === null && phoneOk(opening.office.phone) && opening.office.places.every((place) => place.address && phoneOk(place.phone)) : opening.buildings.includes(opening.photoBuilding)), "社宅招租缺少有房間照片的那一棟（photoBuilding），或縣市自己的社宅缺少電話、收件處");
for (const home of [...rentListings.homes.items, ...rentListings.taoyuan.items]) {
  if (home.latitude === null) continue;
  fail(insideDistrict(home.city, home.district, home.latitude, home.longitude), `包租代管房源 ${home.id} 的位置不在${home.district}`);
  fail([home.latitude, home.longitude].every((value) => Number(value.toFixed(3)) === value), `包租代管房源 ${home.id} 的位置寫得太細`);
}
fail(/^\d{4}-\d{2}-\d{2}$/u.test(centralCheckedAt), "缺少最後一次看住都中心公告的日期（centralCheckedAt）");
fail(new Set(openings.map((opening) => opening.id)).size === openings.length, "社宅招租公告 ID 重複");
for (const opening of openings) {
  fail(cities.includes(opening.city) && opening.rooms.length > 0, `${opening.name} 的縣市或房型無效`);
  fail(insideDistrict(opening.city, opening.district, opening.latitude, opening.longitude), `${opening.name} 的位置不在${opening.district}`);
  fail(Date.parse(opening.opensAt) < Date.parse(opening.closesAt), `${opening.name} 的受理期間無效`);
  fail((opening.office ? /^https:\/\/[\w.]+\.(org\.tw|gov\.tw|org\.taipei|gov\.taipei)\//u : /^https:\/\/www\.socialhousing\.tw\/Portal\/NewsFile\/.+\.pdf$/u).test(opening.source.url) && /^\d{4}-\d{2}-\d{2}$/u.test(opening.checkedAt), `${opening.name} 缺少官方公告或核對日期`);
  // 新北市 2026 年第 2 次招租，土城大安、土城永和的三房不收一般家庭，第一版漏寫；所以每個房型都要寫明
  fail(!opening.office || opening.rooms.every(({ onlyFor }) => onlyFor === null || (onlyFor?.short && onlyFor.detail)), `${opening.name} 有房型沒寫明是不是只收特定家庭（onlyFor）`);
  fail(opening.units === null || opening.units === opening.rooms.reduce((total, room) => total + room.units, 0), `${opening.name} 的各房型戶數加起來不等於總戶數`);
  fail(opening.rooms.every(({ rent: { level1, level2, level3, level4 = level3 } }) => [level1, level2, level3, level4].every(([low, high]) => low > 0 && low <= high) && level1[1] < level2[0] && level2[1] <= level3[1] && level2[0] < level3[0] && level3[0] <= level4[0] && level3[1] <= level4[1]), `${opening.name} 的分級租金順序不對`);
}

if (errors.length) {
  console.error(errors.map((error) => `- ${error}`).join("\n"));
  process.exitCode = 1;
} else {
  console.log(`資料檢查通過：${projects.projects.length} 案、${projects.priceCoverage.pricedProjects} 案有成交、${amenities.poiCount} 個生活設施、${rents.marketCount} 筆一般租約`);
}
