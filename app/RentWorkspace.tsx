"use client";

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { loadRentRecords, loadRentals, type Rentals } from './site-data';
import { BUILDINGS, FEW_RENTS, firstView, groupKey, LAYOUTS, MIN_RENTS, money, rentAnswer, rentGap, WHOLE_CITY, type RentAnswer, type RentRecord } from './rent-market';
import { currentOpenings, daysSince, deadlineLabel, deadlineText, isStale, openingState, type OpenBuilding, type Opening, type RentHome, type RentRange } from './rent-openings';
import { checkEligibility, LIMITS, LIMITS_SOURCES, LIMITS_YEAR, type Answers, type Verdict, type YesNo } from './rent-eligibility';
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
    { name: '桃園市社會住宅招租', note: '桃園市自己的社會住宅', url: 'https://housing.tycg.gov.tw/HouseRent/Portal/Default' },
  ],
  新竹市: [], 新竹縣: [],
};
const commonLinks: Link[] = [
  { name: '包租代管業者名單', note: '沒有房源網站的縣市，直接打給業者問', url: 'https://www.hurc.org.tw/hurc/list?uid=296&pid=257' },
  { name: '全國社會住宅查詢', note: '已完工和興建中的社會住宅', url: 'https://socialhousing.nlma.gov.tw/CPA_SocialHousing_Portal/FindHouse.aspx' },
];

