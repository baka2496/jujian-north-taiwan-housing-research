import { onlySpecialSales } from './catalogue.ts';
import { isMaybe, type Selling } from './selling.ts';

export type Needs = { budget: number; indoor: number; maxAge: number; /** 只看還在賣的預售屋；開著的時候不看屋齡 */ selling?: boolean; /** 連「可能還有」的也列：半年沒人簽約但沒賣完、剛完工可能有餘屋 */ maybe?: boolean; elevator: boolean; parking?: boolean; destinationA: string; destinationB: string; commute: number };
export type Visit = { unit?: string; asking?: string; area?: string; parkingPrice?: string; floor?: string; indoor?: string; completed?: string; elevator?: string; minutesA?: string; minutesB?: string; destinationA?: string; destinationB?: string; availability?: string; source?: string; date?: string; notes?: string; checked?: string[]; decision?: string };
export type Check = { key: string; label: string; state: 'pass' | 'fail' | 'unknown'; detail: string };
type Amount = { median: number; low: number; count: number };
/** 一種坪數的行情：坪數格、這批成交裡真的接近這一格的最小坪數（權狀）、每坪中位數、每坪最低、筆數（由 scripts/size-prices.mjs 產生，由小到大） */
export type SizePrice = [step: number, area: number, median: number, low: number, count: number];
// 坪數分格：5 坪起，每格大一成，約到 300 坪。回測過，分格和直接用精確坪數的誤差一樣。
export const SIZE_BASE = 5;
export const SIZE_RATIO = 1.1;
export const SIZE_STEPS = 44;
/** 差一成以內才算「夠大」或「坪數相近」；單價可以參考差兩成的成交，總價不行，會算出一間不存在的房子 */
export const SIZE_TOLERANCE = 0.1;
export type ProjectFacts = {
  priceEvidence?: { statusLabel: string };
  sizePrices?: SizePrice[] | null;
  price?: { median: number; low: number; count: number } | null;
  firstRegistrationDate?: string | null;
  selling?: Selling;
  parking?: (Amount & { basis: 'project' | 'district' | 'city' }) | null;
  building?: { kind: 'apartment' | 'townhouse' | 'mixed'; elevator: 'yes' | 'no' | null } | null;
  housePrice?: Amount | null;
  /** 到各個常見上班地點的開車分鐘數，順序同 hubNames；位置未確認的建案沒有這個值 */
  commute?: (number | null)[] | null;
};
export type EstimateLevel = 'within' | 'tight' | 'over' | 'unknown';
export type OverReason = 'selling' | 'age' | 'budget' | 'elevator' | 'commute';
export type Prescreen = {
  level: EstimateLevel; rank: number;
  /** source：單價從哪些成交來；size：總價是用幾坪算的（透天沒有） */
  budget: { level: EstimateLevel; detail: string; short: string; total?: string; note?: string; source?: string; size?: string };
  age: { level: 'over' | 'unknown'; detail: string; short: string } | null;
  /** 哪些條件明確不符；空的代表沒有 */
  overReasons: OverReason[];
  badge: string; headline: string; short: string;
};

// 預估公設比：用來把「室內坪」換算成成交單價所用的「權狀坪」。新成屋多在 30–36%，取 33% 並寫在說明裡。
export const ASSUMED_PUBLIC_RATIO = 0.33;
export const MIN_PRICE_SAMPLES = 3;

function exact(value: number) {
  return new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 0 }).format(value);
}
function wan(value: number) {
  return new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 0 }).format(Math.round(value / 10) * 10);
}

const TOO_SMALL = '坪數可能太小';
const parkingBasis = { project: '本案', district: '同區', city: '同縣市' } as const;

type Estimate = { low: number; median: number; note: string; basis: string; source: string; size?: string };
const one = (value: number) => String(Math.round(value * 10) / 10);
const indoorOf = (registeredArea: number) => Math.round(registeredArea * (1 - ASSUMED_PUBLIC_RATIO));

