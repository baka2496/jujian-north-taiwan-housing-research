"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { loadMapBlocks, loadRentRecords, loadRentals, type Rentals } from './site-data';
import { areaGeometry } from './map-areas';
import { PhotoThumb, RentPhotos } from './RentPhotos';
import RentMap, { type RentScene, type RentShapes } from './RentMap';
import { BackArrow, CityPicture, CoinPicture, CoinsPicture, DownArrow, HousePicture, NextArrow, NoPicture, PaperPicture, PeoplePicture, PhoneMark, PhonePicture, RoomPicture, TowerPicture, UnsurePicture, UpArrow, YesPicture } from './rent-icons';
import { areaKey, BUILDINGS, districtRents, FEW_RENTS, groupKey, LAYOUTS, MIN_RENTS, money, rentAnswer, rentGap, rentSteps, SAME_BUILDING_LIMIT, stepColor, WHOLE_CITY, type RentRecord } from './rent-market';
import { buildingPage, currentOpenings, daysSince, deadlineLabel, deadlineText, highestRent, HOUSING_CENTRE, isStale, openingState, spokenPhone, telLink, type HomeDetail, type OpenBuilding, type Opening, type RentRange } from './rent-openings';
import { MANAGED_FORM, type ManagedCity } from './rent-managed';
import { CITY_COLORS, commonCondition, districtRanking, homePlace, openingPlace, placePhotos, placesFor, ROOM_CHOICES, roomName, roomText, shownRoom, usualRent, withRoomPictures, type Place } from './rent-places';
import { checkEligibility, CITY_RULES, incomeBands, LIMITS, LIMITS_SOURCES, LIMITS_YEAR, type Answers, type Verdict, type YesNo } from './rent-eligibility';
import './rent.css';

