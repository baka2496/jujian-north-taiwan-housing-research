/**
 * 深色模式（2026-12）。
 * 樣式檔只寫淺色；打包時把每個顏色換成 CSS 變數，淺色值照抄原色，深色值依用途自動算出來。
 * 以後新增的顏色不必另外寫深色版。算出來不好看的顏色，才放進 HAND_PICKED 指定；
 * 只有某個元件要不一樣時，在樣式檔寫 :root[data-theme="dark"] 開頭的規則，裡面的顏色會照寫的用。
 */
import { readFileSync } from "node:fs";

/** 地圖底圖一律保留原本的淺色，畫在底圖上的文字與標籤也跟著用淺色版，才看得清楚。 */
export const DAYLIGHT = ".interactive-map-canvas,.map-price-legend,.map-area-info,.mini-map:not(.mini-map-unknown)";

/** 同一個顏色在不同用途要變成不同的深色：背景的白變成深灰，文字的白還是白。 */
export const HAND_PICKED = {
  // 整頁的底色要比卡片更深，卡片才浮得出來；eef1e8 是比較表左欄，自動算會變成土黃
  bg: { f6f7f9: "#0c121b", f3f5f5: "#0c121b", f4f5f5: "#0c121b", eef1e8: "#22262d" },
};

const SOURCES = ["../app/globals.css", "../app/decision.css", "../app/rent.css"];
const LITERAL = /#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|\b(?:white|black)\b/gi;
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

export function parseColor(text) {
  const value = text.toLowerCase();
  if (value === "white") return { rgb: [255, 255, 255], alpha: 1 };
  if (value === "black") return { rgb: [0, 0, 0], alpha: 1 };
  if (value.startsWith("#")) {
    const digits = value.length <= 5 ? [...value.slice(1)].map((digit) => digit + digit).join("") : value.slice(1);
    const parts = digits.match(/../g).map((pair) => parseInt(pair, 16));
    return { rgb: parts.slice(0, 3), alpha: parts.length > 3 ? parts[3] / 255 : 1 };
  }
  const parts = value.match(/[\d.]+%?/g).map((part) => part.endsWith("%") ? Number(part.slice(0, -1)) / 100 : Number(part));
  return { rgb: parts.slice(0, 3), alpha: parts[3] ?? 1 };
}

const toLinear = (channel) => channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
const toGamma = (channel) => channel <= .0031308 ? channel * 12.92 : 1.055 * channel ** (1 / 2.4) - .055;

/** 換算成 OKLCH：L 是人眼感覺的明暗、C 是鮮豔程度、H 是色相。調明暗時顏色不會走樣。 */
export function toOklch([red, green, blue]) {
  const [r, g, b] = [red, green, blue].map((channel) => toLinear(channel / 255));
  const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b);
  const m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b);
  const s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + .4505937099 * s;
  const c = .0259040371 * l + .7827717662 * m - .808675766 * s;
  return { L: .2104542553 * l + .793617785 * m - .0040720468 * s, C: Math.hypot(a, c), H: Math.atan2(c, a) };
}

function fromOklch({ L, C, H }) {
  const a = C * Math.cos(H), c = C * Math.sin(H);
  const l = (L + .3963377774 * a + .2158037573 * c) ** 3;
  const m = (L - .1055613458 * a - .0638541728 * c) ** 3;
  const s = (L - .0894841775 * a - 1.291485548 * c) ** 3;
  const linear = [4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.707614701 * s];
  // 超出螢幕能顯示的範圍就降低鮮豔度，不要硬切造成變色
  if (C > .001 && linear.some((channel) => channel < -.0005 || channel > 1.0005)) return fromOklch({ L, C: C * .94, H });
  return linear.map((channel) => Math.round(toGamma(clamp(channel, 0, 1)) * 255));
}

const hex = (rgb, alpha = 1) => `#${[...rgb, ...(alpha < 1 ? [Math.round(alpha * 255)] : [])].map((part) => part.toString(16).padStart(2, "0")).join("")}`;
const SLATE = 4.57; // 中性灰帶一點藍，和淺色版的石板灰一致

