import type { LatLng } from "./map-geo";

/** 地圖上的一個標籤（建案、地區或設施）；兩種地圖用同一份 HTML 與樣式。 */
export type MapPin = {
  point: LatLng; html: string; className: string; width: number; height: number;
  /** bottom：標籤底部對準位置；center：中心對準位置 */
  anchor: "bottom" | "center";
  label: string; selected?: boolean; onClick?: () => void; onHover?: (inside: boolean) => void;
};

/** 地圖上的一個色塊；沒有 onClick 的只是界線，不攔截滑鼠 */
export type MapArea = {
  key: string; rings: LatLng[][];
  fill: string; fillOpacity: number; stroke: string; strokeWeight: number; strokeOpacity: number;
  onClick?: () => void; onHover?: (inside: boolean) => void;
};

/** InteractiveMap 只透過這個介面操作地圖，所以 Google 與 OpenStreetMap 的行為一致。 */
export type MapEngine = {
  kind: "google" | "leaflet";
  getZoom(): number;
  getCenter(): LatLng;
  /** 位置換成容器內像素 */
  project(point: LatLng): { x: number; y: number };
  contains(point: LatLng, pad?: number): boolean;
  setView(center: LatLng, zoom: number): void;
  fit(points: LatLng[], padding: [number, number], maxZoom: number): void;
  setPins(pins: MapPin[]): void;
  setPois(pins: MapPin[]): void;
  /** 色塊畫在標籤下面；同一個 key 會沿用原本的圖形，只換顏色 */
  setAreas(areas: MapArea[]): void;
  /** 移動或縮放結束 */
  onSettled(callback: () => void): () => void;
  resize(): void;
  destroy(): void;
};

/** embedded：頁面本身會捲動，滾輪和單指留給頁面，地圖用兩指、按鈕或拖曳操作 */
export type MapEngineOptions = { center: LatLng; zoom: number; compact: boolean; embedded?: boolean; onUserNavigate: () => void };
export const MIN_ZOOM = 8;
export const MAX_ZOOM = 19;

/**
 * 只在「使用者自己」移動地圖時通知。程式移動鏡頭（例如點群組放大）不能算，
 * 否則剛打開的群組清單會馬上被清掉。
 */
export function listenForUserNavigation(element: HTMLElement, navigate: () => void) {
  const keyboard = (event: KeyboardEvent) => {
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "+", "-", "=", "_"].includes(event.key)) navigate();
  };
  const touch = (event: TouchEvent) => { if (event.touches.length > 1) navigate(); };
  element.addEventListener("wheel", navigate, { passive: true });
  element.addEventListener("dblclick", navigate);
  element.addEventListener("keydown", keyboard);
  element.addEventListener("touchstart", touch, { passive: true });
  return () => {
    element.removeEventListener("wheel", navigate);
    element.removeEventListener("dblclick", navigate);
    element.removeEventListener("keydown", keyboard);
    element.removeEventListener("touchstart", touch);
  };
}
