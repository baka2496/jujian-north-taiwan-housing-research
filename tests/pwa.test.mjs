import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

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

test("PWA manifest is valid and all declared icons exist in build output with matching PNG dimensions", async () => {
  const sourceManifest = JSON.parse(await read("public/manifest.webmanifest"));
  const builtManifest = JSON.parse(await read("dist/client/manifest.webmanifest"));

  assert.deepEqual(builtManifest, sourceManifest);
  assert.equal(builtManifest.display, "standalone");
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
  assert.match(html, /<link[^>]+rel="apple-touch-icon"[^>]+href="\/apple-touch-icon\.png"/);
  assert.match(html, /navigator\.serviceWorker\.register\("\/sw\.js"/);
});

test("standalone PWA mode reserves safe-area insets for iPhone status bar and home indicator", async () => {
  const css = await read("app/globals.css");
  assert.match(css, /@media\s*\(display-mode:\s*standalone\)[\s\S]*env\(safe-area-inset-top\)/);
  assert.match(css, /@media\s*\(display-mode:\s*standalone\)[\s\S]*env\(safe-area-inset-bottom\)/);
});
