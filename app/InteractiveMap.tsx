"use client";

import { useEffect, useRef, useState } from "react";
import { useGoogleMaps } from "./GoogleMapsProvider";
import { LABEL_HEIGHT, labelSpot, levelAt, MIN_SAMPLE, placeAreaLabels, priceColor, type AreaLevel, type MapAreaInfo, type MapAreas, type MapLevel } from "./map-areas";
import type { MapArea, MapEngine, MapPin } from "./map-engine";
import { fromWorldPixel, worldPixel } from "./map-geo";
import { estimateLabelWidth, groupMapLabels } from "./map-layout";

type MapProject = {
  id: string; name: string; region: string; city: string; district: string;
  price: { median: number } | null;
  firstRegistrationDate: string | null;
  amenity?: { location: { method: string; label?: string } };
  latitude?: number; longitude?: number;
  block: number | null;
};
type AmenityCategory = "convenience" | "pxmart" | "costco" | "station" | "school" | "medical" | "market" | "park" | "pharmacy" | "parking";
type AmenityPoi = { id: string; name: string; category: AmenityCategory; latitude: number; longitude: number };
export type MapCamera = { center: [number, number]; zoom: number };
export type MapTier = "area" | "district" | "project";
export type MapViewport = { ids: string[]; camera: MapCamera; tier: MapTier; level: MapLevel };
type Props = {
  projects: MapProject[]; activeId: string;
  onSelect?: (id: string) => void;
  /** name 是區塊名稱；點「N 案 ＋」群組時沒有名稱 */
  onClusterSelect?: (ids: string[], name?: string, summary?: string) => void;
  onViewportChange?: (viewport: MapViewport) => void;
  onUserNavigate?: () => void;
  onCitySelect?: (city: string) => void;
  onDistrictSelect?: (city: string, district: string) => void;
  districtCenters?: Record<string, number[]>;
  /** 區塊與房價；undefined 是載入中，null 是沒有區塊（只顯示建案標籤） */
  areas?: MapAreas | null;
  scopeKey?: string;
  initialCamera?: MapCamera;
  focusRequest?: { id: string; sequence: number; zoomIn?: boolean } | null;
  resetSequence?: number;
  compact?: boolean; pois?: AmenityPoi[]; visibleAmenityCategories?: AmenityCategory[];
};
const emptyCenters: Record<string, number[]> = {};
const emptyPois: AmenityPoi[] = [];
const emptyCategories: AmenityCategory[] = [];
const amenitySymbols: Record<AmenityCategory, string> = { convenience: "商", pxmart: "全", costco: "好", station: "站", school: "學", medical: "醫", market: "市", park: "園", pharmacy: "藥", parking: "停" };
const overviewCenter: [number, number] = [24.96, 121.28];

function hasIndividualLocation(project: MapProject) {
  const method = project.amenity?.location.method;
  return Number.isFinite(project.latitude) && Number.isFinite(project.longitude) && method !== "region-center" && method !== "catalogue-fallback";
}
function districtKey(project: MapProject) { return `${project.city}::${project.district}`; }
function projectPoint(project: MapProject, centers: Record<string, number[]>): [number, number] {
  if (hasIndividualLocation(project)) return [project.latitude!, project.longitude!];
  const point = centers[districtKey(project)];
  if (point?.length === 2 && point.every(Number.isFinite)) return [point[0], point[1]];
  throw new Error(`缺少 ${districtKey(project)} 的行政區中心`);
}
const outlineOf: Partial<Record<MapLevel, AreaLevel>> = { district: "city", block: "district", project: "district" };
const areaText = (area: MapAreaInfo) => area.median === null ? "沒有成交資料" : `${area.median} 萬／坪・${area.count.toLocaleString("zh-TW")} 案有成交${area.count < MIN_SAMPLE ? "（僅供參考）" : ""}`;
function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[character] || character);
}

