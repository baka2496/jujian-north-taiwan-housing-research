"use client";

import { useEffect, useRef, useState, type RefObject } from 'react';
import { LABEL_HEIGHT, labelSpot, placeAreaLabels } from './map-areas';
import type { MapArea, MapPin } from './map-engine';
import { cityCamera, fromWorldPixel, worldPixel, type LatLng } from './map-geo';
import { estimateLabelWidth, groupMapLabels } from './map-layout';
import type { XY } from './map-blocks';
import { FEW_RENTS, MIN_RENTS, money, rentColor, type RentSummary } from './rent-market';
import { deadlineLabel, deadlineText, openingState, type Opening, type RentHome } from './rent-openings';
import { escapeHtml, occupiedBoxes, useMapEngine, type MapCamera } from './use-map-engine';

export type RentArea = { key: string; city: string; district: string; title: string; rings: LatLng[][]; world: XY[][]; anchor: XY; radius: number };
export type RentShapes = { districts: RentArea[]; cities: { key: string; rings: LatLng[][] }[] };
/** 要對準哪個縣市；每按一次縣市按鈕就是一個新的物件，才會重新對準 */
export type RentFocus = { city: string };
type LocatedHome = RentHome & { latitude: number; longitude: number };
type Picked = { openings: Opening[]; homes: LocatedHome[] };
type Props = {
  shapes: RentShapes; focus: RentFocus; selectedKey: string;
  rents: Map<string, RentSummary>; steps: number[]; condition: string;
  openings: Opening[]; homes: RentHome[]; now: Date;
  /** 浮在地圖上的面板；對準縣市和排標籤時要避開 */
  panel: RefObject<HTMLElement | null>;
  onDistrict: (city: string, district: string) => void; onShowOpening: (opening: Opening) => void;
};
const start: MapCamera = { center: [25.03, 121.45], zoom: 10 };
/** 拉近到這一級，臺北市的房子才從小圓點變成租金標籤，全景才不會被蓋滿 */
const HOME_PRICE_ZOOM = 14;
const located = (home: RentHome): home is LocatedHome => home.latitude !== null && home.longitude !== null;
const rentText = (summary: RentSummary | undefined) => summary ? `${money(summary[0])}・${summary[3]} 筆${summary[3] < FEW_RENTS ? '（筆數少，只供參考）' : ''}` : `近一年不到 ${MIN_RENTS} 筆，不列數字`;