export default function RentWorkspace() {
  const [data, setData] = useState<Rentals | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [city, setCity] = useState('新北市');
  useEffect(() => {
    let cancelled = false;
    loadRentals().then((loaded) => { if (!cancelled) { setData(loaded); setFailed(false); } }, () => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [attempt]);
  return (
    <section className="rent-workspace" aria-label="租房">
      <header className="rent-intro">
        <h1>租房</h1>
        <p>先看現在能申請的，再看租金行情，最後粗估自己符不符合資格。</p>
        <div className="rent-segment" role="group" aria-label="想租在哪裡">
          {cities.map((name) => <button type="button" key={name} aria-pressed={city === name} onClick={() => setCity(name)}>{name}</button>)}
        </div>
      </header>
      {data ? <RentContent data={data} city={city} onCity={setCity} />
        : failed ? <p className="rent-empty" role="alert">租房資料沒有載入成功。<button type="button" onClick={() => { setFailed(false); setAttempt((value) => value + 1); }}>再試一次</button></p>
        : <p className="rent-empty" role="status">租房資料載入中…</p>}
    </section>
  );
}

function RentContent({ data, city, onCity }: { data: Rentals; city: string; onCity: (city: string) => void }) {
  const [now] = useState(() => new Date());
  const { listed, unconfirmed, ended } = useMemo(() => currentOpenings(data.openings, data.buildings, city, now), [data, city, now]);
  const elsewhere = cities.filter((name) => name !== city).map((name) => ({ name, count: currentOpenings(data.openings, data.buildings, name, now).listed.length })).filter(({ count }) => count);
  const level2Below = listed[0]?.level2Below ?? null;
  return (
    <>
      <section className="rent-section" aria-labelledby="rent-now">
        <h2 id="rent-now">現在可以申請的</h2>
        {listed.map((opening) => <OpeningCard key={opening.id} opening={opening} now={now} />)}
        {unconfirmed.length > 0 && <p className="rent-note">官網標示招租中，但<b>截止日未確認</b>：{names(unconfirmed)}。<Out href={data.buildings.source.url}>到官網看公告</Out></p>}
        {ended.length > 0 && <p className="rent-note">{names(ended)}的公告已經截止，但官網還標示招租中，能不能申請<Out href={data.buildings.source.url}>請看官網</Out>。</p>}
        {!listed.length && !unconfirmed.length && !ended.length && <p className="rent-note">住都中心目前沒有在{city}招租的社會住宅（{slash(data.buildings.fetchedAt)} 查詢）。{elsewhere.map(({ name, count }) => <button type="button" className="rent-link" key={name} onClick={() => onCity(name)}>{name}有 {count} 處，去看看</button>)}</p>}
        {city === '臺北市' && <Homes homes={data.homes.items} fetchedAt={data.homes.fetchedAt} source={data.homes.source} stale={isStale(data.homes, now)} age={daysSince(data.homes.fetchedAt, now)} />}
        <h3>其他官方管道</h3>
        <ul className="rent-links">{[...cityLinks[city], ...commonLinks].map((link) => <li key={link.url}><Out href={link.url}>{link.name}</Out><span>{link.note}</span></li>)}</ul>
      </section>
      <Market key={city} data={data} city={city} />
      <Eligibility city={city} level2Below={level2Below} thisYear={now.getFullYear()} />
    </>
  );
}

function OpeningCard({ opening, now }: { opening: Opening; now: Date }) {
  const before = openingState(opening, now) === 'before';
  const deadline = deadlineText(opening.closesAt, now);
  const people = opening.rooms.map((room) => `${room.name} ${room.minPeople} 人以上`).join('、');
  return (
    <article className="rent-card">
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

function Market({ data, city }: { data: Rentals; city: string }) {
  const { market } = data;
  const districts = Object.keys(market.summary[city]).filter((name) => name !== WHOLE_CITY && name !== city);
  const [start] = useState(() => firstView(market, city, 4, 0));
  const [district, setDistrict] = useState(start.district);
  const [layout, setLayout] = useState(4);
  const [building, setBuilding] = useState(0);
  const [parking, setParking] = useState(start.parking);
  const key = groupKey(layout, building, parking);
  const general = rentAnswer(market, city, district, key, 'market');
  const social = rentAnswer(market, city, district, key, 'social');
  const gap = rentGap(general, social);
  const place = (answer: RentAnswer) => answer.scope === 'district' ? district : `整個${city}`;
  const ranked = districts.map((name) => ({ name, summary: market.summary[city][name][key]?.market })).filter((row) => row.summary && row.summary[3] >= MIN_RENTS).sort((a, b) => a.summary![0] - b.summary![0]);
  const box = (title: string, answer: RentAnswer | null) => (
    <div className="rent-figure">
      <span>{title}</span>
      {answer ? <><strong>{money(answer.summary[0])}</strong><small>一半的租約在 {range([answer.summary[1], answer.summary[2]])}</small><small>{place(answer)} {answer.summary[3]} 筆{answer.few && <b>・筆數少，只供參考</b>}</small></>
        : <><strong className="none">資料不足</strong><small>近一年不到 {MIN_RENTS} 筆</small></>}
    </div>
  );
  const moved = district !== WHOLE_CITY && [general, social].some((answer) => answer?.scope === 'city');
  return (
    <section className="rent-section" aria-labelledby="rent-market">
      <h2 id="rent-market">租金行情</h2>
      <div className="rent-filters">
        {districts.length > 0 && <label><span>行政區</span><select value={district} onChange={(event) => setDistrict(event.target.value)}><option value={WHOLE_CITY}>整個{city}</option>{districts.map((name) => <option key={name}>{name}</option>)}</select></label>}
        <label><span>格局</span><select value={layout} onChange={(event) => setLayout(Number(event.target.value))}>{LAYOUTS.map((name, index) => <option key={name} value={index}>{name}</option>)}</select></label>
        <label><span>房屋類型</span><select value={building} onChange={(event) => setBuilding(Number(event.target.value))}>{BUILDINGS.map((name, index) => <option key={name} value={index}>{name}</option>)}</select></label>
        <label><span>車位</span><select value={parking} onChange={(event) => setParking(Number(event.target.value))}><option value={0}>不含車位</option><option value={1}>含車位</option></select></label>
      </div>
      <div className="rent-figures">{box('一般租屋', general)}{box('社會住宅代管', social)}</div>
      <p className="rent-answer" role="status">{gap === null ? district === WHOLE_CITY ? '選一個行政區才比得準：這兩種房子集中在不同的區。' : `${district}有一邊的筆數不夠，沒辦法比。` : Math.abs(gap) < 500 ? '兩種租金差不多。' : gap > 0 ? <>在{district}，同樣條件的社會住宅代管每月<b>便宜約 {money(gap)}</b>。</> : <>在{district}，同樣條件的社會住宅代管每月貴約 {money(-gap)}。</>}{moved && `筆數不夠的那一邊，上面先列整個${city}的數字。`}</p>
      {ranked.length > 1 && <details className="rent-details"><summary>同樣條件，各區一般租屋比一比</summary>
        <table className="rent-table"><thead><tr><th scope="col">行政區</th><th scope="col">月租中位數</th><th scope="col">筆數</th></tr></thead><tbody>{ranked.map(({ name, summary }) => <tr key={name}><th scope="row">{name}</th><td>{money(summary![0])}</td><td>{summary![3]} 筆{summary![3] < FEW_RENTS && '（少）'}</td></tr>)}</tbody></table>
      </details>}
      <Records key={`${district}|${key}`} city={city} file={data.recordFiles[city]} district={district} match={key} />
      <p className="rent-source">{slash(market.from)} 到 {slash(market.to)} 新簽的租約，不含續租和親友出租；坪數不含車位。房東自己出租通常不用申報，所以這裡多半是仲介或代管業者的案件。出處：<Out href={market.source.url}>{market.source.name}</Out></p>
    </section>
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
          <th scope="row">{slash(date)}</th><td>{name !== city && name}{road ?? ''}<small>{[floor && `${floor} 樓`, area ? `${area} 坪` : '坪數未確認', (flags & 1) > 0 && '附傢俱', (flags & 2) > 0 && '含管理費'].filter(Boolean).join('・')}</small></td><td>{money(rent)}</td>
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
    <section className="rent-section" aria-labelledby="rent-check">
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
          {result.missing.length > 0 && result.social !== 'unlikely' && <p>還沒填：{result.missing.join('、')}。</p>}
          {result.level && <p>租金大約是第 {result.level} 級{result.level === 1 ? '，也就是上面最便宜的那一欄。' : result.level === 2 ? '，接近上面「一般家庭月租」比較低的那一頭。' : '，接近上面「一般家庭月租」比較高的那一頭。'}</p>}
        </> : <p>填完就會告訴你大致符不符合。</p>}
      </div>
      <p className="rent-source">這是粗估，最後以官方審查為準。社會住宅還要在當地設籍、就學或就業，而且不能同時領其他住宅補貼；警察、消防等身分有例外。{city !== '臺北市' && '包租代管的規則取自臺北市的官方說明，其他縣市請向業者確認。'}{thisYear > LIMITS_YEAR && <b>這是 {LIMITS_YEAR} 年的標準，今年的可能已經調整。</b>}依據：{Object.values(LIMITS_SOURCES).map((source, index) => <span key={source.url}>{index > 0 && '、'}<Out href={source.url}>{source.name}</Out></span>)}</p>
    </section>
  );
}
