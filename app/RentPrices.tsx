"use client";

import { useEffect, useMemo, useState } from 'react';
import PriceBars from './PriceBars';
import { loadRentRecords } from './site-data';
import { MIN_RENTS, WHOLE_CITY, type RentRecord } from './rent-market';

type Props = { file: string; district: string; layout: number; rent: number; onRent: (rent: number) => void };
/** 拖動每月租金，看有多少份租約在這個價格以內 */
export default function RentPrices({ file, district, layout, rent, onRent }: Props) {
  const [loaded, setLoaded] = useState<{ file: string; records: Record<string, RentRecord[]> | null } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [moving, setMoving] = useState<number | null>(null);
  useEffect(() => {
    let cancelled = false;
    loadRentRecords(file).then((records) => { if (!cancelled) setLoaded({ file, records }); }, () => { if (!cancelled) setLoaded({ file, records: null }); });
    return () => { cancelled = true; };
  }, [file, attempt]);
  const records = loaded?.file === file ? loaded.records : undefined;
  // 和行情頁一樣：同一個門牌重複太多的不算（旗標 4）；含車位的另計，不混在一起
  const rents = useMemo(() => Object.entries(records ?? {}).flatMap(([area, rows]) => district === WHOLE_CITY || area === district ? rows.filter((row) => row[1] === layout && !row[3] && !(row[8] & 4)).map((row) => row[4]) : []), [records, district, layout]);
  const value = moving ?? rent, within = rents.filter((item) => item <= value).length;
  if (records === undefined) return <p className="rent-note" role="status">讀取租約中…</p>;
  if (records === null) return <p className="rent-note" role="alert">租約沒有載入成功<button type="button" className="rent-link" onClick={() => { setLoaded(null); setAttempt((count) => count + 1); }}>再試一次</button></p>;
  if (rents.length < MIN_RENTS) return <p className="rent-note">租約太少 看不出行情</p>;
  return <section className="rent-prices">
    <h3>每月 {value.toLocaleString('en-US')} 元以內</h3>
    <PriceBars values={rents} value={value} step={500} label="每月租金" unit="元" onValue={(next, done) => { if (!done) return setMoving(next); setMoving(null); onRent(next); }} />
    <p className="rent-note">{rents.length.toLocaleString('en-US')} 份租約有 {within.toLocaleString('en-US')} 份</p>
  </section>;
}
