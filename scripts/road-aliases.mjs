import { readFileSync } from "node:fs";

const { roads, sections } = JSON.parse(readFileSync(new URL("../data/manual/road-aliases.json", import.meta.url), "utf8"));
const inDistrict = (list, city, district) => list.filter((item) => item.city === city && item.district === district);
// 官方檔案的罕用字有時是「?」，有時是畫面上看不見的私人造字碼，統一當成「?」比對。
const markMissing = (value) => value.replace(/\p{Co}/gu, "?");

/** 申報路名和官方寫法不同（改名、缺字、寫錯）時換成官方寫法；只換人工核對過的那幾條。 */
export function officialRoadNames(address, city, district) {
  return inDistrict(roads, city, district).reduce((value, item) => {
    const readable = markMissing(value);
    return readable.includes(item.declared) ? readable.replaceAll(item.declared, item.official) : value;
  }, address);
}

/** 這條路是推斷來的，附近還有名稱相近的路，不能當成已核對的路口。 */
export const isApproximateRoad = (road, city, district) => inDistrict(roads, city, district).some((item) => item.approximate && road.startsWith(item.official));

export function officialSectionName(section, city, district) {
  if (!section) return section;
  return inDistrict(sections, city, district).find((item) => item.declared === markMissing(section))?.official || section;
}
