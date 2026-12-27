"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { loadMapBlocks, loadRentRecords, loadRentals, type Rentals } from './site-data';
import { areaGeometry } from './map-areas';
import RentMap, { type RentFocus, type RentShapes } from './RentMap';
import { areaKey, BUILDINGS, districtRents, FEW_RENTS, firstView, groupKey, LAYOUTS, MIN_RENTS, money, rentAnswer, rentGap, rentSteps, SAME_BUILDING_LIMIT, stepColor, WHOLE_CITY, type RentAnswer, type RentGroup, type RentRecord } from './rent-market';
import { currentOpenings, daysSince, deadlineLabel, deadlineText, isStale, openingState, type OpenBuilding, type Opening, type RentHome, type RentRange } from './rent-openings';
import { checkEligibility, CITY_RULES, LIMITS, LIMITS_SOURCES, LIMITS_YEAR, type Answers, type Verdict, type YesNo } from './rent-eligibility';
import './rent.css';

const cities = ['臺北市', '新北市', '桃園市', '新竹市', '新竹縣'];
const range = ([low, high]: RentRange) => low === high ? money(low) : `${money(low)}–${high.toLocaleString('en-US')}`;
const names = (buildings: OpenBuilding[]) => buildings.map((building) => `${building.district}${building.name}`).join('、');
const slash = (day: string) => day.replaceAll('-', '/');
const Out = ({ href, children }: { href: string; children: ReactNode }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>;

type Link = { name: string; note: string; url: string };
const cityLinks: Record<string, Link[]> = {
  臺北市: [
    { name: '臺北市安心樂租網', note: '臺北市自己蓋的社會住宅招租公告', url: 'https://rent.thurc.org.taipei/' },
    { name: '臺北市包租代管服務網', note: '看照片、約看房、業者電話', url: 'https://leasing-and-management.udd.gov.taipei/' },
  ],
  新北市: [{ name: '新北市住宅及都市更新中心', note: '新北市自己的社會住宅招租公告', url: 'https://www.nthurc.org.tw/' }],
  桃園市: [
    { name: '桃園市包租代管服務網', note: '線上看房源；沒有開放轉載，所以這裡只放連結', url: 'https://housing.tycg.gov.tw/TYRentAgent/Default' },
    { name: '桃園市包租代管業者', note: '桃園市政府第 4 期、第 5 期的業者電話；也可以打 (03) 332-4700 轉 1125、1126', url: 'https://ohd.tycg.gov.tw/cp.aspx?n=8624' },
    { name: '桃園市社會住宅招租', note: '桃園市自己的社會住宅', url: 'https://housing.tycg.gov.tw/HouseRent/Portal/Default' },
  ],
  新竹市: [{ name: '新竹市社會住宅與包租代管', note: '沒有查到公開的房源網站，要直接打給業者或都市發展處 (03) 528-5160 問', url: 'https://pip.moi.gov.tw/Publicize/Info/B5020' }],
  新竹縣: [{ name: '新竹縣社會住宅與包租代管', note: '沒有查到公開的房源網站，要直接打給業者或產業發展處 (03) 551-8101 轉 6180 問', url: 'https://pip.moi.gov.tw/Publicize/Info/B5020' }],
};
const commonLinks: Link[] = [
  { name: '住都中心第 5 期包租代管業者', note: '五個縣市的業者電話和地址；新竹市、新竹縣的第 5 期由住都中心辦理', url: 'https://www.hurc.org.tw/hurc/docDetail?uid=296&pid=257&doc_id=1779' },
  { name: '全國社會住宅查詢', note: '已完工和興建中的社會住宅', url: 'https://socialhousing.nlma.gov.tw/CPA_SocialHousing_Portal/FindHouse.aspx' },
];

const FIRST_CITY = '新北市';
export default function RentWorkspace() {
  const [data, setData] = useState<Rentals | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    loadRentals().then((loaded) => { if (!cancelled) { setData(loaded); setFailed(false); } }, () => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [attempt]);
  return (
    <section className="rent-workspace" aria-label="租房">
      <h1 className="rent-title">租房</h1>
      {data ? <RentPage data={data} />
        : failed ? <div className="rent-map rent-map-empty" role="alert"><p>租房資料沒有載入成功。<button type="button" className="rent-link" onClick={() => { setFailed(false); setAttempt((value) => value + 1); }}>再試一次</button></p></div>
          : <div className="rent-map rent-map-empty" role="status">租房資料載入中…</div>}
    </section>
  );
}

const kinds: { kind: keyof RentGroup; name: string }[] = [{ kind: 'market', name: '一般租屋' }, { kind: 'social', name: '社會住宅代管' }];
type Tab = 'rent' | 'apply' | 'check';

/** 整個畫面都是地圖；租金、可以申請的、資格放在浮在地圖上的面板，可以收起來 */
function RentPage({ data }: { data: Rentals }) {
  const { market } = data;
  const [now] = useState(() => new Date());
  const [layout, setLayout] = useState(4);
  const [building, setBuilding] = useState(0);
  const [where, setWhere] = useState(() => ({ city: FIRST_CITY, ...firstView(market, FIRST_CITY, 4, 0) }));
  /** 使用者要的車位選項。有的縣市這樣比不出來會先換另一種，但換回來時要回到原本要的 */
  const [wantedParking, setWantedParking] = useState(where.parking);
  const [focus, setFocus] = useState<RentFocus>(() => ({ city: FIRST_CITY }));
  const [kind, setKind] = useState<keyof RentGroup>('market');
  // 手機和平板先把畫面留給地圖，電腦放得下才一開始就打開
  const [open, setOpen] = useState(() => matchMedia('(min-width: 1000px)').matches);
  const [tab, setTab] = useState<Tab>('rent');
  const panelRef = useRef<HTMLElement>(null), bodyRef = useRef<HTMLDivElement>(null);
  const [shapes, setShapes] = useState<RentShapes | null | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    loadMapBlocks().then((file) => {
      const geometryOf = areaGeometry(file);
      const districts = file.district.map((shape) => ({ key: areaKey(shape.city, shape.district!), city: shape.city, district: shape.district!, title: shape.district === shape.city ? shape.city : `${shape.city}${shape.district}`, ...geometryOf(shape) }));
      if (!cancelled) setShapes({ districts, cities: file.city.map((shape) => ({ key: shape.city, rings: geometryOf(shape).rings })) });
    }).catch(() => { if (!cancelled) setShapes(null); });
    return () => { cancelled = true; };
  }, []);

  const { city, district, parking } = where;
  const chooseCity = (name: string) => {
    setWhere({ city: name, ...firstView(market, name, layout, building, wantedParking) });
    setFocus({ city: name });
  };
  const showTab = (next: Tab) => { setTab(next); if (bodyRef.current) bodyRef.current.scrollTop = 0; };
  const showOpening = (opening: Opening) => {
    setWhere((current) => ({ ...current, city: opening.city, district: opening.district }));
    setTab('apply');
    setOpen(true);
    requestAnimationFrame(() => document.getElementById(`rent-${opening.id}`)?.scrollIntoView({ block: 'start' }));
  };

  const byCity = useMemo(() => new Map(cities.map((name) => [name, currentOpenings(data.openings, data.buildings, name, now)])), [data, now]);
  const { listed, unconfirmed, ended } = byCity.get(city)!;
  const allListed = useMemo(() => [...byCity.values()].flatMap((openings) => openings.listed), [byCity]);
  const elsewhere = cities.filter((name) => name !== city).map((name) => ({ name, count: byCity.get(name)!.listed.length })).filter(({ count }) => count);
  const taking = listed.filter((opening) => openingState(opening, now) === 'open');

  const districts = Object.keys(market.summary[city]).filter((name) => name !== WHOLE_CITY && name !== city);
  const key = groupKey(layout, building, parking);
  const rents = useMemo(() => districtRents(market, key, kind), [market, key, kind]);
  // 兩種租金用同一組分界：切換時顏色變淺就是比較便宜
  const steps = useMemo(() => rentSteps(kinds.flatMap((item) => [...districtRents(market, key, item.kind).values()].map((summary) => summary[0]))), [market, key]);
  // 目前只有臺北市的房源可以逐戶列出；看其他縣市時不放，才不會擋住租金
  const homes = useMemo(() => city !== '臺北市' || isStale(data.homes, now) ? [] : data.homes.items, [data, city, now]);
  const condition = `${LAYOUTS[layout]}・${BUILDINGS[building]}・${parking ? '含車位' : '不含車位'}`;
  const answers: Record<keyof RentGroup, RentAnswer | null> = { market: rentAnswer(market, city, district, key, 'market'), social: rentAnswer(market, city, district, key, 'social') };
  const gap = rentGap(answers.market, answers.social);
  const ranked = districts.map((name) => ({ name, summary: market.summary[city][name][key]?.market })).filter((row) => row.summary && row.summary[3] >= MIN_RENTS).sort((a, b) => a.summary![0] - b.summary![0]);
  const moved = district !== WHOLE_CITY && Object.values(answers).some((answer) => answer?.scope === 'city');
  const unplaced = homes.filter((home) => home.latitude === null).length;

  return (
    <>
      {shapes ? <RentMap shapes={shapes} focus={focus} selectedKey={areaKey(city, district)} rents={rents} steps={steps} condition={condition} openings={allListed} homes={homes} now={now} panel={panelRef}
        onDistrict={(name, picked) => setWhere((current) => ({ ...current, city: name, district: picked }))} onShowOpening={showOpening} />
        : <div className="rent-map rent-map-empty" role={shapes === null ? 'alert' : 'status'}>{shapes === null ? '地圖暫時無法載入，面板裡的行政區選單和清單一樣能用。' : '地圖載入中…'}</div>}
      {rents.size > 0 && <div className="rent-legend">
        <p><b>{kinds.find((item) => item.kind === kind)!.name}・每月租金</b>（元）</p>
        <ol aria-label="顏色對照，越深越貴">{[0, ...steps].map((from, level) => <li key={from}><i style={{ background: stepColor(level, steps) }} />{!steps.length ? '全部' : level === 0 ? `<${steps[0].toLocaleString('en-US')}` : <>{from.toLocaleString('en-US')}<span>＋</span></>}</li>)}</ol>
        <p>灰色：不到 {MIN_RENTS} 筆；淡色：不到 {FEW_RENTS} 筆</p>
      </div>}
      <aside className="rent-panel" data-open={open} aria-label="租金和申請資料" ref={panelRef}>
        <button type="button" className="rent-toggle" aria-expanded={open} aria-controls="rent-body" onClick={() => setOpen(!open)}>
          <span className="rent-place"><b>{district === WHOLE_CITY ? `整個${city}` : district}</b><small>{condition}</small></span>
          <span className="rent-toggle-text">{open ? '收起' : '展開'}</span>
        </button>
        <div className="rent-figures rent-kinds" role="group" aria-label="地圖上看哪一種租金">
          {kinds.map((item) => {
            const answer = answers[item.kind];
            return <button type="button" className="rent-figure" key={item.kind} aria-pressed={kind === item.kind} onClick={() => setKind(item.kind)}>
              <span>{item.name}</span>
              {answer ? <><strong>{money(answer.summary[0])}</strong><small>{answer.scope === 'district' ? district : `整個${city}`} {answer.summary[3]} 筆{answer.few && <b>（少）</b>}</small></>
                : <><strong className="none">資料不足</strong><small>近一年不到 {MIN_RENTS} 筆</small></>}
            </button>;
          })}
        </div>
        <div className="rent-tabs" role="group" aria-label="面板內容" hidden={!open}>
          <button type="button" aria-pressed={tab === 'rent'} onClick={() => showTab('rent')}>租金</button>
          <button type="button" aria-pressed={tab === 'apply'} onClick={() => showTab('apply')}>可以申請{taking.length > 0 && <b>{taking.length}</b>}</button>
          <button type="button" aria-pressed={tab === 'check'} onClick={() => showTab('check')}>資格</button>
        </div>
        <div className="rent-body" id="rent-body" ref={bodyRef} hidden={!open}>
          <div className="rent-segment rent-cities" role="group" aria-label="想租在哪裡">
            {cities.map((name) => <button type="button" key={name} aria-pressed={city === name} onClick={() => chooseCity(name)}>{name}</button>)}
          </div>
          <section hidden={tab !== 'rent'} aria-label="租金">
            <div className="rent-filters">
              {districts.length > 0 && <label><span>行政區</span><select value={district} onChange={(event) => setWhere((current) => ({ ...current, district: event.target.value }))}><option value={WHOLE_CITY}>整個{city}</option>{districts.map((name) => <option key={name}>{name}</option>)}</select></label>}
              <label><span>格局</span><select value={layout} onChange={(event) => setLayout(Number(event.target.value))}>{LAYOUTS.map((name, index) => <option key={name} value={index}>{name}</option>)}</select></label>
              <label><span>房屋類型</span><select value={building} onChange={(event) => setBuilding(Number(event.target.value))}>{BUILDINGS.map((name, index) => <option key={name} value={index}>{name}</option>)}</select></label>
              <label><span>車位</span><select value={parking} onChange={(event) => { const wanted = Number(event.target.value); setWantedParking(wanted); setWhere((current) => ({ ...current, parking: wanted })); }}><option value={0}>不含車位</option><option value={1}>含車位</option></select></label>
            </div>
            <p className="rent-answer" role="status">{gap === null ? district === WHOLE_CITY ? '選一個行政區才比得準：這兩種房子集中在不同的區。' : `${district}有一邊的筆數不夠，沒辦法比。` : Math.abs(gap) < 500 ? '兩種租金差不多。' : gap > 0 ? <>在{district}，同樣條件的社會住宅代管每月<b>便宜約 {money(gap)}</b>。</> : <>在{district}，同樣條件的社會住宅代管每月貴約 {money(-gap)}。</>}{moved && `筆數不夠的那一邊，上面先列整個${city}的數字。`}</p>
            {kinds.some((item) => answers[item.kind]) && <p className="rent-note">{kinds.flatMap((item) => { const answer = answers[item.kind]; return answer ? [`${item.name}有一半在 ${range([answer.summary[1], answer.summary[2]])}`] : []; }).join('；')}。{Object.values(answers).some((answer) => answer?.few) && <b>標「少」的不到 {FEW_RENTS} 筆，只供參考。</b>}</p>}
            {taking.length > 0 && <p className="rent-deadline"><b>{city}現在有 {taking.length} 處社會住宅可以申請</b>，最快的 {deadlineLabel(taking[0].closesAt)} 截止。<button type="button" className="rent-link" onClick={() => showTab('apply')}>看可以申請的</button></p>}
            {ranked.length > 1 && <details className="rent-details"><summary>同樣條件，各區一般租屋比一比</summary>
              <table className="rent-table"><thead><tr><th scope="col">行政區</th><th scope="col">月租中位數</th><th scope="col">筆數</th></tr></thead><tbody>{ranked.map(({ name, summary }) => <tr key={name}><th scope="row">{name}</th><td>{money(summary![0])}</td><td>{summary![3]} 筆{summary![3] < FEW_RENTS && '（少）'}</td></tr>)}</tbody></table>
            </details>}
            <Records key={`${district}|${key}`} city={city} file={data.recordFiles[city]} district={district} match={key} />
            <p className="rent-source">租金是中位數：一半的租約比它高、一半比它低。{homes.length > 0 && <>地圖上的圓點是臺北市包租代管的房子，位置是概略的{unplaced > 0 && `；${unplaced} 戶位置未確認，只列在「可以申請」`}。</>}{slash(market.from)} 到 {slash(market.to)} 新簽的租約，不含續租和親友出租；坪數不含車位。同一棟大樓最多只算最近 {SAME_BUILDING_LIMIT} 筆，才不會被一棟的租金帶著走。房東自己出租通常不用申報，所以這裡多半是仲介或代管業者的案件。出處：<Out href={market.source.url}>{market.source.name}</Out></p>
          </section>
          <section hidden={tab !== 'apply'} aria-labelledby="rent-now">
            <h2 id="rent-now">現在可以申請的</h2>
            {listed.map((opening) => <OpeningCard key={opening.id} opening={opening} now={now} />)}
            {unconfirmed.length > 0 && <p className="rent-note">官網標示招租中，但<b>截止日未確認</b>：{names(unconfirmed)}。<Out href={data.buildings.source.url}>到官網看公告</Out></p>}
            {ended.length > 0 && <p className="rent-note">{names(ended)}的公告已經截止，但官網還標示招租中，能不能申請<Out href={data.buildings.source.url}>請看官網</Out>。</p>}
            {!listed.length && !unconfirmed.length && !ended.length && <p className="rent-note">住都中心目前沒有在{city}招租的社會住宅（{slash(data.buildings.fetchedAt)} 查詢）。{elsewhere.map(({ name, count }) => <button type="button" className="rent-link" key={name} onClick={() => chooseCity(name)}>{name}有 {count} 處，去看看</button>)}</p>}
            {city === '臺北市' && <Homes homes={data.homes.items} fetchedAt={data.homes.fetchedAt} source={data.homes.source} stale={isStale(data.homes, now)} age={daysSince(data.homes.fetchedAt, now)} />}
            <h3>其他官方管道</h3>
            <ul className="rent-links">{[...cityLinks[city], ...commonLinks].map((link) => <li key={link.url}><Out href={link.url}>{link.name}</Out><span>{link.note}</span></li>)}</ul>
          </section>
          <div hidden={tab !== 'check'}><Eligibility city={city} level2Below={listed[0]?.level2Below ?? null} thisYear={now.getFullYear()} /></div>
        </div>
      </aside>
    </>
  );
}

