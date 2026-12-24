import { useEffect, useState } from "react";
import { buildAreas, type MapAreas } from "./map-areas";
import { loadMapBlocks, projects } from "./site-data";

let ready: MapAreas | undefined;
/** 地圖區塊與房價；undefined 是載入中，null 是載入失敗（地圖改成只顯示建案標籤） */
export function useMapAreas() {
  const [areas, setAreas] = useState<MapAreas | null | undefined>(ready);
  useEffect(() => {
    if (ready) return;
    let cancelled = false;
    loadMapBlocks().then((file) => { ready ??= buildAreas(file, projects); if (!cancelled) setAreas(ready); }, () => { if (!cancelled) setAreas(null); });
    return () => { cancelled = true; };
  }, []);
  return areas;
}