const cities = ['臺北市', '新北市', '桃園市', '新竹市', '新竹縣'];
const range = ([low, high]: RentRange) => low === high ? money(low) : `${money(low)}–${high.toLocaleString('en-US')}`;
const names = (buildings: OpenBuilding[]) => buildings.map((building) => `${building.district}${building.name}`).join('、');
const slash = (day: string) => day.replaceAll('-', '/');
const Out = ({ href, children }: { href: string; children: ReactNode }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>;

type Link = { name: string; note: string; url: string };
const cityLinks: Record<string, Link[]> = {
  臺北市: [
    { name: '臺北市社宅統一登記平台', note: '登記一次，有新的招租會通知你', url: 'https://uni-one.thurc.org.taipei/' },
    { name: '臺北市安心樂租網', note: '臺北市自己蓋的社會住宅招租公告', url: 'https://rent.thurc.org.taipei/' },
    { name: '臺北市包租代管服務網', note: '約看房、業者電話', url: 'https://leasing-and-management.udd.gov.taipei/' },
  ],
  新北市: [{ name: '新北市住宅及都市更新中心', note: '新北市自己的社會住宅招租公告', url: 'https://www.nthurc.org.tw/' }],
  桃園市: [
    { name: '桃園市包租代管服務網', note: '線上看房源；沒有開放轉載，所以這裡只放連結', url: 'https://housing.tycg.gov.tw/TYRentAgent/Default' },
    { name: '桃園市包租代管業者', note: '桃園市政府第 4 期、第 5 期的業者電話；也可以打 (03) 332-4700 轉 1125、1126', url: 'https://ohd.tycg.gov.tw/cp.aspx?n=8624' },
    { name: '桃園市社會住宅招租', note: '桃園市自己的社會住宅', url: 'https://www.tyhurc.org.tw/TaoyuanColiving/portal/Index' },
  ],
  新竹市: [{ name: '新竹市社會住宅與包租代管', note: '沒有查到公開的房源網站，要直接打給業者或都市發展處 (03) 528-5160 問', url: 'https://pip.moi.gov.tw/Publicize/Info/B5020' }],
  新竹縣: [{ name: '新竹縣社會住宅與包租代管', note: '沒有查到公開的房源網站，要直接打給業者或產業發展處 (03) 551-8101 轉 6180 問', url: 'https://pip.moi.gov.tw/Publicize/Info/B5020' }],
};
const commonLinks: Link[] = [
  { name: '住都中心第 5 期包租代管業者', note: '五個縣市的業者電話和地址；新竹市、新竹縣的第 5 期由住都中心辦理', url: 'https://www.hurc.org.tw/hurc/docDetail?uid=296&pid=257&doc_id=1779' },
  { name: '全國社會住宅查詢', note: '已完工和興建中的社會住宅', url: 'https://socialhousing.nlma.gov.tw/CPA_SocialHousing_Portal/FindHouse.aspx' },
];

/** 官方房源沒有開放轉載、或根本沒有網站的縣市，直接給一個可以按的下一步 */
const askHere: Record<string, { text: string; note: string; url: string }> = {
  臺北市: { text: '到官網看房子', note: '臺北市包租代管服務網', url: 'https://leasing-and-management.udd.gov.taipei/' },
  新北市: { text: '到官網看招租', note: '新北市住宅及都市更新中心', url: 'https://www.nthurc.org.tw/' },
  桃園市: { text: '到官網看房子', note: '桃園市包租代管服務網', url: 'https://housing.tycg.gov.tw/TYRentAgent/Default' },
  新竹市: { text: '打電話問 (03) 528-5160', note: '新竹市都市發展處；沒有查到公開的房源網站', url: 'tel:+88635285160' },
  新竹縣: { text: '打電話問 (03) 551-8101 轉 6180', note: '新竹縣產業發展處；沒有查到公開的房源網站', url: 'tel:+88635518101,6180' },
};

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

/**
 * 2026-12 使用者：「我覺得用起來很不直覺，不知道到底在幹嘛」「我需要一個連三歲小孩都會用的UIUX」。
 * 一次只問一件事，用大圖示按鈕選：住哪裡 → 幾個房間 → 看房子。地圖只畫那一步要看的東西，細節收起來，想看再打開。
 */
type Step = 'where' | 'rooms' | 'see' | 'apply' | 'check' | 'managed';
type Show = 'homes' | 'areas';
type View = { step: Step; city: string; layout: number; show: Show | null; district: string; place: string | null; only: string[] | null };
const FIRST: View = { step: 'where', city: '', layout: 4, show: null, district: WHOLE_CITY, place: null, only: null };
/** 每一步都記在瀏覽器的「上一頁」裡，手機往回滑就是回上一步；只記按了什麼，不記所得 */
const savedView = (): View => {
  const saved = (window.history.state as { rent?: View } | null)?.rent;
  return saved && cities.includes(saved.city) && LAYOUTS[saved.layout] ? { ...FIRST, ...saved } : FIRST;
};

function RentPage({ data }: { data: Rentals }) {
  const { market } = data;
  const [now] = useState(() => new Date());
  const [view, setView] = useState(savedView);
  const [custom, setCustom] = useState<{ of: string; building: number; parking: number } | null>(null);
  const [open, setOpen] = useState(true);
  const panelRef = useRef<HTMLElement>(null), headRef = useRef<HTMLHeadingElement>(null), bodyRef = useRef<HTMLDivElement>(null);
  const [shapes, setShapes] = useState<RentShapes | null | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    loadMapBlocks().then((file) => {
      const geometryOf = areaGeometry(file);
      const districts = file.district.map((shape) => ({ key: areaKey(shape.city, shape.district!), city: shape.city, district: shape.district!, title: shape.district === shape.city ? shape.city : `${shape.city}${shape.district}`, ...geometryOf(shape) }));
      if (!cancelled) setShapes({ districts, cities: file.city.map((shape) => { const { rings, anchor } = geometryOf(shape); return { key: shape.city, rings, anchor }; }) });
    }).catch(() => { if (!cancelled) setShapes(null); });
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    const follow = () => setView(savedView());
    window.addEventListener('popstate', follow);
    return () => window.removeEventListener('popstate', follow);
  }, []);
  /** 換一步就多一個「上一頁」；同一步裡換一區、換地圖只是更新，不用按很多次才回得去 */
  const go = (patch: Partial<View>) => {
    const next = { ...view, ...patch }, newStep = 'step' in patch || 'place' in patch;
    window.history[newStep ? 'pushState' : 'replaceState']({ rent: next }, '');
    setView(next);
    setOpen(true);
  };

  const { city, layout, district } = view;
  const stepKey = `${view.step}|${view.place}`, shownStep = useRef(stepKey);
  useEffect(() => {
    if (shownStep.current === stepKey) return;
    shownStep.current = stepKey;
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
    headRef.current?.focus({ preventScroll: true });
  }, [stepKey]);

  const byCity = useMemo(() => new Map(cities.map((name) => [name, currentOpenings(data.openings, data.buildings, name, now)])), [data, now]);
  const stale = isStale(data.homes, now);
  const places = useMemo(() => [...[...byCity.values()].flatMap(({ listed }) => listed).map((opening) => withRoomPictures(openingPlace(opening), data.buildings.items)), ...(stale ? [] : data.homes.items).map(homePlace)], [byCity, data, stale]);
  const { shown, matched } = useMemo(() => placesFor(places, city, layout), [places, city, layout]);
  const place = shown.find(({ id }) => id === view.place) ?? null;
  // 停在申請準備頁時招租剛好截止：回到清單
  const step: Step = view.step === 'apply' && !place?.opening ? 'see' : view.step;
  const only = useMemo(() => view.only?.filter((id) => shown.some((item) => item.id === id)) ?? [], [view.only, shown]);
  const listed = only.length ? shown.filter(({ id }) => only.includes(id)) : shown;
  const show: Show = shown.length ? view.show ?? 'homes' : 'areas';

  const of = `${city}|${layout}`;
  const { building, parking } = custom?.of === of ? custom : commonCondition(market, city, layout);
  const key = groupKey(layout, building, parking);
  const condition = `${BUILDINGS[building]}・${parking ? '含車位' : '不含車位'}`;
  const rents = useMemo(() => districtRents(market, key, 'market'), [market, key]);
  const ranked = useMemo(() => districtRanking(market, city, key), [market, city, key]);
  const steps = useMemo(() => rentSteps(ranked.map(({ summary }) => summary[0])), [ranked]);
  const answer = city ? rentAnswer(market, city, district, key, 'market') : null;

  const pins = useMemo(() => shown.flatMap((item) => {
    if (item.latitude === null || item.longitude === null) return [];
    const text = rentText(item, layout);
    return [{ id: item.id, point: [item.latitude, item.longitude] as [number, number], text, label: `${item.district}${item.title}，一個月 ${text}${item.home ? '，概略位置' : ''}` }];
  }), [shown, layout]);
  const scene = useMemo((): RentScene => {
    if (step === 'where') return { kind: 'cities' };
    if (step !== 'see' && step !== 'apply' && !(step === 'managed' && view.place)) return { kind: 'city', city };
    return show === 'homes' || view.place ? { kind: 'homes', city, pins, selected: view.place, only } : { kind: 'areas', city, rents, steps, district };
  }, [step, city, show, pins, view.place, only, rents, steps, district]);

  const title = step === 'where' ? '你想住在哪裡？' : step === 'rooms' ? '你要幾個房間？' : step === 'check' ? '我能申請嗎？' : step === 'managed' ? '包租代管怎麼租？' : step === 'apply' ? `申請${place!.title}` : place ? place.title : `${city}・${roomName(layout)}`;
  const chooseCity = (name: string) => go({ step: 'rooms', city: name, show: null, district: WHOLE_CITY, place: null, only: null });
  const chooseRooms = (next: number) => go({ step: 'see', layout: next, show: null, district: WHOLE_CITY, place: null, only: null });
  const here = byCity.get(city), elsewhere = cities.filter((name) => name !== city).map((name) => ({ name, count: places.filter((item) => item.city === name).length })).filter(({ count }) => count);
  const widest = ranked.at(-1)?.summary[0] ?? 1;

  return (
    <>
      {shapes ? <RentMap shapes={shapes} scene={scene} panel={panelRef} onCity={chooseCity}
        onDistrict={(_, name) => go({ show: 'areas', district: name === city ? WHOLE_CITY : name })}
        onHomes={(ids) => go(ids.length === 1 ? { place: ids[0] } : { place: null, only: ids, show: 'homes' })} />
        : <div className="rent-map rent-map-empty" role={shapes === null ? 'alert' : 'status'}>{shapes === null ? '地圖暫時無法載入，用按鈕選一樣可以找房子。' : '地圖載入中…'}</div>}
      {scene.kind === 'areas' && steps.length > 0 && <div className="rent-legend" role="img" aria-label="地圖顏色越深，租金越貴；灰色是資料不足">
        <span>便宜</span>{[0, ...steps].map((from, level) => <i key={from} style={{ background: stepColor(level, steps) }} />)}<span>貴</span>
      </div>}
      <aside className="rent-panel" data-open={open} data-step={step} aria-label="找租房" ref={panelRef}>
        <header className="rent-head">
          {step !== 'where' && <button type="button" className="rent-round" aria-label="回上一步" onClick={() => window.history.back()}><BackArrow /></button>}
          <h2 ref={headRef} tabIndex={-1}>{title}</h2>
          <button type="button" className="rent-round rent-toggle" aria-expanded={open} aria-controls="rent-body" aria-label={open ? '收起，看大地圖' : '打開'} onClick={() => setOpen(!open)}>{open ? <DownArrow /> : <UpArrow />}</button>
        </header>
        <div className="rent-body" id="rent-body" ref={bodyRef} hidden={!open}>
          {step === 'where' && <div className="rent-picks rent-picks-city">{cities.map((name) => <button type="button" className="rent-pick" key={name} onClick={() => chooseCity(name)}><CityPicture rings={shapes?.cities.find((item) => item.key === name)?.rings} color={CITY_COLORS[name]} /><b>{name}</b></button>)}</div>}
          {step === 'rooms' && <div className="rent-picks">{ROOM_CHOICES.map((choice) => <button type="button" className="rent-pick" key={choice.layout} onClick={() => chooseRooms(choice.layout)}><RoomPicture layout={choice.layout} /><b>{choice.name}</b><small>{choice.note}</small></button>)}</div>}
          {step === 'see' && place && <PlaceDetail key={place.id} place={place} layout={layout} now={now} usual={usualRent(market, place, shownRoom(place, layout).layouts[0])} homes={data.homes} onApply={() => go({ step: 'apply' })} onCheck={() => go({ step: 'check' })} onManaged={() => go({ step: 'managed' })} />}
          {step === 'apply' && place?.opening && <ApplyGuide opening={place.opening} now={now} />}
          {step === 'managed' && <ManagedGuide city={city} layout={layout} managed={data.managed[city]} home={place?.home} />}
          {step === 'see' && !place && <>
            <div className="rent-hero" role="status">
              {answer ? <><p>{answer.scope === 'district' ? district : `整個${city}`}，{roomName(layout)}一個月大概</p><strong>{money(answer.summary[0])}</strong><small>{condition}{answer.few && <b>・租約少，只供參考</b>}{district !== WHOLE_CITY && answer.scope === 'city' && <b>・{district}資料不足，先看整個{city}</b>}</small></>
                : <><p>{city}的{roomName(layout)}</p><strong className="none">資料不足</strong><small>近一年不到 {MIN_RENTS} 筆租約</small></>}
            </div>
            {shown.length > 0 && <div className="rent-switch" role="group" aria-label="地圖要看什麼">
              <button type="button" aria-pressed={show === 'homes'} onClick={() => go({ show: 'homes', only: null })}><HousePicture />看房子</button>
              <button type="button" aria-pressed={show === 'areas'} onClick={() => go({ show: 'areas', only: null })}><CoinPicture />哪一區便宜</button>
            </div>}
            {show === 'homes' ? <>
              <h3>{only.length ? `這裡有 ${listed.length} 個房子` : matched ? `有 ${listed.length} 個房子可以${listed.every((item) => item.opening) ? '申請' : '租'}` : `現在沒有${roomName(layout)}，先看別的大小`}</h3>
              {only.length > 0 && <button type="button" className="rent-more" onClick={() => go({ only: null })}>看全部 {shown.length} 個</button>}
              <ul className="rent-places">{listed.map((item) => <li key={item.id}><button type="button" onClick={() => go({ place: item.id })}>
                <PlaceThumb place={item} layout={layout} />
                <span><strong>{money(shownRoom(item, layout).rent)}{item.opening && <em> 起</em>}</strong><span>{item.district}・{item.title}</span>{(!matched || shownRoom(item, layout).layouts.length > 1) && <small>{roomText(shownRoom(item, layout))}</small>}{item.latitude === null && <small>位置未確認，地圖上沒有</small>}{item.opening && <Deadline opening={item.opening} now={now} />}{item.opening?.waitlist && <small>排候補，不是現在就有空屋</small>}{shownRoom(item, layout).onlyFor && <small>{shownRoom(item, layout).onlyFor!.short}</small>}</span>
                <NextArrow />
              </button></li>)}</ul>
              <p className="rent-note">{shown.some(({ opening }) => opening) && '「起」是一般家庭的最低月租，有低收或中低收證明的更低。'}這些是政府幫忙出租的房子。一般房東自己出租的，這裡沒有收錄。</p>
            </> : <>
              {!shown.length && <>
                <h3>這裡找得到{city}的房子</h3>
                <p className="rent-actions"><a href={askHere[city].url} {...(askHere[city].url.startsWith('http') && { target: '_blank', rel: 'noreferrer' })}>{askHere[city].text}</a></p>
                <p className="rent-note">{askHere[city].note}</p>
                {elsewhere.length > 0 && <p className="rent-near"><span>別的地方有房子可以直接看：</span>{elsewhere.map(({ name, count }) => <button type="button" className="rent-more" key={name} onClick={() => go({ step: 'see', city: name, show: null, district: WHOLE_CITY, only: null })}>{name} {count} 個</button>)}</p>}
              </>}
              {ranked.length > 1 && <>
                <h3>便宜的在上面，按一區看看</h3>
                <ol className="rent-ranks">{ranked.map(({ name, summary }) => <li key={name}><button type="button" aria-pressed={district === name} onClick={() => go({ district: district === name ? WHOLE_CITY : name })}><b>{name}</b><i><i style={barLength(summary[0] / widest)} /></i><span>{money(summary[0])}{summary[3] < FEW_RENTS && '＊'}</span></button></li>)}</ol>
                {ranked.some(({ summary }) => summary[3] < FEW_RENTS) && <p className="rent-note">＊ 租約少，只供參考</p>}
              </>}
            </>}
            {here && here.unconfirmed.length > 0 && <p className="rent-note">官網標示招租中，但<b>截止日未確認</b>：{names(here.unconfirmed)}。<Out href={data.buildings.source.url}>到官網看公告</Out></p>}
            {here && here.ended.length > 0 && <p className="rent-note">{names(here.ended)}的公告已經截止，但官網還標示招租中，能不能申請<Out href={data.buildings.source.url}>請看官網</Out>。</p>}
            {stale && city === '臺北市' && <p className="rent-note">包租代管的房子上次更新是 {slash(data.homes.fetchedAt)}，很可能已經租出，所以不列出來。<Out href={data.homes.source.url}>到官網看現在的房源</Out></p>}
            <button type="button" className="rent-big" onClick={() => go({ step: 'check' })}><UnsurePicture /><b>我能申請嗎？</b><NextArrow /></button>
            <button type="button" className="rent-big" onClick={() => go({ step: 'managed' })}><PhonePicture /><b>打電話找包租代管</b><NextArrow /></button>
            {city === '臺北市' && <p className="rent-note"><b>以後想抽臺北市的社會住宅：</b>現在就能先到<Out href={cityLinks.臺北市[0].url}>統一登記平台</Out>登記一次，有新的招租會通知你。</p>}
            <details className="rent-details"><summary>還有哪裡可以找</summary><ul className="rent-links">{[...cityLinks[city], ...commonLinks].map((link) => <li key={link.url}><Out href={link.url}>{link.name}</Out><span>{link.note}</span></li>)}</ul></details>
            <RentDetails market={market} city={city} district={district} layout={layout} building={building} parking={parking} recordFile={data.recordFiles[city]}
              onLayout={(next) => go({ layout: next, only: null })} onCondition={(next) => setCustom({ of, building, parking, ...next })} />
          </>}
          {city && <div hidden={step !== 'check'}><Eligibility key={city} city={city} level2Below={here?.listed[0]?.level2Below ?? null} listed={here?.listed ?? []} thisYear={now.getFullYear()} onHomes={() => go({ step: 'see', place: null, only: null })} /></div>}
        </div>
      </aside>
    </>
  );
}