function OpeningCard({ opening, now }: { opening: Opening; now: Date }) {
  const before = openingState(opening, now) === 'before';
  const deadline = deadlineText(opening.closesAt, now);
  const people = opening.rooms.map((room) => `${room.name} ${room.minPeople} 人以上`).join('、');
  return (
    <article className="rent-card" id={`rent-${opening.id}`}>
      <header>
        <div><small>{opening.district}・{opening.address}</small><h3>{opening.name}</h3></div>
        <span className={`rent-badge ${!before && deadline.soon ? 'soon' : ''}`}>{before ? `${slash(opening.opensAt.slice(0, 10))} 開放` : deadline.text}</span>
      </header>
      <p className="rent-dates"><strong>{deadlineLabel(opening.closesAt)} 截止</strong>{opening.drawDate && <span>{slash(opening.drawDate)} 抽籤</span>}{opening.moveInFrom && <span>最快 {slash(opening.moveInFrom)} 入住</span>}{opening.waitlist && <span>排候補</span>}</p>
      <table className="rent-table">
        <thead><tr><th scope="col">房型</th><th scope="col">一般家庭月租</th><th scope="col">有低收或中低收證明</th></tr></thead>
        <tbody>{opening.rooms.map((room) => <tr key={room.name}>
          <th scope="row">{room.name}<small>{room.units && <span>{room.units} 戶</span>}<span>{room.area[0] === room.area[1] ? room.area[0] : `${room.area[0]}–${room.area[1]}`} 坪</span></small></th>
          <td>{range([room.rent.level2[0], room.rent.level3[1]])}</td>
          <td>{range(room.rent.level1)}</td>
        </tr>)}</tbody>
      </table>
      <p className="rent-note">月租已含管理費、不含車位。{people}才能申請。{opening.notes.join('')}</p>
      <footer><Out href={opening.applyUrl}>去官網申請</Out><Out href={opening.source.url}>看公告須知（PDF）</Out></footer>
    </article>
  );
}

