// 發布後確認正式網站的首頁和建案資料，和剛建置的 dist 是同一版。
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

const SITE = "https://jujian-north-taiwan.baka9881.workers.dev";
const client = new URL("../dist/client/", import.meta.url);

async function get(path) {
  const response = await fetch(`${SITE}${path}`, { cache: "no-store", signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`${path} 回應 ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

async function check() {
  const html = (await get("/")).toString("utf8");
  const assets = [...new Set(html.match(/\/assets\/[^"'\\\s]+\.(?:js|css)/g) ?? [])];
  if (!assets.length) throw new Error("首頁沒有載入任何程式檔");
  const old = assets.filter((path) => !existsSync(new URL(`.${path}`, client)));
  if (old.length) throw new Error(`首頁還是舊版：${old[0]}`);
  const files = readdirSync(new URL("data/", client), { recursive: true }).map((name) => name.replaceAll("\\", "/")).filter((name) => name.endsWith(".json"));
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let name = files.pop(); name; name = files.pop()) {
      if (!(await get(`/data/${name}`)).equals(readFileSync(new URL(`data/${name}`, client)))) throw new Error(`/data/${name} 還是舊版`);
    }
  }));
}

for (let attempt = 1; ; attempt += 1) {
  try {
    await check();
    console.log("正式網站已是這一版");
    break;
  } catch (error) {
    if (attempt === 6) throw error;
    console.log(`第 ${attempt} 次還沒對上（${error.message}），10 秒後再看`);
    await sleep(10_000);
  }
}