/** 長條的長度：0 到 1，最貴的那一條是 1 */
const barLength = (part: number) => ({ '--part': part }) as CSSProperties;

/** 社會住宅同一種房型有好幾種租金，寫最低的那個並加「起」；包租代管就是那一戶的月租 */
const rentText = (place: Place, layout: number) => `${money(shownRoom(place, layout).rent)}${place.opening ? ' 起' : ''}`;

const FEATURE_NAMES: Record<string, string> = { 可開伙: '可以煮飯', 警衛: '有警衛', 無障礙: '無障礙' };
/** 套房不用寫「1 房 0 廳」 */
const sizeText = ({ bedrooms, halls, baths, floor, floors }: HomeDetail, layout: string) => `${/套房/.test(layout) ? '' : `・${bedrooms} 房${halls ? ` ${halls} 廳` : ''}${baths ? ` ${baths} 衛` : ''}`}${floor && floors ? `・${floor} 樓（共 ${floors} 樓）` : ''}`;

const PlacePicture = ({ place }: { place: Place }) => place.building === 0 ? <TowerPicture /> : <HousePicture />;

function Deadline({ opening, now }: { opening: Opening; now: Date }) {
  const before = openingState(opening, now) === 'before', deadline = deadlineText(opening.closesAt, now);
  return <span className={`rent-badge ${!before && deadline.soon ? 'soon' : ''}`}>{before ? `${Number(opening.opensAt.slice(5, 7))}/${Number(opening.opensAt.slice(8, 10))} 開放` : deadline.text}</span>;
}

