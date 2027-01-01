import { useEffect, useState } from 'react';
import { areaGeometry } from './map-areas';
import type { RentShapes } from './RentMap';
import { areaKey } from './rent-market';
import { loadMapBlocks } from './site-data';

/** 縣市與行政區的界線。還沒載入是 undefined，載入失敗是 null */
export function useMapShapes() {
  const [shapes, setShapes] = useState<RentShapes | null | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    loadMapBlocks().then((file) => {
      const geometryOf = areaGeometry(file);
      const districts = file.district.map((shape) => ({ key: areaKey(shape.city, shape.district!), city: shape.city, district: shape.district!, title: shape.district === shape.city ? shape.city : `${shape.city}${shape.district}`, ...geometryOf(shape) }));
      if (!cancelled) setShapes({ districts, cities: file.city.map((shape) => { const { rings, anchor } = geometryOf(shape); return { key: shape.city, rings, anchor }; }) });
    }).catch(() => { if (!cancelled) setShapes(null); });
    return () => { cancelled = true; };
  }, []);
  return shapes;
}