/**
 * 估算總價：大樓用「坪數相近成交的每坪單價 × 權狀坪數 ＋ 車位」，透天用整棟成交價（透天沒有大樓的公設比）。
 * 使用者要的是「室內至少幾坪」：只賣大戶的建案要用實際買得到的坪數算，不能算出一間不存在的便宜小戶；
 * 夠大的戶別成交不到 3 筆時不硬算，寫明坪數可能太小（可能真的只有小戶，也可能只是大戶成交還很少）。
 */
function estimateTotal(needs: Needs, project: ProjectFacts): Estimate | { missing: string; gap: string } {
  // 官方有成交、只是不算行情的（例如政府安置住宅），不能說成「成交樣本不足」
  const noSales = onlySpecialSales(project)
    ? { missing: `${project.priceEvidence!.statusLabel}，不是一般住宅的市場價，無法估算總價`, gap: '沒有市場行情' }
    : { missing: '成交樣本不足，無法估算總價', gap: '成交樣本不足' };
  if (project.building?.kind === 'townhouse') {
    const house = project.housePrice;
    if (!house || house.count < MIN_PRICE_SAMPLES) return noSales;
    return { low: house.low, median: house.median, note: '透天整棟', source: `整棟成交 ${house.count} 筆`, basis: `這是透天厝，用 ${house.count} 筆整棟成交總價估算；每戶坪數不同，需另外確認` };
  }
  const sizes = project.sizePrices ?? [];
  if (!sizes.length) return noSales;
  const wanted = needs.indoor / (1 - ASSUMED_PUBLIC_RATIO);
  const step = Math.min(SIZE_STEPS - 1, Math.round(Math.log(wanted / SIZE_BASE) / Math.log(SIZE_RATIO)));
  // 分格本身最多差 5%，所以夠不夠大要多留一點，超過分格上限的坪數也不會拿較小的戶別充數
  const match = sizes.find(size => size[0] >= step && size[1] >= wanted * (1 - SIZE_TOLERANCE) * 0.95);
  const ratio = `假設公設比 ${Math.round(ASSUMED_PUBLIC_RATIO * 100)}%`;
  if (!match) {
    const largest = sizes[sizes.length - 1][1];
    return { missing: `本案成交較多的大戶別約權狀 ${one(largest)} 坪（室內約 ${indoorOf(largest)} 坪，${ratio}）；室內 ${needs.indoor} 坪以上的成交太少，無法估算總價`, gap: TOO_SMALL };
  }
  const [, actual, unit, lowUnit, count] = match;
  // 最小的夠大戶別也明顯比較大時，用它的實際坪數，總價才是真的買得到的價格
  const similar = actual <= wanted * (1 + SIZE_TOLERANCE);
  const area = similar ? wanted : actual;
  const size = similar ? `室內 ${needs.indoor} 坪` : `最接近的戶別約室內 ${indoorOf(area)} 坪`;
  const basis = similar
    ? `室內 ${needs.indoor} 坪約等於權狀 ${one(area)} 坪（${ratio}），用坪數相近的最近 ${count} 筆成交估算，中位數每坪 ${one(unit)} 萬`
    : `本案沒有室內約 ${needs.indoor} 坪的成交，改用最接近的戶別：權狀約 ${one(area)} 坪（室內約 ${indoorOf(area)} 坪，${ratio}）的最近 ${count} 筆成交，中位數每坪 ${one(unit)} 萬`;
  const source = `${one(unit)} 萬/坪 · ${similar ? `坪數相近 ${count} 筆成交` : size}`;
  const parking = needs.parking === false ? null : project.parking;
  if (!parking) return { low: lowUnit * area, median: unit * area, note: '不含車位', source, size, basis: `${basis}，未含車位` };
  return {
    low: lowUnit * area + parking.low,
    median: unit * area + parking.median,
    note: '含車位', source, size,
    basis: `${basis}，已含車位約 ${exact(Math.round(parking.median))} 萬（${parkingBasis[parking.basis]} ${exact(parking.count)} 筆成交）`,
  };
}

