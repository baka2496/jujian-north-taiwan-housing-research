import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import { inflateSync } from "node:zlib";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const readBytes = (path) => readFile(new URL(`../${path}`, import.meta.url));

function readPngDimensions(buffer) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.ok(buffer.length >= 24 && buffer.subarray(0, 8).equals(signature), "必須是合法 PNG 檔案");
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
  };
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

function readPngOpticalMetrics(buffer) {
  const chunks = [];
  let colourType = 0, width = 0, height = 0;
  for (let at = 8; at < buffer.length; ) {
    const length = buffer.readUInt32BE(at);
    const type = buffer.toString("ascii", at + 4, at + 8);
    if (type === "IHDR") {
      width = buffer.readUInt32BE(at + 8);
      height = buffer.readUInt32BE(at + 12);
      colourType = buffer[at + 8 + 9];
    }
    if (type === "IDAT") chunks.push(buffer.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const bpp = colourType === 6 ? 4 : 3;
  const raw = inflateSync(Buffer.concat(chunks));
  const stride = width * bpp;
  const pixels = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const srcOff = y * (stride + 1) + 1;
    const dstOff = y * stride;
    for (let i = 0; i < stride; i++) {
      const x = raw[srcOff + i];
      const a = i >= bpp ? pixels[dstOff + i - bpp] : 0;
      const b = y > 0 ? pixels[dstOff - stride + i] : 0;
      const c = y > 0 && i >= bpp ? pixels[dstOff - stride + i - bpp] : 0;
      pixels[dstOff + i] =
        (filter === 0 ? x : filter === 1 ? x + a : filter === 2 ? x + b : filter === 3 ? x + ((a + b) >> 1) : x + paeth(a, b, c)) & 0xff;
    }
  }
  const bgR = pixels[0], bgG = pixels[1], bgB = pixels[2];
  let wSum = 0, xSum = 0, ySum = 0;
  let minY = height, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * bpp;
      const dist = Math.hypot(pixels[o] - bgR, pixels[o + 1] - bgG, pixels[o + 2] - bgB);
      if (dist > 18) {
        const w = dist - 18;
        wSum += w; xSum += x * w; ySum += y * w;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  return { optX: (xSum / wSum / width) * 100, optY: (ySum / wSum / height) * 100, fillH: ((maxY - minY) / height) * 100 };
}

function readPngFirstPixel(buffer) {
  const chunks = [];
  let colourType = 0;
  for (let at = 8; at < buffer.length; ) {
    const length = buffer.readUInt32BE(at);
    const type = buffer.toString("ascii", at + 4, at + 8);
    if (type === "IHDR") colourType = buffer[at + 8 + 9];
    if (type === "IDAT") chunks.push(buffer.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(chunks));
  return { colourType, r: raw[1], g: raw[2], b: raw[3], a: colourType === 6 ? raw[4] : 255 };
}

test("PWA manifest is valid and all declared icons exist in build output with matching PNG dimensions", async () => {
  const sourceManifest = JSON.parse(await read("public/manifest.webmanifest"));
  const builtManifest = JSON.parse(await read("dist/client/manifest.webmanifest"));

  assert.deepEqual(builtManifest, sourceManifest);
  assert.equal(builtManifest.display, "standalone");
  assert.equal(builtManifest.name, "居鑑");
  assert.equal(builtManifest.short_name, "居鑑");
  assert.equal(builtManifest.start_url, "/");
  assert.equal(builtManifest.scope, "/");
  assert.equal(builtManifest.lang, "zh-Hant-TW");
  assert.ok(Array.isArray(builtManifest.icons) && builtManifest.icons.length >= 3);
  assert.ok(builtManifest.icons.some((icon) => icon.purpose === "maskable"));

  for (const icon of builtManifest.icons) {
    assert.ok(icon.src.startsWith("/"), icon.src);
    const bytes = await readBytes(`dist/client${icon.src}`);
    const { width, height } = readPngDimensions(bytes);
    assert.equal(`${width}x${height}`, icon.sizes, `${icon.src} 尺寸須與 manifest 一致`);
  }
});

test("Service Worker parses cleanly and only handles same-origin GET requests", async () => {
  const swSource = await read("public/sw.js");
  const builtSw = await read("dist/client/sw.js");
  assert.equal(builtSw, swSource);

  // 確認語法合法
  new vm.Script(swSource, { filename: "sw.js" });

  assert.match(swSource, /addEventListener\("install"/);
  assert.match(swSource, /addEventListener\("activate"/);
  assert.match(swSource, /addEventListener\("fetch"/);
  assert.match(swSource, /request\.method !== "GET"/);
  assert.match(swSource, /url\.origin !== self\.location\.origin/);
});

test("SSR HTML exposes iOS and Android PWA metadata and registers the service worker", async () => {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("pwa", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  const response = await worker.fetch(
    new Request("http://localhost/", { headers: { accept: "text/html" } }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
  assert.equal(response.status, 200);
  const html = await response.text();

  assert.match(html, /<link[^>]+rel="manifest"[^>]+href="\/manifest\.webmanifest"/);
  const viewportTags = html.match(/<meta[^>]+name="viewport"[^>]*>/g) ?? [];
  assert.equal(viewportTags.length, 1, "viewport meta 標籤只能有一份，避免覆蓋 viewport-fit=cover");
  assert.match(viewportTags[0], /viewport-fit=cover/);
  assert.equal((html.match(/<meta[^>]+name="theme-color"[^>]*>/g) ?? []).length, 0, "theme-color 由 themeScript 單一管理，不在 SSR 重複輸出");
  assert.match(html, /<meta[^>]+name="apple-mobile-web-app-capable"[^>]+content="yes"/);
  assert.match(html, /<meta[^>]+name="apple-mobile-web-app-title"[^>]+content="居鑑"/);
  assert.match(html, /<link[^>]+rel="apple-touch-icon"[^>]+href="\/hg-apple-touch-icon\.png"/);
  assert.match(html, /<link[^>]+rel="icon"[^>]+href="\/hg-icon-96\.png"[^>]+media="\(prefers-color-scheme: light\)"/);
  assert.match(html, /<link[^>]+rel="icon"[^>]+href="\/hg-icon-dark-96\.png"[^>]+media="\(prefers-color-scheme: dark\)"/);
  // 2027-01-01: 不能在 prefers-color-scheme: dark 後面多放無 media 的 icon 標籤，否則 Chrome 會覆蓋成舊圖示或淺色圖示
  const iconTags = html.match(/<link[^>]+rel="icon"[^>]*>/g) ?? [];
  assert.equal(iconTags.length, 2, "rel=icon 只保留 light 與 dark 兩份 media 標籤，避免互相覆蓋");
  assert.ok(html.indexOf('rel="apple-touch-icon"') < html.indexOf("jujian-theme"), "apple-touch-icon 必須在 themeScript 之前，iPhone Safari 才能自動比對深淺圖示");
  assert.match(html, /navigator\.serviceWorker\.register\("\/sw\.js"/);

  // 2027-01-01: 使用者可在不打字的情況下依網站深淺模式（cookie）或 ?icon= 自選 iPhone 主畫面淺底／深底圖示
  const cookieDark = await worker.fetch(
    new Request("http://localhost/", { headers: { accept: "text/html", cookie: "jujian_icon=dark" } }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
  assert.equal(cookieDark.status, 200);
  assert.match(cookieDark.headers.get("vary") ?? "", /cookie/i);
  assert.equal(cookieDark.headers.get("cache-control"), "private, no-cache");
  assert.match(await cookieDark.text(), /<link[^>]+rel="apple-touch-icon"[^>]+href="\/hg-apple-touch-icon-dark\.png"/);

  const queryDark = await worker.fetch(
    new Request("https://jujian-north-taiwan.baka9881.workers.dev/?icon=dark", { headers: { accept: "text/html" } }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
  assert.match(queryDark.headers.get("set-cookie") ?? "", /jujian_icon=dark/);
  assert.match(queryDark.headers.get("set-cookie") ?? "", /Secure/);
  assert.match(await queryDark.text(), /<link[^>]+rel="apple-touch-icon"[^>]+href="\/hg-apple-touch-icon-dark\.png"/);

  const queryLightOverride = await worker.fetch(
    new Request("https://jujian-north-taiwan.baka9881.workers.dev/?icon=light", {
      headers: { accept: "text/html", cookie: "jujian_icon=dark" },
    }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
  assert.match(queryLightOverride.headers.get("set-cookie") ?? "", /jujian_icon=light/);
  assert.match(await queryLightOverride.text(), /<link[^>]+rel="apple-touch-icon"[^>]+href="\/hg-apple-touch-icon\.png"/);

  // 2027-01-01: 居鑑 SSR HTML 含 3400+ 案資料，Worker 端絕不可用 response.text() 緩衝改寫（會觸發 Cloudflare Error 1102）
  const workerIconSrc = (await read("worker/icon-theme.ts")).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  assert.doesNotMatch(workerIconSrc, /\.text\s*\(/, "worker/icon-theme.ts 不可緩衝 SSR HTML，須由 RootLayout 串流輸出");
});

test("browser tab favicons are transparent RGBA (no white box in dark mode) while home-screen icons stay opaque", async () => {
  for (const fav of ["hg-icon-96.png", "hg-icon-dark-96.png"]) {
    const px = readPngFirstPixel(await readBytes(`dist/client/${fav}`));
    assert.equal(px.colourType, 6, `${fav} 必須含透明通道`);
    assert.equal(px.a, 0, `${fav} 角落必須為透明，避免深色分頁出現白框`);
  }
  for (const home of ["hg-apple-touch-icon.png", "hg-icon-192.png", "hg-icon-512.png", "hg-icon-maskable-512.png"]) {
    const px = readPngFirstPixel(await readBytes(`dist/client/${home}`));
    assert.equal(px.a, 255, `${home} 主畫面圖示必須為不透明`);
    assert.ok(Math.min(px.r, px.g, px.b) > 230, `${home} 應為淺奶油底色`);
  }
  const darkBytes = await readBytes("dist/client/hg-apple-touch-icon-dark.png");
  assert.deepEqual(readPngDimensions(darkBytes), { width: 180, height: 180 });
  const darkPx = readPngFirstPixel(darkBytes);
  assert.equal(darkPx.a, 255, "hg-apple-touch-icon-dark.png 必須為不透明");
  assert.ok(Math.max(darkPx.r, darkPx.g, darkPx.b) < 30, "hg-apple-touch-icon-dark.png 應為深霧黑底色");

  // 2027-01-02: 主畫面圖示須依視覺重心置中且維持統一留白，不可因細長尾筆把重心擠偏左
  const opt = readPngOpticalMetrics(await readBytes("dist/client/hg-apple-touch-icon.png"));
  assert.ok(opt.optX >= 48 && opt.optX <= 52, `hg-apple-touch-icon 水平視覺重心應在 48..52%，實際 ${opt.optX.toFixed(1)}%`);
  assert.ok(opt.optY >= 48 && opt.optY <= 52, `hg-apple-touch-icon 垂直視覺重心應在 48..52%，實際 ${opt.optY.toFixed(1)}%`);
  assert.ok(opt.fillH >= 66 && opt.fillH <= 78, `hg-apple-touch-icon 高度占比應在 66..78%，實際 ${opt.fillH.toFixed(1)}%`);
});

test("standalone PWA mode reserves safe-area insets for iPhone status bar and home indicator", async () => {
  const css = await read("app/globals.css");
  assert.match(css, /@media\s*\(display-mode:\s*standalone\)[\s\S]*env\(safe-area-inset-top\)/);
  assert.match(css, /@media\s*\(display-mode:\s*standalone\)[\s\S]*env\(safe-area-inset-bottom\)/);
});
