import raw from './generated/index';
import type { ProjectFacts } from './decision';
import type { SaleRecord } from './asking-price';
import type { PriceChange } from './price-change';
import type { MapBlocksFile } from './map-blocks';
import type { RentIndex, RentRecord } from './rent-market';
import type { IdleCity, Listing, OpenBuilding, Opening, OpeningAlert, RentHome } from './rent-openings';
import type { ManagedCity } from './rent-managed';

// 首頁只帶清單需要的欄位；每個建案的細節由 loadProjectDetail 點開時才下載。
export type AmenityCategory = 'convenience' | 'pxmart' | 'costco' | 'station' | 'school' | 'medical' | 'market' | 'park' | 'pharmacy' | 'parking';
export type AmenityWeights = Record<AmenityCategory, number>;
export type AmenityProfileKey = 'balanced' | 'student' | 'family' | 'driver' | 'custom';

export type PriceSummary = { median: number; low: number; high: number; count: number; earliestDate?: string | null; latestDate: string | null; source: string };
export type PriceEvidence = {
  status: 'matched' | 'official-no-match' | 'source-no-match'; statusLabel: string; sourceUrl: string;
};
export type FullPriceEvidence = PriceEvidence & { matchMethod: string; addressCorroborated: boolean | null; addressTokens: string[]; lastCheckedAt: string };

export type RouteSummary = { durationMinutes: number; distanceMeters: number; profile: 'pedestrian' | 'auto'; departure: string | null };
export type AmenityPoi = { id: string; name: string; category: AmenityCategory; latitude: number; longitude: number; address: string | null };
export type NearestAmenity = AmenityPoi & {
  distanceMeters: number; walkMinutes: number;
  routes: { walking: RouteSummary | null; driving: RouteSummary | null; peakDriving: RouteSummary | null };
};
export type ProjectLocation = {
  latitude: number; longitude: number; confidence: 'high' | 'medium' | 'low' | 'estimated'; method: string; label: string;
  officialReference?: { radiusMeters?: number };
};
type WalkSummary = { name: string; routes: { walking: { durationMinutes: number } | null } };
export type ListAmenity = {
  location: ProjectLocation; score: number | null; scoreReliability: 'verified' | 'approximate' | 'unavailable';
  categoryScores: Record<AmenityCategory, number>;
  /** 清單篩選用的三類步行時間；完整十類在細節檔 */
  walk: { convenience: WalkSummary | null; pxmart: WalkSummary | null; station: WalkSummary | null };
};

export type QualityEvent = {
  id: string; eventType: 'defect' | 'contract'; title: string; level: 'A' | 'B' | 'C'; category: string; outcome: string; publishedAt: string; sourceDate: string;
  summary: string; limitation: string; defectCategory: string | null; affectedArea: string | null; repairStatus: string | null; recurrence: string | null;
  caseCount: number | null; casesPer100Households: number | null; sources: Array<{ name: string; url: string }>;
};
export type ListQuality = {
  status: 'queued' | 'reviewing' | 'reviewed'; defectEventCount: number; contractEventCount: number;
  events: Pick<QualityEvent, 'id' | 'eventType' | 'outcome'>[]; locationVerified: boolean;
};
export type FullQuality = {
  status: 'queued' | 'reviewing' | 'reviewed'; statusLabel: string; lastReviewedAt: string | null; publishedEventCount: number; evidenceCount: number;
  defectEventCount: number; contractEventCount: number; defectReview: { status: string; label: string; categories: string[] };
  searchTerms: string[]; defectSearchTerms: string[];
  sourceChecks: Array<{ sourceId: string; status: string; checkedAt: string | null; matchCount: number | null; query?: string; resultLabel?: string; note?: string; url?: string }>;
  locationReview: { status: 'verified' | 'approximate' | 'awaiting-parcel-check'; label: string; method: string; parcel: { sectionName: string; sectionCode: string; parcelNumber: string; parcelCode: string; officialMapUrl: string } | null };
  events: QualityEvent[];
};

export type Project = ProjectFacts & {
  id: string; shard: number; name: string; region: string; city: string; district: string; builder: string; households: number; address: string;
  declaredDate: string | null; firstRegistrationDate: string | null; price: PriceSummary | null; priceEvidence: PriceEvidence;
  latitude: number; longitude: number; amenity: ListAmenity; quality: ListQuality;
  /** 所屬的地圖區塊；沒有參考位置的建案是 null */
  block: number | null;
  /** 同樣的房子和以前比；能比的成交不到 3 筆就沒有這個欄位 */
  priceChange?: PriceChange;
};
/** 只有打開詳細頁或比較表時才需要的欄位 */
export type ProjectDetail = {
  zoning: string; mainUse: string; material: string; buildingLand: string; permitDate: string | null; permitNo: string; registryNumber: string;
  priceEvidence: FullPriceEvidence;
  amenity: {
    nearest: Record<AmenityCategory, NearestAmenity | null>; nearbyCounts: Record<AmenityCategory, number>;
    routeScores: Record<AmenityCategory, number>; densityScores: Record<AmenityCategory, number>;
  };
  quality: FullQuality;
  /** 逐筆成交，由舊到新；透天沒有這份資料 */
  sales: SaleRecord[];
};