/** 尺上的位置：估計總價的中位數（萬）。算不出來就是 null，不放在尺上 */
export function estimateMedian(needs: Needs, project: ProjectFacts): number | null {
  const estimate = estimateTotal(needs, project);
  return 'missing' in estimate ? null : estimate.median;
}

/**
 * 看屋前的預判：只用政府歷史成交、登記日期與道路網估算，不會讓候選「通過」任何條件，
 * 只會把「明確不符」的候選往後排或先收起來；查不到的寫「未確認」，不當成符合。
 */
export function prescreenCandidate(needs: Needs, project: ProjectFacts, today: string, hubNames: readonly string[] = []): Prescreen {
  let budget: Prescreen['budget'] = { level: 'unknown', detail: '', short: '' };
  const gaps: string[] = [];
  if (!(needs.budget > 0 && needs.budget <= 100000 && needs.indoor > 0 && needs.indoor <= 1000)) {
    budget = { level: 'unknown', detail: '先填預算與室內坪數，才能用成交價估算總價', short: '' };
  } else {
    const estimate = estimateTotal(needs, project);
    if ('missing' in estimate) {
      budget = { level: 'unknown', detail: estimate.missing, short: estimate.gap };
      if (estimate.gap === TOO_SMALL) gaps.push(TOO_SMALL);
    } else {
      const { low, median, note, basis, source, size } = estimate;
      const limit = `你的 ${exact(needs.budget)} 萬上限`;
      if (low > needs.budget) budget = { level: 'over', note, source, size, detail: `用歷史低價成交估算約 ${wan(low)} 萬起，已超過${limit}。${basis}`, short: `估算 ${wan(low)} 萬起，超過預算`, total: `${wan(low)} 萬起` };
      else if (median > needs.budget) budget = { level: 'tight', note, source, size, detail: `用歷史成交估算約 ${wan(low)}–${wan(median)} 萬，接近${limit}，買得到的可能只有較便宜的樓層或戶別。${basis}`, short: `估算約 ${wan(low)}–${wan(median)} 萬，接近上限`, total: `約 ${wan(low)}–${wan(median)} 萬` };
      else budget = { level: 'within', note, source, size, detail: `用歷史成交中位數估算約 ${wan(median)} 萬，在${limit}內。${basis}`, short: `估算約 ${wan(median)} 萬（${note}）`, total: `約 ${wan(median)} 萬` };
    }
  }

  const over: { reason: OverReason; badge: string; detail: string; short: string }[] = [];

  let age: Prescreen['age'] = null;
  const registered = project.firstRegistrationDate;
  if (needs.selling) {
    if (!project.selling || isMaybe(project.selling) && !needs.maybe) over.push({ reason: 'selling', badge: '看不出還在賣', detail: '最近沒有人簽約、已經賣完，或已經完工', short: project.selling ? '不確定還有沒有在賣' : '看不出還在賣' });
  } else if (needs.maxAge > 0) {
    if (!registered) {
      // 2026-12：原本沒有登記日期就直接放行，選「5 年內成屋」前 20 名全是還沒登記的建案。
      age = { level: 'over', detail: '官方還沒有首次登記紀錄，不能算成屋；可能還在蓋，也可能是資料尚未更新', short: '尚無完工登記，不算成屋' };
      over.push({ reason: 'age', badge: '尚無完工登記', ...age });
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(registered) && /^\d{4}-\d{2}-\d{2}$/.test(today)) {
      const cutoff = new Date(today); cutoff.setUTCFullYear(cutoff.getUTCFullYear() - needs.maxAge);
      // 首次登記一定晚於完工，所以首次登記已超過年限，完工只會更早。
      if (Date.parse(registered) < cutoff.getTime()) {
        age = { level: 'over', detail: `首次登記在 ${registered}，完工只會更早，已超過 ${needs.maxAge} 年`, short: `${registered.slice(0, 4)} 年已登記，超過 ${needs.maxAge} 年` };
        over.push({ reason: 'age', badge: `超過 ${needs.maxAge} 年`, ...age });
      } else age = { level: 'unknown', detail: `首次登記在 ${registered}；完工日期仍需確認`, short: '' };
    }
  }

  if (needs.elevator && project.building) {
    if (project.building.elevator === 'no') over.push({ reason: 'elevator', badge: '沒有電梯', detail: '官方成交紀錄的建物型態是「無電梯」', short: '官方紀錄為無電梯' });
    else if (project.building.elevator === null) gaps.push('電梯未確認');
  }

  const commute = commuteEstimates(needs, project, hubNames);
  for (const trip of commute) {
    if (trip.minutes === null) { if (!gaps.includes('車程未確認')) gaps.push('車程未確認'); }
    else if (needs.commute > 0 && trip.minutes > needs.commute) over.push({ reason: 'commute', badge: '車程太遠', detail: `不塞車開車到${trip.destination}約 ${trip.minutes} 分，已超過 ${needs.commute} 分`, short: `開車到${trip.destination}約 ${trip.minutes} 分` });
  }

  if (budget.level === 'over') over.push({ reason: 'budget', badge: '估計超出預算', detail: budget.detail, short: budget.short });

  const level: EstimateLevel = over.length ? 'over' : budget.level === 'unknown' || gaps.length ? 'unknown' : budget.level;
  const rank = { within: 0, tight: 1, unknown: 2, over: 3 }[level];
  const badge = over[0]?.badge ?? (budget.level === 'unknown' && !gaps.includes(TOO_SMALL) ? estimateLabels.unknown : gaps[0] ?? estimateLabels[level]);
  return { level, rank, budget, age, overReasons: [...new Set(over.map(item => item.reason))], badge, headline: over[0]?.detail ?? budget.detail, short: over[0]?.short ?? budget.short };
}

