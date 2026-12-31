import { readFile } from "node:fs/promises";
import { currentOpenings, overdueRound } from "../app/rent-openings.ts";

// 列出官網標示招租中、但還沒有人讀過公告的社會住宅；沒有就什麼都不印。自動更新用它開 issue 提醒。
const read = async (name) => JSON.parse(await readFile(new URL(`../data/${name}.json`, import.meta.url), "utf8"));
const [{ openings }, { buildings }] = await Promise.all([read("manual/social-housing-openings"), read("processed/rent-listings")]);
const waiting = ["臺北市", "新北市", "桃園市", "新竹市", "新竹縣"].flatMap((city) => { const { unconfirmed, ended } = currentOpenings(openings, buildings, city, new Date()); return [...unconfirmed, ...ended]; });
if (waiting.length) console.log([
  "下面的社會住宅在官網標示招租中，但 `data/manual/social-housing-openings.json` 沒有仍在受理的公告。請讀公告須知（PDF）後補上截止日和租金：",
  ...waiting.map(({ no, city, district, name }) => `- ${city}${district}${name}（${no}）`),
  "", "公告：https://www.socialhousing.tw/portal/HousingNewsList", "",
].join("\n"));

const last = overdueRound(openings, "新北市", new Date());
if (last) console.log(`新北市自己的社會住宅上一次招租在 ${last} 截止，請看有沒有新的公告：https://www.nthurc.org.tw/leasing-news/residential-area`);
