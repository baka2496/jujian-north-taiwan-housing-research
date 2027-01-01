"use client";

import { useEffect, useMemo, useRef, useState } from 'react';
import { commuteHubs, projects, site, type Project } from './site-data';
import { assessCandidate, compareByPrescreen, estimateLabels, estimateMedian, prescreenCandidate, type Needs, type OverReason, type Visit } from './decision';
import { isMinorListing, matchesSearch, onlySpecialSales } from './catalogue';
import { noChangeReason, priceChangeRank, priceChangeText } from './price-change';
import { useBack } from './use-back';
import Ruler, { Pick } from './Ruler';
import { QuoteResult } from './AskingPrice';
import { checkQuote } from './asking-price';
import { useProjectDetails } from './useProjectDetails';
import './decision.css';

const sinyiCity: Record<string, string> = { 臺北市: 'Taipei-city', 新北市: 'NewTaipei-city', 桃園市: 'Taoyuan-city', 新竹市: 'Hsinchu-city', 新竹縣: 'Hsinchu-county' };

type Plan = { needs: Needs; city: string; district: string; saved: string[]; visits: Record<string, Visit>; archives?: { projectId: string; visit: Visit }[] };
const initial: Plan = { needs: { budget: 2000, indoor: 20, maxAge: 5, elevator: true, parking: true, destinationA: '', destinationB: '', commute: 40 }, city: '新北市', district: '全部', saved: [], visits: {} };
const storageKey = 'jujian-decision-v1';
const labels = { pass: '已填條件符合' };
const tasks = [
  ['sale', '還有哪一戶可看？含車位總價多少？'],
  ['space', '核對室內淨坪、電梯、完工日期'],
  ['route', '走一次平日的通勤路線'],
  ['condition', '看窗邊與天花板水痕、聽噪音、問修繕紀錄'],
  ['cost', '問管理費、車位費與公共修繕支出'],
];
function localDate() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
function restore(value: string): Plan {
  const data = JSON.parse(value);
  if (!data || typeof data !== 'object' || !data.needs || !Array.isArray(data.saved) || !data.visits || typeof data.visits !== 'object') throw new Error('invalid');
  const needs = { ...initial.needs };
  for (const key of ['budget', 'indoor', 'maxAge', 'commute'] as const) if (Number.isFinite(data.needs[key]) && data.needs[key] >= 0) needs[key] = data.needs[key];
  for (const key of ['destinationA', 'destinationB'] as const) if (typeof data.needs[key] === 'string') needs[key] = data.needs[key];
  for (const key of ['elevator', 'parking'] as const) if (typeof data.needs[key] === 'boolean') needs[key] = data.needs[key];
  const visits: Record<string, Visit> = {};
  for (const [id, raw] of Object.entries(data.visits)) {
    if (!raw || typeof raw !== 'object') continue;
    const record: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(raw)) if (typeof v === 'string') record[key] = v;
    if (Array.isArray((raw as Visit).checked)) record.checked = (raw as Visit).checked!.filter(v => typeof v === 'string');
    visits[id] = record as Visit;
  }
  return { needs, city: typeof data.city === 'string' ? data.city : initial.city, district: typeof data.district === 'string' ? data.district : '全部', archives: Array.isArray(data.archives) ? data.archives : [], saved: data.saved.filter((id: unknown) => typeof id === 'string' && projects.some(p => p.id === id)), visits };
}

const reasonLabels: Record<OverReason, string> = { age: '尚無完工登記或屋齡太久', budget: '估計超出預算', elevator: '沒有電梯', commute: '車程太遠' };

/** 詳細頁也要用到條件、清單與看屋紀錄，所以把這些和改它們的方法一起交出去 */
export type Buyer = { city: string; needs: Needs; today: string; visits: Record<string, Visit>; saved: string[]; toggle: (id: string) => void; record: (project: Project) => void };
type Props = { hidden: boolean; onOpen: (id: string) => void; onMethod: () => void; onNeeds?: (input: Buyer) => void; onRent: () => void };
const every = '全部';
const money = (value: number) => (Math.round(value / 10) * 10).toLocaleString('en-US');