export default function RentMap({ shapes, focus, selectedKey, rents, steps, condition, openings, homes, now, panel, onDistrict, onShowOpening }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const cameraRef = useRef<MapCamera | undefined>(undefined);
  const renderRef = useRef<(() => void) | null>(null);
  /** 使用者還沒自己移動地圖前，視窗或面板變了就重新對準縣市；移動過就不再動它 */
  const aimRef = useRef<{ aim: () => void; covered: () => number } | null>(null);
  const movedRef = useRef(false), coveredRef = useRef(0);
  const focusedRef = useRef<RentFocus | null>(null);
  const callbacksRef = useRef({ onDistrict });
  const [hovered, setHovered] = useState<RentArea | null>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const { engine, failed, canvasKey } = useMapEngine(containerRef, cameraRef, {
    start, onUserNavigate: () => { movedRef.current = true; },
    onResize: () => { if (!movedRef.current) aimRef.current?.aim(); renderRef.current?.(); },
  });
  useEffect(() => { callbacksRef.current = { onDistrict }; }, [onDistrict]);
  // 面板打開、收起或變高時重新排標籤，價格才不會被蓋住
  useEffect(() => {
    if (!panel.current) return;
    const observer = new ResizeObserver(() => {
      const target = aimRef.current;
      if (target && !movedRef.current && target.covered() !== coveredRef.current) target.aim();
      renderRef.current?.();
    });
    observer.observe(panel.current);
    return () => observer.disconnect();
  }, [panel]);

  useEffect(() => {
    if (!engine) return;
    const container = containerRef.current!;
    const render = () => {
      const zoom = engine.getZoom(), center = engine.getCenter();
      cameraRef.current = { center, zoom };
      const select = (area: RentArea) => { setPicked(null); callbacksRef.current.onDistrict(area.city, area.district); };
      const hover = (area: RentArea) => (inside: boolean) => setHovered((current) => inside ? area : current?.key === area.key ? null : current);

      const areas = shapes.districts.map((area): MapArea => {
        const summary = rents.get(area.key);
        return {
          key: area.key, rings: area.rings, fill: summary ? rentColor(summary[0], steps) : '#64748b',
          fillOpacity: !summary ? .16 : summary[3] < FEW_RENTS ? .4 : .7, stroke: '#ffffff', strokeWeight: 1.5, strokeOpacity: .9,
          onClick: () => select(area), onHover: hover(area),
        };
      });
      const line = (key: string, rings: LatLng[][], stroke: string, strokeWeight: number): MapArea => ({ key, rings, fill: '#000000', fillOpacity: 0, stroke, strokeWeight, strokeOpacity: 1 });
      const selected = shapes.districts.find((area) => area.key === selectedKey);
      engine.setAreas([...areas, ...shapes.cities.map(({ key, rings }) => line(`outline:${key}`, rings, '#475569', 2)), ...(selected ? [line(`selected:${selected.key}`, selected.rings, '#0f172a', 4)] : [])]);

      const pins: MapPin[] = [];
      const addPin = (point: LatLng, text: string, className: string, width: number, label: string, items: Picked) => pins.push({
        point, width, height: 36, anchor: 'bottom', className: 'map-pin-host', label,
        html: `<span class="map-pin ${className}">${escapeHtml(text)}</span>`, onClick: () => setPicked(items),
      });
      const middle = (points: LatLng[]): LatLng => [0, 1].map((axis) => points.reduce((sum, point) => sum + point[axis], 0) / points.length) as LatLng;
      /** 靠太近的標籤併成一個，點開再列出每一個 */
      const grouped = <T extends { id: string | number; latitude: number; longitude: number }>(items: T[], textOf: (group: T[]) => string, draw: (group: T[], text: string, width: number, point: LatLng) => void) => {
        const byId = new Map(items.map((item) => [String(item.id), item]));
        const membersOf = (ids: string[]) => ids.map((id) => byId.get(id)!);
        const widthOf = (ids: string[]) => estimateLabelWidth(textOf(membersOf(ids)), undefined, 26);
        const points = items.filter((item) => engine.contains([item.latitude, item.longitude], .12)).map((item) => ({ id: String(item.id), ...engine.project([item.latitude, item.longitude]) }));
        for (const { ids } of groupMapLabels(points, widthOf, 36, 6)) {
          const members = membersOf(ids);
          draw(members, textOf(members), widthOf(ids), middle(members.map((item): LatLng => [item.latitude, item.longitude])));
        }
      };
      const places = homes.filter(located);
      const homeLabel = (home: LocatedHome) => `${home.district}${home.road ?? ''}，每月 ${money(home.rent)}，概略位置`;
      if (zoom < HOME_PRICE_ZOOM) for (const home of places) pins.push({
        point: [home.latitude, home.longitude], width: 24, height: 24, anchor: 'center', className: 'rent-dot-host', html: '<span class="rent-dot"></span>',
        label: homeLabel(home), onClick: () => setPicked({ openings: [], homes: [home] }),
      });
      else grouped(places, (group) => group.length > 1 ? `${group.length} 戶出租 ＋` : money(group[0].rent), (group, text, width, point) => addPin(point, text, 'rent-pin-home', width, group.map(homeLabel).join('；'), { openings: [], homes: group }));
      const openingText = (opening: Opening) => openingState(opening, now) === 'before' ? `${Number(opening.opensAt.slice(5, 7))}/${Number(opening.opensAt.slice(8, 10))} 開放申請` : `可申請・${deadlineText(opening.closesAt, now).text}`;
      grouped(openings, (group) => group.length > 1 ? `${group.length} 處可申請 ＋` : openingText(group[0]), (group, text, width, point) => addPin(point, text, 'rent-pin-opening', width, group.map((opening) => `${opening.name}，${openingText(opening)}`).join('；'), { openings: group, homes: [] }));

      const size = { width: container.clientWidth, height: container.clientHeight };
      const middlePixel = worldPixel(center[0], center[1], zoom);
      const origin = { x: middlePixel.x - size.width / 2, y: middlePixel.y - size.height / 2 };
      const nameOf = (area: RentArea) => { const count = rents.get(area.key)?.[3]; return count !== undefined && count < FEW_RENTS ? `${area.district}・${count} 筆` : area.district; };
      const priceOf = (area: RentArea) => { const summary = rents.get(area.key); return summary ? summary[0].toLocaleString('en-US') : '資料不足'; };
      const labels = shapes.districts.flatMap((area) => {
        if (!rents.has(area.key) && area.key !== selectedKey) return [];
        const spot = labelSpot(area, origin, zoom, size);
        return spot ? [{ key: area.key, ...spot, weight: area.key === selectedKey ? Infinity : rents.get(area.key)![3], nameWidth: estimateLabelWidth(nameOf(area), undefined, 4), priceWidth: estimateLabelWidth(priceOf(area), undefined, 8) }] : [];
      });
      const byKey = new Map(shapes.districts.map((area) => [area.key, area]));
      for (const { key, mode, x, y, width } of placeAreaLabels(labels, occupiedBoxes(container, container.closest('.rent-workspace'), engine, pins))) {
        const area = byKey.get(key)!;
        pins.push({
          point: fromWorldPixel(origin.x + x, origin.y + y, zoom), width, height: LABEL_HEIGHT[mode], anchor: 'center', className: 'map-area-host',
          html: `<span class="map-area-label">${mode === 'full' ? `<small>${escapeHtml(nameOf(area))}</small>` : ''}<b>${priceOf(area)}</b></span>`,
          label: `${area.title}，${rentText(rents.get(key))}`, onClick: () => select(area), onHover: hover(area),
        });
      }
      engine.setPins(pins);
    };
    renderRef.current = render;
    /** 面板蓋住左邊多寬：打開時才算；手機橫放很矮，收起來也占掉左上一大塊。手機直放的面板在底部，不算 */
    const covered = () => {
      const card = panel.current, box = card?.getBoundingClientRect(), frame = container.getBoundingClientRect();
      return box && box.width < frame.width * .6 && (card!.dataset.open === 'true' || box.height > frame.height * .35) ? Math.round(box.right - frame.left) : 0;
    };
    const aim = () => {
      // 只對準租約多的行政區：新北市含山區很大，全部塞進畫面會小到看不清楚
      const inCity = shapes.districts.filter((area) => area.city === focus.city);
      const known = inCity.filter((area) => rents.has(area.key)), many = known.filter((area) => rents.get(area.key)![3] >= FEW_RENTS);
      const shown = many.length > 2 ? many : known.length ? known : inCity;
      const points = shown.map(({ anchor: [x, y] }) => fromWorldPixel(x, y, 0));
      // 可以申請的社會住宅有期限，一打開就要看得到，不能被切在畫面外
      const urgent = openings.filter((opening) => opening.city === focus.city).map((opening): LatLng => [opening.latitude, opening.longitude]);
      // 一次算好再移動：Google 移動後不會馬上回報新位置，邊移動邊讀會停在舊的地方
      coveredRef.current = covered();
      const camera = cityCamera(points, urgent, { width: container.clientWidth, height: container.clientHeight }, known.length ? 11 : 8, coveredRef.current);
      engine.setView(camera.center, camera.zoom);
    };
    aimRef.current = { aim, covered };
    if (focusedRef.current !== focus) {
      focusedRef.current = focus;
      movedRef.current = false;
      aim();
      setPicked(null);
      setHovered(null);
    }
    render();
    const stop = engine.onSettled(render);
    return () => { stop(); renderRef.current = null; aimRef.current = null; };
  }, [engine, shapes, focus, selectedKey, rents, steps, openings, homes, now, panel]);

  return (
    <div className="rent-map">
      <div className="interactive-map" data-map-engine={engine?.kind ?? 'loading'} lang="zh-Hant-TW">
        {hovered && !picked && <p className="map-area-info" aria-hidden="true"><b>{hovered.title}</b>{condition}<br />{rentText(rents.get(hovered.key))}</p>}
        <div key={canvasKey} className="interactive-map-canvas" ref={containerRef} role="application" aria-label="租金地圖，可拖曳移動、使用加減按鈕縮放" />
        {failed && <p className="map-load-message" role="alert">地圖暫時無法載入，面板裡的行政區選單和清單一樣能用。</p>}
      </div>
      {picked && <aside className="rent-map-card" aria-label="地圖上選到的房子" role="status">
        <button type="button" className="rent-map-close" aria-label="關閉" onClick={() => setPicked(null)}>×</button>
        {picked.openings.map((opening) => <div key={opening.id}>
          <strong>{opening.name}・{opening.district}</strong><span>一般家庭月租 {money(Math.min(...opening.rooms.map((room) => room.rent.level2[0])))} 起</span><span>{deadlineLabel(opening.closesAt)} 截止</span>
          <button type="button" className="rent-link" onClick={() => { setPicked(null); onShowOpening(opening); }}>看房型和申請方式</button>
        </div>)}
        {picked.homes.map((home) => <div key={home.id}>
          <strong>{money(home.rent)}</strong><span>{home.district}{home.road && `・${home.road}`}</span><span>{home.layout}・{home.building}{home.area && `・${home.area} 坪`}</span>
          <a href={home.url} target="_blank" rel="noreferrer">到官網看這一戶</a>
        </div>)}
      </aside>}
    </div>
  );
}
