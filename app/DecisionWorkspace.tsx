"use client";

import { useEffect, useMemo, useRef, useState } from 'react';
import { commuteHubs, projects, site, type Project } from './site-data';
import { assessCandidate, compareByPrescreen, prescreenCandidate, type Needs, type OverReason, type Visit } from './decision';
import { isMinorListing, matchesSearch, onlySpecialSales } from './catalogue';
import { noChangeReason, priceChangeRank, priceChangeText } from './price-change';
import ProjectMiniMap from './ProjectMiniMap';
import { QuoteResult } from './AskingPrice';
import { checkQuote } from './asking-price';
import { useProjectDetails } from './useProjectDetails';
import './decision.css';

const sinyiCity: Record<string, string> = { 臺北市: 'Taipei-city', 新北市: 'NewTaipei-city', 桃園市: 'Taoyuan-city', 新竹市: 'Hsinchu-city', 新竹縣: 'Hsinchu-county' };

type Plan = { needs: Needs; city: string; district: string; saved: string[]; visits: Record<string, Visit>; archives?: { projectId: string; visit: Visit }[] };
const initial: Plan = { needs: { budget: 2000, indoor: 20, maxAge: 5, elevator: true, parking: true, destinationA: '', destinationB: '', commute: 40 }, city: '新北市', district: '全部', saved: [], visits: {} };
const storageKey = 'jujian-decision-v1';
const labels = { unknown: '先補證據', fail: '條件不符', pass: '已填條件符合' };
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

