import { containerPoint, fitCamera, insideContainer, type LatLng } from "./map-geo";
import { listenForUserNavigation, MAX_ZOOM, MIN_ZOOM, type MapEngine, type MapArea, type MapEngineOptions, type MapPin } from "./map-engine";

declare global {
  interface Window { gm_authFailure?: () => void; jujianGoogleMapsReady?: () => void }
}

const LOAD_TIMEOUT_MS = 12_000;
const failureListeners = new Set<() => void>();
let loading: Promise<void> | null = null;

/** 整頁只載入一次 Google 地圖程式。金鑰無效、網域不允許、沒有帳單或額度用完時，Google 會呼叫 gm_authFailure。 */
export function loadGoogleMaps(apiKey: string): Promise<void> {
  loading ??= new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Google 地圖載入逾時")), LOAD_TIMEOUT_MS);
    window.gm_authFailure = () => { failureListeners.forEach((listener) => listener()); };
    window.jujianGoogleMapsReady = () => { clearTimeout(timer); resolve(); };
    const script = document.createElement("script");
    script.async = true;
    script.src = `https://maps.googleapis.com/maps/api/js?${new URLSearchParams({ key: apiKey, v: "weekly", loading: "async", language: "zh-TW", region: "TW", callback: "jujianGoogleMapsReady" })}`;
    script.onerror = () => { clearTimeout(timer); reject(new Error("Google 地圖程式載入失敗")); };
    document.head.appendChild(script);
  });
  return loading;
}

/**
 * Google 顯示錯誤畫面時的元素。實測有些錯誤（例如 ApiProjectMapError）不會呼叫 gm_authFailure，
 * 只跳出「這個網頁無法正確載入 Google 地圖」視窗（dismissButton）並蓋上浮水印，所以兩種都要抓。
 */
const ERROR_SELECTOR = ".gm-err-container, .gm-err-content, .dismissButton";

