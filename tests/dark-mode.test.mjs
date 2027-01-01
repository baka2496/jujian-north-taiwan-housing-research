import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import postcss from "postcss";
import { applyDarkTheme, DAYLIGHT, darken, parseColor, roleOf } from "../build/dark-theme.mjs";
import { THEME_KEY, themeScript } from "../app/theme.ts";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const STYLES = ["app/globals.css", "app/decision.css", "app/rent.css"];

function luminance({ rgb }) {
  const [r, g, b] = rgb.map((value) => { const channel = value / 255; return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4; });
  return .2126 * r + .7152 * g + .0722 * b;
}
/** 文字和底色的對比；4.5 以上一般人才看得清楚（WCAG AA）。 */
function contrast(first, second) {
  const [low, high] = [luminance(parseColor(first)), luminance(parseColor(second))].sort((a, b) => a - b);
  return (high + .05) / (low + .05);
}

async function themed(path) {
  const root = postcss.parse(await read(path));
  const tokens = applyDarkTheme(root, postcss);
  return { root, tokens };
}

test("dark mode covers every colour in the stylesheets and leaves light mode untouched", async () => {
  for (const path of STYLES) {
    const { root, tokens } = await themed(path);
    // 找房、租房的樣式檔很小，本來就沒有那麼多種顏色
    assert.ok(tokens.size > (path === "app/globals.css" ? 50 : 10), `${path} 幾乎沒有顏色被換成變數`);
    const missed = [];
    root.walkDecls((declaration) => {
      if (!roleOf(declaration.prop) || declaration.parent.selector?.includes("[data-theme")) return;
      if (/#[0-9a-f]{3,8}\b|rgba?\(|\b(?:white|black)\b|var\(--(?:ui-(?!radius|font)[\w-]+|orange|navy|ink|muted|line|green|forest|cream|edge|sub)\b/i.test(declaration.value.replace(/var\(--(?:bg|fg|bd|sh)-[0-9a-f]+\)/g, ""))) missed.push(`${declaration.parent.selector} { ${declaration} }`);
    });
    assert.deepEqual(missed, [], `${path} 有顏色沒有深色版`);
    // 淺色值必須和樣式檔寫的一模一樣
    for (const [name, [light]] of tokens) assert.equal(`#${name.split("-").pop()}`, light);
  }
});

test("dark mode text stays readable on every dark surface", async () => {
  const surfaces = ["#f6f7f9", "#ffffff", "#f1f5f9", "#eef0f3", "#ecfdf5", "#fffbeb", "#fff1f2"].map((color) => [color, darken("bg", color)]);
  const weak = [];
  for (const path of STYLES) {
    const { tokens } = await themed(path);
    for (const [name, [light, dark]] of tokens) {
      // 淺色版裡的淺色字（例如按鈕上的白字）本來就不會放在卡片上
      if (!name.startsWith("--fg-") || contrast(light, "#ffffff") < 3) continue;
      for (const [surface, background] of surfaces) if (contrast(dark, background) < 4.5) weak.push(`${light}→${dark} 在 ${surface}→${background}：${contrast(dark, background).toFixed(2)}`);
    }
  }
  assert.deepEqual(weak, []);
});

test("text and background set together stay readable in dark mode, including hover and selected states", async () => {
  const weak = [];
  let checked = 0;
  for (const path of STYLES) {
    const { root, tokens } = await themed(path);
    root.walkRules((rule) => {
      const last = (pattern) => rule.nodes.filter((node) => node.type === "decl" && pattern.test(node.prop)).at(-1)?.value.match(/^var\((--(?:fg|bg)-[0-9a-f]+)\)$/)?.[1];
      const text = tokens.get(last(/^color$/)), background = tokens.get(last(/^background(-color)?$/));
      if (!text || !background || parseColor(background[1]).alpha < 1) return;
      checked++;
      const before = contrast(text[0], background[0]), after = contrast(text[1], background[1]);
      if (after < Math.min(4.5, before)) weak.push(`${rule.selector}：淺色 ${before.toFixed(2)} → 深色 ${after.toFixed(2)}`);
    });
  }
  assert.ok(checked > 60, `只檢查到 ${checked} 組`);
  assert.deepEqual(weak, []);
});

test("cards stand out from the page and buttons stand out from cards in dark mode", () => {
  const page = darken("bg", "#f6f7f9"), card = darken("bg", "#ffffff"), chip = darken("bg", "#eef0f3"), button = darken("bg", "#0f172a");
  const order = [page, card, chip, button].map((color) => luminance(parseColor(color)));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.ok(contrast(button, card) > 1.5);
  assert.ok(contrast(button, "#ffffff") > 4.5);
});

test("the street view cover stays readable before the picture loads, in both themes", async () => {
  const cover = (await read("app/globals.css")).match(/\.project-visual \{[^}]*linear-gradient\(145deg,(#\w+),(#\w+)\)/);
  for (const color of cover.slice(1)) for (const background of [color, darken("bg", color)]) assert.ok(contrast("#ffffff", background) >= 4.5, background);
  // 街景載好才顯示，不會先閃一塊白底
  assert.match(await read("app/globals.css"), /\.project-visual iframe \{ color-scheme:light; opacity:0;[^}]*\}\s*\.project-visual iframe\[data-ready\] \{ opacity:1; \}/);
  assert.match(await read("app/Home.tsx"), /onLoad=\{\(event\) => \{ event\.currentTarget\.dataset\.ready = "true"; \}\}/);
});

// 地圖風格的樣式不經過自動換算：每個顏色都要自己有深色版，而且兩種都看得清楚
test("the map styles define both themes and stay readable", async () => {
  const css = await read("app/map.css");
  const theme = (selector) => Object.fromEntries([...css.match(new RegExp(`${selector} \\{([^}]*)\\}`))[1].matchAll(/--m-(paper|ink|soft|sub|red|accent|on):(#[0-9a-f]+)/g)].map(([, name, color]) => [name, color]));
  const light = theme(":root"), dark = theme(':root\\[data-theme="dark"\\]');
  assert.deepEqual(Object.keys(light), Object.keys(dark));
  for (const { paper, soft, ink, sub, red, accent, on } of [light, dark]) {
    for (const color of [ink, sub, red, accent]) for (const back of [paper, soft]) assert.ok(contrast(color, back) >= 4.5, `${color} 在 ${back}`);
    assert.ok(contrast(on, accent) >= 4.5, "主要按鈕上的字");
  }
  assert.doesNotMatch(css.slice(css.indexOf("html,body")), /#[0-9a-f]{3,8}\b|rgba?\(/, "顏色一律用 --m-* 變數");
});

// 使用者 2026-11：「黑白的看得很不清楚」——深色模式也不准動地圖底圖的顏色
test("the map keeps its original colours in dark mode", async () => {
  assert.match(DAYLIGHT, /\.interactive-map-canvas/);
  assert.match(DAYLIGHT, /\.map-price-legend/);
  for (const path of STYLES) {
    const css = await read(path);
    assert.doesNotMatch(css, /filter:[^;}]*(?:invert|grayscale)/);
    assert.doesNotMatch(css, /data-theme="dark"\][^{]*(?:leaflet|map-canvas|map-tiles|gm-style)/);
  }
});

// 兩種寫法都寫時，打包工具會刪掉標準的那個，Chrome 就沒有模糊效果，頂部列會透出後面的字
test("the sticky header blurs what scrolls behind it in every browser", async () => {
  for (const path of STYLES) assert.doesNotMatch(await read(path), /-webkit-backdrop-filter/);
  const files = (await readdir(new URL("../dist/client/assets/", import.meta.url))).filter((name) => name.endsWith(".css"));
  const css = (await Promise.all(files.map((name) => read(`dist/client/assets/${name}`)))).join("");
  const header = css.match(/\.site-header\{[^}]*backdrop-filter[^}]*\}/)?.[0] ?? "";
  assert.match(header, /[;{]backdrop-filter:[^;}]*blur/);
});

function runThemeScript({ saved = null, systemDark = false, blocked = false }) {
  const listeners = {}, root = { dataset: {} }, bar = { content: "" };
  const system = { matches: systemDark, addEventListener: (_, listener) => { listeners.system = listener; } };
  const store = { value: saved };
  vm.runInNewContext(themeScript, {
    document: { documentElement: root, querySelector: () => bar }, matchMedia: () => system,
    localStorage: { getItem: (key) => { if (blocked) throw new Error("blocked"); assert.equal(key, THEME_KEY); return store.value; } },
    addEventListener: (name, listener) => { listeners[name] = listener; },
  });
  return { root, bar, system, store, listeners };
}

test("the theme follows the device until the visitor picks one", () => {
  assert.equal(runThemeScript({}).root.dataset.theme, "light");
  assert.equal(runThemeScript({ systemDark: true }).root.dataset.theme, "dark");
  assert.equal(runThemeScript({ systemDark: true, saved: "light" }).root.dataset.theme, "light");
  assert.equal(runThemeScript({ saved: "dark" }).root.dataset.theme, "dark");
  assert.equal(runThemeScript({ saved: "壞掉的值", systemDark: true }).root.dataset.theme, "dark");
  assert.equal(runThemeScript({ blocked: true, systemDark: true }).root.dataset.theme, "dark");

  const page = runThemeScript({});
  page.system.matches = true; page.listeners.system();
  assert.equal(page.root.dataset.theme, "dark");
  assert.equal(page.bar.content, "#0b0b0b");
  page.store.value = "light"; page.listeners.storage();
  assert.equal(page.root.dataset.theme, "light");
});

test("iPhone Safari auto-syncs the dark home-screen icon once without typing, while desktop and installed PWA never reload", () => {
  function runWithEnv({ ua, standalone = false, systemDark = true, serverHref = "/hg-apple-touch-icon.png", blockCookie = false, synced = null }) {
    let reloads = 0;
    let cookie = "";
    const session = new Map(synced ? [["jujian-icon-sync", synced]] : []);
    const root = { dataset: {} };
    const bar = { content: "" };
    const link = {
      href: serverHref,
      getAttribute(name) { return name === "href" ? this.href : null; },
      setAttribute(name, value) { if (name === "href") this.href = value; },
    };
    const doc = {
      documentElement: root,
      querySelector: (selector) => (selector.includes("apple-touch-icon") ? link : bar),
      get cookie() { return cookie; },
      set cookie(value) { if (!blockCookie) cookie = value; },
    };
    const system = { matches: systemDark, addEventListener: () => {} };
    vm.runInNewContext(themeScript, {
      document: doc,
      navigator: { userAgent: ua, platform: "iPhone", maxTouchPoints: 5, standalone },
      location: { search: "", protocol: "https:", reload: () => { reloads += 1; } },
      sessionStorage: { getItem: (k) => session.get(k) ?? null, setItem: (k, v) => session.set(k, v) },
      localStorage: { getItem: () => null },
      matchMedia: (q) => (q.includes("standalone") ? { matches: standalone } : system),
      addEventListener: () => {},
      URLSearchParams,
    });
    return { reloads, cookie, link, root };
  }

  const safari = runWithEnv({ ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) Safari/604.1" });
  assert.equal(safari.reloads, 1);
  assert.match(safari.cookie, /jujian_icon=dark/);

  // 已經同步過一次就不再重整（防無窮重載）
  const alreadySynced = runWithEnv({ ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) Safari/604.1", synced: "dark" });
  assert.equal(alreadySynced.reloads, 0);

  // Cookie 被封鎖時不重整
  const noCookie = runWithEnv({ ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) Safari/604.1", blockCookie: true });
  assert.equal(noCookie.reloads, 0);

  // 已裝到主畫面的全螢幕 PWA 不重整
  const installed = runWithEnv({ ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X)", standalone: true });
  assert.equal(installed.reloads, 0);

  // 電腦瀏覽器不重整
  const desktop = runWithEnv({ ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0" });
  assert.equal(desktop.reloads, 0);
});

test("the page decides its theme before anything is drawn and offers a labelled switch", async () => {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `dark-${process.pid}`);
  const { default: worker } = await import(workerUrl.href);
  const response = await worker.fetch(new Request("http://localhost/", { headers: { accept: "text/html" } }), { ASSETS: { fetch: async () => new Response("", { status: 404 }) } }, { waitUntil() {}, passThroughOnException() {} });
  const html = await response.text();
  const script = html.indexOf(THEME_KEY);
  assert.ok(script > 0 && script < html.indexOf("<body"), "決定深淺的程式要在畫面內容之前");
  assert.match(html, /<button[^>]*class="theme-toggle"[^>]*aria-label="深色模式"/);
});