function Homes({ homes, fetchedAt, source, stale, age }: { homes: RentHome[]; fetchedAt: string; source: { name: string; url: string }; stale: boolean; age: number }) {
  const [all, setAll] = useState(false);
  if (stale) return <><h3>臺北市包租代管</h3><p className="rent-note">上次更新是 {slash(fetchedAt)}，房子很可能已經租出，所以不列出來。<Out href={source.url}>到官網看現在的房源</Out></p></>;
  return (
    <>
      <h3>臺北市包租代管・招租中 {homes.length} 戶</h3>
      <p className="rent-note">房東委託給臺北市政府合作的業者出租。{age > 0 ? `這是 ${age} 天前（${slash(fetchedAt)}）的房源，` : `${slash(fetchedAt)} 更新，`}可能已經租出，以官網為準。</p>
      <ul className="rent-homes">{(all ? homes : homes.slice(0, 6)).map((home) => <li key={home.id}><Out href={home.url}>
        <strong>{money(home.rent)}</strong><span>{home.district}{home.road && `・${home.road}`}</span><small>{home.layout}・{home.building}{home.area && `・${home.area} 坪`}・{slash(home.postedAt)} 刊登</small>
      </Out></li>)}</ul>
      {homes.length > 6 && <button type="button" className="rent-more" onClick={() => setAll(!all)}>{all ? '收起' : `再看 ${homes.length - 6} 戶`}</button>}
      <p className="rent-source">房源出處：<Out href={source.url}>{source.name}</Out></p>
    </>
  );
}

