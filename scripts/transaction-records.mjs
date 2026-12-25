import { stableHash } from "./data-utils.mjs";

// Releases must be passed oldest first, current release last. A cancellation
// replaces the old transaction before eligibility is evaluated.
export function latestTransactions(rows, { serial = "編號", cancellation = "解約情形", price = "單價元平方公尺" } = {}) {
  const latest = new Map();
  for (const row of rows) {
    const id = String(row[serial] || "").trim();
    latest.set(id || `anonymous:${stableHash(JSON.stringify(row), 64)}`, row);
  }
  return [...latest.values()].filter((row) => !String(row[cancellation] || "").trim() && Number.isFinite(Number(row[price])) && Number(row[price]) > 0);
}

// 官方「備註」標示的非常規交易（親友員工、特殊關係、急買急賣等）通常偏離市價，
// 不納入行情，避免把歷史最低價拉低。
// 2026-12 補上兩種：政府安置住宅（航空城每坪約 18 萬，一般人買不到）、建商和地主之間的交易（閱讀台灣每坪 29 萬，市場價 60 萬）。
const nonMarketRemark = /親友|員工|共有人|特殊關係|債權債務|急買急賣|瑕疵|凶宅|政府機關標|法拍|含增建|安置住宅|建商與地主|與地主土地買賣/u;
export const isResettlementSale = (row, remark = "備註") => /安置住宅/u.test(String(row[remark] || ""));
export function isMarketSale(row, remark = "備註") {
  return !nonMarketRemark.test(String(row[remark] || ""));
}

/** 哪些成交算行情；五縣市和林口／A7 兩支價格程式共用同一句說明，才不會一邊改了另一邊沒改 */
export const SALE_SCOPE = "只計住宅，排除官方已標示解約、親友員工、安置住宅與地主等特殊交易";

/** 有成交但都不是一般住宅的市場價時，說明是哪一種；不能寫成「沒有成交」。兩支價格程式共用，excluded 是被排除的成交。 */
export function specialSaleLabel(excluded = []) {
  if (!excluded.length) return null;
  if (excluded.some((row) => isResettlementSale(row))) return "只有政府安置住宅成交";
  return excluded.some((row) => !isMarketSale(row)) ? "只有親友或地主等特殊成交" : "只有店面或辦公室成交";
}

// 2026-12：同一個建案的店面、辦公室、廠辦成交會把「住宅單價」拉高或拉低（新井澤+ 曾從 38 被拉到 80 萬／坪），
// 估算住家總價時只看住宅。沒有這個欄位的來源視為住宅，不丟資料。
const nonResidential = /店面|辦公商業|廠辦|工廠|倉庫/u;
export function isResidentialSale(row, type = "建物型態") {
  return !nonResidential.test(String(row[type] || ""));
}

const roundOne = (value) => Math.round(value * 10) / 10;
const quantile = (sorted, ratio) => sorted[Math.floor((sorted.length - 1) * ratio)];
const middle = (sorted) => (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
/** 金額一律換成「萬」；low 用第 10 百分位，避免單一異常低價影響判斷。 */
export function summarizeAmounts(values) {
  const sorted = values.filter((value) => Number.isFinite(value) && value > 0).sort((a, b) => a - b);
  return sorted.length ? { median: roundOne(middle(sorted)), low: roundOne(quantile(sorted, 0.1)), count: sorted.length } : null;
}

export const OFFICIAL_FIELDS = { type: "建物型態", deal: "交易筆棟數", total: "總價元", parkingTotal: "車位總價元" };
export const MIN_PARKING_SAMPLES = 3;

/** 每一格車位的成交價（萬）；買兩格時除以格數，沒有拆出車位價的交易不採用。 */
export function parkingAmounts(rows, fields = OFFICIAL_FIELDS) {
  return rows.flatMap((row) => {
    const spaces = Number(String(row[fields.deal] || "").match(/車位(\d+)/u)?.[1]);
    const total = Number(row[fields.parkingTotal]);
    return spaces > 0 && total > 0 ? [total / spaces / 10_000] : [];
  });
}

/**
 * 從住宅成交整理出：是大樓還是透天、有沒有電梯、透天整棟成交價。
 * 透天沒有大樓的公設比，不能用「每坪單價 ÷ (1−公設比)」回推，改用整棟成交總價。
 */
export function saleFacts(rows, fields = OFFICIAL_FIELDS) {
  const types = rows.map((row) => String(row[fields.type] || "").trim()).filter(Boolean);
  if (!types.length) return { building: null, housePrice: null };
  const share = (pattern) => types.filter((type) => pattern.test(type)).length / types.length;
  const townhouse = share(/透天/u);
  const kind = townhouse >= 0.8 ? "townhouse" : townhouse > 0 ? "mixed" : "apartment";
  const elevator = share(/有電梯/u) >= 0.9 ? "yes" : share(/無電梯/u) >= 0.9 ? "no" : null;
  return {
    building: { kind, elevator, count: types.length },
    housePrice: kind === "townhouse" ? summarizeAmounts(rows.map((row) => Number(row[fields.total]) / 10_000)) : null,
  };
}