/** 有電話就直接打，不用跳去官網；電話裡要講的話也先寫好 */
function CallAgency({ detail, home, room }: { detail: HomeDetail; home: NonNullable<Place['home']>; room: string }) {
  return (
    <>
      <p className="rent-actions"><a className="rent-call" href={telLink(detail.phone)}><span><PhoneMark />打電話約看房</span><b>{spokenPhone(detail.phone)}</b></a></p>
      <p className="rent-say"><b>電話裡這樣說</b>「你好，我想看{home.district}{home.road}、月租 {home.rent.toLocaleString('en-US')} 元的{/^\d/.test(room) && ' '}{room}{detail.caseNo && `，物件編號是「${detail.caseNo}」`}。請問還在嗎？」</p>
    </>
  );
}

/** 有的房型不收一般家庭，沒寫清楚會讓人白跑一趟 */
const RoomLimits = ({ opening }: { opening: Opening }) => opening.rooms.map(({ name, onlyFor }) => onlyFor && <p className="rent-note" key={name}><b>{name}不是每個家庭都能申請：</b>只收{onlyFor.detail}。</p>);

/** 社會住宅只收官網的線上申請，但準備文件、問問題都可以在這裡完成；文件照公告須知第 9 點 */
function ApplyGuide({ opening, now }: { opening: Opening; now: Date }) {
  const before = openingState(opening, now) === 'before', office = opening.office ?? HOUSING_CENTRE;
  const issued = opening.papersFrom && `${slash(opening.papersFrom)} 以後`;
  const papers = [
    { icon: <PeoplePicture count={3} />, name: '戶籍謄本', note: `全家的、${issued ?? '今年'}申請的。夫妻戶口不在一起，兩份都要。`, where: '去戶政事務所說：「我要有詳細記事的全戶戶籍謄本」。' + `${issued ?? '今年'}換發、有詳細記事的戶口名簿也可以。` },
    { icon: <HousePicture />, name: '財產清單', note: `全家每個人都要，${issued ?? '一個月內'}申請的。`, where: '去國稅局或稅務局說：「我要全國財產稅總歸戶財產查詢清單」' },
    { icon: <CoinsPicture count={2} />, name: '所得清單', note: `全家每個人都要，${opening.incomeYear}的${issued ? `，${issued}申請的` : ''}。`, where: '同一個地方說：「我要綜合所得稅各類所得資料清單」' },
  ];
  return (
    <>
      <p className="rent-when"><Deadline opening={opening} now={now} /><b>{before ? `${slash(opening.opensAt.slice(0, 10))} 開始申請` : `${deadlineLabel(opening.closesAt)} 以前要送出`}</b></p>
      <RoomLimits opening={opening} />
      <h3>1. 準備 3 份文件</h3>
      <ul className="rent-papers">{papers.map(({ icon, name, note, where }) => <li key={name}>{icon}<span><b>{name}</b><span>{note}</span><small>{where}</small></span></li>)}</ul>
      <p className="rent-note">用手機拍就可以，整頁都要拍到、字要看得清楚。</p>
      <details className="rent-details"><summary>有這些情況，要多準備</summary>
        <ul className="rent-links">
          <li>戶口不在{opening.workProofArea}，但在那裡上班或上學<span>{issued ? `${issued}開立` : '今年'}的在職或在學證明，上面要有姓名和身分證字號</span></li>
          <li>有低收或中低收入戶、身心障礙<span>今年的低收或中低收入戶證明、還有效的身心障礙證明</span></li>
          <li>懷孕，而且用有小孩的身分申請<span>一個月內的診斷證明書，或孕婦健康手冊的簽名頁和產檢頁</span></li>
          <li>小孩的戶口不在一起<span>小孩的戶口名簿或戶籍謄本</span></li>
          <li>其他身分，例如警察、消防、軍人、外國籍家人<span>看<Out href={opening.source.url}>{opening.office ? '招租公告' : '公告須知第 9 點（PDF）'}</Out></span></li>
        </ul>
      </details>
      <h3>2. 不懂就打電話問</h3>
      <p className="rent-actions"><a className="rent-call plain" href={telLink(office.phone)}><span><PhoneMark />打給{office.name}</span><b>{spokenPhone(office.phone)}</b></a></p>
      <p className="rent-note">{office.hours}</p>
      <h3>3. {before ? '等開放申請' : '送出申請'}</h3>
      <p className="rent-actions"><Out href={opening.applyUrl}>{before ? '到官網看公告' : '到官網送出'}</Out></p>
      <p className="rent-note">只有這一步要去官網：{office.places.length ? '申請要上傳全家的資料，我們不能代收。' : '公告規定只收官網的線上申請，還要上傳全家的資料，我們不能代收。'}</p>
      {office.places.length > 0 && <><p className="rent-note"><b>也可以帶文件到現場交</b>（不收郵寄）：</p><ul className="rent-links">{office.places.map(({ name, address, phone }) => <li key={name}>{name}<span>{address}・<a href={telLink(phone)}>{spokenPhone(phone)}</a></span></li>)}</ul></>}
      {(opening.drawDate || opening.moveInFrom) && <p className="rent-note">{opening.drawDate && `${slash(opening.drawDate)} 抽籤。`}{opening.moveInFrom && `最快 ${slash(opening.moveInFrom)} 入住。`}</p>}
    </>
  );
}

