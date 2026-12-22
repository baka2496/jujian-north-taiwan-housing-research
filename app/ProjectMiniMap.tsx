import { metersPerPixel, miniMapTiles } from './mini-map-tiles';
import type { ProjectLocation } from './site-data';

/**
 * 卡片上的位置小地圖：只用真實定位，不放示意照片。
 * 位置未確認的建案不畫地圖，直接寫「位置未確認」，避免讓人以為在某個點。
 */
export default function ProjectMiniMap({ location, district, eager = false }: { location: ProjectLocation; district: string; eager?: boolean }) {
  if (location.confidence === 'estimated' || !Number.isFinite(location.latitude)) {
    return <div className="mini-map mini-map-unknown" aria-label="位置未確認"><span>{district}</span><small>位置未確認</small></div>;
  }
  const { tiles, pointX, pointY, zoom } = miniMapTiles(location.latitude, location.longitude);
  const approximate = location.confidence === 'low';
  // 只有官方道路範圍才有誤差半徑；其他概略位置不自己編一個公尺數。
  const radiusMeters = location.officialReference?.radiusMeters;
  const radiusPx = Math.max(14, Math.round((radiusMeters ?? 250) / metersPerPixel(location.latitude)));
  return <div className="mini-map" aria-label={`位置參考：${location.label || district}`}>
    {/* 位置圖磚來自 OpenStreetMap，與地圖頁同一來源；只載入 6 張 */}
    <div className="mini-map-tiles" style={{ left: `calc(50% - ${pointX}px)`, top: `calc(50% - ${pointY}px)` }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- 外部地圖圖磚，不經 next/image */}
      {tiles.map(tile => <img key={`${tile.x}-${tile.y}`} src={`https://tile.openstreetmap.org/${zoom}/${tile.x}/${tile.y}.png`} alt="" loading={eager ? "eager" : "lazy"} decoding="async" width={256} height={256} style={{ left: tile.left, top: tile.top }} />)}
    </div>
    {approximate ? <span className="mini-map-area" style={{ width: radiusPx * 2, height: radiusPx * 2 }} /> : <span className="mini-map-pin" />}
    <small className="mini-map-label">{approximate ? (radiusMeters ? `概略位置・約 ${radiusMeters} 公尺內` : '概略位置') : '官方路口參考點'}</small>
    <small className="mini-map-credit">© OpenStreetMap</small>
  </div>;
}
