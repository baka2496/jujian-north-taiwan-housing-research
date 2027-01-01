import { useEffect, useRef, useState, type RefObject } from "react";
import { useGoogleMaps } from "./GoogleMapsProvider";
import { edgeColor, landOf } from "./map-edge";
import type { MapEngine, MapPin } from "./map-engine";
import { fromWorldPixel, worldPixel } from "./map-geo";
import { loadMapBlocks } from "./site-data";

export type MapCamera = { center: [number, number]; zoom: number };
type Options = {
  start: MapCamera; compact?: boolean;
  onUserNavigate?: () => void;
  /** 地圖容器大小改變後 */
  onResize?: () => void;
};

/**
 * 建立地圖；建案地圖和租房地圖共用。有金鑰用 Google，失敗或額度用完換成 OpenStreetMap。
 * cameraRef 由畫面自己更新，Google 中途失敗時，新的地圖停在同一個位置，不跳回全景。
 */
export function useMapEngine(containerRef: RefObject<HTMLDivElement | null>, cameraRef: RefObject<MapCamera | undefined>, { start, compact = false, onUserNavigate, onResize }: Options) {
  const { mapKey, failMap } = useGoogleMaps();
  /** canvasKey：換地圖時容器要重新建立，才不會留下前一種地圖的東西 */
  const canvasKey = mapKey ? "google" : "leaflet";
  const [created, setCreated] = useState<{ engine: MapEngine; canvasKey: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const latest = useRef({ start, onUserNavigate, onResize });
  useEffect(() => { latest.current = { start, onUserNavigate, onResize }; });

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let cancelled = false;
    let current: MapEngine | undefined;
    const options = {
      ...(cameraRef.current ?? latest.current.start), compact,
      onUserNavigate: () => latest.current.onUserNavigate?.(),
    };
    // 看得見才建立：Google 每建立一張地圖就算一次用量，詳細頁的地圖收在摺疊區裡，不打開就不該花額度
    const create = () => mapKey
      ? import("./map-engine-google").then(({ createGoogleEngine }) => createGoogleEngine(container, { ...options, apiKey: mapKey, onFailure: failMap }))
      : import("./map-engine-leaflet").then(({ createLeafletEngine }) => createLeafletEngine(container, options));
    const resizeObserver = new ResizeObserver(() => {
      current?.resize();
      latest.current.onResize?.();
    });
    const visible = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      visible.disconnect();
      create().then((next) => {
        if (cancelled) { next.destroy(); return; }
        current = next;
        resizeObserver.observe(container);
        setCreated({ engine: next, canvasKey });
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
      // 等這一輪畫面更新完才拆：同一輪裡其他程式手上可能還拿著這張地圖
      queueMicrotask(() => current?.destroy());
      setCreated(null);
    };
  }, [cameraRef, canvasKey, compact, containerRef, failMap, mapKey]);

  const engine = created?.canvasKey === canvasKey ? created.engine : null;
  // 動態島那一排跟著地圖最上緣的顏色，離開地圖就還原
  useEffect(() => {
    if (!engine || compact) return;
    const root = document.documentElement;
    let stop: (() => void) | undefined, cancelled = false;
    loadMapBlocks().then((file) => {
      if (cancelled) return;
      const land = landOf(file);
      const paint = () => {
        const container = containerRef.current;
        if (!container?.clientWidth) return;
        const zoom = engine.getZoom(), center = engine.getCenter(), middle = worldPixel(center[0], center[1], zoom);
        const top = [-.4, 0, .4].map((part) => fromWorldPixel(middle.x + container.clientWidth * part, middle.y - container.clientHeight / 2, zoom));
        root.style.setProperty("--m-edge", edgeColor(engine.kind, top, zoom, land));
      };
      paint();
      stop = engine.onSettled(paint);
    }).catch(() => { /* 沒有界線資料就用一般底色 */ });
    return () => { cancelled = true; stop?.(); root.style.removeProperty("--m-edge"); };
  }, [compact, containerRef, engine]);

  // Google 剛失敗的那一刻，舊地圖已經拆掉、新的還沒好；這時不能把舊地圖交出去
  return { engine, failed, canvasKey };
}

const COVERS = ".map-price-legend, .map-tools-control > summary, .map-zoom-control, .leaflet-control-zoom, .leaflet-control-attribution, .gm-style-cc, .sheet, .map-pill, .rent-legend";
/** Google 標誌固定在左下角，比標籤晚出現，所以直接留位置，不等它放上去再量 */
const GOOGLE_LOGO = { width: 84, height: 32 };
/** 圖例、按鈕、版權文字、Google 標誌和已經放好的標籤佔住的位置；色塊上的文字要避開 */
export function occupiedBoxes(container: HTMLElement, stage: Element | null, engine: MapEngine, pins: MapPin[]) {
  const frame = container.getBoundingClientRect();
  const logo = engine.kind === "google" ? [{ x: GOOGLE_LOGO.width / 2, y: frame.height - GOOGLE_LOGO.height / 2, ...GOOGLE_LOGO }] : [];
  return [...(stage?.querySelectorAll(COVERS) ?? [])].map((element) => {
    const rect = element.getBoundingClientRect();
    return { x: rect.left - frame.left + rect.width / 2, y: rect.top - frame.top + rect.height / 2, width: rect.width, height: rect.height };
  }).concat(pins.map((pin) => { const at = engine.project(pin.point); return { x: at.x, y: pin.anchor === "bottom" ? at.y - pin.height / 2 : at.y, width: pin.width, height: pin.height }; })).concat(logo);
}
export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[character] || character);