export type SupplyChange = { units: number; percent: number; direction: 'up' | 'down' | 'stable' };
export type RegionalSupply = {
  region: string; requestedGeography: string; geography: string; sourceLevel: 'district' | 'county' | 'unavailable'; scopeLabel: string; fallbackReason: string | null;
  units: number | null; period: string | null; periodLabel: string; quarterlyChange: SupplyChange | null; annualChange: SupplyChange | null; note: string | null;
};

type RawListProject = Omit<Project, 'latitude' | 'longitude' | 'amenity' | 'quality'> & {
  amenity: { score: number | null; scoreReliability: ListAmenity['scoreReliability']; location: ProjectLocation; scores: number[] | null; nearest: ListAmenity['walk'] | null };
  quality: Omit<ListQuality, 'locationVerified'> | null;
  locationReview: FullQuality['locationReview']['status'];
};
type SiteIndex = {
  version: string; generatedAt: string; sourceMode: string; sources: Array<{ name: string; url: string }>;
  updateReport: { generatedAt: string; summary: { ambiguousCount: number; historicalBacklogCount: number } };
  amenity: {
    generatedAt: string;
    source: { name: string; url: string; license: string };
    categories: Record<AmenityCategory, { label: string; symbol: string }>;
    methodology: {
      disclaimer: string; peakDisclaimer: string; locationDisclaimer: string; scoreDisclaimer: string;
      locationSources: Array<{ name: string; url: string }>;
      profiles: Record<Exclude<AmenityProfileKey, 'custom'>, { label: string; description: string; weights: AmenityWeights }>;
      routing: { provider: string; providerUrl: string };
      densityRules: Record<AmenityCategory, { radiusMeters: number; targetCount: number; densityWeight: number }>;
      scoreFormula: { routeWeightPercent: number; densityWeightPercent: number; description: string; densityDisclaimer: string };
    };
  };
  quality: {
    methodology: { publishRule: string; noEventDisclaimer: string; defectPublishRule: string; normalizationDisclaimer: string; evidenceLevels: Record<'A' | 'B' | 'C', string> };
    sources: Array<{ id: string; name: string; url: string; level: string; access: string }>;
  };
  regionalSupply: {
    definition: string; methodology: { interpretation: string }; regions: Record<string, RegionalSupply>;
    sources: { bulletin: { name: string; url: string } };
  };
  commute: { hubs: string[]; method: string };
  projects: RawListProject[];
};

export const site = raw as SiteIndex;
const categories = Object.keys(site.amenity.categories) as AmenityCategory[];
const emptyWalk: ListAmenity['walk'] = { convenience: null, pxmart: null, station: null };
const notReviewed = { status: 'queued', defectEventCount: 0, contractEventCount: 0, events: [] } satisfies Omit<ListQuality, 'locationVerified'>;

export const commuteHubs = site.commute.hubs;
export const projects: Project[] = site.projects.map(({ amenity, quality, locationReview, ...project }) => ({
  ...project,
  latitude: amenity.location.latitude,
  longitude: amenity.location.longitude,
  amenity: {
    location: amenity.location, score: amenity.score, scoreReliability: amenity.scoreReliability,
    categoryScores: Object.fromEntries(categories.map((category, index) => [category, amenity.scores?.[index] ?? 0])) as Record<AmenityCategory, number>,
    walk: amenity.nearest ?? emptyWalk,
  },
  quality: { ...(quality ?? notReviewed), locationVerified: locationReview === 'verified' },
}));
export const projectById = new Map(projects.map((project) => [project.id, project]));

const cache = new Map<string, Promise<unknown>>();
function loadJson<T>(path: string): Promise<T> {
  const url = `/data/${path}?v=${site.version}`;
  let pending = cache.get(url);
  if (!pending) {
    pending = fetch(url).then((response) => {
      if (!response.ok) throw new Error(`${response.status} ${path}`);
      return response.json();
    });
    // 失敗不留在快取，使用者按「再試一次」才會真的重抓
    pending.catch(() => cache.delete(url));
    cache.set(url, pending);
  }
  return pending as Promise<T>;
}
export async function loadProjectDetail(project: Pick<Project, 'id' | 'shard'>): Promise<ProjectDetail> {
  const shard = await loadJson<Record<string, ProjectDetail>>(`detail/${project.shard}.json`);
  if (!shard[project.id]) throw new Error(`細節檔沒有 ${project.id}`);
  return shard[project.id];
}
export const loadAmenityPois = () => loadJson<AmenityPoi[]>('pois.json');
export const loadMapBlocks = () => loadJson<MapBlocksFile>('map-blocks.json');

/** 租房頁的資料，打開那一頁才下載；逐筆租約另外按縣市分檔 */
export type Rentals = { market: RentIndex; openings: Opening[]; idle: Record<string, IdleCity>; managed: Record<string, ManagedCity>; homes: Listing<RentHome>; taoyuan: Listing<RentHome>; alerts: OpeningAlert[]; centralCheckedAt: string; buildings: Listing<OpenBuilding>; recordFiles: Record<string, string> };
export const loadRentals = () => loadJson<Rentals>('rent/index.json');
export const loadRentRecords = (file: string) => loadJson<Record<string, RentRecord[]>>(`rent/${file}`);