/** 選單裡的目的地才有車程；自己輸入的地點只記錄，不會假裝有篩選。 */
export function commuteEstimates(needs: Needs, project: ProjectFacts, hubNames: readonly string[]) {
  return [needs.destinationA, needs.destinationB].flatMap(value => {
    const destination = value.trim(); const index = hubNames.indexOf(destination);
    return destination && index >= 0 ? [{ destination, minutes: project.commute?.[index] ?? null }] : [];
  });
}

export const estimateLabels: Record<EstimateLevel, string> = { within: '估計在預算內', tight: '估計接近上限', over: '估計超出預算', unknown: '先補證據' };

/** 依預判排序：預算內 → 接近上限 → 無法估算 → 超出底線；同一層級最近有成交的排前面。 */
export function compareByPrescreen<T extends ProjectFacts & { name: string; price?: (ProjectFacts['price'] & { latestDate?: string | null }) | null }>(a: { project: T; prescreen: Prescreen }, b: { project: T; prescreen: Prescreen }) {
  return a.prescreen.rank - b.prescreen.rank
    || (b.project.price?.latestDate || '').localeCompare(a.project.price?.latestDate || '')
    || a.project.name.localeCompare(b.project.name, 'zh-TW');
}

export function assessCandidate(needs: Needs, visit: Visit, today: string, project?: ProjectFacts, hubNames: readonly string[] = []) {
  const checks: Check[] = [
    { key: 'availability', label: '目前在售', state: 'unknown', detail: '尚未取得當前可售戶的確認紀錄' },
    { key: 'budget', label: '總價', state: 'unknown', detail: '缺少含車位開價；歷史單價不能當成物件總價' },
    { key: 'indoor', label: '室內空間', state: 'unknown', detail: '需核對室內淨坪，不能用權狀坪數代替' },
  ];
  if (needs.maxAge && !needs.selling) checks.push({ key: 'age', label: '屋齡', state: 'unknown', detail: '需建築完成日期；首次登記日期不能替代' });
  if (needs.elevator) checks.push({ key: 'elevator', label: '電梯', state: 'unknown', detail: '需確認這一戶可使用的電梯' });
  for (const [key, destination] of [['commuteA', needs.destinationA], ['commuteB', needs.destinationB]]) {
    if (destination.trim()) checks.push({ key, label: `通勤・${destination}`, state: 'unknown', detail: '需記錄尖峰時段、交通方式與門到門時間' });
  }
  const ageDays = (Date.parse(today) - Date.parse(visit.date || '')) / 86400000;
  const hasSource = Boolean(visit.source?.trim()) && Number.isFinite(ageDays) && ageDays >= 0;
  const set = (key: string, pass: boolean, detail: string) => {
    const check = checks.find(c => c.key === key);
    if (check) Object.assign(check, { state: pass ? 'pass' : 'fail', detail });
  };
  if (hasSource && ageDays <= 14) {
    if (visit.availability === 'yes') set('availability', true, '依你的近期確認紀錄仍在售，非平台即時驗證');
    if (visit.availability === 'no') set('availability', false, '你已記錄停售或售出');
    if (needs.budget > 0 && needs.budget <= 100000 && Number(visit.asking) > 0 && Number.isFinite(Number(visit.asking))) set('budget', Number(visit.asking) <= needs.budget, `紀錄開價 ${visit.asking} 萬（含車位）／上限 ${needs.budget} 萬`);
  }
  if (hasSource) {
    if (needs.indoor > 0 && needs.indoor <= 1000 && Number(visit.indoor) > 0 && Number.isFinite(Number(visit.indoor))) set('indoor', Number(visit.indoor) >= needs.indoor, `紀錄室內 ${visit.indoor} 坪／至少 ${needs.indoor} 坪`);
    if (visit.elevator === 'yes' || visit.elevator === 'no') set('elevator', visit.elevator === 'yes', visit.elevator === 'yes' ? '依你的紀錄可使用電梯' : '依你的紀錄無可用電梯');
    if (visit.completed && /^\d{4}-\d{2}-\d{2}$/.test(visit.completed) && Date.parse(visit.completed) <= Date.parse(today)) {
      const cutoff = new Date(today); cutoff.setUTCFullYear(cutoff.getUTCFullYear() - needs.maxAge);
      set('age', Date.parse(visit.completed) >= cutoff.getTime(), `紀錄建築完成日期 ${visit.completed}／上限 ${needs.maxAge} 年`);
    }
    for (const slot of ['A', 'B'] as const) {
      const minutes = Number(visit[`minutes${slot}`]);
      if (needs.commute > 0 && needs.commute <= 300 && ageDays <= 14 && visit[`destination${slot}`] === needs[`destination${slot}`] && Number.isFinite(minutes) && minutes > 0) set(`commute${slot}`, minutes <= needs.commute, `紀錄單程 ${minutes} 分／上限 ${needs.commute} 分`);
    }
  }
  if (project) {
    // 還沒有親自確認的紀錄時，把預估寫進缺口說明，但狀態維持「待確認」，不會因估算而通過或淘汰。
    const estimate = prescreenCandidate(needs, project, today, hubNames);
    const budgetCheck = checks.find(c => c.key === 'budget');
    if (budgetCheck?.state === 'unknown' && estimate.budget.level !== 'unknown') budgetCheck.detail = `${estimate.budget.detail}。仍需含車位開價確認。`;
    const ageCheck = checks.find(c => c.key === 'age');
    if (ageCheck?.state === 'unknown' && estimate.age) ageCheck.detail = estimate.age.detail;
    const elevatorCheck = checks.find(c => c.key === 'elevator');
    if (elevatorCheck?.state === 'unknown' && project.building?.elevator) elevatorCheck.detail = project.building.elevator === 'yes' ? '官方成交紀錄的建物型態是「有電梯」；仍需確認這一戶可使用' : '官方成交紀錄的建物型態是「無電梯」';
    for (const trip of commuteEstimates(needs, project, hubNames)) {
      const check = checks.find(c => c.label === `通勤・${trip.destination}`);
      if (check?.state === 'unknown') check.detail = trip.minutes === null ? '建案位置未確認，無法估算車程' : `不塞車開車約 ${trip.minutes} 分；尖峰與大眾運輸時間需實際走一次`;
    }
  }
  return { checks, status: checks.some(c => c.state === 'fail') ? 'fail' as const : checks.every(c => c.state === 'pass') ? 'pass' as const : 'unknown' as const };
}
