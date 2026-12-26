// 社會住宅與包租代管的資格粗估。只在使用者的瀏覽器裡算，不上傳也不儲存。
// 數字出自內政部「住宅補貼對象一定所得及財產標準」附表一（115 年度）；
// 「內政部興辦社會住宅出租辦法」第 3 條明定社會住宅就用這張表。

export const LIMITS_YEAR = 2026;
export const LIMITS_SOURCES = {
  table: { name: '住宅補貼對象一定所得及財產標準・附表一（115 年度）', url: 'https://www.nlma.gov.tw/uploads/files/49b571e472bd236324b767eef4125bf7.pdf' },
  law: { name: '內政部興辦社會住宅出租辦法第 3 條', url: 'https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode=D0070260' },
  managed: { name: '臺北市包租代管計畫說明', url: 'https://leasing-and-management.udd.gov.taipei/house-plan' },
};

/** household：家庭年所得；monthly：每人每月平均所得；movable／property：全家動產、不動產。單位都是元。 */
export type IncomeLimit = { household: number; monthly: number; movable: number; property: number; homes: string };
const NORTH = '基隆市、臺北市、新北市、桃園市';
export const LIMITS: Record<string, IncomeLimit> = {
  臺北市: { household: 1_780_000, monthly: 72_604, movable: 7_560_000, property: 9_920_000, homes: NORTH },
  新北市: { household: 1_450_000, monthly: 62_125, movable: 4_710_000, property: 7_080_000, homes: NORTH },
  桃園市: { household: 1_450_000, monthly: 60_151, movable: 4_710_000, property: 7_050_000, homes: `${NORTH}、新竹市、新竹縣` },
  新竹市: { household: 1_090_000, monthly: 54_303, movable: 4_710_000, property: 5_780_000, homes: `${NORTH}、新竹市、新竹縣` },
  新竹縣: { household: 1_090_000, monthly: 54_303, movable: 4_710_000, property: 5_780_000, homes: `${NORTH}、新竹市、新竹縣` },
};

export type YesNo = 'yes' | 'no' | '';
export type Answers = { people: number; income: number | null; ownsHome: YesNo; overAssets: YesNo; certificate: boolean };
export type Verdict = 'likely' | 'unlikely' | 'incomplete';
export type EligibilityResult = { monthly: number | null; social: Verdict; managed: Verdict; reasons: string[]; missing: string[]; level: 1 | 2 | 3 | null };

const wan = (value: number) => `${(value / 10_000).toLocaleString('en-US')} 萬元`;
const dollars = (value: number) => `NT$${value.toLocaleString('en-US')}`;

/** level2Below：這一季公告的第 2 級租金所得上限；沒有公告就不推估租金級別 */
export function checkEligibility(city: string, answers: Answers, level2Below: number | null = null): EligibilityResult {
  const limit = LIMITS[city];
  const { people, income, ownsHome, overAssets, certificate } = answers;
  const known = income !== null && Number.isFinite(income) && income >= 0 && people >= 1;
  const monthly = known ? income / 12 / people : null;
  const missing = [...(known ? [] : ['全家一年所得']), ...(ownsHome ? [] : ['家裡有沒有房子']), ...(overAssets ? [] : ['存款和房地產'])];
  const reasons: string[] = [];
  const shared: boolean[] = [];
  if (ownsHome === 'yes') { shared.push(false); reasons.push(`家人在${limit.homes}有自己的房子，就不能申請。`); }
  if (overAssets === 'yes') { shared.push(false); reasons.push(`全家存款、投資要低於 ${wan(limit.movable)}，房屋土地要低於 ${wan(limit.property)}。`); }
  const overMonthly = monthly !== null && monthly > limit.monthly;
  if (overMonthly) { shared.push(false); reasons.push(`平均每人每月 ${dollars(Math.round(monthly))}，超過${city}上限 ${dollars(limit.monthly)}。`); }
  const overHousehold = known && income >= limit.household;
  if (overHousehold) reasons.push(`全家一年 ${wan(income)}，社會住宅要低於 ${wan(limit.household)}；包租代管只看每人平均，不看這一項。`);
  const verdict = (blocked: boolean): Verdict => blocked ? 'unlikely' : missing.length ? 'incomplete' : 'likely';
  const social = verdict(shared.includes(false) || overHousehold);
  const level = certificate ? 1 : monthly === null || level2Below === null ? null : monthly < level2Below ? 2 : 3;
  return { monthly, social, managed: verdict(shared.includes(false)), reasons, missing, level: social === 'unlikely' ? null : level };
}
