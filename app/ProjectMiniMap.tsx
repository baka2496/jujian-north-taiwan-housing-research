"use client";

import { useEffect, useRef, useState } from 'react';
import { useGoogleMaps } from './GoogleMapsProvider';
import { metersPerPixel, miniMapTiles, staticMapUrl, ZOOM } from './map-geo';
import type { ProjectLocation } from './site-data';

/**
 * 卡片上的位置小地圖：只用真實定位，不放示意照片。
 * 位置未確認的建案不畫地圖，直接寫「位置未確認」，避免讓人以為在某個點。
 */
export default function ProjectMiniMap({ location, district, eager = false }: { location: ProjectLocation; district: string; eager?: boolean }) {
  const { imageKey } = useGoogleMaps();
  if (location.confidence === 'estimated' || !Number.isFinite(location.latitude)) {
    return <div className="mini-map mini-map-unknown" aria-label="位置未確認"><span>{district}</span><small>位置未確認</small></div>;
  }
  const approximate = location.confidence === 'low';
  // 只有官方道路範圍才有誤差半徑；其他概略位置不自己編一個公尺數。
  const radiusMeters = location.officialReference?.radiusMeters;
  const radiusPx = Math.max(14, Math.round((radiusMeters ?? 250) / metersPerPixel(location.latitude)));
  return <div className={`mini-map ${imageKey ? 'mini-map-google' : ''}`} aria-label={`位置參考：${location.label || district}`}>
    {imageKey ? <GoogleImage apiKey={imageKey} location={location} /> : <OpenStreetMapTiles location={location} eager={eager} />}
    {approximate ? <span className="mini-map-area" style={{ width: radiusPx * 2, height: radiusPx * 2 }} /> : <span className="mini-map-pin" />}
    <small className="mini-map-label">{approximate ? (radiusMeters ? `概略位置・約 ${radiusMeters} 公尺內` : '概略位置') : '官方路口參考點'}</small>
    {!imageKey && <small className="mini-map-credit">© OpenStreetMap</small>}
  </div>;
}

/** OpenStreetMap 圖磚，只載入 6 張。 */
function OpenStreetMapTiles({ location, eager }: { location: ProjectLocation; eager: boolean }) {
  const { tiles, pointX, pointY } = miniMapTiles(location.latitude, location.longitude);
  return <div className="mini-map-tiles" style={{ left: `calc(50% - ${pointX}px)`, top: `calc(50% - ${pointY}px)` }}>
    {/* eslint-disable-next-line @next/next/no-img-element -- 外部地圖圖磚，不經 next/image */}
    {tiles.map(tile => <img key={`${tile.x}-${tile.y}`} src={`https://tile.openstreetmap.org/${ZOOM}/${tile.x}/${tile.y}.png`} alt="" loading={eager ? "eager" : "lazy"} decoding="async" width={256} height={256} style={{ left: tile.left, top: tile.top }} />)}
  </div>;
}

/**
 * Google 圖片版地圖，每張都計費，所以快捲到時才載入。
 * 圖片要剛好等於卡片大小：裁切會切掉左下角 Google 標誌與右下角版權文字，違反使用規定。
 */
function GoogleImage({ apiKey, location }: { apiKey: string; location: ProjectLocation }) {
  const { failImage } = useGoogleMaps();
  const hostRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let near = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const measure = () => {
      const width = Math.min(640, Math.round(host.clientWidth)), height = Math.min(640, Math.round(host.clientHeight));
      if (near && width && height) setSize((old) => old?.width === width && old.height === height ? old : { width, height });
    };
    const nearby = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) { near = true; nearby.disconnect(); measure(); }
    }, { rootMargin: '200px' });
    const resized = new ResizeObserver(() => { clearTimeout(timer); timer = setTimeout(measure, 400); });
    nearby.observe(host);
    resized.observe(host);
    return () => { clearTimeout(timer); nearby.disconnect(); resized.disconnect(); };
  }, []);
  return <div className="mini-map-image" ref={hostRef}>
    {/* 額度用完時 Google 回傳的可能是「錯誤圖片」而不是錯誤代碼，所以也比對圖片尺寸 */}
    {/* eslint-disable-next-line @next/next/no-img-element -- Google 規定直接向 Google 載入，不能經過自己的圖片快取 */}
    {size && <img src={staticMapUrl(apiKey, location.latitude, location.longitude, size)} alt="" width={size.width} height={size.height} decoding="async" onError={failImage} onLoad={(event) => { if (event.currentTarget.naturalWidth !== size.width * 2) failImage(); }} />}
  </div>;
}