/** 包租代管沒有統一的線上申請，要找業者：打給誰、怎麼講、準備什麼，都在這裡寫完 */
function ManagedGuide({ city, layout, managed, home }: { city: string; layout: number; managed: ManagedCity; home?: Place['home'] }) {
  const papers = [
    { icon: <PeoplePicture count={1} />, name: '身分證', note: '正反面影本。' , where: '小孩沒有身分證，用戶口名簿。' },
    { icon: <PeoplePicture count={3} />, name: '戶籍謄本', note: '全家的，一個月內申請的。', where: '去戶政事務所說：「我要有詳細記事的全戶戶籍謄本」' },
    { icon: <CoinsPicture count={2} />, name: '財產和所得清單', note: '全家每個人都要。', where: '政府的系統查得到就不用交，先問業者要不要。' },
    { icon: <PaperPicture />, name: '存摺封面', note: '領補助用的帳戶。', where: '有低收、身心障礙這類證明，也一起帶。' },
  ];
  return (
    <>
      <p>房東的房子，由政府合作的業者幫忙出租。<b>不用抽籤，有空房就能租。</b></p>
      {!home && <>
        <h3>1. 打電話問有沒有房子</h3>
        <p className="rent-say"><b>電話裡這樣說</b>「你好，我想在{city}租包租代管的房子，要{/^\d/.test(roomName(layout)) && ' '}{roomName(layout)}。請問現在有嗎？一個月多少錢？」</p>
        <ul className="rent-agencies">{managed.agencies.map(({ name, phone, note }) => <li key={name}><a href={telLink(phone)}><PhoneMark /><span><b>{name}</b><span>{spokenPhone(phone)}</span>{note && <small>{note}</small>}</span></a></li>)}</ul>
        <p className="rent-note">{managed.note}名單 {slash(managed.checkedAt)} 核對。出處：<Out href={managed.source.url}>{managed.source.name}</Out></p>
      </>}
      <h3>{home ? '1' : '2'}. 準備這些文件</h3>
      <ul className="rent-papers">{papers.map(({ icon, name, note, where }) => <li key={name}>{icon}<span><b>{name}</b><span>{note}</span><small>{where}</small></span></li>)}</ul>
      <h3>{home ? '2' : '3'}. 看房、審查、簽約</h3>
      <ul className="rent-links">
        <li>先看房子，喜歡再交文件<span>業者會送審。審查通過後，資格一年內有效</span></li>
        <li>押金最多 2 個月房租<span>超過就不要付，先打電話問縣市政府</span></li>
        <li>租約至少 1 年<span>到期前要重新審查，通過才能續租</span></li>
        <li>可以請業者幫忙申請租金補貼<span>就是 300 億元的中央租金補貼；不能同時領其他租金補貼</span></li>
      </ul>
      <p className="rent-source">依據：<Out href={LIMITS_SOURCES.managed.url}>社會住宅包租代管第三期至第五期計畫執行要點</Out>、<Out href={MANAGED_FORM.url}>{MANAGED_FORM.name}</Out></p>
    </>
  );
}

