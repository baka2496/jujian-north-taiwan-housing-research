"use client";

import { useEffect, useRef, useState } from "react";
import { useGoogleMaps } from "./GoogleMapsProvider";
import type { MapEngine, MapPin } from "./map-engine";
import { estimateLabelWidth, groupMapLabels } from "./map-layout";

type MapProject = {
  id: string; name: string; region: string; city: string; district: string;
  price: { median: number } | null;
  firstRegistrationDate: string | null;
  amenity?: { location: { method: string; label?: string } };
  latitude?: number; longitude?: number;
};
type AmenityCategory = "convenience" | "pxmart" | "costco" | "station" | "school" | "medical" | "market" | "park" | "pharmacy" | "parking";
type AmenityPoi = { id: string; name: string; category: AmenityCategory; latitude: number; longitude: number };
export type MapCamera = { center: [number, number]; zoom: number };
export type MapTier = "area" | "district" | "project";
export type MapViewport = { ids: string[]; camera: MapCamera; tier: MapTier };
type Props = {
  projects: MapProject[]; activeId: string;
  onSelect?: (id: string) => void;
  onClusterSelect?: (ids: string[]) => void;
  onViewportChange?: (viewport: MapViewport) => void;
  onUserNavigate?: () => void;
  onCitySelect?: (city: string) => void;
  onDistrictSelect?: (city: string, district: string) => void;
  districtCenters?: Record<string, number[]>;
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
function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[character] || character);
}

