import { comparableSales } from "../app/asking-price.ts";
import { SIZE_BASE, SIZE_RATIO, SIZE_STEPS } from "../app/decision.ts";

const round = (value) => Math.round(value * 10) / 10;
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
};

/**
 * 每個建案各種坪數的行情，給清單估算總價用。逐筆成交太大，不能放進首頁；
 * 這裡先照坪數算好，挑選規則和「開價比較」共用 comparableSales，同一頁才不會出現兩種行情。
 * 沒有坪數相近成交的格子不列，由 decision.ts 決定改用更大的戶別或說明無法估算。
 */
export function sizePrices(sales, today) {
  return Array.from({ length: SIZE_STEPS }, (_, step) => {
    const match = comparableSales(sales, null, SIZE_BASE * SIZE_RATIO ** step, today);
    if (!match?.sameArea) return null;
    return [step, round(median(match.records.map((record) => record[2]))), round(median(match.records.map((record) => record[3]))), round(match.lowest), match.records.length];
  }).filter(Boolean);
}