export async function createGoogleEngine(container: HTMLElement, options: MapEngineOptions & { apiKey: string; onFailure: () => void }): Promise<MapEngine> {
  await loadGoogleMaps(options.apiKey);
  const { maps } = window.google;
  const map = new maps.Map(container, {
    center: { lat: options.center[0], lng: options.center[1] }, zoom: options.zoom, minZoom: MIN_ZOOM, maxZoom: MAX_ZOOM,
    // greedy：滾輪直接縮放並以滑鼠位置為中心、手機單指就能移動，和原本的操作一樣
    gestureHandling: "greedy", isFractionalZoomEnabled: false, keyboardShortcuts: true,
    // 街景小人另外計費（Dynamic Street View），詳細頁已有街景，所以關掉
    disableDefaultUI: true, streetViewControl: false, clickableIcons: false,
    // 2026-12 使用者：「整個地圖還是有點亂」——主地圖不顯示餐廳、商店等圖示，讓區塊房價看得清楚；底圖顏色維持不變
    // iPhone 會拿這個底色塗動態島那一排；顏色由 use-map-engine 跟著地圖最上緣更新
    backgroundColor: options.compact ? undefined : "var(--m-edge, #90daee)",
    styles: options.compact ? null : [{ featureType: "poi", elementType: "labels", stylers: [{ visibility: "off" }] }],
  });

  const size = () => ({ width: container.clientWidth, height: container.clientHeight });
  const center = (): LatLng => { const value = map.getCenter(); return value ? [value.lat(), value.lng()] : options.center; };
  const zoom = () => map.getZoom() ?? options.zoom;

  // 標籤用一層 HTML 疊在 Google 地圖上，沿用原本的樣式；不需要在 Google 後台另外建立地圖樣式
  class PinLayer extends maps.OverlayView {
    private host = document.createElement("div");
    private placed: { element: HTMLElement; pin: MapPin }[] = [];
    constructor(private order: number) { super(); this.host.className = "map-overlay-layer"; }
    onAdd() { this.host.style.zIndex = String(this.order); this.getPanes()?.overlayMouseTarget.appendChild(this.host); }
    draw() {
      const projection = this.getProjection();
      if (!projection) return;
      for (const { element, pin } of this.placed) {
        const pixel = projection.fromLatLngToDivPixel(new maps.LatLng(pin.point[0], pin.point[1]));
        if (!pixel) continue;
        element.style.left = `${Math.round(pixel.x - pin.width / 2)}px`;
        element.style.top = `${Math.round(pixel.y - (pin.anchor === "bottom" ? pin.height : pin.height / 2))}px`;
      }
    }
    onRemove() { this.host.remove(); }
    show(pins: MapPin[]) {
      // 重畫時保留鍵盤焦點，否則用 Tab 操作的人每次移動地圖都會被彈回開頭
      const focused = this.placed.find(({ element }) => element === document.activeElement)?.pin.label;
      this.placed = pins.map((pin) => ({ pin, element: createPinElement(pin) }));
      this.host.replaceChildren(...this.placed.map(({ element }) => element));
      this.draw();
      if (focused) this.placed.find(({ pin }) => pin.label === focused)?.element.focus({ preventScroll: true });
    }
  }
  const createPinElement = (pin: MapPin) => {
    const element = document.createElement("div");
    element.className = `map-overlay-pin ${pin.className}`;
    element.innerHTML = pin.html;
    element.title = pin.label;
    element.style.width = `${pin.width}px`;
    element.style.height = `${pin.height}px`;
    if (pin.selected) element.style.zIndex = "1000";
    if (pin.onClick) {
      const activate = pin.onClick;
      let start: { x: number; y: number } | null = null;
      element.tabIndex = 0;
      element.setAttribute("role", "button");
      element.setAttribute("aria-label", pin.label);
      element.addEventListener("pointerdown", (event) => { start = { x: event.clientX, y: event.clientY }; });
      // 從標籤上開始拖曳地圖時，放開滑鼠也會產生 click，不能當成點選
      element.addEventListener("click", (event) => { if (!start || Math.hypot(event.clientX - start.x, event.clientY - start.y) < 8) activate(); });
      element.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); activate(); } });
      maps.OverlayView.preventMapHitsFrom(element);
    }
    if (pin.onHover) {
      const hover = pin.onHover;
      element.addEventListener("pointerenter", () => hover(true));
      element.addEventListener("pointerleave", () => hover(false));
    }
    return element;
  };
  const poiLayer = new PinLayer(1), pinLayer = new PinLayer(2);
  poiLayer.setMap(map);
  pinLayer.setMap(map);

  const shapes = new Map<string, { polygon: google.maps.Polygon; area: MapArea }>();
  const styleOf = (area: MapArea): google.maps.PolygonOptions => ({
    fillColor: area.fill, fillOpacity: area.fillOpacity, strokeColor: area.stroke, strokeWeight: area.strokeWeight, strokeOpacity: area.strokeOpacity,
    clickable: Boolean(area.onClick || area.onHover), zIndex: area.onClick || area.onHover ? 1 : 2,
  });
  const setAreas = (areas: MapArea[]) => {
    const wanted = new Set(areas.map((area) => area.key));
    for (const [key, { polygon }] of shapes) if (!wanted.has(key) && polygon.getMap()) polygon.setMap(null);
    for (const area of areas) {
      const existing = shapes.get(area.key);
      if (existing) {
        existing.area = area;
        existing.polygon.setOptions(styleOf(area));
        if (!existing.polygon.getMap()) existing.polygon.setMap(map);
        continue;
      }
      const polygon = new maps.Polygon({ ...styleOf(area), map, paths: area.rings.map((ring) => ring.map(([lat, lng]) => ({ lat, lng }))) });
      const shape = { polygon, area };
      shapes.set(area.key, shape);
      polygon.addListener("click", () => shape.area.onClick?.());
      polygon.addListener("mouseover", () => shape.area.onHover?.(true));
      polygon.addListener("mouseout", () => shape.area.onHover?.(false));
    }
  };

  // Google 比標籤晚放上按鈕：按鈕一出現就通知畫面重排標籤，否則第一眼會有價格被按鈕蓋住
  const settled = new Set<() => void>();
  const controlPlaced = new ResizeObserver(() => settled.forEach((callback) => callback()));
  if (!options.compact) {
    const control = document.createElement("div");
    control.className = "map-zoom-control";
    for (const [text, label, step] of [["+", "放大地圖", 1], ["−", "縮小地圖", -1]] as const) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = text;
      button.setAttribute("aria-label", label);
      button.addEventListener("click", () => { options.onUserNavigate(); map.setZoom(zoom() + step); });
      control.appendChild(button);
    }
    map.controls[maps.ControlPosition.RIGHT_BOTTOM].push(control);
    controlPlaced.observe(control);
  }

  let destroyed = false;
  const fail = () => { if (!destroyed) options.onFailure(); };
  failureListeners.add(fail);
  const errorWatcher = new MutationObserver(() => { if (container.querySelector(ERROR_SELECTOR)) fail(); });
  errorWatcher.observe(container, { childList: true, subtree: true });
  map.addListener("dragstart", options.onUserNavigate);
  const stopListening = listenForUserNavigation(container, options.onUserNavigate);

  return {
    kind: "google",
    getZoom: zoom,
    getCenter: center,
    project: (point) => containerPoint(point, center(), zoom(), size()),
    contains: (point, pad = 0) => insideContainer(containerPoint(point, center(), zoom(), size()), size(), pad),
    setView: (point, nextZoom) => { map.moveCamera({ center: { lat: point[0], lng: point[1] }, zoom: nextZoom }); },
    fit: (points, padding, maxZoom) => {
      const camera = fitCamera(points, size(), padding, maxZoom, MIN_ZOOM);
      map.moveCamera({ center: { lat: camera.center[0], lng: camera.center[1] }, zoom: camera.zoom });
    },
    setPins: (pins) => pinLayer.show(pins),
    setPois: (pins) => poiLayer.show(pins),
    setAreas,
    onSettled: (callback) => {
      const listener = map.addListener("idle", callback);
      settled.add(callback);
      return () => { listener.remove(); settled.delete(callback); };
    },
    resize: () => { /* Google 地圖會自己跟著容器大小調整 */ },
    destroy: () => {
      destroyed = true;
      failureListeners.delete(fail);
      errorWatcher.disconnect();
      controlPlaced.disconnect();
      stopListening();
      pinLayer.setMap(null);
      poiLayer.setMap(null);
      shapes.forEach(({ polygon }) => { maps.event.clearInstanceListeners(polygon); polygon.setMap(null); });
      maps.event.clearInstanceListeners(map);
      container.replaceChildren();
    },
  };
}
