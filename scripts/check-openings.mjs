import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { currentAlerts, currentOpenings, openingState, overdueRound } from "../app/rent-openings.ts";
import { fetchBytes, todayTaipei } from "./data-utils.mjs";

// 列出官網正在招租、但還沒有人讀過公告的社會住宅；沒有就什麼都不印。每天的檢查用它開 issue 提醒。
// 加上 --write 會把名稱、期間或新聞標題寫進 data/processed/opening-alerts.json，網站當天就看得到；租金要讀過公告才補。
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

/**
 * 住都中心、新北市住都中心、桃園市住都中心的網站，GitHub 的主機都連不上（2027-01-02 實測逾時或要驗證）。
 * 改看連得上的政府新聞：招租前都會發一則，標題會寫到社宅和招租。
 */
const NEWS = [
  { city: "中央", name: "內政部", url: "https://www.moi.gov.tw/News.aspx?n=10&sms=9009", notice: "https://www.socialhousing.tw/portal/HousingNewsList" },
  { city: "新北市", name: "新北市政府", url: "https://www.ntpc.gov.tw/ch/home.jsp?id=e8ca970cde5c00e1", notice: "https://www.nthurc.org.tw/leasing-news/residential-area" },
  { city: "桃園市", name: "桃園市住宅發展及都市更新處", url: "https://ohd.tycg.gov.tw/", notice: "https://www.tyhurc.org.tw/TaoyuanColiving/Portal/ApplyOnline/LandingPage" },
];

/** 新聞列表裡標題同時提到社宅和招租的；日期取標題裡或標題前面最近的那一個 */
export function openingNews(html) {
  const links = [...html.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/g)].map((link) => ({ at: link.index, title: link[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() }));
  const dates = [...html.matchAll(/(?<!\d)(1\d\d|20\d\d)-(\d\d)-(\d\d)(?!\d)/g)].map((date) => ({ at: date.index, day: `${Number(date[1]) < 1911 ? Number(date[1]) + 1911 : date[1]}-${date[2]}-${date[3]}` }));
  if (!links.length || !dates.length) throw new Error("新聞列表的格式變了");
  const found = links.filter(({ title }) => /社宅|社會住宅/.test(title) && /招租|隨到隨辦|受理申請|開放申請/.test(title)).flatMap(({ at, title }) => {
    const end = html.indexOf("</a>", at), date = dates.filter((item) => item.at < end).at(-1);
    return date ? [{ title, day: date.day }] : [];
  });
  return found.filter((item, index) => found.findIndex(({ title }) => title === item.title) === index);
}

/** 同一則只留一次；這次讀不到的來源、或新聞已經被擠出列表的，沿用上次的 */
export const mergeAlerts = (found, before, data, now) => currentAlerts([...found, ...before].filter((item, index, all) => all.findIndex(({ city, title }) => city === item.city && title === item.title) === index), data, now);

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const read = async (name) => JSON.parse(await readFile(new URL(`../data/${name}.json`, import.meta.url), "utf8"));
  const [manual, { buildings }] = await Promise.all([read("manual/social-housing-openings"), read("processed/rent-listings")]);
  const now = new Date(), { openings, idle, centralCheckedAt } = manual, alerts = [], output = new URL("../data/processed/opening-alerts.json", import.meta.url);

  const waiting = ["臺北市", "新北市", "桃園市", "新竹市", "新竹縣"].flatMap((city) => { const { unconfirmed, ended } = currentOpenings(openings, buildings, city, now); return [...unconfirmed, ...ended]; });
  if (waiting.length) console.log([
    "下面的社會住宅在官網標示招租中，但 `data/manual/social-housing-openings.json` 沒有仍在受理的公告。請讀公告須知（PDF）後補上截止日和租金：",
    ...waiting.map(({ no, city, district, name }) => `- ${city}${district}${name}（${no}）`),
    "", "公告：https://www.socialhousing.tw/portal/HousingNewsList", "",
  ].join("\n"));
  await Promise.all(NEWS.map(async ({ city, name, url, notice }) => {
    try {
      const checked = city === "中央" ? centralCheckedAt : idle[city].checkedAt;
      for (const { title, day } of openingNews((await fetchBytes(url)).toString("utf8")).filter((item) => item.day > checked)) {
        alerts.push({ city, title: title.replace(/^\d{3,4}-\d\d-\d\d\s*/, ""), url: notice, opensAt: null, closesAt: null, day });
        console.log(`${name} ${day} 的新聞可能是新的招租：${title}。請看公告：${notice}，核對後改 \`data/manual/social-housing-openings.json\` 的查過日期\n`);
      }
    } catch (error) { console.error(`::warning::${name}的新聞這次沒有查到（${error.cause?.code ?? error.message}）`); }
  }));

  try {
    for (const { name, opensAt, closesAt } of newTaipeiRounds(taipeiRounds((await fetchBytes(TAIPEI)).toString("utf8")), openings, now)) {
      alerts.push({ city: "臺北市", title: name, url: TAIPEI, opensAt, closesAt, day: null });
      console.log(`臺北市自己的社會住宅有新的招租：${name}，${opensAt.slice(0, 16).replace("T", " ")} 到 ${closesAt.slice(0, 16).replace("T", " ")}。請讀公告後補進來：${TAIPEI}\n`);
    }
  } catch (error) { console.error(`::warning::臺北市的招租這次沒有查到（${error.cause?.code ?? error.message}）`); }

  const last = overdueRound(openings, "新北市", now);
  if (last) console.log(`新北市自己的社會住宅上一次招租在 ${last} 截止，請看有沒有新的公告：https://www.nthurc.org.tw/leasing-news/residential-area`);

  if (process.argv.includes("--write")) {
    const before = JSON.parse(await readFile(output, "utf8").catch(() => '{"items":[]}')).items;
    await writeFile(output, `${JSON.stringify({ checkedAt: todayTaipei(), items: mergeAlerts(alerts, before, manual, now) }, null, 1)}\n`);
  }
}
