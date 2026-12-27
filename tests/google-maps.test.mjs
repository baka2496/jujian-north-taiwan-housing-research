import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { containerPoint, fitCamera, insideContainer, staticMapUrl, worldPixel } from "../app/map-geo.ts";

// 2026-12 使用者：「換掉整張地圖」（換成 Google 地圖）
const root = new URL("../", import.meta.url);
const read = (path) => readFile(new URL(path, root), "utf8");
const size = { width: 1000, height: 690 };

test("no Google key is ever committed", async () => {
  // 使用者規則：金鑰不寫進設定檔。只檢查 Git 追蹤的檔案（含尚未提交的新檔）
  const files = execFileSync("git", ["-c", "core.quotepath=off", "ls-files", "-co", "--exclude-standard"], { cwd: root, encoding: "utf8" }).split("\n").filter((name) => /\.(tsx?|m?js|json|ya?ml|md|toml|cmd)$/.test(name) && !name.startsWith("data/processed/"));
  assert.ok(files.length > 40);
  for (const name of files) {
    const text = await read(name.split("/").map(encodeURIComponent).join("/")).catch(() => "");
    assert.doesNotMatch(text, /AIza[0-9A-Za-z_-]{30,}/, name);
  }
  assert.match(await read("app/page.tsx"), /process\.env\.GOOGLE_MAPS_BROWSER_KEY/);
});

test("the key reaches the page only when it is configured, otherwise OpenStreetMap is used", async () => {
  const render = async (key) => {
    if (key === undefined) delete process.env.GOOGLE_MAPS_BROWSER_KEY; else process.env.GOOGLE_MAPS_BROWSER_KEY = key;
    const { default: worker } = await import(`${new URL("dist/server/index.js", root).href}?maps=${key ?? "none"}`);
    const response = await worker.fetch(new Request("http://localhost/", { headers: { accept: "text/html" } }), { ASSETS: { fetch: async () => new Response("", { status: 404 }) } }, { waitUntil() {}, passThroughOnException() {} });
    delete process.env.GOOGLE_MAPS_BROWSER_KEY;
    return response.text();
  };
  assert.match(await render(undefined), /tile\.openstreetmap\.org/);
  const fake = "test-only-not-a-real-google-key";
  const withKey = await render(fake);
  assert.ok(withKey.includes(fake));
  assert.doesNotMatch(withKey, /tile\.openstreetmap\.org\/15/, "有金鑰時卡片不再載入 OpenStreetMap 圖磚");
  assert.doesNotMatch(await render("<script>"), /mini-map-google/, "格式不對的金鑰不使用");
});

test("every Google failure falls back to OpenStreetMap", async () => {
  const google = await read("app/map-engine-google.ts"), map = await read("app/use-map-engine.ts"), mini = await read("app/ProjectMiniMap.tsx");
  assert.match(google, /window\.gm_authFailure = /);
  assert.match(google, /script\.onerror = /);
  assert.match(google, /LOAD_TIMEOUT_MS/);
  // 有些錯誤只跳視窗、不呼叫 gm_authFailure（實測 ApiProjectMapError）
  assert.match(google, /ERROR_SELECTOR = "[^"]*\.dismissButton"/);
  assert.match(map, /if \(mapKey\) failMap\(\)/);
  assert.match(map, /onFailure: failMap/);
  assert.match(mini, /onError=\{failImage\}/);
  assert.match(mini, /naturalWidth !== size\.width \* 2\) failImage\(\)/);
});

test("Google usage stays inside what we agreed to pay for", async () => {
  const google = await read("app/map-engine-google.ts");
  assert.match(google, /streetViewControl: false/); // 街景另外計費
  assert.match(google, /disableDefaultUI: true/);
  assert.match(await read("app/use-map-engine.ts"), /IntersectionObserver/); // 沒打開的地圖不載入
  assert.match(await read("app/ProjectMiniMap.tsx"), /IntersectionObserver/);
});

test("nothing covers the Google logo or crops it out of the card image", async () => {
  assert.match(await read("app/globals.css"), /\.map-stage:has\(\[data-map-engine="google"\]\) \.map-price-legend \{ bottom:32px; \}/);
  const css = await read("app/decision.css");
  assert.match(css, /\.mini-map-google \.mini-map-label\{bottom:28px\}/);
  assert.doesNotMatch(css, /\.mini-map-image img\{[^}]*object-fit/);
  const url = new URL(staticMapUrl("k", 25.01, 121.46, { width: 343, height: 116 }));
  assert.equal(url.searchParams.get("size"), "343x116");
  assert.equal(url.searchParams.get("scale"), "2");
  assert.equal(url.searchParams.get("language"), "zh-TW");
});

test("map positions and zoom fitting are correct", () => {
  const taipei = [25.0477, 121.517], zhongli = [24.9536, 121.2255];
  assert.deepEqual(containerPoint(taipei, taipei, 12, size), { x: 500, y: 345 });
  // 往東 = 往右；往北 = 往上；放大一級距離變兩倍
  const near = containerPoint(taipei, zhongli, 11, size), far = containerPoint(taipei, zhongli, 12, size);
  assert.ok(near.x > 500 && near.y < 345);
  assert.ok(Math.abs((far.x - 500) / (near.x - 500) - 2) < 1e-9);
  assert.equal(insideContainer({ x: -50, y: 10 }, size), false);
  assert.equal(insideContainer({ x: -50, y: 10 }, size, 0.12), true);

  const camera = fitCamera([taipei, zhongli], size, [70, 64], 16);
  for (const point of [taipei, zhongli]) {
    const pixel = containerPoint(point, camera.center, camera.zoom, size);
    assert.ok(pixel.x >= 70 && pixel.x <= 930 && pixel.y >= 64 && pixel.y <= 626, "所有點都在留白以內");
  }
  const tighter = [taipei, zhongli].map((point) => containerPoint(point, camera.center, camera.zoom + 1, size));
  assert.ok(tighter.some((pixel) => pixel.x < 70 || pixel.x > 930 || pixel.y < 64 || pixel.y > 626), "已是能放下的最大層級");
  assert.equal(fitCamera([taipei], size, [32, 32], 15).zoom, 15);
  const [center] = [fitCamera([taipei], size, [32, 32], 15).center];
  assert.ok(Math.abs(center[0] - taipei[0]) < 1e-9 && Math.abs(center[1] - taipei[1]) < 1e-9);
  assert.ok(Number.isFinite(worldPixel(...taipei).x));
});

test("labels are placed again once Google has put the zoom buttons on the map", async () => {
  // 2026-12 手機第一眼：縮放按鈕蓋住「29,500」和新店區的價格，因為 Google 比標籤晚放上按鈕
  const google = await readFile(new URL("../app/map-engine-google.ts", import.meta.url), "utf8");
  assert.match(google, /new ResizeObserver\(\(\) => settled\.forEach/);
  assert.match(google, /controlPlaced\.observe\(control\)/);
  assert.match(google, /settled\.add\(callback\)/);
  assert.match(google, /controlPlaced\.disconnect\(\)/);
  // 2026-12 滿版租房地圖：左下角的「楊梅區 16,000」和 Google 標誌疊在一起
  const hook = await readFile(new URL("../app/use-map-engine.ts", import.meta.url), "utf8");
  assert.match(hook, /engine\.kind === "google" \? \[\{ x: GOOGLE_LOGO\.width \/ 2, y: frame\.height - GOOGLE_LOGO\.height \/ 2/);
  assert.match(hook, /\.concat\(logo\);/);
});
