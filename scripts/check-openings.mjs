import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { currentOpenings, daysSince, openingState, overdueRound } from "../app/rent-openings.ts";
import { fetchBytes } from "./data-utils.mjs";

// 列出官網正在招租、但還沒有人讀過公告的社會住宅；沒有就什麼都不印。每天的檢查用它開 issue 提醒。
const TAIPEI = "https://rent.thurc.org.taipei/";

/** 臺北市自辦社宅：官網首頁每一次招租都有標題和「時間 115年10月30日9時 起至 115年11月13日17時 止」 */
export function taipeiRounds(html) {
  const text = html.replace(/<(script|style)[\s\S]*?<\/\1>/g, "").replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)));
  const plain = (part) => part.replace(/<[^>]+>/g, "").replace(/\s+/g, "");
  const when = ([, year, month, day, hour, minute]) => `${Number(year) + 1911}-${month.padStart(2, "0")}-${day.padStart(2, "0")}T${hour.padStart(2, "0")}:${(minute ?? "0").padStart(2, "0")}:00+08:00`;
  const time = String.raw`(\d{3})年(\d{1,2})月(\d{1,2})日(\d{1,2})時(?:(\d{1,2})分)?`;
  const rounds = text.split(/<h2\b/).slice(1).flatMap((part) => {
    const [heading, ...rest] = part.split("</h2>"), body = plain(rest.join(""));
    const range = new RegExp(`時間${time}起至${time}止`).exec(body);
    return range ? [{ name: plain(heading.replace(/^[^>]*>/, "")), opensAt: when(range.slice(0, 6)), closesAt: when([null, ...range.slice(6)]) }] : [];
  });
  if (!rounds.length) throw new Error("臺北市安心樂租網的格式變了，讀不到招租期間");
  return rounds;
}

/** 還沒截止、也還沒有人照公告填進來的 */
export const newTaipeiRounds = (rounds, openings, now) => rounds.filter((round) => openingState(round, now) !== "closed"
  && !openings.some((opening) => opening.office && opening.city === "臺北市" && opening.closesAt.slice(0, 10) === round.closesAt.slice(0, 10)));

/** 住都中心的清單超過這麼多天沒有更新成功，就等於沒有在看 */
const BLIND_DAYS = 14;

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const read = async (name) => JSON.parse(await readFile(new URL(`../data/${name}.json`, import.meta.url), "utf8"));
  const [{ openings }, { buildings }] = await Promise.all([read("manual/social-housing-openings"), read("processed/rent-listings")]);
  const now = new Date();

  const waiting = ["臺北市", "新北市", "桃園市", "新竹市", "新竹縣"].flatMap((city) => { const { unconfirmed, ended } = currentOpenings(openings, buildings, city, now); return [...unconfirmed, ...ended]; });
  if (waiting.length) console.log([
    "下面的社會住宅在官網標示招租中，但 `data/manual/social-housing-openings.json` 沒有仍在受理的公告。請讀公告須知（PDF）後補上截止日和租金：",
    ...waiting.map(({ no, city, district, name }) => `- ${city}${district}${name}（${no}）`),
    "", "公告：https://www.socialhousing.tw/portal/HousingNewsList", "",
  ].join("\n"));
  if (daysSince(buildings.fetchedAt, now) > BLIND_DAYS) console.log(`住都中心的清單從 ${buildings.fetchedAt} 之後都沒有更新成功，請直接看官網有沒有新的招租：https://www.socialhousing.tw/portal/HousingNewsList\n`);

  try {
    for (const { name, opensAt, closesAt } of newTaipeiRounds(taipeiRounds((await fetchBytes(TAIPEI)).toString("utf8")), openings, now)) console.log(`臺北市自己的社會住宅有新的招租：${name}，${opensAt.slice(0, 16).replace("T", " ")} 到 ${closesAt.slice(0, 16).replace("T", " ")}。請讀公告後補進來：${TAIPEI}\n`);
  } catch (error) { console.error(`::warning::臺北市的招租這次沒有查到（${error.cause?.code ?? error.message}）`); }

  const last = overdueRound(openings, "新北市", now);
  if (last) console.log(`新北市自己的社會住宅上一次招租在 ${last} 截止，請看有沒有新的公告：https://www.nthurc.org.tw/leasing-news/residential-area`);
}