/** 依用途算出深色版。role：bg 背景、fg 文字、bd 框線、sh 陰影。 */
export function darken(role, text) {
  const { rgb, alpha } = parseColor(text);
  const picked = HAND_PICKED[role]?.[hex(rgb).slice(1)];
  if (picked && alpha === 1) return picked;
  const { L, C, H } = toOklch(rgb);
  const neutral = C < .012;
  const paint = (lightness, chroma, opacity = alpha) => hex(fromOklch({ L: lightness, C: neutral ? Math.max(chroma, .014) : chroma, H: neutral ? SLATE : H }), opacity);

  if (role === "bg") {
    if (alpha < .4) return hex(rgb, alpha); // 蓋在深色上的薄薄一層
    if (L >= .8) return paint(.225 + Math.min(.16, 1 - L), Math.min(C * 1.3, .045)); // 白卡片、淺色塊
    if (alpha < .9 || L > .58) return hex(rgb, alpha); // 遮罩、狀態圓點
    return C < .05 ? paint(clamp(L, .39, .5), Math.max(C, .035)) : paint(clamp(L, .44, .54), C); // 白字按鈕
  }
  if (role === "fg") {
    if (L > .75) return hex(rgb, alpha); // 本來就是寫在深色底上的淺色字
    return paint(1 - .42 * L, C < .05 ? C * .5 : Math.min(C, .13));
  }
  if (role === "bd") {
    if (L > .8 && alpha < 1) return hex(rgb, alpha); // 蓋在照片或深色上的白框
    if (alpha < .6) return C < .05 ? hex([255, 255, 255], Math.min(alpha * 1.5, .3)) : paint(.72, C, Math.min(alpha * 1.6, .8));
    if (L >= .8) return paint(.255 + Math.min(.165, 1 - L), Math.min(C * 1.2, .06));
    return C < .05 ? paint(.75, C * .6) : paint(clamp(L, .6, .72), C);
  }
  // 陰影：深色底上要更重才看得出層次；當成框線用的實色照框線算
  if (alpha === 1) return darken("bd", text);
  return C < .05 ? hex([0, 0, 0], Math.min(alpha * 3, .6)) : hex(rgb, Math.min(alpha * 1.6, .6));
}

export function roleOf(property) {
  if (/^background/.test(property)) return "bg";
  if (/^(color|fill|stroke|caret-color|accent-color|text-decoration)/.test(property)) return "fg";
  if (/^(border|outline|column-rule)/.test(property)) return "bd";
  if (/shadow$/.test(property)) return "sh";
  return null;
}

/** 樣式檔裡的顏色變數（例如 --ui-text）展開成實際顏色；同名後面的蓋過前面的，和瀏覽器一樣。 */
function readVariables() {
  const variables = new Map();
  for (const file of SOURCES) {
    for (const [, name, value] of readFileSync(new URL(file, import.meta.url), "utf8").matchAll(/(--[\w-]+):([^;}]+)/g)) variables.set(name, value.trim());
  }
  const expand = (value, convert = (color) => color) => value.replace(/var\((--[\w-]+)\)/g, (whole, name) => {
    const inner = variables.has(name) ? expand(variables.get(name)) : whole;
    return inner.match(LITERAL) ? inner.replace(LITERAL, convert) : whole;
  });
  return expand;
}

export function applyDarkTheme(root, { Rule, Declaration }) {
  const expand = readVariables();
  const tokens = new Map();
  root.walkDecls((declaration) => {
    const role = roleOf(declaration.prop);
    if (!role) return;
    const convert = (color) => {
      const { rgb, alpha } = parseColor(color);
      const name = `--${role}-${hex(rgb, alpha).slice(1)}`;
      tokens.set(name, [hex(rgb, alpha), darken(role, color)]);
      return `var(${name})`;
    };
    const handWritten = declaration.parent.selector?.includes('[data-theme="dark"]');
    declaration.value = handWritten ? expand(declaration.value, convert) : expand(declaration.value).replace(LITERAL, convert);
  });
  if (!tokens.size) return tokens;
  const block = (selector, index) => {
    const rule = new Rule({ selector });
    for (const [name, values] of tokens) rule.append(new Declaration({ prop: name, value: values[index] }));
    root.append(rule);
  };
  block(`:root,${DAYLIGHT}`, 0);
  block(':root[data-theme="dark"]', 1);
  return tokens;
}

export default function darkTheme() {
  return { postcssPlugin: "jujian-dark-theme", Once: (root, helpers) => { applyDarkTheme(root, helpers); } };
}
darkTheme.postcss = true;