export default function InteractiveMap({
  projects, activeId, onSelect, onClusterSelect, onViewportChange, onUserNavigate, onCitySelect, onDistrictSelect,
  districtCenters = emptyCenters, scopeKey = "", initialCamera, focusRequest, resetSequence = 0,
  compact = false, pois = emptyPois, visibleAmenityCategories = emptyCategories,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const callbacksRef = useRef({ onSelect, onClusterSelect, onViewportChange, onUserNavigate, onCitySelect, onDistrictSelect });
  const initialRef = useRef({ initialCamera, scopeKey });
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
    const resizeObserver = new ResizeObserver(() => { created?.resize(); renderRef.current?.(); });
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
    if (!engine) return;
    const located = projects.filter(hasIndividualLocation);
    const oneDistrict = projects.length > 0 && new Set(projects.map(districtKey)).size === 1;
    const oneCity = projects.length > 0 && new Set(projects.map((p) => p.city)).size === 1;

    const render = () => {
      const pins: MapPin[] = [];
      const tier: MapTier = compact || oneDistrict || engine.getZoom() >= 14 ? "project" : oneCity || engine.getZoom() >= 11 ? "district" : "area";
      containerRef.current?.setAttribute("data-tier", tier);
      const visibleIds = located.filter((project) => engine.contains(projectPoint(project, districtCenters))).map((p) => p.id);
      const camera = { center: engine.getCenter(), zoom: engine.getZoom() };
      cameraRef.current = camera;
      if (!compact) callbacksRef.current.onViewportChange?.({ ids: visibleIds, camera, tier });
      const addMarker = (point: [number, number], html: string, className: string, width: number, label: string, click: () => void, selected = false) => {
        pins.push({ point, html, className, width, height: 36, anchor: "bottom", label, onClick: click, selected });
      };
      if (tier === "project") {
        // Only actual reference coordinates become project pins. Missing locations
        // stay available in the results panel, never as a pretend project pin.
        const byId = new Map(located.map((p) => [p.id, p]));
        const points = located.filter((p) => engine.contains(projectPoint(p, districtCenters), .12)).map((p) => {
          const point = engine.project(projectPoint(p, districtCenters));
          return { id: p.id, x: point.x, y: point.y };
        });
        const captionOf = (project: MapProject) => project.price ? `${project.price.median} 萬／坪` : project.name;
        // 標籤寬度跟著文字（建案名稱最長 150px，其餘以 … 省略），碰撞判斷也用同一個寬度
        const pinWidth = (ids: string[]) => ids.length === 1 ? Math.min(150, Math.max(64, estimateLabelWidth(captionOf(byId.get(ids[0])!), undefined, 26))) : Math.max(64, estimateLabelWidth("＋", ids.length, 34));
        groupMapLabels(points, pinWidth, 36, 8).forEach((group) => {
          const items = group.ids.map((id) => byId.get(id)!);
          const selected = group.ids.includes(activeId);
          if (items.length === 1) {
            const project = items[0];
            const caption = captionOf(project);
            const label = `查看 ${project.name}，${project.price ? caption : "成交資料待補"}，${project.amenity?.location.label || "道路參考位置"}`;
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
      } else {
        const groups = new Map<string, MapProject[]>();
        projects.forEach((p) => { const key = tier === "area" ? p.city : districtKey(p); groups.set(key, [...(groups.get(key) || []), p]); });
        const summaries = [...groups.entries()].map(([id, items]) => {
          const first = items[0];
          const points = items.map((p) => projectPoint(p, districtCenters));
          const fallback = districtCenters[districtKey(first)];
          const point: [number, number] = tier === "district" && fallback
            ? [fallback[0], fallback[1]]
            : [points.reduce((sum, p) => sum + p[0], 0) / points.length, points.reduce((sum, p) => sum + p[1], 0) / points.length];
          const name = tier === "area" ? first.city : first.district;
          const screen = engine.project(point);
          return { id, items, first, point, name, x: screen.x, y: screen.y };
        });
        const byId = new Map(summaries.map((summary) => [summary.id, summary]));
        // 2026-11 使用者：「都要超出標籤了，太擠了」——合併的標籤只寫「198 案 ＋」，不再寫「2 個行政區」；
        // 每個標籤的寬度依文字估算，標籤之間至少留 10px。
        const countOf = (ids: string[]) => ids.reduce((sum, id) => sum + byId.get(id)!.items.length, 0);
        const regionWidth = (ids: string[]) => ids.length === 1 ? estimateLabelWidth(byId.get(ids[0])!.name, countOf(ids)) : estimateLabelWidth("＋", countOf(ids));
        groupMapLabels(summaries, regionWidth, 34, 10).forEach((group) => {
          const members = group.ids.map((id) => byId.get(id)!);
          const first = members[0];
          const point: [number, number] = [members.reduce((sum, m) => sum + m.point[0], 0) / members.length, members.reduce((sum, m) => sum + m.point[1], 0) / members.length];
          const count = countOf(group.ids);
          const countText = `${count.toLocaleString("zh-TW")} 案`;
          const html = members.length === 1
            ? `<span class="map-region-pin"><b>${escapeHtml(first.name)}</b><small>${countText}</small></span>`
            : `<span class="map-region-pin is-group"><b>${countText}</b><small aria-hidden="true">＋</small></span>`;
          addMarker(point, html, "map-pin-host map-region-host", regionWidth(group.ids), `${members.length === 1 ? "選擇" : "放大查看"} ${members.map((m) => m.first.city + (tier === "district" ? m.first.district : "")).join("、")}，${count} 個建案`, () => {
            if (members.length > 1) engine.setView(point, Math.min(engine.getZoom() + 1, 19));
            else if (tier === "area") callbacksRef.current.onCitySelect?.(first.first.city);
            else callbacksRef.current.onDistrictSelect?.(first.first.city, first.first.district);
          });
        });
      }
      engine.setPins(pins);
    };
    renderRef.current = render;
    render();
    const stop = engine.onSettled(render);
    return () => { stop(); renderRef.current = null; };
  }, [activeId, compact, districtCenters, engine, projects]);

  useEffect(() => {
    if (!engine) return;
    if (fittedScopeRef.current === scopeKey && resetRef.current === resetSequence) return;
    const restore = fittedScopeRef.current === null && initialRef.current.initialCamera && initialRef.current.scopeKey === scopeKey;
    fittedScopeRef.current = scopeKey;
    resetRef.current = resetSequence;
    if (restore) { renderRef.current?.(); return; }
    if (!projects.length) { renderRef.current?.(); return; }
    const oneDistrict = new Set(projects.map(districtKey)).size === 1;
    const located = projects.filter(hasIndividualLocation);
    const fitProjects = oneDistrict && located.length ? located : projects;
    engine.fit(fitProjects.map((p) => projectPoint(p, districtCenters)), compact ? [32, 32] : [70, 64], compact ? 15 : oneDistrict ? 16 : 12);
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
      <div key={mapKey ? "google" : "leaflet"} className="interactive-map-canvas" ref={containerRef} role="application" aria-label="建案地圖，可拖曳移動、使用加減按鈕縮放" />
      {failed && <p className="map-load-message" role="alert">地圖暫時無法載入，仍可從建案清單查看資料。</p>}
    </div>
  );
}
