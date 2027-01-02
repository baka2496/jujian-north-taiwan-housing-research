// 社會住宅與包租代管的資格粗估。只在使用者的瀏覽器裡算，不上傳也不儲存。
// 數字出自內政部「住宅補貼對象一定所得及財產標準」附表一（115 年度）；
// 「內政部興辦社會住宅出租辦法」第 3 條明定社會住宅就用這張表；
// 「社會住宅包租代管第三期至第五期計畫執行要點」第 21 點明定包租代管也用這張表，但只看每人平均、動產和不動產。

export const LIMITS_YEAR = 2026;
/** 哪一天查過全國法規資料庫，附表一還是 2026/6/11 這一版 */
export const LIMITS_CHECKED = '2027-01-02';
export const LIMITS_SOURCES = {
  table: { name: '住宅補貼對象一定所得及財產標準・附表一（115 年度）', url: 'https://www.nlma.gov.tw/uploads/files/49b571e472bd236324b767eef4125bf7.pdf' },
  law: { name: '內政部興辦社會住宅出租辦法第 3 條', url: 'https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode=D0070260' },
  managed: { name: '社會住宅包租代管第三期至第五期計畫執行要點第 16、17、21 點', url: 'https://gazette.nat.gov.tw/EG_FileManager/eguploadpub/eg031162/ch02/type2/gov10/num3/images/Eg01.pdf' },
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

/**
 * 「家裡有幾個人」算哪些人。2027-01-02 逐份核對：中央社宅（出租辦法第 3 條）、包租代管（執行要點第 16 點），
 * 和各縣市自辦社宅的規定。共同部分是本人、配偶、同一戶號的直系親屬、胎兒；不同的只有配偶那一戶的長輩和兄弟姊妹的例外。
 * siblings：縣市自辦社宅沒有兄弟姊妹例外時要寫出來；新竹縣沒有查到自辦社宅的規定。
 */
export const CITY_FAMILY: Record<string, { siblings?: string; source: { name: string; url: string } }> = {
  臺北市: { source: { name: '臺北市社會住宅出租辦法第 4 條', url: 'https://laws.gov.taipei/Law/LawSearch/LawArticleContent/FL071776' } },
  新北市: { siblings: '新北市自辦社宅沒有這個例外', source: { name: '新北市社會住宅申請須知', url: 'https://www.nthurc.org.tw/leasing-news/87' } },
  桃園市: { source: { name: '桃園市社會住宅隨到隨辦申請須知', url: 'https://www.tyhurc.org.tw/TaoyuanColiving/Portalsvc/api/HousingNews/DownloadFile/543' } },
  新竹市: { source: { name: '新竹市社會住宅出租辦法第 4、6 條', url: 'https://law.hccg.gov.tw/LawContent.aspx?id=GL000104' } },
};

export function familyRules(city: string): { who: string; counts: string }[] {
  const siblings = CITY_FAMILY[city]?.siblings;
  return [
    { who: '你自己、肚子裡的寶寶', counts: '算' },
    { who: '配偶', counts: '算，戶籍分開也算' },
    { who: '父母、祖父母（含外祖父母）、子女、孫子女', counts: '跟你同一個戶號才算，子女成年也一樣' },
    { who: '公婆、岳父母等配偶的直系親屬', counts: `跟你同一個戶號才算；${city === '桃園市' ? '桃園市自辦社宅、' : ''}中央社宅和包租代管，跟配偶同戶號也算` },
    { who: '兄弟姊妹', counts: `不算。例外：父母都過世，同戶號又需要你照顧${siblings ? `（${siblings}）` : ''}` },
    { who: '叔伯阿姨、男女朋友、室友', counts: '不算' },
  ];
}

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
