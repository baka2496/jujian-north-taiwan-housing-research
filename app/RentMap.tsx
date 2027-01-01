"use client";

import { useEffect, useRef, useState, type RefObject } from 'react';
import { LABEL_HEIGHT, labelSpot, placeAreaLabels } from './map-areas';
import type { MapArea, MapPin } from './map-engine';
import { fromWorldPixel, revealPoint, viewCamera, worldPixel, type LatLng, type ViewMargin } from './map-geo';
import { estimateLabelWidth, groupMapLabels } from './map-layout';
import type { XY } from './map-blocks';
import { areaKey, FEW_RENTS, money, rentColor, type RentSummary } from './rent-market';
import { CITY_COLORS } from './rent-places';
import { escapeHtml, occupiedBoxes, useMapEngine, type MapCamera } from './use-map-engine';

export type RentArea = { key: string; city: string; district: string; title: string; rings: LatLng[][]; world: XY[][]; anchor: XY; radius: number };
export type RentShapes = { districts: RentArea[]; cities: { key: string; rings: LatLng[][]; anchor: XY }[] };
/** 地圖上的一個房子；文字由畫面算好，地圖只負責放上去 */
export type RentPin = { id: string; point: LatLng; text: string; label: string };
/**
 * 2026-12 使用者：「不知道到底在幹嘛」「我需要一個連三歲小孩都會用的UIUX」。
 * 地圖一次只畫一件事：選縣市、這個縣市、房子、哪一區便宜，四種畫面不會疊在一起。
 */
export type RentScene =
  | { kind: 'cities' }
  | { kind: 'city'; city: string }
  | { kind: 'homes'; city: string; pins: RentPin[]; selected: string | null; only: string[] }
  | { kind: 'areas'; city: string; rents: Map<string, RentSummary>; steps: number[]; district: string };
type Props = {
  shapes: RentShapes; scene: RentScene;
  /** 浮在地圖上的面板；對準和排標籤時要避開 */
  panel: RefObject<HTMLElement | null>;
  onCity: (city: string) => void; onDistrict: (city: string, district: string) => void;
  /** 按到一個房子，或是疊在一起的好幾個 */
  onHomes: (ids: string[]) => void;
};
const start: MapCamera = { center: [24.95, 121.3], zoom: 9 };
/** 換了要看的東西才重新對準；只是換一區或換條件，地圖留在原地 */
const aimKey = (scene: RentScene) => scene.kind === 'homes' ? `homes|${scene.city}|${scene.selected ?? `${scene.pins.map((pin) => pin.id).join()}|${scene.only.join()}`}` : scene.kind === 'cities' ? 'cities' : `${scene.kind}|${scene.city}`;

