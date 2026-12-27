// 社會住宅與包租代管的資格粗估。只在使用者的瀏覽器裡算，不上傳也不儲存。
// 數字出自內政部「住宅補貼對象一定所得及財產標準」附表一（115 年度）；
// 「內政部興辦社會住宅出租辦法」第 3 條明定社會住宅就用這張表；
// 「社會住宅包租代管第三期至第五期計畫執行要點」第 21 點明定包租代管也用這張表，但只看每人平均、動產和不動產。

export const LIMITS_YEAR = 2026;
export const LIMITS_SOURCES = {
  table: { name: '住宅補貼對象一定所得及財產標準・附表一（115 年度）', url: 'https://www.nlma.gov.tw/uploads/files/49b571e472bd236324b767eef4125bf7.pdf' },
  law: { name: '內政部興辦社會住宅出租辦法第 3 條', url: 'https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode=D0070260' },
  managed: { name: '社會住宅包租代管第三期至第五期計畫執行要點第 17、21 點', url: 'https://gazette.nat.gov.tw/EG_FileManager/eguploadpub/eg031162/ch02/type2/gov10/num3/images/Eg01.pdf' },
};

/**
 * household：家庭年所得；monthly：每人每月平均所得；movable／property：全家動產、不動產。單位都是元。
 * homes：家人在這些縣市有房子就不能申請，照執行要點附表一。
 * 2026-12 更正：新竹市、新竹縣只看新竹兩個縣市，原本誤用桃園的六縣市，會把在桃園以北有房子的人說成不能申請。
 */
export type IncomeLimit = { household: number; monthly: number; movable: number; property: number; homes: string };
const NORTH = '基隆市、臺北市、新北市、桃園市';
export const LIMITS: Record<string, IncomeLimit> = {
  臺北市: { household: 1_780_000, monthly: 72_604, movable: 7_560_000, property: 9_920_000, homes: NORTH },
  新北市: { household: 1_450_000, monthly: 62_125, movable: 4_710_000, property: 7_080_000, homes: NORTH },
  桃園市: { household: 1_450_000, monthly: 60_151, movable: 4_710_000, property: 7_050_000, homes: `${NORTH}、新竹市、新竹縣` },
  新竹市: { household: 1_090_000, monthly: 54_303, movable: 4_710_000, property: 5_780_000, homes: '新竹市、新竹縣' },
  新竹縣: { household: 1_090_000, monthly: 54_303, movable: 4_710_000, property: 5_780_000, homes: '新竹市、新竹縣' },
};

/** 縣市政府自己加的條件（執行要點第 50 點允許）。臺北市、新竹市、新竹縣沒有查到更嚴的規定。 */
export const CITY_RULES: Record<string, { text: string; source: { name: string; url: string } }> = {
  桃園市: {
    text: '桃園市政府的第 5 期多一個條件：45 歲以下、新婚 2 年內、有未成年子女、三代同堂或弱勢身分，至少符合一項；基層警消、護理師、公車司機、社工師不受限。都不符合的話，還可以找桃園的第 4 期業者或住都中心的業者，那兩邊沒有這個條件。',
    source: { name: '桃園市第 5 期申請須知（2026/5/13 版）', url: 'https://ohd.tycg.gov.tw/News_Content.aspx?n=8648&s=879307' },
  },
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
  if (ownsHome === 'yes') { shared.push(false); reasons.push(`家人在${limit.homes}有自己的房子，就不能申請。跟別人共有、自己的部分不到 40 平方公尺（約 12 坪），包租代管不算有房子。`); }
  if (overAssets === 'yes') { shared.push(false); reasons.push(`全家存款、投資要低於 ${wan(limit.movable)}，房屋土地要低於 ${wan(limit.property)}。`); }
  const overMonthly = monthly !== null && monthly > limit.monthly;
  // 所得是按範圍選的，不是使用者填的數字，所以只寫上限，不寫「你每人平均多少」
  if (overMonthly) { shared.push(false); reasons.push(`全家一年所得除以 12 個月、再除以 ${people} 個人，${city}不能超過每人每月 ${dollars(limit.monthly)}。`); }
  const overHousehold = known && income >= limit.household;
  if (overHousehold) reasons.push(`社會住宅規定全家一年要低於 ${wan(limit.household)}；包租代管只看每人平均，不看這一項。`);
  const verdict = (blocked: boolean): Verdict => blocked ? 'unlikely' : missing.length ? 'incomplete' : 'likely';
  const social = verdict(shared.includes(false) || overHousehold);
  const level = certificate ? 1 : monthly === null || level2Below === null ? null : monthly < level2Below ? 2 : 3;
  return { monthly, social, managed: verdict(shared.includes(false)), reasons, missing, level: social === 'unlikely' ? null : level };
}

/**
 * 「全家一年賺多少」的按鈕：不用打字，只按範圍。分界就是會改變結果的那幾個金額：
 * 租金分級（有公告才有）、社會住宅的上限、包租代管的上限。income 是這個範圍裡的一個數字，只拿來判斷，不顯示。
 */
export function incomeBands(city: string, people: number, level2Below: number | null): { text: string; income: number }[] {
  const { household, monthly } = LIMITS[city], managed = monthly * 12 * people;
  const cuts = [...new Set([...(level2Below !== null && level2Below * 12 * people < household ? [level2Below * 12 * people] : []), Math.min(household, managed), managed])].sort((a, b) => a - b);
  const short = (value: number) => `${(Math.floor(value / 1000) / 10).toLocaleString('en-US')} 萬`;
  return [...cuts, Infinity].map((cut, index) => {
    const from = index ? cuts[index - 1] : 0;
    return { text: !index ? `不到 ${short(cut)}` : cut === Infinity ? `超過 ${short(from)}` : `${short(from)}到 ${short(cut)}`, income: cut === Infinity ? from * 1.5 : (from + cut) / 2 };
  });
}