export default function InteractiveMap({
  projects, activeId, onSelect, onClusterSelect, onViewportChange, onUserNavigate, onCitySelect, onDistrictSelect,
  districtCenters = emptyCenters, areas = null, scopeKey = "", initialCamera, focusRequest, resetSequence = 0,
  compact = false, pois = emptyPois, visibleAmenityCategories = emptyCategories,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const callbacksRef = useRef({ onSelect, onClusterSelect, onViewportChange, onUserNavigate, onCitySelect, onDistrictSelect });
  /** 點開的區塊：其他區塊維持一塊一個房價，只有這一塊顯示裡面的建案 */
  const openRef = useRef<{ key: string; zoom: number; openedAt: number; fit: () => void } | null>(null);
  const [hovered, setHovered] = useState<MapAreaInfo | null>(null);
  /** 這個範圍上次停在哪裡 */
  const rememberedRef = useRef(initialCamera);
  const fittedScopeRef = useRef<string | null>(null);
  const resetRef = useRef(resetSequence);
  const renderRef = useRef<(() => void) | null>(null);
  const { mapKey, failMap } = useGoogleMaps();
  // Google 中途失敗換成 OpenStreetMap 時，停在同一個位置，不跳回全景
  const cameraRef = useRef(initialCamera);
  const [engine, setEngine] = useState<MapEngine | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    callbacksRef.current = { onSelect, onClusterSelect, onViewportChange, onUserNavigate, onCitySelect, onDistrictSelect };
  }, [onSelect, onClusterSelect, onViewportChange, onUserNavigate, onCitySelect, onDistrictSelect]);

  useEffect(() => { rememberedRef.current = initialCamera; }, [initialCamera]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let cancelled = false;
    let created: MapEngine | undefined;
    const options = {
      center: cameraRef.current?.center || overviewCenter, zoom: cameraRef.current?.zoom ?? 10, compact,
      onUserNavigate: () => callbacksRef.current.onUserNavigate?.(),
    };
    // 看得見才建立：Google 每建立一張地圖就算一次用量，詳細頁的地圖收在摺疊區裡，不打開就不該花額度
    const create = () => mapKey
      ? import("./map-engine-google").then(({ createGoogleEngine }) => createGoogleEngine(container, { ...options, apiKey: mapKey, onFailure: failMap }))
      : import("./map-engine-leaflet").then(({ createLeafletEngine }) => createLeafletEngine(container, options));
    const resizeObserver = new ResizeObserver(() => {
      created?.resize();
      // 手機點開區塊時清單會展開、地圖變矮，要重新對準，建案才不會被擠出畫面
      if (openRef.current && performance.now() - openRef.current.openedAt < 1000) openRef.current.fit();
      renderRef.current?.();
    });
    const visible = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      visible.disconnect();
      create().then((next) => {
        if (cancelled) { next.destroy(); return; }
        created = next;
        resizeObserver.observe(container);
        setEngine(next);
      }).catch(() => {
        if (cancelled) return;
        if (mapKey) failMap(); // 換成 OpenStreetMap 再試
        else setFailed(true);
      });
    });
    visible.observe(container);
    return () => {
      cancelled = true;
      visible.disconnect();
      resizeObserver.disconnect();
      created?.destroy();
      setEngine(null);
    };
  }, [compact, failMap, mapKey]);

  useEffect(() => {
    if (!engine || areas === undefined) return;
    const located = projects.filter(hasIndividualLocation);
    const oneDistrict = projects.length > 0 && new Set(projects.map(districtKey)).size === 1;
    const oneCity = projects.length > 0 && new Set(projects.map((p) => p.city)).size === 1;

    // 每個區塊有哪些符合條件的建案
    const matches = new Map<string, MapProject[]>();
    if (areas) for (const level of ["city", "district", "block"] as const) for (const project of projects) {
      const key = areas.keyOf(level, project);
      if (!key) continue;
      const list = matches.get(key);
      if (list) list.push(project); else matches.set(key, [project]);
    }

    const render = () => {
      const pins: MapPin[] = [], zoom = engine.getZoom();
      if (openRef.current && zoom < openRef.current.zoom - 1) openRef.current = null;
      let level: MapLevel = compact || !areas ? "project" : levelAt(zoom, { oneCity, oneDistrict });
      if (openRef.current && level === "district") level = "block";
      const openKey = level === "block" ? openRef.current?.key : undefined;
      // 左邊清單：拉遠列縣市或行政區，拉近列建案
      const tier: MapTier = level === "project" || level === "block" ? "project" : level === "city" || (!oneCity && zoom < 11) ? "area" : "district";
      containerRef.current?.setAttribute("data-level", level);
      const visibleIds = located.filter((project) => engine.contains(projectPoint(project, districtCenters))).map((p) => p.id);
      const camera = { center: engine.getCenter(), zoom };
      cameraRef.current = camera;
      if (!compact) callbacksRef.current.onViewportChange?.({ ids: visibleIds, camera, tier, level });
      const addMarker = (point: [number, number], html: string, className: string, width: number, label: string, click: () => void, selected = false) => {
        pins.push({ point, html, className, width, height: 36, anchor: "bottom", label, onClick: click, selected });
      };
      const select = (area: MapAreaInfo) => {
        if (area.level === "city") { callbacksRef.current.onCitySelect?.(area.city); return; }
        const inside = (matches.get(area.key) ?? []).filter(hasIndividualLocation);
        if (area.level === "district" || !inside.length) { callbacksRef.current.onDistrictSelect?.(area.city, area.district!); return; }
        const open = { key: area.key, zoom, openedAt: performance.now(), fit: () => {
          engine.fit(inside.map((p) => projectPoint(p, districtCenters)), containerRef.current!.clientWidth < 600 ? [50, 60] : [90, 90], 17);
          open.zoom = engine.getZoom();
        } };
        open.fit();
        openRef.current = open;
        callbacksRef.current.onClusterSelect?.(inside.map((p) => p.id), area.name, areaText(area));
        renderRef.current?.();
      };
      const hover = (area: MapAreaInfo) => (inside: boolean) => setHovered((current) => (inside ? area : current?.key === area.key ? null : current));
      const shown = level === "project" ? "block" : level;
      if (areas) {
        const shapes = areas[shown].map((area): MapArea => {
          const active = matches.has(area.key), open = area.key === openKey;
          return {
            key: area.key, rings: area.rings, fill: active && area.median !== null ? priceColor(area.median) : "#64748b",
            fillOpacity: open ? .06 : !active || area.median === null ? .16 : level === "project" ? .14 : area.count < MIN_SAMPLE ? .4 : .7,
            stroke: open ? "#0f172a" : "#ffffff", strokeWeight: open ? 3 : 1.5, strokeOpacity: open ? 1 : active ? .9 : .4,
            onHover: hover(area), onClick: active && level !== "project" && !open ? () => select(area) : undefined,
          };
        });
        const outline = areas[outlineOf[level] ?? "city"].map((area): MapArea => ({ key: `outline:${area.key}`, rings: area.rings, fill: "#000000", fillOpacity: 0, stroke: "#334155", strokeWeight: 2, strokeOpacity: .75 }));
        engine.setAreas([...shapes, ...outline]);
        // 換層級後原本指到的區塊已經不在畫面上，說明也要收掉
        setHovered((current) => (current && current.level !== shown ? null : current));
      }

      // Only actual reference coordinates become project pins. Missing locations
      // stay available in the results panel, never as a pretend project pin.
      const pinned = level === "project" ? located : located.filter((p) => p.id === activeId || (openKey && areas!.keyOf("block", p) === openKey));
      const byId = new Map(pinned.map((p) => [p.id, p]));
      const points = pinned.filter((p) => engine.contains(projectPoint(p, districtCenters), .12)).map((p) => {
        const point = engine.project(projectPoint(p, districtCenters));
        return { id: p.id, x: point.x, y: point.y };
      });
      const captionOf = (project: MapProject) => project.price ? `${project.price.median} 萬` : project.name;
      // 標籤寬度跟著文字（建案名稱最長 150px，其餘以 … 省略），碰撞判斷也用同一個寬度
      const pinWidth = (ids: string[]) => ids.length === 1 ? Math.min(150, Math.max(64, estimateLabelWidth(captionOf(byId.get(ids[0])!), undefined, 26))) : Math.max(64, estimateLabelWidth("＋", ids.length, 34));
      groupMapLabels(points, pinWidth, 36, 8).forEach((group) => {
        const items = group.ids.map((id) => byId.get(id)!);
        const selected = group.ids.includes(activeId);
        if (items.length === 1) {
          const project = items[0];
          const caption = captionOf(project);
          const label = `查看 ${project.name}，${project.price ? `${caption}／坪` : "成交資料待補"}，${project.amenity?.location.label || "道路參考位置"}`;
          addMarker(projectPoint(project, districtCenters), `<span class="map-pin ${selected ? "is-selected" : ""} ${project.price ? "" : "no-price"}">${escapeHtml(caption)}</span>`, "map-pin-host", pinWidth(group.ids), label, () => callbacksRef.current.onSelect?.(project.id), selected);
        } else {
          // Geographic centroid is stable and independent of screen offsets.
          const center: [number, number] = [
            items.reduce((sum, p) => sum + p.latitude!, 0) / items.length,
            items.reduce((sum, p) => sum + p.longitude!, 0) / items.length,
          ];
          addMarker(center, `<span class="map-pin map-group-pin ${selected ? "is-selected" : ""}"><b>${items.length}</b> 案 <span aria-hidden="true">＋</span></span>`, "map-pin-host map-group-host", pinWidth(group.ids), `查看附近 ${items.length} 個建案`, () => {
            engine.setView(center, Math.min(engine.getZoom() + 2, 19));
            callbacksRef.current.onClusterSelect?.(group.ids);
          }, selected);
        }
      });

      // 房價標籤要避開圖例、按鈕、版權文字和剛才放的建案標籤
      if (areas && level !== "project") {
        const size = { width: containerRef.current!.clientWidth, height: containerRef.current!.clientHeight };
        const center = worldPixel(camera.center[0], camera.center[1], zoom);
        const origin = { x: center.x - size.width / 2, y: center.y - size.height / 2 };
        const byKey = new Map(areas[shown].map((area) => [area.key, area]));
        const nameOf = (area: MapAreaInfo) => area.median !== null && area.count < MIN_SAMPLE ? `${area.name}・${area.count} 案` : area.name;
        const priceOf = (area: MapAreaInfo) => area.median === null ? "未確認" : `${area.median} 萬`;
        const labels = areas[shown].flatMap((area) => {
          if (!matches.has(area.key) || area.key === openKey) return [];
          const spot = labelSpot(area, origin, zoom, size);
          return spot ? [{ key: area.key, ...spot, weight: matches.get(area.key)!.length, nameWidth: estimateLabelWidth(nameOf(area), undefined, 4), priceWidth: estimateLabelWidth(priceOf(area), undefined, 8) }] : [];
        });
        const frame = containerRef.current!.getBoundingClientRect();
        const blocked = [...(containerRef.current!.closest(".map-stage")?.querySelectorAll(".map-price-legend, .map-tools-control > summary, .map-zoom-control, .leaflet-control-zoom, .leaflet-control-attribution, .gm-style-cc") ?? [])].map((element) => {
          const rect = element.getBoundingClientRect();
          return { x: rect.left - frame.left + rect.width / 2, y: rect.top - frame.top + rect.height / 2, width: rect.width, height: rect.height };
        }).concat(pins.map((pin) => { const at = engine.project(pin.point); return { x: at.x, y: at.y - pin.height / 2, width: pin.width, height: pin.height }; }));
        for (const { key, mode, x, y, width } of placeAreaLabels(labels, blocked)) {
          const area = byKey.get(key)!;
          pins.push({
            point: fromWorldPixel(origin.x + x, origin.y + y, zoom), width, height: LABEL_HEIGHT[mode], anchor: "center", className: "map-area-host",
            html: `<span class="map-area-label">${mode === "full" ? `<small>${escapeHtml(nameOf(area))}</small>` : ""}<b>${priceOf(area)}</b></span>`,
            label: `${area.title}，${areaText(area)}`, onClick: () => select(area), onHover: hover(area),
          });
        }
      }
      engine.setPins(pins);
    };
    renderRef.current = render;
    render();
    const stop = engine.onSettled(render);
    return () => { stop(); renderRef.current = null; };
  }, [activeId, areas, compact, districtCenters, engine, projects]);

  useEffect(() => {
    if (!engine) return;
    if (fittedScopeRef.current === scopeKey && resetRef.current === resetSequence) return;
    // 換地區或篩選條件時沿用同一張地圖（重新建立會閃一下，Google 也會多算一次用量）；看過的範圍回到上次的位置
    const remembered = fittedScopeRef.current === scopeKey ? undefined : rememberedRef.current;
    fittedScopeRef.current = scopeKey;
    resetRef.current = resetSequence;
    openRef.current = null;
    setHovered(null);
    if (remembered) { engine.setView(remembered.center, remembered.zoom); renderRef.current?.(); return; }
    if (!projects.length) { renderRef.current?.(); return; }
    const oneDistrict = new Set(projects.map(districtKey)).size === 1;
    const located = projects.filter(hasIndividualLocation);
    const fitProjects = oneDistrict && located.length ? located : projects;
    engine.fit(fitProjects.map((p) => projectPoint(p, districtCenters)), compact ? [32, 32] : containerRef.current!.clientWidth < 600 ? [36, 40] : [70, 64], compact ? 15 : oneDistrict ? 16 : 12);
    renderRef.current?.();
  }, [projects, engine, compact, districtCenters, scopeKey, resetSequence]);

  useEffect(() => {
    if (!engine || !focusRequest) return;
    const project = projects.find((p) => p.id === focusRequest.id);
    if (project && hasIndividualLocation(project)) engine.setView(projectPoint(project, districtCenters), focusRequest.zoomIn ? Math.max(16, engine.getZoom()) : engine.getZoom());
  }, [engine, focusRequest, projects, districtCenters]);

  useEffect(() => {
    engine?.setPois(pois.filter((poi) => visibleAmenityCategories.includes(poi.category)).map((poi) => ({
      point: [poi.latitude, poi.longitude], className: "amenity-poi-host", width: 30, height: 30, anchor: "center", label: poi.name,
      html: `<span class="amenity-poi-marker poi-${poi.category}">${amenitySymbols[poi.category]}</span>`,
    })));
  }, [engine, pois, visibleAmenityCategories]);

  return (
    <div className={`interactive-map ${compact ? "compact" : ""}`} data-map-engine={engine?.kind ?? "loading"} lang="zh-Hant-TW">
      {hovered && <p className="map-area-info" aria-hidden="true"><b>{hovered.title}</b>{areaText(hovered)}</p>}
      <div key={mapKey ? "google" : "leaflet"} className="interactive-map-canvas" ref={containerRef} role="application" aria-label="建案地圖，可拖曳移動、使用加減按鈕縮放" />
      {failed && <p className="map-load-message" role="alert">地圖暫時無法載入，仍可從建案清單查看資料。</p>}
    </div>
  );
}
