import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { agreesWithLocation, declaredParcel, fetchParcels, hasCurrentParcel, pickParcel, refineByParcels } from "../scripts/locate-by-parcel.mjs";

const project = { id: "a", name: "測試", city: "桃園市", district: "龍潭區", address: "中山路", buildingLand: "青平段378-2地號" };
const square = (longitude, latitude, size = 0.0002) => ({ type: "MultiPolygon", coordinates: [[[[longitude, latitude], [longitude + size, latitude], [longitude + size, latitude + size], [longitude, latitude + size], [longitude, latitude]]]] });
const feature = (town, number, geometry) => ({ properties: { 縣市: "桃園市", 鄉鎮: town, 地段: "青平段", 地號: number, id: "HB0344" }, geometry });
const answer = async () => ({ features: [feature("龍潭鄉", 3780002, square(121.2, 24.9)), feature("中壢市", 3780002, square(121.3, 25))] });
const unlocated = { confidence: "estimated", method: "region-center", latitude: 24.8, longitude: 121, queryAddress: "q" };
const locate = async (current, sectionName = async () => "青平段", fetchJson = answer) => {
  const locations = { a: current };
  const available = await refineByParcels({ projects: [project], locations, sectionName, fetchJson });
  return { available, location: locations.a };
};

// 2027-01-02 使用者：「覺得數據資料還是很不足」。還在賣的建案只有 14% 位置可信，改用申報地號定位。
test("declared parcels are read the way the cadastral API expects", () => {
  assert.deepEqual(declaredParcel(project), { city: "桃園市", section: "青平段", number: "378-2" });
  assert.equal(declaredParcel({ ...project, buildingLand: "後湖段埔和小段464-36地號" }).section, "後湖段埔和小段");
  assert.equal(declaredParcel({ ...project, buildingLand: "台肥段0011-0000地號" }).number, "11");
  assert.equal(declaredParcel({ ...project, buildingLand: "未提供" }), null);
});

test("a parcel is used only in its own district and while the section name still holds", async () => {
  const { location } = await locate(unlocated);
  assert.equal(location.method, "cadastral-parcel");
  assert.equal(location.confidence, "high");
  assert.ok(Math.abs(location.longitude - 121.2001) < 1e-5, "同名地段要取同一個行政區的那一筆");
  assert.ok(hasCurrentParcel(project, location));
  assert.equal(hasCurrentParcel({ ...project, buildingLand: "青平段379地號" }, location), false, "地號改了要重查");
  assert.equal((await locate(unlocated, async () => "新青平段")).location, unlocated, "重測後地段換了就不能用舊地籍圖");
  const parcels = await fetchParcels(["桃園市,青平段,378-2"], answer);
  assert.equal(pickParcel(parcels.get("桃園市,青平段,378-2"), "新竹市", "新竹市"), null, "分不出是哪一區時不猜");
});

test("a parcel that contradicts a known crossing or house number is not used", async () => {
  const near = { confidence: "low", latitude: 24.9, longitude: 121.2, queryAddress: "q", officialReference: { radiusMeters: 150 } };
  assert.equal((await locate(near)).location.method, "cadastral-parcel");
  const far = { ...near, latitude: 24.91 };
  assert.equal((await locate(far)).location, far);
  assert.equal(agreesWithLocation({ latitude: 24.91, longitude: 121.2 }, { ...near, confidence: "high", officialReference: {} }), false);
});

test("an unreachable parcel service leaves every location as it was", async () => {
  const { available, location } = await locate(unlocated, undefined, async () => { throw new Error("503"); });
  assert.equal(available, false);
  assert.equal(location, unlocated);
});

test("published parcel locations name their parcel and stay inside the right section", async () => {
  const read = async (name) => JSON.parse(await readFile(new URL(`../data/processed/${name}`, import.meta.url), "utf8"));
  const [{ projects }, amenities, quality] = await Promise.all(["projects.json", "amenities.json", "quality-evidence.json"].map(read));
  const located = projects.filter(({ id }) => amenities.projects[id].location.method === "cadastral-parcel");
  assert.ok(located.length > 600);
  for (const item of located) {
    assert.ok(hasCurrentParcel(item, amenities.projects[item.id].location), item.name);
    const { parcel } = quality.projects[item.id].locationReview;
    assert.match(parcel.officialMapUrl, /\/goland\/[A-Z]\/\d{12}$/u);
  }
  assert.ok(amenities.methodology.locationSources.some((source) => source.url.includes("twland")), "要標明地號的資料來源");
});
