"use client";

import { useEffect, useMemo, useState } from 'react';
import Ruler, { Pick } from './Ruler';
import { thinOut } from './ruler-layout';
import { loadRentRecords, type Rentals } from './site-data';
import { BUILDINGS, MIN_RENTS, money, WHOLE_CITY, type RentRecord } from './rent-market';
import { ROOM_CHOICES, shownRoom, type Place } from './rent-places';
import { deadlineLabel } from './rent-openings';

export type RentSearch = { city: string; district: string; layout: number; rent: number };
type Props = { data: Rentals; cities: string[]; places: Place[]; search: RentSearch; onSearch: (patch: Partial<RentSearch>) => void; onBuy: () => void; onHomes: () => void; onHome: (id: string) => void; onManaged: () => void };

/** 租房也是同一把尺：一個點是真的簽過的租約，空心圓是現在能申請或能租的政府房源 */
export default function RentRuler({ data, cities, places, search, onSearch, onBuy, onHomes, onHome, onManaged }: Props) {
  const { city, district, layout, rent } = search;
  const file = data.recordFiles[city];
  const [loaded, setLoaded] = useState<{ file: string; records: Record<string, RentRecord[]> | null } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [moving, setMoving] = useState<number | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    loadRentRecords(file).then((records) => { if (!cancelled) setLoaded({ file, records }); }, () => { if (!cancelled) setLoaded({ file, records: null }); });
    return () => { cancelled = true; };
  }, [file, attempt]);
  const records = loaded?.file === file ? loaded.records : undefined;
  // 和行情頁一樣：同一個門牌重複太多的不算（旗標 4）；含車位的另計，不混在一起
  const leases = useMemo(() => Object.entries(records ?? {}).flatMap(([area, rows]) => district === WHOLE_CITY || area === district ? rows.filter((row) => row[1] === layout && !row[3] && !(row[8] & 4)).map((row) => ({ area, row })) : []).sort((a, b) => a.row[4] - b.row[4]), [records, district, layout]);
  const { each, items } = useMemo(() => thinOut(leases), [leases]);
  const homes = useMemo(() => places.filter((place) => district === WHOLE_CITY || place.district === district), [places, district]);
  const dots = useMemo(() => [...items.map(({ row }, index) => ({ key: `lease-${index}`, value: row[4] })), ...homes.map((place) => ({ key: place.id, value: shownRoom(place, layout).rent, ring: true }))], [items, homes, layout]);
  const value = moving ?? rent, within = leases.filter(({ row }) => row[4] <= value).length;
  const lease = picked?.startsWith('lease-') ? items[Number(picked.slice(6))] : undefined, home = homes.find(({ id }) => id === picked);
  const change = (patch: Partial<RentSearch>) => { setPicked(null); onSearch(patch); };
  return <section className="ruler-page">
    <h2 className="ruler-say">我想在<Pick label="縣市" value={city} options={cities.map((name) => [name, name] as const)} onChange={(next) => change({ city: next, district: WHOLE_CITY })} />
      <Pick label="行政區" value={district} options={[[WHOLE_CITY, '全區'], ...Object.keys(data.market.summary[city] ?? {}).filter((name) => name !== WHOLE_CITY).sort().map((name) => [name, name] as const)]} onChange={(next) => change({ district: next })} />
      <Pick label="買或租" value="rent" options={[['buy', '買'], ['rent', '租']]} onChange={(mode) => { if (mode === 'buy') onBuy(); }} /><Pick label="房型" value={layout} options={ROOM_CHOICES.map((choice) => [choice.layout, choice.name] as const)} onChange={(next) => change({ layout: next })} />。</h2>
    <Ruler dots={dots} value={value} step={100} max={Math.max(60000, rent, ...dots.map((dot) => dot.value)) * 1.05} minSpan={18000} unit="元" label="一個月租金" picked={picked} onPick={setPicked} onOpen={(key) => { if (!key.startsWith('lease-')) onHome(key); }}
      onValue={(next, done) => { if (!done) return setMoving(next); setMoving(null); if (next > 0) onSearch({ rent: next }); }}>
      {home ? <><p className="ruler-big">{home.title}</p><p>{home.district}　{money(shownRoom(home, layout).rent)}{home.opening && ' 起'}{home.opening && <><br />{deadlineLabel(home.opening.closesAt)}截止{home.opening.waitlist && '，排候補'}</>}</p><p><button type="button" className="ruler-link" onClick={() => onHome(home.id)}>打開</button></p></>
        : lease ? <><p className="ruler-big">{money(lease.row[4])}</p><p>{lease.area}{lease.row[5] && `　${lease.row[5]} 坪`}　{BUILDINGS[lease.row[2]]}<br />{Number(lease.row[0].slice(0, 4))} 年 {Number(lease.row[0].slice(5, 7))} 月簽約</p></>
          : records === null ? <p role="alert">租約沒有載入成功。<button type="button" className="ruler-link" onClick={() => { setLoaded(null); setAttempt((count) => count + 1); }}>再試一次</button></p>
            : <><p className="ruler-big">{!records ? '讀取租約中…' : leases.length < MIN_RENTS ? '租約太少，看不出行情' : `${leases.length.toLocaleString('en-US')} 份租約，${within.toLocaleString('en-US')} 份在這個價格以內`}</p>
              {homes.length > 0 && <p><button type="button" className="ruler-link" onClick={onHomes}>○ {homes.length} 個政府房源</button></p>}
              <p><button type="button" className="ruler-link" onClick={onManaged}>包租代管怎麼租</button></p>
              <p className="ruler-fine">近一年實價登錄{each > 1 && `，每點 ${each} 份`}</p></>}
    </Ruler>
  </section>;
}
