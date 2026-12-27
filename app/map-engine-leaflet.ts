import { listenForUserNavigation, MAX_ZOOM, MIN_ZOOM, type MapEngine, type MapArea, type MapEngineOptions, type MapPin } from "./map-engine";

/** OpenStreetMap 地圖：沒有 Google 金鑰，或 Google 載入失敗、額度用完時使用。 */
export async function createLeafletEngine(container: HTMLElement, options: MapEngineOptions): Promise<MapEngine> {
  const leaflet = await import("leaflet");
  const map = leaflet.map(container, {
    zoomControl: false, attributionControl: false, scrollWheelZoom: !options.embedded, dragging: !(options.embedded && matchMedia("(pointer: coarse)").matches),
    // 2026-11 使用者：「每次縮放畫面都會閃一下」——開啟縮放動畫：舊圖磚放大／縮小頂著，新圖磚載入後淡入，不再出現灰底空白
    inertia: false, zoomAnimation: true, fadeAnimation: true, markerZoomAnimation: true,
    minZoom: MIN_ZOOM, maxZoom: MAX_ZOOM, wheelPxPerZoomLevel: 120,
  });
  map.setView(options.center, options.zoom);
  leaflet.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: MAX_ZOOM, updateWhenIdle: false, updateInterval: 120, keepBuffer: 4, attribution: "© OpenStreetMap contributors",
  }).addTo(map);
  if (!options.compact) leaflet.control.zoom({ position: "bottomright" }).addTo(map);
  leaflet.control.attribution({ position: "bottomright", prefix: false }).addTo(map);
  const pinLayer = leaflet.layerGroup().addTo(map);
  const poiLayer = leaflet.layerGroup().addTo(map);

  const zoomControlClick = (event: MouseEvent) => {
    if (event.target instanceof Element && event.target.closest(".leaflet-control-zoom")) options.onUserNavigate();
  };
  map.on("dragstart", options.onUserNavigate);
  container.addEventListener("click", zoomControlClick, true);
  const stopListening = listenForUserNavigation(container, options.onUserNavigate);

  const iconFor = (pin: MapPin) => leaflet.divIcon({
    className: pin.className, html: pin.html, iconSize: [pin.width, pin.height],
    iconAnchor: [pin.width / 2, pin.anchor === "bottom" ? pin.height : pin.height / 2],
  });
  const shapes = new Map<string, { polygon: import("leaflet").Polygon; area: MapArea }>();
  const styleOf = (area: MapArea) => ({ fillColor: area.fill, fillOpacity: area.fillOpacity, color: area.stroke, weight: area.strokeWeight, opacity: area.strokeOpacity });
  return {
    kind: "leaflet",
    getZoom: () => map.getZoom(),
    getCenter: () => { const center = map.getCenter(); return [center.lat, center.lng]; },
    project: (point) => map.latLngToContainerPoint(point),
    contains: (point, pad = 0) => map.getBounds().pad(pad).contains(point),
    setView: (center, zoom) => { map.setView(center, zoom, { animate: false }); },
    fit: (points, padding, maxZoom) => { map.fitBounds(leaflet.latLngBounds(points), { padding, maxZoom, animate: false }); },
    setPins: (pins) => {
      pinLayer.clearLayers();
      for (const pin of pins) {
        const marker = leaflet.marker(pin.point, { icon: iconFor(pin), keyboard: true, riseOnHover: true, zIndexOffset: pin.selected ? 1000 : 0 }).addTo(pinLayer);
        const activate = pin.onClick;
        if (activate) {
          marker.on("click", activate);
          marker.getElement()?.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); activate(); } });
        }
        const hover = pin.onHover;
        if (hover) marker.on("mouseover", () => hover(true)).on("mouseout", () => hover(false));
        marker.getElement()?.setAttribute("aria-label", pin.label);
        marker.getElement()?.setAttribute("title", pin.label);
      }
    },
    setPois: (pins) => {
      poiLayer.clearLayers();
      for (const pin of pins) {
        const name = document.createElement("span");
        name.textContent = pin.label;
        leaflet.marker(pin.point, { icon: iconFor(pin), keyboard: false, zIndexOffset: -200 }).addTo(poiLayer).bindTooltip(name, { direction: "top" });
      }
    },
    setAreas: (areas) => {
      const wanted = new Set(areas.map((area) => area.key));
      for (const [key, { polygon }] of shapes) if (!wanted.has(key)) polygon.remove();
      for (const area of areas) {
        const existing = shapes.get(area.key);
        if (existing) {
          existing.area = area;
          existing.polygon.setStyle(styleOf(area));
          if (!map.hasLayer(existing.polygon)) existing.polygon.addTo(map);
          continue;
        }
        const polygon = leaflet.polygon(area.rings, { ...styleOf(area), interactive: Boolean(area.onClick || area.onHover), smoothFactor: 0 }).addTo(map);
        const shape = { polygon, area };
        shapes.set(area.key, shape);
        polygon.on("click", () => shape.area.onClick?.()).on("mouseover", () => shape.area.onHover?.(true)).on("mouseout", () => shape.area.onHover?.(false));
      }
      // 粗的外圍界線要在色塊上面
      for (const area of areas) if (!area.onClick && !area.onHover) shapes.get(area.key)!.polygon.bringToFront();
    },
    onSettled: (callback) => { map.on("moveend zoomend", callback); return () => { map.off("moveend zoomend", callback); }; },
    resize: () => { map.invalidateSize({ animate: false, pan: true }); },
    destroy: () => {
      map.off("dragstart", options.onUserNavigate);
      container.removeEventListener("click", zoomControlClick, true);
      stopListening();
      map.remove();
    },
  };
}