export default function RentMap({ shapes, scene, panel, onCity, onDistrict, onHomes }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const cameraRef = useRef<MapCamera | undefined>(undefined);
  const renderRef = useRef<(() => void) | null>(null);
  /** 使用者還沒自己移動地圖前，視窗或面板變了就重新對準；移動過就不再動它 */
  const aimRef = useRef<{ aim: () => void; covered: () => number } | null>(null);
  const movedRef = useRef(false), coveredRef = useRef(0);
  /** 打開一個房子之前停在哪裡；關掉時回到那裡，不跳回全景 */
  const beforeRef = useRef<{ key: string; camera: MapCamera; moved: boolean } | null>(null);
  const aimedRef = useRef(''), districtRef = useRef('');
  const callbacksRef = useRef({ onCity, onDistrict, onHomes });
  const [hovered, setHovered] = useState<{ key: string; title: string; text: string } | null>(null);
  const { engine, failed, canvasKey } = useMapEngine(containerRef, cameraRef, {
    start, onUserNavigate: () => { movedRef.current = true; },
    onResize: () => { if (!containerRef.current?.clientWidth) return; if (!movedRef.current) aimRef.current?.aim(); renderRef.current?.(); },
  });
  useEffect(() => { callbacksRef.current = { onCity, onDistrict, onHomes }; }, [onCity, onDistrict, onHomes]);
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
    const toLatLng = ([x, y]: XY) => fromWorldPixel(x, y, 0);
    const size = () => ({ width: container.clientWidth, height: container.clientHeight });

    const line = (key: string, rings: LatLng[][], stroke: string, strokeWeight: number, fillOpacity = 0): MapArea => ({ key, rings, fill: stroke, fillOpacity, stroke, strokeWeight, strokeOpacity: 1 });
    const cityAreas = (): MapArea[] => scene.kind === 'cities'
      ? shapes.cities.map(({ key, rings }) => ({ key: `pick:${key}`, rings, fill: CITY_COLORS[key], fillOpacity: .6, stroke: '#ffffff', strokeWeight: 3, strokeOpacity: 1, onClick: () => callbacksRef.current.onCity(key) }))
      : shapes.cities.filter(({ key }) => key === scene.city).map(({ key, rings }) => scene.kind === 'areas' ? line(`outline:${key}`, rings, '#475569', 2) : line(`only:${key}`, rings, '#16211f', 2, scene.kind === 'city' ? .08 : .03));

    const cityPins = (): MapPin[] => shapes.cities.map(({ key, anchor }) => ({
      point: toLatLng(anchor), width: 78, height: 38, anchor: 'center', className: 'rent-city-host', label: `選${key}`,
      html: `<span class="rent-city-label">${key}</span>`, onClick: () => callbacksRef.current.onCity(key),
    }));

    /** 按到疊在一起的房子：一定會拉近，才看得出每一個在哪裡 */
    const openGroup = (ids: string[]) => {
      if (scene.kind !== 'homes') return;
      const camera = viewCamera(scene.pins.filter((pin) => ids.includes(pin.id)).map((pin) => pin.point), size(), covered(), { ...homeMargin(), near: 17 });
      aimedRef.current = aimKey({ ...scene, selected: null, only: ids });
      movedRef.current = true;
      engine.setView(camera.center, Math.min(17, Math.max(camera.zoom, engine.getZoom() + 1)));
      callbacksRef.current.onHomes(ids);
    };
    const homePins = (pins: RentPin[], selected: string | null): MapPin[] => {
      const byId = new Map(pins.map((pin) => [pin.id, pin])), chosen = selected === null ? undefined : byId.get(selected);
      const textOf = (ids: string[]) => ids.length > 1 ? `${ids.length} 個` : byId.get(ids[0])!.text;
      // 房子的標籤字比較大（16px 粗體），寬度要跟著放大，金額才不會被切掉
      const widthOf = (ids: string[]) => Math.ceil(estimateLabelWidth(textOf(ids), undefined, 0) * 1.2) + 28;
      const draw = (ids: string[]): MapPin => ({
        point: [0, 1].map((axis) => ids.reduce((sum, id) => sum + byId.get(id)!.point[axis], 0) / ids.length) as LatLng,
        width: widthOf(ids), height: 38, anchor: 'bottom', className: 'map-pin-host', selected: ids[0] === selected,
        label: ids.map((id) => byId.get(id)!.label).join('；'), onClick: () => ids.length > 1 ? openGroup(ids) : callbacksRef.current.onHomes(ids),
        html: `<span class="map-pin rent-pin${ids[0] === selected ? ' is-selected' : ''}">${escapeHtml(textOf(ids))}</span>`,
      });
      // 正在看的那一個自己一個標籤，不併進別人那一組
      const others = pins.filter((pin) => pin !== chosen && engine.contains(pin.point, .12)).map((pin) => ({ id: pin.id, ...engine.project(pin.point) }));
      // 放得下的先寫價格，放不下的畫成一個點；點疊在一起就合成一組。拉近以後點會變成價格
      const taken: { x: number; y: number; width: number }[] = chosen ? [{ ...engine.project(chosen.point), width: widthOf([chosen.id]) }] : [];
      const priced: string[] = [], rest: typeof others = [];
      for (const pin of others) {
        const width = widthOf([pin.id]);
        if (taken.some((box) => Math.abs(box.y - pin.y) < 46 && Math.abs(box.x - pin.x) < (box.width + width) / 2 + 8)) { rest.push(pin); continue; }
        taken.push({ x: pin.x, y: pin.y, width }); priced.push(pin.id);
      }
      const dot = (ids: string[]): MapPin => ({ ...draw(ids), width: 28, height: 28, anchor: 'center', html: '<span class="map-dot"></span>' });
      return [...groupMapLabels(rest, 16, 16, 0).map(({ ids }) => dot(ids)), ...priced.map((id) => draw([id])), ...(chosen ? [draw([chosen.id])] : [])];
    };

    const render = () => {
      const zoom = engine.getZoom(), center = engine.getCenter();
      cameraRef.current = { center, zoom };
      if (scene.kind !== 'areas') {
        engine.setAreas(cityAreas());
        engine.setPins(scene.kind === 'cities' ? cityPins() : scene.kind === 'homes' ? homePins(scene.pins, scene.selected) : []);
        return;
      }
      const { rents, steps, city, district } = scene, selectedKey = areaKey(city, district);
      const inCity = shapes.districts.filter((area) => area.city === city);
      const priceOf = (area: RentArea) => { const summary = rents.get(area.key); return summary ? `${summary[0].toLocaleString('en-US')}${summary[3] < FEW_RENTS ? '＊' : ''}` : '資料不足'; };
      const say = (area: RentArea) => { const summary = rents.get(area.key); return summary ? `一個月大概 ${money(summary[0])}${summary[3] < FEW_RENTS ? '（租約少 只供參考）' : ''}` : '租約太少 資料不足'; };
      const select = (area: RentArea) => () => callbacksRef.current.onDistrict(area.city, area.district);
      const hover = (area: RentArea) => (inside: boolean) => setHovered((current) => inside ? { key: area.key, title: area.title, text: say(area) } : current?.key === area.key ? null : current);
      const selected = inCity.find((area) => area.key === selectedKey);
      engine.setAreas([...inCity.map((area): MapArea => {
        const summary = rents.get(area.key);
        return { key: area.key, rings: area.rings, fill: summary ? rentColor(summary[0], steps) : '#64748b', fillOpacity: summary ? .7 : .2, stroke: '#ffffff', strokeWeight: 1.5, strokeOpacity: .9, onClick: select(area), onHover: hover(area) };
      }), ...cityAreas(), ...(selected ? [line(`selected:${selected.key}`, selected.rings, '#0f172a', 4)] : [])]);

      const view = size(), middle = worldPixel(center[0], center[1], zoom), origin = { x: middle.x - view.width / 2, y: middle.y - view.height / 2 };
      const labels = inCity.flatMap((area) => {
        if (!rents.has(area.key) && area !== selected) return [];
        const spot = labelSpot(area, origin, zoom, view, 38);
        return spot ? [{ key: area.key, ...spot, weight: area === selected ? Infinity : rents.get(area.key)![3], nameWidth: estimateLabelWidth(area.district, undefined, 4), priceWidth: estimateLabelWidth(priceOf(area), undefined, 8) }] : [];
      });
      const byKey = new Map(inCity.map((area) => [area.key, area]));
      // 畫面外也當成被佔住，名稱才不會往外移到被切掉
      const edges = [-500, view.width + 500].map((x) => ({ x, y: view.height / 2, width: 1000, height: view.height })).concat([-500, view.height + 500].map((y) => ({ x: view.width / 2, y, width: view.width, height: 1000 })));
      engine.setPins(placeAreaLabels(labels, [...occupiedBoxes(container, container.closest('.rent-workspace'), engine, []), ...edges]).map(({ key, mode, x, y, width }): MapPin => {
        const area = byKey.get(key)!;
        return {
          point: fromWorldPixel(origin.x + x, origin.y + y, zoom), width, height: LABEL_HEIGHT[mode], anchor: 'center', className: 'map-area-host',
          html: `<span class="map-area-label">${mode === 'full' ? `<small>${escapeHtml(area.district)}</small>` : ''}<b>${priceOf(area)}</b></span>`,
          label: `${area.title} ${say(area)}`, onClick: select(area), onHover: hover(area),
        };
      }));
    };
    renderRef.current = render;
    /** 面板蓋住左邊多寬：打開時才算；手機橫放很矮，收起來也占掉左上一大塊。手機直放的面板在底部，不算 */
    const covered = () => {
      const card = panel.current, box = card?.getBoundingClientRect(), frame = container.getBoundingClientRect();
      return box && box.width < frame.width * .6 && (card!.dataset.open === 'true' || box.height > frame.height * .35) ? Math.round(box.right - frame.left) : 0;
    };
    /** 房子標籤的一半寬度和高度；手機窄，留剛好就好 */
    const homeMargin = () => ({ x: container.clientWidth < 600 ? 68 : 80, y: container.clientWidth < 600 && container.clientHeight > 300 ? 88 : 56 });
    const corners = (areas: { world: XY[][] }[]) => areas.flatMap(({ world }) => {
      const xs = world[0].map((point) => point[0]), ys = world[0].map((point) => point[1]);
      return [toLatLng([Math.min(...xs), Math.min(...ys)]), toLatLng([Math.max(...xs), Math.max(...ys)])];
    });
    /** 這個畫面要看得到哪些點 */
    const target = (): { points: LatLng[]; margin: ViewMargin } => {
      if (scene.kind === 'cities') return { points: shapes.cities.map(({ anchor }) => toLatLng(anchor)), margin: { x: 46, y: container.clientHeight < 260 ? 20 : 30, near: 10 } };
      const inCity = shapes.districts.filter((area) => area.city === scene.city);
      if (scene.kind === 'city') return { points: corners(inCity), margin: { x: 12, y: 12, near: 12 } };
      if (scene.kind === 'homes') {
        const chosen = scene.pins.filter((pin) => pin.id === scene.selected), group = scene.pins.filter((pin) => scene.only.includes(pin.id));
        const shown = chosen.length ? chosen : group.length ? group : scene.pins;
        if (!shown.length && !inCity.length) return { points: shapes.cities.map(({ anchor }) => toLatLng(anchor)), margin: { x: 46, y: 30, near: 10 } };
        // 很多的時候先對準大部分的房子，不為了兩三個很遠的把整張圖縮到看不清楚
        const core = (axis: 0 | 1) => { const sorted = shown.map((pin) => pin.point[axis]).sort((a, b) => a - b); return [sorted[Math.floor(sorted.length * .06)], sorted[Math.ceil(sorted.length * .94) - 1]]; };
        if (!chosen.length && !group.length && shown.length > 20) { const [lat, lng] = [core(0), core(1)]; return { points: [[lat[0], lng[0]], [lat[1], lng[1]]], margin: { ...homeMargin(), near: 13 } }; }
        return shown.length ? { points: shown.map((pin) => pin.point), margin: { ...homeMargin(), near: chosen.length ? 15 : group.length ? 17 : 13 } } : { points: corners(inCity), margin: { x: 12, y: 12, near: 12 } };
      }
      // 只對準租約多的行政區：新北市含山區很大，全部塞進畫面會小到看不清楚；手機至少拉近到 11 級才放得下區名
      const known = inCity.filter((area) => scene.rents.has(area.key)), many = known.filter((area) => scene.rents.get(area.key)![3] >= FEW_RENTS);
      const shown = many.length > 2 ? many : known.length ? known : inCity, narrow = container.clientWidth < 600;
      return { points: shown.map(({ anchor }) => toLatLng(anchor)), margin: { x: narrow ? 24 : 40, y: narrow ? 24 : 30, near: 12, far: known.length ? 11 : 8 } };
    };
    const aim = () => {
      // 一次算好再移動：Google 移動後不會馬上回報新位置，邊移動邊讀會停在舊的地方
      const { points, margin } = target();
      coveredRef.current = covered();
      const camera = viewCamera(points, size(), coveredRef.current, margin);
      engine.setView(camera.center, camera.zoom);
    };
    aimRef.current = { aim, covered };
    const wanted = aimKey(scene), district = scene.kind === 'areas' ? scene.district : '';
    if (aimedRef.current !== wanted) {
      const picked = scene.kind === 'homes' && scene.selected !== null, before = beforeRef.current;
      if (picked && !before && aimedRef.current && cameraRef.current) beforeRef.current = { key: aimedRef.current, camera: cameraRef.current, moved: movedRef.current };
      if (!picked) beforeRef.current = null;
      aimedRef.current = wanted;
      if (!picked && before?.key === wanted) {
        movedRef.current = before.moved;
        engine.setView(before.camera.center, before.camera.zoom);
      } else {
        movedRef.current = false;
        aim();
      }
      setHovered(null);
    } else if (district !== districtRef.current && scene.kind === 'areas' && cameraRef.current) {
      // 從清單選了畫面外的一區，移過去讓人看得到
      const area = shapes.districts.find((item) => item.key === areaKey(scene.city, district));
      const center = area && revealPoint(toLatLng(area.anchor), cameraRef.current, size(), covered(), { x: 48, top: 32, bottom: 32 });
      if (center) { movedRef.current = true; engine.setView(center, cameraRef.current.zoom); }
    }
    districtRef.current = district;
    render();
    const stop = engine.onSettled(render);
    return () => { stop(); renderRef.current = null; aimRef.current = null; };
  }, [engine, shapes, scene, panel]);

  return (
    <div className="rent-map" data-scene={scene.kind}>
      <div className="interactive-map" data-map-engine={engine?.kind ?? 'loading'} lang="zh-Hant-TW">
        {hovered && scene.kind === 'areas' && <p className="map-area-info" aria-hidden="true"><b>{hovered.title}</b>{hovered.text}</p>}
        <div key={canvasKey} className="interactive-map-canvas" ref={containerRef} role="application" aria-label="地圖 可拖曳移動 用加減按鈕縮放" />
        {failed && <p className="map-load-message" role="alert">地圖暫時無法載入 清單一樣可以用</p>}
      </div>
    </div>
  );
}