export default function DecisionWorkspace({ hidden: away, onOpen, onMethod, onNeeds, onRent }: Props) {
  const [plan, setPlan] = useState<Plan>(initial);
  const [ready, setReady] = useState(false);
  const [storageError, setStorageError] = useState('');
  const [today, setToday] = useState('');
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<'ruler' | 'discover' | 'saved'>('ruler');
  const [limit, setLimit] = useState(30);
  const [active, setActive] = useState<Project | null>(null);
  const [draft, setDraft] = useState<Visit>({});
  const [message, setMessage] = useState('');
  const [replacing, setReplacing] = useState(false);
  const [reconfirmed, setReconfirmed] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [onlyCheaper, setOnlyCheaper] = useState(false);
  const [more, setMore] = useState(false);
  const [budget, setBudget] = useState<number | null>(null); // 拖動中的數字；放開才存進條件，整頁不會每一格都重算
  const [picked, setPicked] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  // 瀏覽器裡的舊紀錄只能在畫面載入後讀取（伺服器端沒有 localStorage），刻意在 effect 裡更新狀態，避免伺服器與瀏覽器畫面不一致。
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 載入後讀取 localStorage，見上方說明
    setToday(localDate());
    try { const value = localStorage.getItem(storageKey); if (value) setPlan(restore(value)); }
    catch { setStorageError('無法讀取舊紀錄；本次操作仍可使用。'); }
    setReady(true);
  }, []);
  useEffect(() => {
    if (!ready) return;
    try { localStorage.setItem(storageKey, JSON.stringify(plan)); }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 寫入 localStorage 失敗時才提示，只會發生一次
    catch { setStorageError('瀏覽器無法保存，請先匯出紀錄，避免關閉後遺失。'); }
  }, [plan, ready]);
  // 詳細頁、地圖與比較表用同一份條件估算總價，避免各頁數字不同
  useEffect(() => {
    if (!active) return;
    dialog.current?.showModal();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = overflow; };
  }, [active]);
  useEffect(() => {
    const refresh = () => setToday(localDate());
    window.addEventListener('focus', refresh); document.addEventListener('visibilitychange', refresh);
    const timer = window.setInterval(refresh, 60000);
    return () => { window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', refresh); window.clearInterval(timer); };
  }, []);
  useEffect(() => { if (!message) return; const timer = window.setTimeout(() => setMessage(''), 5000); return () => window.clearTimeout(timer); }, [message]);
  const districts = [...new Set(projects.filter(p => p.city === plan.city).map(p => p.district))].sort();
  const screened = useMemo(() => projects.filter(p =>
    (tab === 'saved' ? plan.saved.includes(p.id) : (plan.city === '全部' || p.city === plan.city) && (plan.district === '全部' || p.district === plan.district)) &&
    matchesSearch(p.name, [p.city, p.district, p.address, p.builder], query)
  ).map(project => ({ project, prescreen: prescreenCandidate(plan.needs, project, today, commuteHubs) })).sort(compareByPrescreen), [plan.city, plan.district, plan.saved, plan.needs, query, tab, today]);
  // 「我的清單」和搜尋照使用者選的顯示；探索時先收起不符條件的，以及少於 10 戶或用地號當名稱的小案，用同一個按鈕打開
  const isMinor = (p: Project) => tab !== 'saved' && !query.trim() && isMinorListing(p);
  const isHidden = (s: typeof screened[number]) => tab !== 'saved' && (s.prescreen.level === 'over' || s.prescreen.budget.level !== 'within' || isMinor(s.project)); // 只留尺上黑色的點，兩邊的數量才會一樣
  const hidden = screened.filter(isHidden);
  // 每個建案只算進第一個原因，加起來會等於總數
  const hiddenReasons = [
    ...(Object.keys(reasonLabels) as OverReason[]).map(reason => ({ label: reasonLabels[reason], count: hidden.filter(s => s.prescreen.level === 'over' && s.prescreen.overReasons[0] === reason).length })),
    { label: '便宜的戶別才可能買得起', count: hidden.filter(s => s.prescreen.level !== 'over' && s.prescreen.budget.level === 'tight').length },
    { label: '成交不足，估不出總價', count: hidden.filter(s => s.prescreen.level !== 'over' && s.prescreen.budget.level === 'unknown').length },
    { label: '不到 10 戶的小案', count: hidden.filter(s => s.prescreen.level !== 'over' && s.prescreen.budget.level === 'within').length },
  ].filter(item => item.count > 0);
  const visibleScreened = showHidden ? screened : screened.filter(s => !isHidden(s));
  const cheaper = visibleScreened.map(s => s.project).filter(p => p.priceChange?.level === 'cheaper');
  // 只看降價時，便宜最多的排前面
  const candidates = onlyCheaper ? cheaper.sort((a, b) => priceChangeRank(a.priceChange) - priceChangeRank(b.priceChange)) : visibleScreened.map(s => s.project);
  const prescreenById = new Map(screened.map(s => [s.project.id, s.prescreen]));
  const selected = projects.filter(p => plan.saved.includes(p.id));
  // 有填開價和坪數的紀錄才需要逐筆成交；下載失敗時會說明不能比較，不會一直停在讀取中
  const { details, failedIds } = useProjectDetails([...new Set([...Object.entries(plan.visits).filter(([, visit]) => visit.asking && visit.area).map(([id]) => id), ...(active ? [active.id] : [])])]);
  const salesOf = (id: string) => details[id]?.sales ?? (failedIds.includes(id) ? null : undefined);
  const quoteOf = (p: Project) => { const visit = plan.visits[p.id]; return visit?.asking ? checkQuote(visit, p, today, salesOf(p.id)) : null; };
  const assess = (p: Project) => assessCandidate(plan.needs, plan.visits[p.id] || {}, today, p, commuteHubs);
  const needs = plan.needs;
  // 尺上放的是除了預算以外都符合的建案；算不出總價的不能硬放一個位置，數量寫在清單「已收起」的原因裡
  const rulerKey = JSON.stringify({ ...plan.needs, budget: 100000 });
  const onRuler = useMemo(() => {
    const free = JSON.parse(rulerKey) as Needs;
    return projects.flatMap(project => {
      if (project.city !== plan.city && plan.city !== every || plan.district !== every && project.district !== plan.district || isMinorListing(project)) return [];
      if (prescreenCandidate(free, project, today, commuteHubs).overReasons.length) return [];
      const total = estimateMedian(free, project);
      return total === null ? [] : [{ project, total }];
    });
  }, [plan.city, plan.district, rulerKey, today]);
  const dots = useMemo(() => onRuler.map(({ project, total }) => ({ key: project.id, value: total, saved: plan.saved.includes(project.id) })), [onRuler, plan.saved]);
  const limitNow = budget ?? needs.budget;
  const affordable = onRuler.filter(({ total }) => total <= limitNow).length;
  const chosen = picked ? onRuler.find(({ project }) => project.id === picked) : undefined;
  function need<K extends keyof Needs>(key: K, value: Needs[K]) { setPlan(p => ({ ...p, needs: { ...p.needs, [key]: value } })); }
  function toggle(id: string) { setPlan(p => ({ ...p, saved: p.saved.includes(id) ? p.saved.filter(x => x !== id) : [...p.saved, id] })); }
  function record(p: Project) {
    setReplacing(false); setReconfirmed(false);
    const saved = plan.visits[p.id] || {};
    setDraft({ ...saved, date: saved.date || today, minutesA: saved.destinationA === needs.destinationA ? saved.minutesA : '', minutesB: saved.destinationB === needs.destinationB ? saved.minutesB : '' });
    setActive(p);
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- toggle、record 只用到這裡列出的資料；全部列進去會每次重畫都觸發，變成無限迴圈
  useEffect(() => { if (today) onNeeds?.({ city: plan.city, needs: plan.needs, today, visits: plan.visits, saved: plan.saved, toggle, record }); }, [plan.city, plan.needs, plan.visits, plan.saved, today, onNeeds]);
  function field(key: keyof Visit, value: string) { setReconfirmed(false); setDraft(p => ({ ...p, [key]: value })); }
  function exportPlan() {
    const blob = new Blob([JSON.stringify({ ...plan, exportedAt: new Date().toISOString() }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = '居鑑-選屋與看屋紀錄.json'; a.click(); URL.revokeObjectURL(url);
    setMessage('已匯出選屋條件與看屋紀錄');
  }
  function saveVisit() {
    if (!active) return;
    setToday(localDate());
    setPlan(p => ({ ...p, archives: replacing && p.visits[active.id] ? [...(p.archives || []), { projectId: active.id, visit: p.visits[active.id] }] : p.archives, visits: { ...p.visits, [active.id]: { ...draft, destinationA: needs.destinationA, destinationB: needs.destinationB } }, saved: p.saved.includes(active.id) ? p.saved : [...p.saved, active.id] }));
    setMessage(`${active.name} 的紀錄已更新，已重新檢查你的條件`);
    dialog.current?.close(); setActive(null);
  }
  const show = (next: typeof tab) => { setTab(next); setQuery(''); setOnlyCheaper(false); setLimit(30); setPicked(null); window.scrollTo({ top: 0, behavior: 'instant' }); };
  useBack('list', tab !== 'ruler', () => show('ruler'));
  useBack('visit', active !== null, () => { dialog.current?.close(); setActive(null); });
  const withCurrent = (options: (readonly [string, string])[], value: string) => options.some(([key]) => key === value) ? options : [...options, [value, value] as const];
  return <>
    {!away && tab === 'ruler' && <section className="ruler-page">
      <h1 className="ruler-say">我想在<Pick label="縣市" value={plan.city} options={withCurrent([...Object.keys(sinyiCity).map(name => [name, name] as const), [every, '北台灣']], plan.city)} onChange={city => { setPicked(null); setPlan(p => ({ ...p, city, district: every })); }} />
        {plan.city !== every && <Pick label="行政區" value={plan.district} options={[[every, '全區'], ...districts.map(name => [name, name] as const)]} onChange={district => { setPicked(null); setPlan(p => ({ ...p, district })); }} />}
        <Pick label="買或租" value="buy" options={[['buy', '買'], ['rent', '租']]} onChange={mode => { if (mode === 'rent') onRent(); }} />室內<Pick label="室內坪數" value={needs.indoor} options={[...new Set([10, 15, 20, 25, 30, 35, 40, 50, 60, needs.indoor])].sort((a, b) => a - b).map(size => [size, `${size} 坪`] as const)} onChange={size => need('indoor', size)} />、<Pick label="屋齡" value={needs.maxAge} options={[...new Set([0, 3, 5, 10, needs.maxAge])].sort((a, b) => a - b).map(years => [years, years ? `${years} 年內` : '新舊都可'] as const)} onChange={years => need('maxAge', years)} />、<Pick label="車位" value={needs.parking === false ? 'no' : 'yes'} options={[['yes', '含車位'], ['no', '不含車位']]} onChange={parking => need('parking', parking === 'yes')} />{more || needs.destinationA || needs.destinationB || !needs.elevator ? <>、<Pick label="電梯" value={needs.elevator ? 'yes' : 'no'} options={[['yes', '有電梯'], ['no', '沒電梯也可']]} onChange={elevator => need('elevator', elevator === 'yes')} />的房子，{(['destinationA', 'destinationB'] as const).map((key, index) => (index === 0 || needs.destinationA || needs.destinationB) && <span key={key}>{index ? '，家人' : '我'}開車到<Pick label={index ? '家人的上班地點' : '上班地點'} value={needs[key]} options={withCurrent([['', '哪裡都行'], ...commuteHubs.map(name => [name, name] as const)], needs[key])} onChange={place => need(key, place)} /></span>)}{(needs.destinationA || needs.destinationB) && <Pick label="單程最多幾分鐘" value={needs.commute} options={[...new Set([20, 30, 40, 50, 60, needs.commute])].sort((a, b) => a - b).map(minutes => [minutes, `${minutes} 分內`] as const)} onChange={minutes => need('commute', minutes)} />}。</> : <>的房子。<button type="button" className="ruler-link ruler-more" onClick={() => setMore(true)}>更多條件</button></>}
      </h1>
      <Ruler dots={dots} value={limitNow} step={10} max={Math.max(6000, needs.budget, ...dots.map(dot => dot.value)) * 1.05} minSpan={1500} unit="萬" label="總預算" picked={picked} onPick={setPicked} onOpen={onOpen}
        onValue={(value, done) => { if (!done) return setBudget(value); setBudget(null); if (value > 0) need('budget', value); }}>
        {chosen ? <><p className="ruler-big">{chosen.project.name}</p><p>{chosen.project.district}　約 {money(chosen.total)} 萬</p><p><button type="button" className="ruler-link" onClick={() => onOpen(chosen.project.id)}>打開</button></p></>
          : <><p className="ruler-big"><button type="button" className="ruler-link" onClick={() => show('discover')}>{affordable.toLocaleString('en-US')} 個建案買得起</button></p>
            {plan.saved.length > 0 && <p><button type="button" className="ruler-link" onClick={() => show('saved')}>記住的 {plan.saved.length} 個</button></p>}
            <p className="ruler-fine"><button type="button" className="ruler-link" onClick={onMethod}>歷史成交估算，還不是在售房源</button></p></>}
        {storageError && <p className="ruler-fine" role="alert">{storageError}</p>}
      </Ruler>
    </section>}
    <div className="decision-workspace" hidden={away || tab === 'ruler'}>
      {tab !== 'ruler' && <section className="decision-results">
        <button type="button" className="ruler-link" onClick={() => show('ruler')}>返回</button>
        <div className="decision-result-count"><h1>{tab === 'saved' ? `記住的 ${candidates.length} 個` : `${candidates.length} 個建案`}</h1>{(cheaper.length > 0 || onlyCheaper) && <button type="button" className="ruler-link" aria-pressed={onlyCheaper} onClick={() => { setOnlyCheaper(v => !v); setLimit(30); }}>{onlyCheaper ? '看全部' : `只看比以前便宜的 ${cheaper.length} 個`}</button>}</div>
        <label className="decision-search"><input aria-label="搜尋建案、路段或建商" placeholder="找案名、路段或建商" value={query} onChange={e => { setQuery(e.target.value); setLimit(30); }} /></label>
        {hidden.length > 0 && <div className="decision-hidden-note" role="status">
          <p><span>{showHidden ? `含 ${hidden.length} 個不符條件` : `已收起 ${hidden.length} 個不符條件`}{showHidden && <small>{hiddenReasons.map(item => `${item.label} ${item.count}`).join('、')}</small>}</span><button type="button" className="ruler-link" onClick={() => setShowHidden(v => !v)}>{showHidden ? '收起' : '顯示'}</button></p>
        </div>}
        <ol className="decision-list">{candidates.slice(0, limit).map(p => {
          const result = assess(p); const visit = plan.visits[p.id]; const failures = result.checks.filter(c => c.state === 'fail');
          const estimate = prescreenById.get(p.id) ?? prescreenCandidate(needs, p, today, commuteHubs);
          const quote = quoteOf(p);
          // 只有真的不符合、接近上限或使用者自己記過的才多寫一句；其餘細節放在詳細頁。
          const reason = visit?.decision === '先排除' ? '我已排除' : failures[0]?.detail || (estimate.level === 'over' ? estimate.short : estimate.level === 'tight' ? estimateLabels.tight : result.status === 'pass' ? labels.pass : '');
          return <li key={p.id}>
            <button type="button" className="decision-row" onClick={() => onOpen(p.id)}><span><b>{p.name}</b><small>{plan.city === p.city && tab === 'discover' ? p.district : `${p.city}${p.district}`}</small></span><strong>{estimate.budget.total || (p.price ? `每坪 ${p.price.median} 萬` : onlySpecialSales(p) ? p.priceEvidence.statusLabel : '成交不足')}</strong></button>
            {reason && <p>{reason}</p>}
            {(onlyCheaper || tab === 'saved') && p.priceChange && p.priceChange.level !== 'same' && <p>同樣的房子{priceChangeText(p.priceChange)}</p>}
            {(quote?.status === 'loading' || quote?.status === 'unavailable') && <p>{quote.message}</p>}
            {quote?.status === 'ready' && <p>{quote.short}</p>}
            {visit?.decision && visit.decision !== '先排除' && <p>我的決定：{visit.decision}</p>}
          </li>;
        })}</ol>
        {!candidates.length && <div className="decision-empty"><h3>{tab === 'saved' && !plan.saved.length ? '清單還是空的' : onlyCheaper ? '沒有比以前便宜的建案' : '沒有符合的建案'}</h3><p>{tab === 'saved' && !plan.saved.length ? '打開建案按「記住」，就會放在這裡。' : '沒有收錄，不代表當地沒有房子。'}</p><button className="ruler-link" onClick={() => show('ruler')}>回到尺</button></div>}
        {candidates.length > limit && <button className="ruler-link decision-more" onClick={() => setLimit(v => v + 30)}>再看 30 個</button>}
        {tab === 'saved' && selected.length >= 2 && <section className="decision-comparison"><h2>並排比較</h2><p>問號代表缺證據，不是符合。</p><div className="decision-table-scroll"><table><thead><tr><th>你的條件</th>{selected.map(p => <th key={p.id}>{p.name}</th>)}</tr></thead><tbody>{assessCandidate(needs, {}, today).checks.map(c => <tr key={c.key}><th>{c.label}</th>{selected.map(p => { const check = assess(p).checks.find(x => x.key === c.key)!; return <td key={p.id}><b className={check.state}>{check.state === 'unknown' ? '? 待確認' : check.state === 'fail' ? '× 不符合' : '✓ 符合紀錄'}</b><small>{check.detail}</small></td>; })}</tr>)}<tr><th>同樣的房子和以前比</th>{selected.map(p => <td key={p.id}>{p.priceChange ? <><b className={`change-text-${p.priceChange.level}`}>{priceChangeText(p.priceChange)}</b><small>近一年 {p.priceChange.count} 筆成交可以比</small></> : <><b className="unknown">? 還看不出來</b><small>{noChangeReason(p)}</small></>}</td>)}</tr><tr><th>開價和成交比</th>{selected.map(p => { const quote = quoteOf(p); return <td key={p.id}>{quote?.status === 'ready' ? <><b className={`quote-text-${quote.level}`}>{quote.headline}</b><small>{quote.facts[0]}{quote.cautions.length > 1 ? quote.cautions[0] : ''}</small></> : <><b className="unknown">? 還不能比</b><small>{quote ? quote.message : '還沒記錄開價'}</small></>}</td>; })}</tr><tr><th>看屋後的決定</th>{selected.map(p => <td key={p.id}>{plan.visits[p.id]?.decision || '還沒決定'}</td>)}</tr></tbody></table></div></section>}
      {tab === 'saved' && (plan.saved.length > 0 || Object.keys(plan.visits).length > 0) && <button type="button" className="ruler-link decision-export" onClick={exportPlan}>匯出紀錄</button>}
      </section>}
    <footer className="decision-footer"><span>成交資料更新至 {site.generatedAt.slice(0, 10)}</span><a href={`https://www.sinyi.com.tw/buy/list/${sinyiCity[plan.city] || 'NewTaipei-city'}/presale/default-desc/1`} target="_blank" rel="noopener noreferrer">看信義房屋在售物件 ↗</a></footer>
    </div>
    <div className="decision-announcement" role="status">{message}</div>
    {active && <dialog ref={dialog} className="decision-workspace decision-dialog" aria-labelledby="visit-heading" onCancel={() => setActive(null)} onClose={() => setActive(null)}><form onSubmit={e => { e.preventDefault(); saveVisit(); }}>
      <header><div><h2 id="visit-heading">{active.name}</h2><p>{active.city}・{active.district}</p></div><button type="button" aria-label="關閉看屋紀錄" onClick={() => { dialog.current?.close(); setActive(null); }}>×</button></header>
      <div className="decision-dialog-body">
      <details className="decision-pending"><summary>看屋要問的 5 件事</summary>{tasks.map(([key, title]) => <label className="decision-task" key={key}><input type="checkbox" checked={draft.checked?.includes(key) || false} onChange={e => setDraft(v => ({ ...v, checked: e.target.checked ? [...(v.checked || []), key] : (v.checked || []).filter(k => k !== key) }))} /><span>{title}</span></label>)}</details>
      <section><p className="decision-muted">填了來源與日期才納入判斷。</p>
        <label>候選戶別<input readOnly={Boolean(plan.visits[active.id]) && !replacing} value={draft.unit || ''} onChange={e => field('unit', e.target.value)} placeholder="例如：A 棟 8 樓" maxLength={100} /></label>
        {plan.visits[active.id] && !replacing && <button type="button" className="decision-text-button" onClick={() => { setReplacing(true); setReconfirmed(false); setDraft({ date: today }); }}>改記另一戶（舊紀錄會封存）</button>}
        <div className="decision-field-pair"><label>確認來源<input value={draft.source || ''} onChange={e => field('source', e.target.value)} placeholder="例如：現場看屋、接待中心" maxLength={200} /></label><label>確認日期<input type="date" max={today} value={draft.date || ''} onChange={e => field('date', e.target.value)} /></label></div>
        <div className="decision-field-pair"><label>含車位開價（萬元）<input type="number" min="1" step="any" value={draft.asking || ''} onChange={e => field('asking', e.target.value)} /></label><label>室內淨坪<input type="number" min="0.1" step="any" value={draft.indoor || ''} onChange={e => field('indoor', e.target.value)} /></label></div>
        {active.building?.kind !== 'townhouse' && <div className="decision-field-pair"><label>權狀坪數，不含車位<input type="number" min="0.1" step="any" value={draft.area || ''} onChange={e => field('area', e.target.value)} placeholder="請業務提供" /></label><label>其中車位價（萬元）<input type="number" min="0" step="any" value={draft.parkingPrice || ''} onChange={e => field('parkingPrice', e.target.value)} placeholder="沒有車位填 0" /></label></div>}
        {active.building?.kind !== 'townhouse' && <label>樓層<input type="number" inputMode="numeric" min="1" step="1" value={draft.floor || ''} onChange={e => field('floor', e.target.value)} placeholder="例如 8" /></label>}
        <QuoteResult quote={draft} project={active} today={today} sales={salesOf(active.id)} />
        <div className="decision-field-pair"><label>建築完成日期<input type="date" max={today} value={draft.completed || ''} onChange={e => field('completed', e.target.value)} /></label><label>可用電梯<select value={draft.elevator || ''} onChange={e => field('elevator', e.target.value)}><option value="">尚未確認</option><option value="yes">有</option><option value="no">沒有</option></select></label></div>
        <label>還在售嗎？<select value={draft.availability || ''} onChange={e => field('availability', e.target.value)}><option value="">尚未確認</option><option value="yes">已向銷售方確認在售</option><option value="no">已售出或停售</option></select></label>
        {(['A', 'B'] as const).filter(slot => needs[`destination${slot}`]).map(slot => <label key={slot}>到 {needs[`destination${slot}`]} 單程（分鐘）<input type="number" min="1" value={draft[`minutes${slot}`] || ''} onChange={e => field(`minutes${slot}`, e.target.value)} /></label>)}
        <label>觀察筆記<textarea rows={3} value={draft.notes || ''} onChange={e => field('notes', e.target.value)} placeholder="噪音、水痕、管理費、還要追問的事…" maxLength={5000} /></label>
        <label>我的決定<select value={draft.decision || ''} onChange={e => field('decision', e.target.value)}><option value="">還沒決定</option><option>值得再看</option><option>補完資料再決定</option><option>先排除</option></select></label>
        {draft.source?.trim() && draft.date && <label className="decision-checkbox"><input type="checkbox" required checked={reconfirmed} onChange={e => setReconfirmed(e.target.checked)} /> 以上資料都在確認日期核對過。</label>}
      </section><details className="decision-pending"><summary>還缺哪些證據</summary><div className="decision-checks">{assess(active).checks.map(c => <div key={c.key}><span className={c.state}>{c.state === 'pass' ? '✓' : c.state === 'fail' ? '×' : '?'}</span><div><strong>{c.label}</strong><p>{c.detail}</p></div></div>)}</div><a className="decision-source-link" href={active.priceEvidence.sourceUrl || 'https://data.gov.tw/dataset/176351'} target="_blank" rel="noreferrer">政府資料來源 ↗</a></details></div><footer><span>只存在這個瀏覽器</span><button className="decision-primary" type="submit">保存</button></footer>
    </form></dialog>}
  </>;
}