function PlaceThumb({ place, layout }: { place: Place; layout: number }) {
  const [first] = placePhotos(place, layout).photos, fallback = <PlacePicture place={place} />;
  return first ? <PhotoThumb id={first.id} fallback={fallback} /> : fallback;
}

type DetailProps = { place: Place; layout: number; now: Date; usual: ReturnType<typeof usualRent>; homes: Rentals['homes']; onApply: () => void; onCheck: () => void; onManaged: () => void };
function PlaceDetail({ place, layout, now, usual, homes, onApply, onCheck, onManaged }: DetailProps) {
  const { opening, home } = place, detail = home?.detail, room = shownRoom(place, layout), gap = usual ? Math.round((usual[0] - room.rent) / 100) * 100 : 0;
  const widest = Math.max(room.rent, usual?.[0] ?? 0), age = daysSince(homes.fetchedAt, now);
  const before = opening && openingState(opening, now) === 'before', { photos, big, bigMb } = placePhotos(place, layout);
  const bar = (name: string, rent: number, mine: boolean) => <p className={mine ? 'mine' : ''}><span>{name}</span><i><i style={barLength(rent / widest)} /></i><b>{money(rent)}</b></p>;
  return (
    <>
      {(photos.length > 0 || big.length > 0) && <RentPhotos photos={photos} big={big} bigMb={bigMb} name={`${place.district}${place.title}`} />}
      <div className="rent-hero">
        <p>{place.district} {roomText(room)}，{opening ? '一般家庭每月最低' : '一個月'}</p><strong>{money(room.rent)}</strong>
        {gap >= 500 ? <small className="good">比附近{opening ? '最多' : ''}便宜約 {money(gap)}</small> : usual && <small>{gap <= -500 ? `比附近貴約 ${money(-gap)}` : '和附近差不多'}</small>}
      </div>
      {usual && <div className="rent-bars">{bar(opening ? '這裡最低' : '這裡', room.rent, true)}{bar(`${place.district}一般`, usual[0], false)}</div>}
      {opening && <p className="rent-when"><Deadline opening={opening} now={now} /><b>{before ? `${slash(opening.opensAt.slice(0, 10))} 開始申請` : `${deadlineLabel(opening.closesAt)} 以前要申請`}</b></p>}
      {opening?.waitlist && <p className="rent-note"><b>這次是排候補：</b>先登記排隊，有人退租、輪到你才會通知，不是現在就有空屋。</p>}
      {opening && <RoomLimits opening={opening} />}
      {home && detail && <CallAgency detail={detail} home={home} room={roomText(room)} />}
      <div className="rent-actions">
        {opening && <button type="button" className="main" onClick={onApply}>怎麼申請？</button>}
        {opening?.photoBuilding && !place.pictures && <Out href={buildingPage(opening.photoBuilding)}>到官網看房間照片</Out>}
        {home && <button type="button" onClick={onManaged}>要準備什麼？</button>}
        {home && !detail && <Out href={home.url}>到官網約看房</Out>}
        <button type="button" onClick={onCheck}>我能申請嗎？</button>
      </div>
      {detail && <ul className="rent-features" aria-label="官網寫有附的東西">{detail.features.map((name) => <li key={name}>{FEATURE_NAMES[name] ?? name}</li>)}</ul>}
      {detail && <p className="rent-note">{detail.features.length ? '這些是官網寫有的。沒寫到的，打電話時問一下。' : '官網沒有寫附哪些東西，打電話時問一下。'}</p>}
      {home && <p className="rent-note">{home.building}{detail && sizeText(detail, home.layout)}{home.area && `・${home.area} 坪`}{detail?.age && `・屋齡 ${Math.round(detail.age)} 年`}・{slash(home.postedAt)} 刊登。{home.latitude === null ? '位置未確認，地圖上沒有。' : '地圖上是概略位置。'}可能已經租出，以{detail ? '業者說的' : '官網'}為準。</p>}
      {room.highest && room.certificate && <p className="rent-note">月租看收入：一般家庭收入較高的最多 {money(room.highest)}；有低收或中低收證明的 {money(room.certificate)} 起。{opening?.showroom && '官網照片是示範屋，出租不含家具。'}</p>}
      {opening && <details className="rent-details"><summary>全部房型和租金</summary>
        <table className="rent-table">
          <thead><tr><th scope="col">房型</th><th scope="col">一般家庭月租</th><th scope="col">有低收或中低收證明</th></tr></thead>
          <tbody>{opening.rooms.map((item) => <tr key={item.name}>
            <th scope="row">{item.name}<small>{item.units && <span>{item.units} 戶</span>}<span>{item.area[0] === item.area[1] ? item.area[0] : `${item.area[0]}–${item.area[1]}`} 坪</span>{item.onlyFor && <span>{item.onlyFor.short}</span>}</small></th>
            <td>{range([item.rent.level2[0], highestRent(item)])}</td>
            <td>{range(item.rent.level1)}</td>
          </tr>)}</tbody>
        </table>
        <p className="rent-note">{opening.address}。月租已含管理費、不含車位。{opening.rooms.map((item) => `${item.name} ${item.minPeople} 人以上`).join('、')}才能申請。{opening.drawDate && `${slash(opening.drawDate)} 抽籤。`}{opening.moveInFrom && `最快 ${slash(opening.moveInFrom)} 入住。`}{opening.notes.join('')}</p>
        <p className="rent-note"><Out href={opening.source.url}>看{opening.source.title}</Out></p>
      </details>}
      <p className="rent-source">{usual && `「一般」是${place.district}同樣是${BUILDINGS[place.building]}、${roomName(room.layouts[0])}、不含車位的一般租屋，近一年 ${usual[3]} 筆租約的中間價。`}{opening?.photoBuilding && place.pictures && <>照片出處：<Out href={buildingPage(opening.photoBuilding)}>住都中心安居好室（{place.picturesOf}）</Out></>}{home && <>房東委託給臺北市政府合作的業者出租，{age > 0 ? `這是 ${age} 天前（${slash(homes.fetchedAt)}）的資料` : `${slash(homes.fetchedAt)} 更新`}。{home.photos?.length ? '房源和照片' : '房源'}出處：<Out href={home.url}>{homes.source.name}</Out></>}</p>
    </>
  );
}

