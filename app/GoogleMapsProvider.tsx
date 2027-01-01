"use client";

import { createContext, useContext, useMemo, useState, type ReactNode } from "react";

type GoogleMaps = {
  /** 可拖曳地圖用的金鑰；沒有設定或已失敗時是 null，改用 OpenStreetMap */
  mapKey: string | null;
  /** 卡片小地圖（圖片版）用的金鑰 */
  imageKey: string | null;
  failMap: () => void;
  failImage: () => void;
};
const GoogleMapsContext = createContext<GoogleMaps>({ mapKey: null, imageKey: null, failMap: () => {}, failImage: () => {} });
export const useGoogleMaps = () => useContext(GoogleMapsContext);

/**
 * 金鑰由伺服器從 Cloudflare 的加密欄位讀出。瀏覽器地圖金鑰一定會出現在網頁裡，
 * 所以要在 Google 後台限制網域、可用服務與每日上限（步驟寫在 docs/maintenance.md）。
 */
export default function GoogleMapsProvider({ apiKey, children }: { apiKey: string | null; children: ReactNode }) {
  const [mapFailed, setMapFailed] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const value = useMemo<GoogleMaps>(() => ({
    mapKey: mapFailed ? null : apiKey,
    imageKey: imageFailed ? null : apiKey,
    failMap: () => setMapFailed(true),
    failImage: () => setImageFailed(true),
  }), [apiKey, mapFailed, imageFailed]);
  return <GoogleMapsContext.Provider value={value}>{children}</GoogleMapsContext.Provider>;
}