function Records({ city, file, district, match }: { city: string; file: string; district: string; match: string }) {
  const [open, setOpen] = useState(false);
  const [records, setRecords] = useState<Record<string, RentRecord[]> | null>(null);
  const [failed, setFailed] = useState(false);
  const [limit, setLimit] = useState(10);
  useEffect(() => {
    if (!open || records || failed) return;
    let cancelled = false;
    loadRentRecords(file).then((loaded) => { if (!cancelled) setRecords(loaded); }, () => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [open, records, failed, file]);
  const rows = useMemo(() => Object.entries(records ?? {}).filter(([name]) => district === WHOLE_CITY || name === district)
    .flatMap(([name, list]) => list.map((record) => ({ name, record }))).filter(({ record }) => groupKey(record[1], record[2], record[3]) === match)
    .sort((a, b) => b.record[0].localeCompare(a.record[0])), [records, district, match]);
  return (
    <details className="rent-details" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>看一般租屋的最近租約</summary>
      {failed ? <p className="rent-note" role="alert">租約沒有載入成功。<button type="button" className="rent-link" onClick={() => setFailed(false)}>再試一次</button></p>
        : !records ? <p className="rent-note" role="status">載入中…</p>
        : !rows.length ? <p className="rent-note">近一年沒有這種條件的一般租約。</p>
        : <><table className="rent-table"><thead><tr><th scope="col">簽約日</th><th scope="col">位置</th><th scope="col">月租</th></tr></thead><tbody>{rows.slice(0, limit).map(({ name, record: [date, , , , rent, area, floor, road, flags] }, index) => <tr key={index}>
          <th scope="row">{slash(date)}</th><td>{name !== city && name}{road ?? ''}<small>{[floor && `${floor} 樓`, area ? `${area} 坪` : '坪數未確認', (flags & 1) > 0 && '附傢俱', (flags & 2) > 0 && '含管理費', (flags & 4) > 0 && '同一棟較早的約，沒有計入中位數'].filter(Boolean).join('・')}</small></td><td>{money(rent)}</td>
        </tr>)}</tbody></table>
        {rows.length > limit && <button type="button" className="rent-more" onClick={() => setLimit(limit + 20)}>再看 20 筆（共 {rows.length} 筆）</button>}</>}
    </details>
  );
}

const verdictText: Record<Verdict, string> = { likely: '大致符合', unlikely: '可能不符合', incomplete: '還不能判斷' };
const emptyAnswers: Answers = { people: 1, income: null, ownsHome: '', overAssets: '', certificate: false };

function Eligibility({ city, level2Below, thisYear }: { city: string; level2Below: number | null; thisYear: number }) {
  const [answers, setAnswers] = useState(emptyAnswers);
  const limit = LIMITS[city];
  const wan = (value: number) => `${(value / 10_000).toLocaleString('en-US')} 萬`;
  const result = checkEligibility(city, answers, level2Below);
  const started = answers.income !== null || answers.ownsHome !== '' || answers.overAssets !== '';
  const change = (next: Partial<Answers>) => setAnswers((current) => ({ ...current, ...next }));
  const choice = (name: 'ownsHome' | 'overAssets', legend: string) => (
    <fieldset><legend>{legend}</legend><div className="rent-segment">{(['no', 'yes'] as YesNo[]).map((value) => <button type="button" key={value} aria-pressed={answers[name] === value} onClick={() => change({ [name]: value })}>{value === 'no' ? '沒有' : '有'}</button>)}</div></fieldset>
  );
  return (
    <section aria-labelledby="rent-check">
      <h2 id="rent-check">我符不符合資格</h2>
      <p className="rent-note">用{city}的標準粗估。填的內容只在你的裝置上計算，不會上傳，也不會存起來。</p>
      <div className="rent-form">
        <label><span>家裡幾個人（你、配偶、同戶籍的長輩和小孩）</span><select value={answers.people} onChange={(event) => change({ people: Number(event.target.value) })}>{Array.from({ length: 10 }, (_, index) => <option key={index} value={index + 1}>{index + 1} 人</option>)}</select></label>
        <label><span>全家一年所得（看最近一年的報稅所得）</span><span className="rent-input"><input type="number" inputMode="decimal" min={0} step={1} placeholder="例如 90" value={answers.income === null ? '' : answers.income / 10_000} onChange={(event) => change({ income: event.target.value === '' ? null : Math.max(0, Number(event.target.value) * 10_000) })} />萬元</span></label>
        {choice('ownsHome', `家人在${limit.homes}有房子嗎？`)}
        {choice('overAssets', `存款和投資有 ${wan(limit.movable)}以上，或房屋土地有 ${wan(limit.property)}以上嗎？`)}
        <label className="rent-check"><input type="checkbox" checked={answers.certificate} onChange={(event) => change({ certificate: event.target.checked })} />有低收入戶或中低收入戶證明</label>
      </div>
      <div className="rent-verdicts" role="status">
        {started ? <>
          <div className="rent-figures">
            {([['社會住宅', result.social], ['包租代管', result.managed]] as const).map(([name, verdict]) => <div className={`rent-figure ${verdict}`} key={name}><span>{name}</span><strong>{verdictText[verdict]}</strong></div>)}
          </div>
          {result.monthly !== null && result.monthly <= limit.monthly && <p>平均每人每月 {money(result.monthly)}，{city}上限是 {money(limit.monthly)}。</p>}
          {result.reasons.map((reason) => <p key={reason}>{reason}</p>)}
          {result.managed !== 'unlikely' && CITY_RULES[city] && <p><b>包租代管還要注意：</b>{CITY_RULES[city].text}</p>}
          {result.missing.length > 0 && result.social !== 'unlikely' && <p>還沒填：{result.missing.join('、')}。</p>}
          {result.level && <p>租金大約是第 {result.level} 級{result.level === 1 ? '，也就是「可以申請」裡最便宜的那一欄。' : result.level === 2 ? '，接近「可以申請」裡「一般家庭月租」比較低的那一頭。' : '，接近「可以申請」裡「一般家庭月租」比較高的那一頭。'}</p>}
        </> : <p>填完就會告訴你大致符不符合。</p>}
      </div>
      <p className="rent-source">這是粗估，最後以官方審查為準。社會住宅還要在當地設籍、就學或就業，家人在哪些縣市不能有房子，也以那一次的招租公告為準。包租代管不用設籍在當地，用的是內政部的全國規則。兩種都不能同時領其他住宅補貼（包租代管可以請業者協助申請 300 億租金補貼）；警察、消防等身分有例外。{city === '新北市' && '新北市政府有沒有另外加條件未確認，請問業者。'}{thisYear > LIMITS_YEAR && <b>這是 {LIMITS_YEAR} 年的標準，今年的可能已經調整。</b>}依據：{[...Object.values(LIMITS_SOURCES), ...(CITY_RULES[city] ? [CITY_RULES[city].source] : [])].map((source, index) => <span key={source.url}>{index > 0 && '、'}<Out href={source.url}>{source.name}</Out></span>)}</p>
    </section>
  );
}