export default function DecisionWorkspace({ onOpen, onMethod, onNeeds }: { onOpen: (id: string) => void; onMethod: () => void; onNeeds?: (input: { needs: Needs; today: string; visits: Record<string, Visit> }) => void }) {
  const [plan, setPlan] = useState<Plan>(initial);
  const [ready, setReady] = useState(false);
  const [storageError, setStorageError] = useState('');
  const [today, setToday] = useState('');
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<'discover' | 'saved'>('discover');
  const [limit, setLimit] = useState(6);
  const [active, setActive] = useState<Project | null>(null);
  const [draft, setDraft] = useState<Visit>({});
  const [message, setMessage] = useState('');
  const [replacing, setReplacing] = useState(false);
  const [reconfirmed, setReconfirmed] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [onlyCheaper, setOnlyCheaper] = useState(false);
  const [editing, setEditing] = useState(false); // 只影響手機：條件表預設收成一行，第一個畫面就看得到建案
  const [customTrip, setCustomTrip] = useState<{ A: boolean; B: boolean }>({ A: false, B: false });
  const dialog = useRef<HTMLDialogElement>(null);
  const resultRef = useRef<HTMLElement>(null);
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
  useEffect(() => { if (today) onNeeds?.({ needs: plan.needs, today, visits: plan.visits }); }, [plan.needs, plan.visits, today, onNeeds]);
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
  const cities = [...new Set(projects.map(p => p.city))];
  const districts = [...new Set(projects.filter(p => p.city === plan.city).map(p => p.district))].sort();
  const screened = useMemo(() => projects.filter(p =>
    (tab === 'saved' ? plan.saved.includes(p.id) : (plan.city === '全部' || p.city === plan.city) && (plan.district === '全部' || p.district === plan.district)) &&
    matchesSearch(p.name, [p.city, p.district, p.address, p.builder], query)
  ).map(project => ({ project, prescreen: prescreenCandidate(plan.needs, project, today, commuteHubs) })).sort(compareByPrescreen), [plan.city, plan.district, plan.saved, plan.needs, query, tab, today]);
  // 「我的清單」和搜尋照使用者選的顯示；探索時先收起不符條件的，以及少於 10 戶或用地號當名稱的小案，用同一個按鈕打開
  const isMinor = (p: Project) => tab === 'discover' && !query.trim() && isMinorListing(p);
  const isHidden = (s: typeof screened[number]) => tab === 'discover' && (s.prescreen.level === 'over' || isMinor(s.project));
  const hidden = screened.filter(isHidden);
  // 每個建案只算進第一個原因，加起來會等於總數
  const hiddenReasons = [
    ...(Object.keys(reasonLabels) as OverReason[]).map(reason => ({ label: reasonLabels[reason], count: hidden.filter(s => s.prescreen.level === 'over' && s.prescreen.overReasons[0] === reason).length })),
    { label: '不到 10 戶的小案', count: hidden.filter(s => s.prescreen.level !== 'over').length },
  ].filter(item => item.count > 0);
  const visibleScreened = showHidden ? screened : screened.filter(s => !isHidden(s));
  const cheaper = visibleScreened.map(s => s.project).filter(p => p.priceChange?.level === 'cheaper');
  // 只看降價時，便宜最多的排前面
  const candidates = onlyCheaper ? cheaper.sort((a, b) => priceChangeRank(a.priceChange) - priceChangeRank(b.priceChange)) : visibleScreened.map(s => s.project);
  const prescreenById = new Map(screened.map(s => [s.project.id, s.prescreen]));
  // 只數畫面上列出的建案，打開「只看比以前便宜的」時兩個數字才對得起來
  const withinCount = candidates.filter(p => prescreenById.get(p.id)?.level === 'within').length;
  const selected = projects.filter(p => plan.saved.includes(p.id));
  // 有填開價和坪數的紀錄才需要逐筆成交；下載失敗時會說明不能比較，不會一直停在讀取中
  const { details, failedIds } = useProjectDetails([...new Set([...Object.entries(plan.visits).filter(([, visit]) => visit.asking && visit.area).map(([id]) => id), ...(active ? [active.id] : [])])]);
  const salesOf = (id: string) => details[id]?.sales ?? (failedIds.includes(id) ? null : undefined);
  const quoteOf = (p: Project) => { const visit = plan.visits[p.id]; return visit?.asking ? checkQuote(visit, p, today, salesOf(p.id)) : null; };
  const assess = (p: Project) => assessCandidate(plan.needs, plan.visits[p.id] || {}, today, p, commuteHubs);
  const needs = plan.needs;
  const summary = [plan.city === '全部' ? '全部地區' : plan.district === '全部' ? plan.city : `${plan.city}${plan.district}`, `${needs.budget.toLocaleString('zh-TW')} 萬內`, `室內 ${needs.indoor} 坪`, needs.maxAge ? `${needs.maxAge} 年內成屋` : '含預售'].join('・');
  function need<K extends keyof Needs>(key: K, value: Needs[K]) { setPlan(p => ({ ...p, needs: { ...p.needs, [key]: value } })); }
  function toggle(id: string) { setPlan(p => ({ ...p, saved: p.saved.includes(id) ? p.saved.filter(x => x !== id) : [...p.saved, id] })); }
  function open(p: Project) {
    setReplacing(false); setReconfirmed(false);
    const saved = plan.visits[p.id] || {};
    setDraft({ ...saved, date: saved.date || today, minutesA: saved.destinationA === needs.destinationA ? saved.minutesA : '', minutesB: saved.destinationB === needs.destinationB ? saved.minutesB : '' });
    setActive(p);
  }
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
  return <div className="decision-workspace">
    <section className="decision-intro">
      <h1>少看幾間，更接近適合的家</h1>
      <p>用歷史成交估算總價，還不是在售房源。</p>
    </section>
    <div className="decision-layout">
      <aside className={`decision-preferences ${editing ? 'is-editing' : ''}`}><h2>我的條件</h2>
        <button type="button" className="decision-preferences-summary" aria-expanded={editing} aria-controls="decision-form" onClick={() => setEditing(v => !v)}><span>{summary}</span><b>{editing ? '收起' : '改條件'}</b></button>
        <form id="decision-form" onSubmit={e => { e.preventDefault(); setEditing(false); resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>
          <div className="decision-field-pair"><label>縣市<select value={plan.city} onChange={e => { setPlan(p => ({ ...p, city: e.target.value, district: '全部' })); setLimit(6); }}><option>全部</option>{cities.map(c => <option key={c}>{c}</option>)}</select></label><label>行政區<select value={plan.district} onChange={e => { setPlan(p => ({ ...p, district: e.target.value })); setLimit(6); }}><option>全部</option>{districts.map(d => <option key={d}>{d}</option>)}</select></label></div>
          <label>總預算上限 <span>{needs.parking === false ? '不含車位' : '含車位'}</span><div className="decision-unit"><input type="number" aria-label="總預算上限" min="1" max="100000" required value={needs.budget || ''} onChange={e => need('budget', Number(e.target.value))} /><span>萬元</span></div></label>
          <label>室內至少 <span>不含公設</span><div className="decision-unit"><input type="number" aria-label="室內至少" min="1" max="1000" required value={needs.indoor || ''} onChange={e => need('indoor', Number(e.target.value))} /><span>坪</span></div></label>
          <label>屋齡需求<select value={needs.maxAge} onChange={e => need('maxAge', Number(e.target.value))}><option value="5">5 年內成屋</option><option value="0">不限，預售也可以</option></select></label>
          <div className="decision-checkboxes"><label className="decision-checkbox"><input type="checkbox" checked={needs.parking !== false} onChange={e => need('parking', e.target.checked)} /> 需要車位</label><label className="decision-checkbox"><input type="checkbox" checked={needs.elevator} onChange={e => need('elevator', e.target.checked)} /> 一定要有電梯</label></div>
          <details className="decision-commute"><summary>＋ 通勤時間{needs.destinationA || needs.destinationB ? '（已設定）' : ''}</summary>{(['A', 'B'] as const).map(slot => { const key = `destination${slot}` as const; const value = needs[key]; const custom = customTrip[slot] || Boolean(value && !commuteHubs.includes(value)); return <label key={slot}>{slot === 'A' ? '上班地點' : '家人的上班地點'}<select value={custom ? 'custom' : value} onChange={e => { const next = e.target.value; setCustomTrip(c => ({ ...c, [slot]: next === 'custom' })); need(key, next === 'custom' ? '' : next); }}><option value="">不設定</option>{commuteHubs.map(name => <option key={name}>{name}</option>)}<option value="custom">其他地點（只記錄）</option></select>{custom && <input aria-label={slot === 'A' ? '自己輸入上班地點' : '自己輸入家人的上班地點'} placeholder="輸入地點名稱" value={value} maxLength={100} onChange={e => need(key, e.target.value)} />}</label>; })}<label>單程最多（分鐘）<input type="number" min="1" max="300" value={needs.commute || ''} onChange={e => need('commute', Number(e.target.value))} /></label><small>以不塞車的開車時間篩選；其他地點只記錄，不篩選。</small></details>
          <button className="decision-primary" type="submit">看結果</button>
        </form><p className="decision-storage">{storageError || '條件只存在這個瀏覽器。'}</p>
      </aside>
      <section className="decision-results" ref={resultRef}>
        <div className="decision-tabs" role="group" aria-label="候選範圍"><button aria-pressed={tab === 'discover'} onClick={() => { setTab('discover'); setQuery(''); setLimit(6); }}>符合條件</button><button aria-pressed={tab === 'saved'} onClick={() => { setTab('saved'); setQuery(''); setOnlyCheaper(false); setLimit(6); }}>我的清單 <b>{plan.saved.length}</b></button></div>
        <label className="decision-search"><span>⌕</span><input aria-label="搜尋候選社區" placeholder="搜尋社區、路段或建商" value={query} onChange={e => { setQuery(e.target.value); setLimit(6); }} />{query && <button aria-label="清除候選搜尋" onClick={() => setQuery('')}>×</button>}</label>
        <div className="decision-result-count"><strong>{candidates.length} 個建案</strong>{withinCount > 0 && <span>{withinCount} 個在預算內</span>}{(cheaper.length > 0 || onlyCheaper) && <button type="button" className="decision-cheaper" aria-pressed={onlyCheaper} onClick={() => { setOnlyCheaper(v => !v); setLimit(6); }}>{onlyCheaper ? '✓ ' : ''}只看比以前便宜的 <b>{cheaper.length}</b></button>}</div>
        {hidden.length > 0 && <div className="decision-hidden-note" role="status">
          <p><span>{showHidden ? `含 ${hidden.length} 個不符條件的建案` : `已收起 ${hidden.length} 個不符條件的建案`}<small>{hiddenReasons.map(item => `${item.label} ${item.count}`).join('、')}</small></span><button type="button" className="decision-text-button" onClick={() => setShowHidden(v => !v)}>{showHidden ? '收起' : '顯示'}</button></p>
        </div>}
        <div className="decision-cards">{candidates.slice(0, limit).map((p, index) => {
          const result = assess(p); const record = plan.visits[p.id]; const failures = result.checks.filter(c => c.state === 'fail');
          const estimate = prescreenById.get(p.id) ?? prescreenCandidate(needs, p, today, commuteHubs);
          const saved = plan.saved.includes(p.id);
          const quote = quoteOf(p);
          const badgeClass = record?.decision === '先排除' ? 'fail' : result.status !== 'unknown' ? result.status : `estimate-${estimate.level}`;
          const badgeText = record?.decision === '先排除' ? '我已排除' : result.status !== 'unknown' ? labels[result.status] : estimate.badge;
          // 卡片只留一句理由：真的不符合、或估計超出時才說明；其餘細節放在詳細頁。
          const reason = failures[0]?.detail || (estimate.level === 'over' ? estimate.short : '');
          return <article className={`decision-card ${result.status} estimate-${estimate.level}`} key={p.id}>
            <div className="decision-card-media"><ProjectMiniMap location={p.amenity.location} district={p.district} eager={index < 4} /><span className={`decision-status ${badgeClass}`}>{badgeText}</span></div>
            <button type="button" className="decision-save" aria-label={`${saved ? '移出' : '加入'}清單：${p.name}`} aria-pressed={saved} onClick={() => toggle(p.id)}>{saved ? '★' : '☆'}</button>
            <div className="decision-card-body">
              <span className="decision-card-location">{p.city} · {p.district}</span>
              <h3><button type="button" className="decision-card-main" onClick={() => onOpen(p.id)}>{p.name}</button></h3>
              <div className="decision-evidence">
                <strong>{estimate.budget.total || '無法估算總價'}{estimate.budget.note && <em>{estimate.budget.note}</em>}</strong>
                <small>{estimate.budget.source ?? (p.price ? `全案 ${p.price.median} 萬/坪 · ${p.price.count} 筆成交` : onlySpecialSales(p) ? p.priceEvidence.statusLabel : '尚無足夠成交紀錄')}</small>
              </div>
              {p.priceChange && p.priceChange.level !== 'same' && <p className={`decision-change change-text-${p.priceChange.level}`}>同樣的房子{priceChangeText(p.priceChange)}</p>}
              {reason && <p className="decision-verdict">{reason}</p>}
              {(quote?.status === 'loading' || quote?.status === 'unavailable') && <p className="decision-quote">{quote.message}</p>}
              {quote?.status === 'ready' && <p className={`decision-quote quote-text-${quote.level}`}>{quote.short}</p>}
              {record?.decision && <p className="decision-personal">我的決定：{record.decision}</p>}
            </div>
            {(tab === 'saved' || record) && <footer><button type="button" aria-label={`看屋紀錄：${p.name}`} onClick={() => open(p)}>{record ? '看屋紀錄' : '記錄看屋'}</button></footer>}
          </article>;
        })}</div>
        {!candidates.length && <div className="decision-empty"><h3>{tab === 'saved' && !plan.saved.length ? '清單還是空的' : onlyCheaper ? '沒有比以前便宜的建案' : '沒有符合的建案'}</h3><p>{tab === 'saved' && !plan.saved.length ? '按建案上的 ☆ 加入，就能並排比較、記錄看屋。' : '沒有收錄，不代表當地沒有房子。'}</p><button onClick={() => { setQuery(''); setTab('discover'); setOnlyCheaper(false); setPlan(p => ({ ...p, city: '全部', district: '全部' })); }}>看全部地區</button></div>}
        {candidates.length > limit && <button className="decision-more" onClick={() => setLimit(v => v + 6)}>再看 6 個</button>}
        {tab === 'saved' && selected.length >= 2 && <section className="decision-comparison"><h2>並排比較</h2><p>問號代表缺證據，不是符合。</p><div className="decision-table-scroll"><table><thead><tr><th>你的條件</th>{selected.map(p => <th key={p.id}>{p.name}</th>)}</tr></thead><tbody>{assessCandidate(needs, {}, today).checks.map(c => <tr key={c.key}><th>{c.label}</th>{selected.map(p => { const check = assess(p).checks.find(x => x.key === c.key)!; return <td key={p.id}><b className={check.state}>{check.state === 'unknown' ? '? 待確認' : check.state === 'fail' ? '× 不符合' : '✓ 符合紀錄'}</b><small>{check.detail}</small></td>; })}</tr>)}<tr><th>同樣的房子和以前比</th>{selected.map(p => <td key={p.id}>{p.priceChange ? <><b className={`change-text-${p.priceChange.level}`}>{priceChangeText(p.priceChange)}</b><small>近一年 {p.priceChange.count} 筆成交可以比</small></> : <><b className="unknown">? 還看不出來</b><small>{noChangeReason(p)}</small></>}</td>)}</tr><tr><th>開價和成交比</th>{selected.map(p => { const quote = quoteOf(p); return <td key={p.id}>{quote?.status === 'ready' ? <><b className={`quote-text-${quote.level}`}>{quote.headline}</b><small>{quote.facts[0]}{quote.cautions.length > 1 ? quote.cautions[0] : ''}</small></> : <><b className="unknown">? 還不能比</b><small>{quote ? quote.message : '還沒記錄開價'}</small></>}</td>; })}</tr><tr><th>看屋後的決定</th>{selected.map(p => <td key={p.id}>{plan.visits[p.id]?.decision || '還沒決定'}</td>)}</tr></tbody></table></div></section>}
      {tab === 'saved' && (plan.saved.length > 0 || Object.keys(plan.visits).length > 0) && <button type="button" className="decision-text-button decision-export" onClick={exportPlan}>匯出紀錄</button>}
      </section>
    </div>
    <footer className="decision-footer"><span>成交資料更新至 {site.generatedAt.slice(0, 10)}</span><a href={`https://www.sinyi.com.tw/buy/list/${sinyiCity[plan.city] || 'NewTaipei-city'}/presale/default-desc/1`} target="_blank" rel="noopener noreferrer">看信義房屋在售物件 ↗</a><button type="button" onClick={onMethod}>資料說明</button></footer>
    <div className="decision-announcement" role="status">{message}</div>
    {active && <dialog ref={dialog} className="decision-dialog" aria-labelledby="visit-heading" onCancel={() => setActive(null)} onClose={() => setActive(null)}><form onSubmit={e => { e.preventDefault(); saveVisit(); }}>
      <header><div><h2 id="visit-heading">{active.name}</h2><p>{active.city}・{active.district}</p></div><button type="button" aria-label="關閉看屋紀錄" onClick={() => { dialog.current?.close(); setActive(null); }}>×</button></header>
      <div className="decision-dialog-body">
      <section><h3>看屋要問的 5 件事</h3>{tasks.map(([key, title]) => <label className="decision-task" key={key}><input type="checkbox" checked={draft.checked?.includes(key) || false} onChange={e => setDraft(v => ({ ...v, checked: e.target.checked ? [...(v.checked || []), key] : (v.checked || []).filter(k => k !== key) }))} /><span>{title}</span></label>)}</section>
      <section><h3>確認到的事</h3><p className="decision-muted">有來源與日期才納入判斷；在售、開價與通勤超過 14 天要重新確認。</p>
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
  </div>;
}