/** 筆數、房屋類型、車位、兩種租金的比較：平常收著，想看再打開 */
function RentDetails({ market, city, district, layout, building, parking, recordFile, onLayout, onCondition }: {
  market: Rentals['market']; city: string; district: string; layout: number; building: number; parking: number; recordFile: string;
  onLayout: (layout: number) => void; onCondition: (next: { building?: number; parking?: number }) => void;
}) {
  const key = groupKey(layout, building, parking);
  const kinds = [{ name: '一般租屋', answer: rentAnswer(market, city, district, key, 'market') }, { name: '包租代管', answer: rentAnswer(market, city, district, key, 'social') }];
  const gap = rentGap(kinds[0].answer, kinds[1].answer);
  return (
    <details className="rent-details"><summary>租金怎麼算的、換條件</summary>
      <div className="rent-filters">
        <label><span>格局</span><select value={layout} onChange={(event) => onLayout(Number(event.target.value))}>{LAYOUTS.map((name, index) => <option key={name} value={index}>{name}</option>)}</select></label>
        <label><span>房屋類型</span><select value={building} onChange={(event) => onCondition({ building: Number(event.target.value) })}>{BUILDINGS.map((name, index) => <option key={name} value={index}>{name}</option>)}</select></label>
        <label><span>車位</span><select value={parking} onChange={(event) => onCondition({ parking: Number(event.target.value) })}><option value={0}>不含車位</option><option value={1}>含車位</option></select></label>
      </div>
      <table className="rent-table"><thead><tr><th scope="col">哪一種</th><th scope="col">月租中間價</th><th scope="col">一半的租約在</th></tr></thead><tbody>{kinds.map(({ name, answer }) => <tr key={name}><th scope="row">{name}</th>{answer ? <><td>{money(answer.summary[0])}<small>{answer.scope === 'district' ? district : `整個${city}`} {answer.summary[3]} 筆{answer.few && '，只供參考'}</small></td><td>{range([answer.summary[1], answer.summary[2]])}</td></> : <td colSpan={2}>資料不足，近一年不到 {MIN_RENTS} 筆</td>}</tr>)}</tbody></table>
      <p className="rent-note">包租代管是房東的房子，由政府合作的業者幫忙出租。{gap === null ? '兩種房子集中在不同的區，選一個筆數夠的行政區才能比。' : Math.abs(gap) < 500 ? `在${district}，兩種租金差不多。` : `在${district}，同樣條件的包租代管每月${gap > 0 ? '便宜' : '貴'}約 ${money(Math.abs(gap))}。`}</p>
      <Records key={`${district}|${key}`} city={city} file={recordFile} district={district} match={key} />
      <p className="rent-source">中間價就是中位數：一半的租約比它高、一半比它低。{slash(market.from)} 到 {slash(market.to)} 新簽的租約，不含續租和親友出租；坪數不含車位。同一棟大樓最多只算最近 {SAME_BUILDING_LIMIT} 筆，才不會被一棟的租金帶著走。房東自己出租通常不用申報，所以這裡多半是仲介或代管業者的案件。出處：<Out href={market.source.url}>{market.source.name}</Out></p>
    </details>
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
const emptyAnswers: Answers = { people: 0, income: null, ownsHome: '', overAssets: '', certificate: false };
type Choice = { text: string; picture: ReactNode; answer: Partial<Answers> };
type Question = { ask: string; note: string; choices: Choice[] };

/** 一次問一題，用按的；一答就知道不行的，直接給結果，不用全部答完 */
function Eligibility({ city, level2Below, listed, thisYear, onHomes }: { city: string; level2Below: number | null; listed: Opening[]; thisYear: number; onHomes: () => void }) {
  const [answers, setAnswers] = useState(emptyAnswers);
  const [at, setAt] = useState(0);
  const limit = LIMITS[city], result = checkEligibility(city, answers, level2Below);
  const wan = (value: number) => `${(value / 10_000).toLocaleString('en-US')} 萬`;
  const yesNo = (none: ReactNode, some: ReactNode, answer: (value: YesNo) => Partial<Answers>, unsure = true): Choice[] => [
    { text: '沒有', picture: none, answer: answer('no') }, { text: '有', picture: some, answer: answer('yes') },
    ...(unsure ? [{ text: '不確定', picture: <UnsurePicture />, answer: answer('') }] : []),
  ];
  const questions: Question[] = [
    { ask: '家裡有幾個人？', note: '你、先生或太太、同戶籍的長輩和小孩', choices: Array.from({ length: 8 }, (_, index) => ({ text: index === 7 ? '8 人以上' : `${index + 1} 人`, picture: <PeoplePicture count={index + 1} />, answer: { people: index + 1, income: null } })) },
    { ask: '家人有自己的房子嗎？', note: `只看${limit.homes}的房子`, choices: yesNo(<HousePicture none />, <HousePicture />, (ownsHome) => ({ ownsHome })) },
    { ask: '全家一年賺多少錢？', note: '全部的人加起來，看最近一年的報稅所得', choices: [...incomeBands(city, Math.max(1, answers.people), level2Below).map(({ text, income }, index) => ({ text, picture: <CoinsPicture count={index + 1} />, answer: { income } })), { text: '不確定', picture: <UnsurePicture />, answer: { income: null } }] },
    { ask: '有很多存款或土地嗎？', note: `「很多」是存款和投資有 ${wan(limit.movable)}以上，或房屋土地有 ${wan(limit.property)}以上`, choices: yesNo(<CoinsPicture count={3} none />, <CoinsPicture count={3} />, (overAssets) => ({ overAssets })) },
    { ask: '有低收入戶證明嗎？', note: '中低收入戶證明也算；沒有也可以申請', choices: yesNo(<PaperPicture none />, <PaperPicture />, (value) => ({ certificate: value === 'yes' }), false) },
  ];
  const question = questions[at];
  const choose = (answer: Partial<Answers>) => {
    const next = { ...answers, ...answer };
    setAnswers(next);
    setAt(checkEligibility(city, next, level2Below).managed === 'unlikely' ? questions.length : at + 1);
  };
  if (question) return (
    <section className="rent-quiz" aria-label="我能申請嗎">
      <p className="rent-dots" role="img" aria-label={`第 ${at + 1} 題，共 ${questions.length} 題`}>{questions.map((item, index) => <i key={item.ask} className={index <= at ? 'done' : ''} />)}</p>
      <h3 aria-live="polite">{question.ask}</h3><p className="rent-note">{question.note}</p>
      <div className={`rent-picks ${question.choices.length > 6 ? 'rent-picks-many' : question.choices.length === 4 || question.choices.length === 2 ? 'rent-picks-two' : ''}`}>{question.choices.map((choice) => <button type="button" className="rent-pick" key={choice.text} onClick={() => choose(choice.answer)}>{choice.picture}<b>{choice.text}</b></button>)}</div>
      {at > 0 && <button type="button" className="rent-more" onClick={() => setAt(at - 1)}>上一題</button>}
      <p className="rent-source">只在你的手機或電腦上計算，不會傳出去，也不會存起來。</p>
    </section>
  );
  const limited = listed.flatMap(({ name, rooms }) => rooms.filter(({ onlyFor }) => onlyFor).map((room) => `${name}${room.name}（${room.onlyFor!.short}）`));
  const good = result.social === 'likely' || result.managed === 'likely', bad = result.managed === 'unlikely';
  const sources = [...Object.values(LIMITS_SOURCES), ...(CITY_RULES[city] ? [CITY_RULES[city].source] : [])];
  return (
    <section className="rent-quiz" aria-label="我能申請嗎的結果" role="status">
      <div className={`rent-result ${good ? 'good' : bad ? 'bad' : ''}`}>{good ? <YesPicture /> : bad ? <NoPicture /> : <UnsurePicture />}<h3>{good ? '可以申請看看！' : bad ? '可能不能申請' : '還不能判斷'}</h3></div>
      <ul className="rent-verdicts">{([['社會住宅', '政府的房子，要抽籤', result.social], ['包租代管', '房東的房子，政府找業者幫忙出租', result.managed]] as const).map(([name, note, verdict]) => <li key={name}>{verdict === 'likely' ? <YesPicture /> : verdict === 'unlikely' ? <NoPicture /> : <UnsurePicture />}<span><b>{name}：{verdictText[verdict]}</b><small>{note}</small></span></li>)}</ul>
      {result.reasons.map((reason) => <p key={reason}>{reason}</p>)}
      {!bad && result.missing.length > 0 && <p>還要確認：{result.missing.join('、')}。</p>}
      {result.social === 'likely' && <p>社會住宅還要在{city}設籍、上學或上班。</p>}
      {result.social !== 'unlikely' && limited.length > 0 && <p><b>有些房型不是每個家庭都能申請：</b>{limited.join('、')}。</p>}
      {!bad && CITY_RULES[city] && <p><b>包租代管還要注意：</b>{CITY_RULES[city].text}</p>}
      {result.social === 'likely' && result.level && <p>{result.level === 1 ? '社會住宅可以用「有低收或中低收證明」那一欄的租金，最便宜。' : `社會住宅的租金，大約是「一般家庭月租」比較${result.level === 2 ? '低' : '高'}的那一頭。`}</p>}
      <p className="rent-note">這是粗估，最後以官方審查為準。</p>
      <p className="rent-actions">{!bad && <button type="button" className="main" onClick={onHomes}>看房子</button>}<button type="button" onClick={() => { setAnswers(emptyAnswers); setAt(0); }}>重新回答</button></p>
      <details className="rent-details"><summary>這是怎麼算的</summary>
        <p className="rent-source">用{city}的標準：包租代管看全家每人每月平均所得，不能超過 {money(limit.monthly)}；社會住宅還要全家一年低於 {wan(limit.household)}元。社會住宅要在當地設籍、就學或就業，家人在哪些縣市不能有房子，也以那一次的招租公告為準。包租代管不用設籍在當地，用的是內政部的全國規則。兩種都不能同時領其他住宅補貼（包租代管可以請業者協助申請 300 億租金補貼）；警察、消防等身分有例外。{city === '新北市' && '新北市政府有沒有另外加條件未確認，請問業者。'}{thisYear > LIMITS_YEAR && <b>這是 {LIMITS_YEAR} 年的標準，今年的可能已經調整。</b>}依據：{sources.map((source, index) => <span key={source.url}>{index > 0 && '、'}<Out href={source.url}>{source.name}</Out></span>)}</p>
      </details>
    </section>
  );
}
