"use client";

import { useMemo, useState, useRef, useEffect, type CSSProperties, type ReactNode } from "react";
import regionConfig from "@/data/regions.json";
import { matchesGeography, toggleComparison, comparableProjects, priceSampleLabel, paginateProjects, regionAfterMapNavigation, displayBuilder, isMinorListing, medianValue, missingDataLabels, matchesSearch, hasMissingCharacter, onlySpecialSales, sameBuilder } from "./catalogue";
import InteractiveMap, { type MapCamera } from "./InteractiveMap";
import MapExplorer from "./MapExplorer";
import AskingPrice from "./AskingPrice";
import PriceChangePanel from "./PriceChange";
import { noChangeReason, priceChangeRank, priceChangeText } from "./price-change";
import DecisionWorkspace from "./DecisionWorkspace";
import RentWorkspace from "./RentWorkspace";
import ThemeToggle from "./ThemeToggle";
import { commuteHubs, loadAmenityPois, projectById, projects, site, type AmenityCategory, type AmenityPoi, type AmenityProfileKey, type AmenityWeights, type FullQuality, type NearestAmenity, type Project, type ProjectDetail, type SupplyChange } from "./site-data";
import { useProjectDetails } from "./useProjectDetails";
import { prescreenCandidate, type Needs, type Prescreen, type Visit } from "./decision";

type InterfaceIconName = "search" | "filter" | "list" | "map" | "arrow" | "check";

function InterfaceIcon({ name }: { name: InterfaceIconName }) {
  const paths: Record<InterfaceIconName, ReactNode> = {
    search: <><circle cx="10.75" cy="10.75" r="5.75" /><path d="m15 15 4 4" /></>,
    filter: <><path d="M4 7h9" /><path d="M17 7h3" /><circle cx="15" cy="7" r="2" /><path d="M4 17h3" /><path d="M11 17h9" /><circle cx="9" cy="17" r="2" /></>,
    list: <><path d="M9 6h11" /><path d="M9 12h11" /><path d="M9 18h11" /><circle cx="4.5" cy="6" r="1" fill="currentColor" stroke="none" /><circle cx="4.5" cy="12" r="1" fill="currentColor" stroke="none" /><circle cx="4.5" cy="18" r="1" fill="currentColor" stroke="none" /></>,
    map: <><path d="m3.5 6 5-2.5 7 2.5 5-2.5v14.5l-5 2.5-7-2.5-5 2.5z" /><path d="M8.5 3.5v14.5M15.5 6v14.5" /></>,
    arrow: <><path d="M5 12h14" /><path d="m14 7 5 5-5 5" /></>,
    check: <path d="m5 12 4 4L19 6" />,
  };
  return <svg className="ui-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

type HomeMode = "decision" | "history" | "rent";
type ViewMode = "map" | "list";
type DetailTab = "summary" | "builder" | "price" | "cost" | "quality" | "amenity";
type SortKey = "recentSale" | "newest" | "cheaper" | "priceLow" | "priceHigh" | "households" | "quality";
type StageFilter = "all" | "presale" | "completed";
type BudgetFilter = "all" | "under50" | "50to60" | "60plus";
type AmenityFilter = "all" | "score80" | "convenience500" | "pxmart1000" | "station1200";
type QualityFilter = "all" | "defect" | "official-result" | "attention" | "no-event";

const amenityData = site.amenity;
const qualityData = site.quality;
const updateReport = site.updateReport;
const regionalSupplyData = site.regionalSupply;
const amenityEntries = Object.entries(amenityData.categories) as Array<[AmenityCategory, { label: string; symbol: string }]>;
const priorityAmenityCategories: AmenityCategory[] = ["convenience", "pxmart", "costco", "station"];
const amenityProfileEntries = Object.entries(amenityData.methodology.profiles) as Array<[Exclude<AmenityProfileKey, "custom">, { label: string; description: string; weights: AmenityWeights }]>;
function modeFromHash(): HomeMode {
  const { hash } = window.location;
  return hash === "#history" ? "history" : hash === "#rent" ? "rent" : "decision";
}
const defaultAmenityWeights = { ...amenityData.methodology.profiles.balanced.weights };

function formatDate(value: string | null) {
  return value ? value.replaceAll("-", ".") : "尚未登錄";
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat("zh-TW", { maximumFractionDigits: 0 }).format(Math.round(value));
}

function supplyTrendText(change: SupplyChange | null) {
  if (!change) return "這期公開摘要沒有同層級的前季比較";
  if (change.direction === "stable") return "與上季大致持平";
  return `較上季${change.direction === "up" ? "增加" : "減少"} ${formatCurrency(Math.abs(change.units))} 宅`;
}

function clampNumber(value: number, minimum: number, maximum: number) {
  if (!Number.isFinite(value)) return minimum;
  return Math.min(maximum, Math.max(minimum, value));
}

function priceText(project: Project) {
  if (project.price) return `${project.price.median} 萬／坪`;
  if (onlySpecialSales(project)) return "沒有市場行情";
  return project.priceEvidence.status === "official-no-match" ? "官方尚無成交" : "價格待補";
}

function locationLabel(project: Project) {
  return project.amenity.location.label;
}

function hasMapReferencePoint(project: Project) {
  const method = project.amenity.location.method;
  return Number.isFinite(project.latitude) && Number.isFinite(project.longitude) && method !== "region-center" && method !== "catalogue-fallback";
}

function formatDistance(meters: number) {
  return meters < 1000 ? `${meters} 公尺` : `${(meters / 1000).toFixed(1)} 公里`;
}

function amenityScoreFor(project: Project, weights: AmenityWeights) {
  if (project.amenity.score === null) return null;
  const entries = Object.entries(weights) as Array<[AmenityCategory, number]>;
  const totalWeight = entries.reduce((total, [, weight]) => total + weight, 0);
  if (!totalWeight) return 0;
  return Math.round(entries.reduce((total, [category, weight]) => total + project.amenity.categoryScores[category] * weight, 0) / totalWeight);
}

function amenityGrade(score: number | null) {
  if (score === null) return "機能資料待補";
  if (score >= 80) return "非常便利";
  if (score >= 65) return "便利";
  if (score >= 45) return "基本足夠";
  return "機能較少";
}

function amenityScoreText(project: Project, weights: AmenityWeights) {
  const score = amenityScoreFor(project, weights);
  return score === null ? "待補" : `${score} 分`;
}

function amenityReliabilityText(project: Project) {
  return project.amenity.scoreReliability === "verified" ? "位置已核對" : project.amenity.location.label;
}

function amenityNearbyCountText(detail: ProjectDetail, category: AmenityCategory) {
  if (category === "costco") {
    const checked = (detail.amenity.nearest.costco as { alternativesChecked?: number } | null)?.alternativesChecked;
    return checked ? `比過 ${checked} 家分店，這家車程最短` : "好市多只看車程";
  }
  const rule = amenityData.methodology.densityRules[category];
  return `${formatDistance(rule.radiusMeters)}內 ${detail.amenity.nearbyCounts[category]} 個選擇`;
}

function amenityFilterMatches(project: Project, filter: AmenityFilter, weights: AmenityWeights) {
  if (filter === "all") return true;
  const score = amenityScoreFor(project, weights);
  if (score === null) return false;
  if (filter === "score80") return score >= 80;
  if (filter === "convenience500") return (project.amenity.walk.convenience?.routes.walking?.durationMinutes ?? Infinity) <= 10;
  if (filter === "pxmart1000") return (project.amenity.walk.pxmart?.routes.walking?.durationMinutes ?? Infinity) <= 20;
  if (filter === "station1200") return (project.amenity.walk.station?.routes.walking?.durationMinutes ?? Infinity) <= 15;
  return true;
}

function routeTimeText(amenity: NearestAmenity) {
  const parts = [];
  if (amenity.routes.walking) parts.push(`步行 ${amenity.routes.walking.durationMinutes} 分`);
  if (amenity.routes.driving) parts.push(`開車 ${amenity.routes.driving.durationMinutes} 分`);
  if (amenity.routes.peakDriving) parts.push(`平日 8 時 ${amenity.routes.peakDriving.durationMinutes} 分`);
  return parts.length ? parts.join(" · ") : `${formatDistance(amenity.distanceMeters)}直線距離`;
}

function primaryRouteTimeText(category: AmenityCategory, amenity: NearestAmenity) {
  if (category === "costco" && amenity.routes.peakDriving) return `平日 8 時開車 ${amenity.routes.peakDriving.durationMinutes} 分`;
  if (amenity.routes.walking) return `步行 ${amenity.routes.walking.durationMinutes} 分`;
  if (amenity.routes.driving) return `開車 ${amenity.routes.driving.durationMinutes} 分`;
  return formatDistance(amenity.distanceMeters);
}

function defectEvents(project: Project) {
  return project.quality.events.filter((event) => event.eventType === "defect");
}

function contractEvents(project: Project) {
  return project.quality.events.filter((event) => event.eventType === "contract");
}

function hasQualityAttention(project: Project) {
  return project.quality.events.some((event) => event.outcome !== "符合");
}

function qualityFilterMatches(project: Project, filter: QualityFilter) {
  if (filter === "all") return true;
  if (filter === "defect") return project.quality.defectEventCount > 0;
  if (filter === "official-result") return project.quality.events.length > 0;
  if (filter === "attention") return hasQualityAttention(project);
  if (filter === "no-event") return project.quality.status === "reviewed" && project.quality.events.length === 0;
  return true;
}

function qualityRank(project: Project) {
  if (project.quality.defectEventCount > 0) return 4;
  if (hasQualityAttention(project)) return 3;
  if (project.quality.contractEventCount > 0) return 2;
  if (project.quality.status === "reviewed") return 1;
  return 0;
}

function qualityBadgeText(project: Project) {
  if (project.quality.defectEventCount > 0) return `實際瑕疵 ${project.quality.defectEventCount} 件`;
  if (hasQualityAttention(project)) return "契約查核需注意";
  if (project.quality.contractEventCount > 0) return `契約結果 ${project.quality.contractEventCount} 件`;
  return project.quality.status === "reviewed" ? "官方來源已查核" : "品質待查核";
}

function projectStage(project: Project) {
  return project.firstRegistrationDate ? "completed" : "presale";
}

function projectStageText(project: Project) {
  return projectStage(project) === "completed" ? "已首次登記" : "尚無首次登記資料";
}

function regionMedian(project: Project) {
  const peers = comparableProjects(projects, project);
  return peers.length < 3 ? null : medianValue(peers.map((item) => item.price!.median));
}

// 龜山區分成 A7 和其他兩個生活圈各自比較；寫清楚是哪一個，才不會和地圖上的「龜山區」房價對不起來
function benchmarkName(project: Project) {
  const split = regionConfig.regions.find((region) => region.addressPattern && region.city === project.city && region.districts.includes(project.district));
  return !split ? project.district : split.label === project.region ? split.label : `${project.district}（${split.label} 以外）`;
}

/** 估計總價是用幾坪、含不含車位算的；沒有坪數相近的成交時，會是實際買得到的坪數 */
function estimateScope({ budget }: Prescreen) {
  return [budget.size, budget.note === "透天整棟" ? "透天整棟成交價" : budget.note].filter(Boolean).join("、");
}

function priceComparison(project: Project) {
  if (onlySpecialSales(project)) return "沒有市場行情，不能和區域比";
  const benchmark = regionMedian(project);
  if (!project.price || benchmark === null) return "區域比較待補";
  // 使用者規則：價差用金額表示，不用百分比
  const difference = Math.round((project.price.median - benchmark) * 10) / 10;
  if (Math.abs(difference) < 1) return `與${benchmarkName(project)}中位數相近`;
  return `比${benchmarkName(project)}中位數${difference > 0 ? "貴" : "便宜"} ${Math.abs(difference)} 萬／坪`;
}

function dataConfidence(project: Project) {
  const checks = [
    Boolean(project.price && project.priceEvidence.status === "matched"),
    project.quality.status === "reviewed",
    project.quality.locationVerified,
    project.amenity.scoreReliability === "verified",
  ];
  const covered = checks.filter(Boolean).length;
  return {
    covered,
    label: covered === 4 ? "資料充足" : covered >= 2 ? "部分資料可核對" : "資料仍有限",
  };
}

function shortQualityText(project: Project) {
  if (project.quality.defectEventCount > 0) return `找到 ${project.quality.defectEventCount} 筆房屋問題`;
  if (hasQualityAttention(project)) return "合約有項目要注意";
  return project.quality.status === "reviewed" ? "目前沒找到明確問題" : "品質尚未查核";
}

function contractOutcomeText(event: FullQuality["events"][number]) {
  return event.outcome === "符合" ? "沒有發現不合格" : "有項目要注意";
}

function contractPlainTitle(event: FullQuality["events"][number]) {
  if (event.outcome === "符合") return "官方抽查合約，沒有發現不合格項目";
  return "官方抽查合約，發現 1 個項目不符合規定";
}

function contractPlainSummary(event: FullQuality["events"][number]) {
  if (event.outcome === "符合" && event.summary.includes("15 項")) {
    return "政府抽查了這份預售屋合約的 15 個項目，沒有任何一項被列為不合格。表格中的空白代表符合規定。";
  }
  if (event.outcome === "符合") {
    return "政府曾抽查這份預售屋合約，表格中的檢查項目都被列為符合規定。";
  }
  return "政府抽查時發現，「房地面積誤差與價款找補」這一項不符合規定，簽約前要特別核對這段內容。";
}

function contractPlainLimitation(event: FullQuality["events"][number]) {
  if (event.outcome === "符合") {
    return "這只表示合約內容通過當次抽查，不代表房屋施工一定沒問題，也不能證明不會漏水。";
  }
  return "這表示合約有一項需要注意，不代表房屋真的已經發生面積短少、施工問題或漏水。";
}

function budgetMatches(project: Project, budget: BudgetFilter) {
  if (budget === "all") return true;
  if (!project.price) return false;
  if (budget === "under50") return project.price.median < 50;
  if (budget === "50to60") return project.price.median >= 50 && project.price.median < 60;
  return project.price.median >= 60;
}

function streetViewEmbedUrl(project: Project) {
  const latitude = project.latitude.toFixed(6);
  const longitude = project.longitude.toFixed(6);
  return `https://www.google.com/maps/embed?origin=mfe&pb=!6m6!1m5!2m2!1d${latitude}!2d${longitude}!4f-0!5f1`;
}

const listPageSize = 24;

/** 網址上的 ?project=…；沒有或查無此建案時回傳 null。 */
function projectInUrl() {
  const id = new URLSearchParams(window.location.search).get("project");
  return id && projectById.has(id) ? id : null;
}
function urlForProject(id: string | null) {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set("project", id); else url.searchParams.delete("project");
  return url.pathname + url.search + url.hash;
}

// 2026-11 使用者：「滑動地圖，縮放地圖很卡」——地圖位置只在重新開啟地圖時用來還原，
// 放在元件外直接記錄（不呼叫 setState），移動地圖時不會觸發整頁重畫。
const mapCameraMemory = new Map<string, MapCamera>();

export default function Home() {
  const viewScroll = useRef<Record<string, number>>({});
  const [query, setQuery] = useState("");
  const [region, setRegion] = useState("全部");
  const [city, setCity] = useState("全部");
  const [district, setDistrict] = useState("全部");
  const [stageFilter, setStageFilter] = useState<StageFilter>("all");
  const [budgetFilter, setBudgetFilter] = useState<BudgetFilter>("all");
  const [priceOnly, setPriceOnly] = useState(false);
  const [minHouseholds, setMinHouseholds] = useState(0);
  const [showMinor, setShowMinor] = useState(false);
  const [amenityFilter, setAmenityFilter] = useState<AmenityFilter>("all");
  const [amenityProfile, setAmenityProfile] = useState<AmenityProfileKey>("balanced");
  const [amenityWeights, setAmenityWeights] = useState<AmenityWeights>(defaultAmenityWeights);
  const [qualityFilter, setQualityFilter] = useState<QualityFilter>("all");
  const [sortBy, setSortBy] = useState<SortKey>("recentSale");
  const [listPage, setListPage] = useState({ key: "", number: 1 });
  const [viewMode, setViewMode] = useState<ViewMode>("map");
  const [homeMode, setHomeMode] = useState<HomeMode>("decision");
  const [selectedId, setSelectedId] = useState(projects[0].id);
  const [mapPreviewId, setMapPreviewId] = useState<string | null>(null);
  const [builderMapFocus, setBuilderMapFocus] = useState<{ id: string; sequence: number; camera?: MapCamera } | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailTab, setDetailTab] = useState<DetailTab>("summary");
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const suppressModalScrollRestore = useRef(false);
  const [methodOpen, setMethodOpen] = useState(false);
  const [advancedFiltersOpen, setAdvancedFiltersOpen] = useState(false);
  const [amenityLayers, setAmenityLayers] = useState<AmenityCategory[]>([]);
  const [amenityPois, setAmenityPois] = useState<AmenityPoi[]>([]);
  const [buyer, setBuyer] = useState<{ needs: Needs; today: string; visits: Record<string, Visit> } | null>(null);
  const [urlReady, setUrlReady] = useState(false);
  const [shared, setShared] = useState(false);
  const [streetViewInteractive, setStreetViewInteractive] = useState(false);
  const [notice, setNotice] = useState("");
  const [costArea, setCostArea] = useState(35);
  const [publicRatio, setPublicRatio] = useState(34);
  const [managementFeePerPing, setManagementFeePerPing] = useState(80);
  const [parkingManagementFee, setParkingManagementFee] = useState(0);
  const [houseTaxableValue, setHouseTaxableValue] = useState(0);
  const [landTaxableValue, setLandTaxableValue] = useState(0);

  const baseFiltered = useMemo(() => {
    const result = projects.filter((project) => {
      const matchesQuery = matchesSearch(project.name, [project.builder, project.address, project.city, project.district, project.region, project.amenity.walk.station?.name || ""], query);
      return (
        matchesQuery &&
        matchesGeography(project, { city, district, region }) &&
        (stageFilter === "all" || projectStage(project) === stageFilter) &&
        budgetMatches(project, budgetFilter) &&
        (!priceOnly || Boolean(project.price)) &&
        amenityFilterMatches(project, amenityFilter, amenityWeights) &&
        qualityFilterMatches(project, qualityFilter) &&
        project.households >= minHouseholds &&
        (showMinor || Boolean(query.trim()) || !isMinorListing(project))
      );
    });

    return [...result].sort((a, b) => {
      if (sortBy === "recentSale") return (b.price?.latestDate || "").localeCompare(a.price?.latestDate || "") || (b.declaredDate || "").localeCompare(a.declaredDate || "");
      if (sortBy === "households") return b.households - a.households;
      if (sortBy === "priceLow") return (a.price?.median ?? Infinity) - (b.price?.median ?? Infinity);
      if (sortBy === "priceHigh") return (b.price?.median ?? -1) - (a.price?.median ?? -1);
      if (sortBy === "cheaper") return priceChangeRank(a.priceChange) - priceChangeRank(b.priceChange) || (b.price?.latestDate || "").localeCompare(a.price?.latestDate || "");
      if (sortBy === "quality") return qualityRank(b) - qualityRank(a) || (b.declaredDate || "").localeCompare(a.declaredDate || "");
      return (b.declaredDate || "").localeCompare(a.declaredDate || "");
    });
  }, [amenityFilter, amenityWeights, budgetFilter, minHouseholds, priceOnly, qualityFilter, query, region, city, district, sortBy, stageFilter, showMinor]);
  const minorHiddenCount = showMinor || query.trim() ? 0 : projects.filter((project) => isMinorListing(project) && matchesGeography(project, { city, district, region })).length;

  const filtered = baseFiltered;

  const mapScopeKey = JSON.stringify([query, city, district, region, stageFilter, budgetFilter, priceOnly, minHouseholds, amenityFilter, amenityWeights, qualityFilter]);
  const pageKey = JSON.stringify([query, city, district, region, stageFilter, budgetFilter, priceOnly, minHouseholds, amenityFilter, amenityWeights, qualityFilter, sortBy]);
  const { page: currentPage, pageCount: totalPages, items: pageProjects } = paginateProjects(filtered, listPage.key === pageKey ? listPage.number : 1, listPageSize);
  // 打開詳細頁時一定顯示點的那一個；篩選（例如「小案先收起」）只影響清單，不能讓詳細頁換成別的建案
  const active = (detailOpen ? projectById.get(selectedId) : undefined) || filtered.find((project) => project.id === selectedId) || baseFiltered.find((project) => project.id === selectedId) || filtered[0] || baseFiltered[0] || projects[0];
  const validMapPreviewId = mapPreviewId && baseFiltered.some((project) => project.id === mapPreviewId) ? mapPreviewId : null;
  const compareProjects = compareIds
    .flatMap((id) => projectById.get(id) ?? []);
  const pricedCount = filtered.filter((project) => project.price).length;
  const qualityResultCount = filtered.filter((project) => project.quality.contractEventCount > 0).length;
  const qualityDefectCount = filtered.filter((project) => project.quality.defectEventCount > 0).length;
  const mapReferenceCount = baseFiltered.filter(hasMapReferencePoint).length;
  const amenityLayerCoverageCount = baseFiltered.filter((project) => project.amenity.score !== null).length;
  const builderProjects = useMemo(
    () => projects
      .filter((project) => project.id === active.id || sameBuilder(project.builder, active.builder))
      .sort((a, b) => (b.declaredDate || "").localeCompare(a.declaredDate || "")),
    [active.id, active.builder],
  );
  const builderCompletedCount = builderProjects.filter((project) => project.firstRegistrationDate).length;
  const builderPricedCount = builderProjects.filter((project) => project.price).length;
  const locationFilterActive = city !== "全部" || district !== "全部" || region !== "全部";
  const advancedFilterCount = Number(locationFilterActive) + Number(stageFilter !== "all") + Number(budgetFilter !== "all") + Number(priceOnly) + Number(minHouseholds > 0) + Number(amenityFilter !== "all") + Number(qualityFilter !== "all");
  const visibleFilterCount = advancedFilterCount + Number(Boolean(query.trim()));
  const { details, failedIds, retry } = useProjectDetails([...new Set([...(detailOpen ? [active.id] : []), ...(compareOpen ? compareIds : [])])]);
  const detail = details[active.id] ?? null;
  const activeNearestPois = active.amenity.score === null || !detail
    ? []
    : amenityEntries
      .map(([category]) => detail.amenity.nearest[category])
      .filter(Boolean) as NearestAmenity[];
  const activeAmenityScore = amenityScoreFor(active, amenityWeights);
  const activeDefectEvents = defectEvents(active);
  const activeContractEvents = contractEvents(active);
  const activePriorityAmenityEntries = amenityEntries.filter(([category]) => priorityAmenityCategories.includes(category));
  const activeMoreAmenityEntries = amenityEntries.filter(([category]) => !priorityAmenityCategories.includes(category));
  const activeQualityAttention = hasQualityAttention(active);
  const activeQualityHeadline = activeDefectEvents.length
    ? `找到 ${activeDefectEvents.length} 筆房屋問題`
    : activeQualityAttention
      ? "合約有項目要注意"
      : active.quality.status === "reviewed" ? "目前沒找到明確的房屋問題" : "品質尚未查核";
  const activeConfidence = dataConfidence(active);
  const estimateFor = (project: Project): Prescreen | null => buyer ? prescreenCandidate(buyer.needs, project, buyer.today, commuteHubs) : null;
  const activeEstimate = estimateFor(active);
  const detailPending = failedIds.includes(active.id)
    ? <div className="drawer-empty" role="alert"><strong>細節沒有載入成功</strong><p>可能是網路不穩。</p><button type="button" className="detail-retry" onClick={retry}>再試一次</button></div>
    : <p className="detail-loading" role="status">載入中…</p>;
  const activeRegionalSupply = regionalSupplyData.regions[active.region];
  const activeRegionMedian = regionMedian(active);
  const estimatedPrivateArea = Math.round(costArea * (1 - publicRatio / 100) * 10) / 10;
  const estimatedPublicArea = Math.round(costArea * (publicRatio / 100) * 10) / 10;
  const annualManagementFee = Math.round(costArea * managementFeePerPing * 12);
  const annualParkingManagementFee = Math.round(parkingManagementFee * 12);
  const annualHouseTax = Math.round(houseTaxableValue * 0.012);
  const annualLandTax = Math.round(landTaxableValue * 0.002);
  const taxesComplete = houseTaxableValue > 0 && landTaxableValue > 0;
  const annualHoldingCost = annualManagementFee + annualParkingManagementFee + annualHouseTax + annualLandTax;
  const monthlyHoldingCost = Math.round(annualHoldingCost / 12);
  const effectivePrivateUnitPrice = active.price && estimatedPrivateArea > 0
    ? Math.round((active.price.median / (1 - publicRatio / 100)) * 10) / 10
    : null;
  const locationSummary = district !== "全部"
    ? `${city !== "全部" ? `${city}・` : ""}${district}`
    : region !== "全部"
      ? region
      : city !== "全部" ? city : "全部地區";
  const scopeTitle = district !== "全部"
    ? `${city !== "全部" ? `${city}・` : ""}${district}`
    : region !== "全部"
      ? region
      : city !== "全部" ? city : "北台灣";

  // 點過數字欄位後用滾輪捲畫面，瀏覽器會把數字改掉（所得 60 萬變 59 萬）；滾輪一動就離開欄位，全站的數字欄位都適用
  useEffect(() => {
    const keepNumber = (event: WheelEvent) => { if (event.target instanceof HTMLInputElement && event.target.type === "number") event.target.blur(); };
    document.addEventListener("wheel", keepNumber, { passive: true });
    return () => document.removeEventListener("wheel", keepNumber);
  }, []);
  useEffect(() => {
    if (!detailOpen && !compareOpen && !methodOpen && !advancedFiltersOpen) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousScrollY = window.scrollY;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const modal = document.querySelector<HTMLElement>(methodOpen ? ".method-modal" : compareOpen ? ".compare-modal" : detailOpen ? ".detail-drawer" : ".advanced-filter-panel");
    modal?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        if (methodOpen) setMethodOpen(false);
        else if (compareOpen) setCompareOpen(false);
        else if (detailOpen) setDetailOpen(false);
        else setAdvancedFiltersOpen(false);
      }
      if (event.key === "Tab" && modal) {
        const controls = Array.from(modal.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input, select, summary, [tabindex="0"]')).filter((element) => element.getClientRects().length > 0);
        const first = controls[0]; const last = controls.at(-1);
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
      if (suppressModalScrollRestore.current) { suppressModalScrollRestore.current = false; return; }
      if (!previousFocus?.isConnected) return;
      previousFocus.focus({ preventScroll: true });
      window.scrollTo({ top: previousScrollY, left: 0, behavior: "instant" });
      requestAnimationFrame(() => window.scrollTo({ top: previousScrollY, left: 0, behavior: "instant" }));
    };
  }, [detailOpen, compareOpen, methodOpen, advancedFiltersOpen]);

  useEffect(() => {
    if (!amenityLayers.length || amenityPois.length) return;
    let cancelled = false;
    loadAmenityPois().then((pois) => { if (!cancelled) setAmenityPois(pois); }, () => { if (!cancelled) setNotice("設施圖層載入失敗，請再點一次"); });
    return () => { cancelled = true; };
  }, [amenityLayers, amenityPois.length]);

  // 2026-12：打開建案會有自己的網址，可以分享、加書籤；按「上一頁」回到清單，不會離開網站。
  useEffect(() => {
    function followUrl() {
      const id = projectInUrl();
      if (id) { setSelectedId(id); setDetailTab("summary"); setStreetViewInteractive(false); setMapPreviewId(null); setCompareOpen(false); setMethodOpen(false); setAdvancedFiltersOpen(false); }
      setDetailOpen(Boolean(id));
      setUrlReady(true);
    }
    queueMicrotask(followUrl);
    window.addEventListener("popstate", followUrl);
    return () => window.removeEventListener("popstate", followUrl);
  }, []);
  const openProjectId = detailOpen ? active.id : null;
  const openProjectName = detailOpen ? active.name : null;
  useEffect(() => {
    if (!urlReady) return;
    const current = projectInUrl();
    if (openProjectId === current) return;
    if (openProjectId && current) window.history.replaceState(window.history.state, "", urlForProject(openProjectId));
    else if (openProjectId) window.history.pushState({ jujianDetail: true }, "", urlForProject(openProjectId));
    else if (window.history.state?.jujianDetail) window.history.back();
    else window.history.replaceState(window.history.state, "", urlForProject(null));
  }, [openProjectId, urlReady]);
  useEffect(() => {
    if (!openProjectName) return;
    const previous = document.title;
    document.title = `${openProjectName}｜居鑑`;
    return () => { document.title = /^居鑑｜/u.test(previous) ? previous : "居鑑｜看屋前，先看懂取捨"; };
  }, [openProjectName]);

  // The server and first client render both start on the decision view. Apply the
  // fragment after hydration so direct links to history do not mismatch SSR.
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) setHomeMode(modeFromHash());
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    function onHashChange() {
      if (detailOpen || compareOpen || methodOpen || advancedFiltersOpen) suppressModalScrollRestore.current = true;
      setHomeMode(modeFromHash());
      setDetailOpen(false);
      setCompareOpen(false);
      setMethodOpen(false);
      setAdvancedFiltersOpen(false);
      setMapPreviewId(null);
      window.scrollTo({ top: 0, behavior: "instant" });
    }
    // 網址帶有 ?fbclid 這類參數時，按上一頁只有 popstate、沒有 hashchange，分頁會停在原地
    const followMode = () => setHomeMode(modeFromHash());
    window.addEventListener("hashchange", onHashChange);
    window.addEventListener("popstate", followMode);
    return () => { window.removeEventListener("hashchange", onHashChange); window.removeEventListener("popstate", followMode); };
  }, [detailOpen, compareOpen, methodOpen, advancedFiltersOpen]);

  useEffect(() => {
    if (detailOpen) document.querySelector<HTMLElement>(".detail-drawer")?.scrollTo({ top: 0, behavior: "instant" });
  }, [detailOpen, detailTab]);

  useEffect(() => {
    if (!mapPreviewId || validMapPreviewId) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) setMapPreviewId((current) => current === mapPreviewId ? null : current);
    });
    return () => { cancelled = true; };
  }, [mapPreviewId, validMapPreviewId]);

  function applyAmenityProfile(profile: Exclude<AmenityProfileKey, "custom">) {
    setAmenityProfile(profile);
    setAmenityWeights({ ...amenityData.methodology.profiles[profile].weights });
  }

  function updateAmenityWeight(category: AmenityCategory, value: number) {
    setAmenityProfile("custom");
    setAmenityWeights((current) => ({ ...current, [category]: value }));
  }

  function selectProject(project: Project, openDetail = false) {
    setSelectedId(project.id);
    setDetailTab("summary");
    setStreetViewInteractive(false);
    if (openDetail) {
      setMapPreviewId(null);
      setDetailOpen(true);
    }
  }

  function previewProject(project: Project) {
    setSelectedId(project.id);
    setDetailTab("summary");
    setStreetViewInteractive(false);
    setMapPreviewId(project.id);
  }

  function toggleCompare(id: string) {
    setNotice("");
    setCompareIds((current) => {
      if (current.includes(id)) return current.filter((item) => item !== id);
      if (current.length >= 3) {
        setNotice("一次最多比較 3 個建案");
        return current;
      }
      return toggleComparison(current, id);
    });
  }

  function clearFilterCriteria(closePanel = true) {
    setRegion("全部");
    setCity("全部");
    setDistrict("全部");
    setStageFilter("all");
    setBudgetFilter("all");
    setPriceOnly(false);
    setMinHouseholds(0);
    setAmenityFilter("all");
    setQualityFilter("all");

    setListPage({ key: "", number: 1 });
    if (closePanel) setAdvancedFiltersOpen(false);
  }

  function clearFilters() {
    setQuery("");
    setSortBy("recentSale");
    clearFilterCriteria();
  }

  function switchView(nextView: ViewMode, resetPosition = false) {
    viewScroll.current[`${viewMode}:${pageKey}`] = window.scrollY;
    setViewMode(nextView);
    setMapPreviewId(null);
    setDetailOpen(false);
    setAdvancedFiltersOpen(false);
    const nextScrollTop = nextView === "map" || resetPosition ? 0 : viewScroll.current[`${nextView}:${pageKey}`] || 0;
    requestAnimationFrame(() => window.scrollTo({ top: nextScrollTop, left: 0, behavior: "instant" }));
  }

  function goToPage(number: number) {
    setListPage({ key: pageKey, number });
    requestAnimationFrame(() => document.querySelector(".list-workspace")?.scrollIntoView({ block: "start", behavior: "instant" }));
  }

  function changeHomeMode(mode: HomeMode) {
    if (mode !== modeFromHash()) window.history.pushState(null, "", `${window.location.pathname}#${mode}`);
    if (detailOpen || compareOpen || methodOpen || advancedFiltersOpen) suppressModalScrollRestore.current = true;
    setHomeMode(mode);
    setDetailOpen(false);
    setCompareOpen(false);
    setMethodOpen(false);
    setAdvancedFiltersOpen(false);
    setMapPreviewId(null);
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function selectBuilderProject(project: Project) {
    setQuery("");
    setRegion("全部");
    setCity(viewMode === "map" ? project.city : "全部");
    setDistrict(viewMode === "map" ? project.district : "全部");
    setStageFilter("all");
    setBudgetFilter("all");
    setPriceOnly(false);
    setMinHouseholds(0);
    setAmenityFilter("all");
    setQualityFilter("all");

    setSelectedId(project.id);
    if (viewMode === "map") {
      setMapPreviewId(project.id);
      setBuilderMapFocus((previous) => ({
        id: project.id,
        sequence: (previous?.sequence ?? 0) + 1,
        camera: hasMapReferencePoint(project) ? { center: [project.latitude, project.longitude], zoom: 16 } : undefined,
      }));
    }
    setStreetViewInteractive(false);
    setDetailTab("builder");
  }

  async function shareProject() {
    const url = window.location.origin + urlForProject(active.id);
    try {
      if (navigator.share) await navigator.share({ title: `${active.name}｜居鑑`, url });
      else { await navigator.clipboard.writeText(url); setShared(true); window.setTimeout(() => setShared(false), 2500); }
    } catch (error) {
      if ((error as Error).name !== "AbortError") window.prompt("複製這個網址分享", url);
    }
  }

  function toggleAmenityLayer(category: AmenityCategory) {
    setAmenityLayers((current) => current.includes(category)
      ? current.filter((item) => item !== category)
      : [...current, category]);
  }

  return (
    <main className={`app-shell ${homeMode === "history" && viewMode === "map" ? "map-mode" : "list-mode"} ${homeMode === "history" && compareIds.length > 0 ? "has-compare" : ""}`}>
      <header className="site-header">
        <a className="site-brand" href="#top" aria-label="居鑑首頁，看屋前的功課" onClick={(event) => { event.preventDefault(); event.currentTarget.blur(); changeHomeMode("decision"); }}>
          <span>居</span>
          <div><strong>居鑑</strong><small>看屋前的功課</small></div>
        </a>
        <nav className="home-navigation" aria-label="主要功能">
          <button type="button" className={homeMode === "decision" ? "active" : ""} aria-current={homeMode === "decision" ? "page" : undefined} onClick={() => changeHomeMode("decision")}>依條件找房</button>
          <button type="button" className={homeMode === "history" ? "active" : ""} aria-current={homeMode === "history" ? "page" : undefined} onClick={() => { changeHomeMode("history"); setViewMode("map"); }}>地圖<span className="nav-long">與全部建案</span></button>
          <button type="button" className={homeMode === "rent" ? "active" : ""} aria-current={homeMode === "rent" ? "page" : undefined} onClick={() => changeHomeMode("rent")}>租房</button>
        </nav>
        <div className="header-tools">
          <ThemeToggle />
          <button type="button" onClick={() => setMethodOpen(true)}>資料說明</button>
        </div>
      </header>

      <div hidden={homeMode !== "decision"}><DecisionWorkspace onNeeds={setBuyer} onHistory={(id) => { if (id) { setSelectedId(id); setDetailTab("summary"); setStreetViewInteractive(false); setDetailOpen(true); } else { changeHomeMode("history"); setViewMode("map"); } }} /></div>

      {homeMode === "rent" && <RentWorkspace />}

      {homeMode === "history" && <>
      <section className={`filter-bar ${viewMode === "map" ? "map-toolbar" : ""}`} id="top" aria-label="歷史建案搜尋篩選">
        <label className="global-search">
          <InterfaceIcon name="search" />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜尋歷史建案、地區或建商" aria-label="搜尋歷史建案、地區或建商" />
          {query && <button type="button" onClick={() => setQuery("")} aria-label="清除搜尋">×</button>}
        </label>
        <button type="button" className={`primary-filter-button ${advancedFilterCount ? "active" : ""}`} aria-label={`篩選建案，目前 ${advancedFilterCount} 個條件`} aria-expanded={advancedFiltersOpen} onClick={() => setAdvancedFiltersOpen(true)}>
          <InterfaceIcon name="filter" /><span>{viewMode === "map" || locationSummary === "全部地區" ? "篩選" : locationSummary}</span>{advancedFilterCount > 0 && <b>{advancedFilterCount}</b>}
        </button>
        {viewMode === "map" && <><div className="map-toolbar-result" aria-live="polite"><strong>{filtered.length.toLocaleString("zh-TW")}</strong><span>案</span></div><button type="button" className="map-toolbar-list" onClick={() => switchView("list")}><InterfaceIcon name="list" />列表</button></>}
      </section>

      {advancedFiltersOpen && <>
        <button type="button" className="filter-backdrop" aria-label="關閉篩選" onClick={() => setAdvancedFiltersOpen(false)} />
        <section className="advanced-filter-panel" role="dialog" aria-modal="true" aria-label="篩選建案">
          <header><div><span>縮小搜尋範圍</span><strong>篩選建案</strong><small>條件會立即生效，關閉後仍會保留。</small></div><button type="button" onClick={() => setAdvancedFiltersOpen(false)}>關閉</button></header>
          <div className="filter-panel-body">
            <fieldset><legend>地區</legend><div className="filter-panel-grid">
              <label><span>縣市</span><select aria-label="縣市" value={city} onChange={(event) => { setCity(event.target.value); setRegion("全部"); setDistrict("全部"); setMapPreviewId(null); setDetailOpen(false); }}><option>全部</option>{[...new Set(regionConfig.regions.map((item) => item.city))].map((name) => <option key={name}>{name}</option>)}</select></label>
              <label><span>行政區</span><select aria-label="行政區" value={district} onChange={(event) => { setDistrict(event.target.value); setMapPreviewId(null); setDetailOpen(false); }}><option>全部</option>{[...new Set(projects.filter((item) => (city === "全部" || item.city === city) && (region === "全部" || item.region === region)).map((item) => item.district))].sort().map((name) => <option key={name}>{name}</option>)}</select></label>
              <label><span>生活圈</span><select aria-label="生活圈" value={region} onChange={(event) => { setRegion(event.target.value); setDistrict("全部"); setMapPreviewId(null); setDetailOpen(false); }}><option>全部</option>{regionConfig.regions.filter((item) => city === "全部" || item.city === city).map((item) => <option key={item.id}>{item.label}</option>)}</select></label>
            </div></fieldset>
            <fieldset><legend>價格與基本條件</legend><div className="filter-panel-grid">
              <label><span>歷史每坪成交價</span><select value={budgetFilter} onChange={(event) => { setBudgetFilter(event.target.value as BudgetFilter); }} aria-label="每坪成交預算"><option value="all">不限</option><option value="under50">50 萬以下</option><option value="50to60">50–60 萬</option><option value="60plus">60 萬以上</option></select></label>
              <label><span>首次登記資料（非銷售狀態）</span><select value={stageFilter} onChange={(event) => { setStageFilter(event.target.value as StageFilter); }} aria-label="首次登記狀態"><option value="all">全部</option><option value="presale">尚無首次登記資料</option><option value="completed">已首次登記</option></select></label>
              <label><span>社區戶數</span><select aria-label="社區戶數" value={minHouseholds} onChange={(event) => { setMinHouseholds(Number(event.target.value)); }}><option value="0">不限</option><option value="100">100 戶以上</option><option value="300">300 戶以上</option><option value="500">500 戶以上</option></select></label>
              <button type="button" className={`price-toggle ${priceOnly ? "active" : ""}`} aria-pressed={priceOnly} onClick={() => { setPriceOnly((value) => !value); }}><span>{priceOnly ? <InterfaceIcon name="check" /> : null}</span>只看有成交資料</button>
            </div></fieldset>
            <fieldset><legend>品質與生活</legend><div className="filter-panel-grid">
              <label><span>生活機能</span><select aria-label="生活機能" value={amenityFilter} onChange={(event) => { setAmenityFilter(event.target.value as AmenityFilter); }}><option value="all">不限</option><option value="score80">目前權重 80 分以上</option><option value="convenience500">超商步行 10 分內</option><option value="pxmart1000">全聯步行 20 分內</option><option value="station1200">車站步行 15 分內</option></select></label>
              <label><span>品質查核</span><select aria-label="品質查核" value={qualityFilter} onChange={(event) => { setQualityFilter(event.target.value as QualityFilter); }}><option value="all">不限</option><option value="defect">有實際瑕疵履歷</option><option value="official-result">有官方查核結果</option><option value="attention">有需注意事項</option><option value="no-event">已查核、無刊登事件</option></select></label>
            </div></fieldset>
          </div>
          <footer><button type="button" className="panel-clear" disabled={advancedFilterCount === 0} onClick={() => { clearFilterCriteria(false); setMapPreviewId(null); setDetailOpen(false); }}>重設條件</button><button type="button" className="panel-apply" onClick={() => setAdvancedFiltersOpen(false)}>查看 {baseFiltered.length.toLocaleString("zh-TW")} 個建案</button></footer>
        </section>
      </>}

      {viewMode === "list" && <section className="results-toolbar" aria-label="搜尋結果">
        <div className="results-summary"><h1>{scopeTitle}歷史建案履歷</h1><p><strong>{filtered.length.toLocaleString("zh-TW")}</strong> 筆備查資料 <span>不代表目前在售 · {pricedCount.toLocaleString("zh-TW")} 案有歷史成交資料</span></p>{(minorHiddenCount > 0 || showMinor) && <p className="minor-listing-note">{showMinor ? "已顯示少於 10 戶與地號命名的小案" : `另有 ${minorHiddenCount} 個少於 10 戶或地號命名的小案已收起`} <button type="button" onClick={() => setShowMinor((value) => !value)}>{showMinor ? "收起" : "顯示"}</button></p>}</div>
        <div className="results-actions">
          <label className="sort-control"><span>排序</span><select aria-label="建案排序" value={sortBy} onChange={(event) => setSortBy(event.target.value as SortKey)}><option value="recentSale">最近有成交</option><option value="newest">最新備查</option><option value="cheaper">比以前便宜最多</option><option value="priceLow">單價低到高</option><option value="priceHigh">單價高到低</option><option value="households">戶數多到少</option><option value="quality">品質查核結果</option></select></label>
          <div className="view-switch" aria-label="檢視模式">
            <button type="button" className="active" aria-pressed="true" onClick={() => switchView("list")}><InterfaceIcon name="list" />列表</button>
            <button type="button" aria-pressed="false" onClick={() => switchView("map")}><InterfaceIcon name="map" />地圖</button>
          </div>
        </div>
      </section>}
      {visibleFilterCount > 0 && <div className="active-filter-list" aria-label="已套用條件"><span>已套用</span>{query.trim() && <button type="button" onClick={() => setQuery("")}>搜尋：{query} ×</button>}{district !== "全部" ? <button type="button" onClick={() => { setDistrict("全部"); }}>地區：{city !== "全部" ? `${city}・` : ""}{district} ×</button> : region !== "全部" ? <button type="button" onClick={() => { setRegion("全部"); }}>生活圈：{region} ×</button> : city !== "全部" ? <button type="button" onClick={() => { setCity("全部"); }}>縣市：{city} ×</button> : null}{budgetFilter !== "all" && <button type="button" onClick={() => setBudgetFilter("all")}>單價：{budgetFilter === "under50" ? "50 萬以下" : budgetFilter === "50to60" ? "50–60 萬" : "60 萬以上"} ×</button>}{stageFilter !== "all" && <button type="button" onClick={() => setStageFilter("all")}>{stageFilter === "presale" ? "尚無首次登記資料" : "已首次登記"} ×</button>}{priceOnly && <button type="button" onClick={() => setPriceOnly(false)}>有成交資料 ×</button>}{minHouseholds > 0 && <button type="button" onClick={() => setMinHouseholds(0)}>{minHouseholds} 戶以上 ×</button>}{amenityFilter !== "all" && <button type="button" onClick={() => setAmenityFilter("all")}>{amenityFilter === "score80" ? "機能 80 分以上" : amenityFilter === "convenience500" ? "超商步行 10 分內" : amenityFilter === "pxmart1000" ? "全聯步行 20 分內" : "車站步行 15 分內"} ×</button>}{qualityFilter !== "all" && <button type="button" onClick={() => setQualityFilter("all")}>{qualityFilter === "defect" ? "有瑕疵履歷" : qualityFilter === "official-result" ? "有官方結果" : qualityFilter === "attention" ? "有需注意事項" : "已查核無刊登事件"} ×</button>}<button type="button" className="active-filter-clear" onClick={clearFilters}>清除全部</button></div>}
      {viewMode === "map" ? (
        <MapExplorer key={builderMapFocus?.sequence ?? 0} projects={baseFiltered} scopeKey={mapScopeKey} city={city} district={district} region={region}
          districtCenters={regionConfig.districtMap.centers} initialCamera={builderMapFocus?.id === validMapPreviewId ? builderMapFocus.camera : mapCameraMemory.get(mapScopeKey)} onCameraChange={(camera) => { mapCameraMemory.set(mapScopeKey, camera); }} selectedId={validMapPreviewId}
          onSelect={(id) => { const project = projects.find((item) => item.id === id); if (project) previewProject(project); }}
          onClosePreview={() => setMapPreviewId(null)} onOpenFilters={() => setAdvancedFiltersOpen(true)}
          onGeography={(nextCity, nextDistrict) => { setCity(nextCity); setDistrict(nextDistrict); setRegion((current) => regionAfterMapNavigation(current, nextCity, nextDistrict, regionConfig.regions)); setMapPreviewId(null); setDetailOpen(false); }}
          pois={amenityPois} visibleAmenityCategories={amenityLayers}
          tools={<details className="map-tools-control">
              <summary>圖層與說明</summary>
              <div className="map-tools-panel">
                <section><strong>怎麼看地圖</strong><p>一個區塊一個房價，顏色越深越貴。拉近會從縣市、行政區變成更小的區塊，點區塊就能看裡面的建案。</p><p>房價是區塊內各建案歷史成交單價的中位數，不是開價，也不會因為篩選而改變；沒有符合條件建案的區塊會變灰。</p><p>小區塊由相鄰的里合併而成，以建案最多的里命名，只計入有參考位置的建案。界線：內政部國土測繪中心。</p></section>
                <section><strong>定位資料</strong><p>{mapReferenceCount.toLocaleString("zh-TW")} 案有門牌、道路或路口參考點，並非確認的建案入口。門牌座標：五縣市政府開放資料。其餘建案可從「位置未確認」清單查看。</p></section>
                {amenityLayerCoverageCount > 0 && <section><strong>生活機能圖層</strong><p>{amenityLayerCoverageCount} 案完成設施定位。設施資料 © OpenStreetMap。</p><div className="map-tools-layers">{amenityEntries.map(([category, meta]) => <button type="button" key={category} className={amenityLayers.includes(category) ? "active" : ""} onClick={(event) => { event.preventDefault(); toggleAmenityLayer(category); }}><i className={`poi-${category}`}>{meta.symbol}</i>{meta.label}</button>)}</div></section>}
              </div>
            </details>}
          preview={validMapPreviewId && active.id === validMapPreviewId ? (
              <article className="map-project-preview" aria-label={`${active.name} 快速資訊`}>
                <button type="button" className="map-preview-close" aria-label="關閉快速資訊" onClick={() => setMapPreviewId(null)}>×</button>
                <header>
                  <div><span>{active.region}</span><b className={projectStage(active)}>{projectStageText(active)}</b></div>
                  <h2>{active.name}</h2>
                  <p>{displayBuilder(active.builder)}</p>
                  {!hasMapReferencePoint(active) && <p role="status">位置待核對，地圖未標示此案</p>}
                </header>
                <div className="map-preview-summary">
                  <div><span>歷史成交價格</span><strong>{priceText(active)}</strong><small>{onlySpecialSales(active) ? active.priceEvidence.statusLabel : priceComparison(active)}</small>{active.priceChange && <small className={`change-text-${active.priceChange.level}`}>同樣的房子{priceChangeText(active.priceChange)}</small>}</div>
                  <div className={activeDefectEvents.length || activeQualityAttention ? "attention" : active.quality.status === "reviewed" ? "clear" : "missing"}><span>有沒有問題</span><strong>{activeQualityHeadline}</strong></div>
                  <div className={activeAmenityScore === null ? "missing" : "clear"}><span>附近方便嗎</span><strong>{activeAmenityScore === null ? "資料待補" : `${activeAmenityScore} 分`}</strong>{activeAmenityScore !== null && <small>{amenityReliabilityText(active)} · 距離＋數量</small>}</div>
                  {activeEstimate && <div><span>估計總價</span><strong>{activeEstimate.budget.total ?? "無法估算"}</strong><small>{activeEstimate.budget.total ? estimateScope(activeEstimate) : activeEstimate.budget.short}</small></div>}
                </div>
                <footer>
                  <button type="button" className="map-preview-primary" onClick={() => { setDetailOpen(true); }}>查看建案</button>
                  <button type="button" onClick={() => toggleCompare(active.id)}>{compareIds.includes(active.id) ? "取消比較" : "＋ 加入比較"}</button>
                </footer>
              </article>
          ) : null}
        />
      ) : (
        <section className="list-workspace">
          {sortBy === "quality" && <section className="quality-overview"><div><span>完成查核</span><strong>{filtered.filter((project) => project.quality.status === "reviewed").length}</strong><small>／{filtered.length} 案</small></div><div className={qualityDefectCount ? "attention" : ""}><span>實際瑕疵</span><strong>{qualityDefectCount}</strong><small>案</small></div><div><span>契約結果</span><strong>{qualityResultCount}</strong><small>案</small></div><p>先看實際瑕疵，再看契約事項；點進建案才顯示證據與限制。</p></section>}
          {filtered.length === 0 ? (
            <div className="list-empty"><strong>沒有符合的建案</strong><button type="button" onClick={clearFilters}>清除全部條件</button></div>
          ) : (
            <div className="project-grid">
              {pageProjects.map((project) => {
                const confidence = dataConfidence(project);
                const compared = compareIds.includes(project.id);
                return (
                  <article className="project-grid-card" key={project.id}>
                    <button type="button" className="grid-card-main" onClick={() => { selectProject(project, true); if (sortBy === "quality") setDetailTab("quality"); }}>
                      <div className="grid-card-copy">
                        <div className="card-eyebrow"><span>{project.city} · {project.district}</span>{project.quality.status === "reviewed" && <i className={project.quality.defectEventCount ? "attention" : hasQualityAttention(project) ? "attention" : project.quality.events.length ? "has-result" : "reviewed"}>{qualityBadgeText(project)}</i>}</div>
                        <h2>{project.name}</h2>
                        <p>{displayBuilder(project.builder)}</p>
                        <p className="card-location">{project.address || "坐落地址待補"}</p>
                        {project.price && <div className="card-price"><strong>{priceText(project)}</strong><span>{project.price.count} 筆歷史成交樣本</span></div>}
                        {project.priceChange && project.priceChange.level !== "same" && <p className={`card-change change-text-${project.priceChange.level}`}>同樣的房子{priceChangeText(project.priceChange)}</p>}
                        <dl><div><dt>戶數</dt><dd>{project.households > 0 ? `${project.households} 戶` : "—"}</dd></div><div><dt>備查</dt><dd>{formatDate(project.declaredDate)}</dd></div>{project.amenity.score !== null && <div><dt>生活機能</dt><dd>{amenityScoreText(project, amenityWeights)}</dd></div>}</dl>
                        {missingDataLabels(project).length > 0 && <small className={confidence.covered === 4 ? "card-data-note complete" : "card-data-note"}>尚缺：{missingDataLabels(project).join("、")}</small>}
                      </div>
                    </button>
                    <footer className="card-actions"><button type="button" className={`grid-compare ${compared ? "checked" : ""}`} aria-pressed={compared} onClick={() => toggleCompare(project.id)}><span>{compared ? <InterfaceIcon name="check" /> : null}</span>{compared ? "已加入比較" : "加入比較"}</button><span>查看履歷 <InterfaceIcon name="arrow" /></span></footer>
                  </article>
                );
              })}
            </div>
          )}
          {filtered.length > 0 && <nav className="list-pagination" aria-label="建案列表分頁"><span>顯示 {(currentPage - 1) * listPageSize + 1}–{Math.min(currentPage * listPageSize, filtered.length)}／{filtered.length} 案</span><button type="button" disabled={currentPage <= 1} onClick={() => goToPage(currentPage - 1)}>上一頁</button><label>第 <select aria-label="建案列表頁碼" value={currentPage} onChange={(event) => goToPage(Number(event.target.value))}>{Array.from({ length: totalPages }, (_, index) => <option key={index + 1}>{index + 1}</option>)}</select>／{totalPages} 頁</label><button type="button" disabled={currentPage >= totalPages} onClick={() => goToPage(currentPage + 1)}>下一頁</button></nav>}
        </section>
      )}
      </>}

      {detailOpen && (<>
        <button type="button" className="detail-backdrop" aria-label="關閉建案詳情" onClick={() => setDetailOpen(false)} />
        <aside className="detail-drawer" role="dialog" aria-modal="true" aria-label={`${active.name} 詳細資料`}>
          <header><button type="button" onClick={() => setDetailOpen(false)} aria-label={homeMode === "decision" ? "返回找房清單" : viewMode === "map" ? "返回地圖" : "返回建案結果"}>← {homeMode === "decision" ? "返回清單" : viewMode === "map" ? "返回地圖" : "返回建案"}</button><button type="button" className="drawer-share" onClick={shareProject} aria-live="polite">{shared ? "已複製網址" : "分享"}</button><div className="drawer-header-meta"><span>{active.city}{active.district}</span><b className={projectStage(active)}>{projectStageText(active)}</b></div><h2>{active.name}</h2>{hasMissingCharacter(active.name) && <p className="missing-character-note">□ 是官方檔案缺少的字，完整名稱請向建商確認</p>}</header>
          <nav className="detail-primary-nav">
            <button type="button" className={detailTab === "summary" ? "active" : ""} onClick={() => setDetailTab("summary")}>總覽</button>
            <button type="button" className={detailTab === "price" ? "active" : ""} onClick={() => setDetailTab("price")}>價格</button>
            <button type="button" className={detailTab === "cost" ? "active" : ""} onClick={() => setDetailTab("cost")}>費用</button>
            <button type="button" className={detailTab === "quality" ? "active" : ""} onClick={() => setDetailTab("quality")}>品質</button>
            <button type="button" className={detailTab === "amenity" ? "active" : ""} onClick={() => setDetailTab("amenity")}>機能</button>
            <button type="button" className={detailTab === "builder" ? "active" : ""} onClick={() => setDetailTab("builder")}>建商</button>
          </nav>
          <div className="drawer-content">
            {detailTab === "summary" && (
              <section className="summary-dashboard">
                <div className="summary-answer-list">
                  {activeEstimate && buyer && <button type="button" className={`total estimate-${activeEstimate.budget.level}`} onClick={() => setDetailTab("price")}>
                    <span>估計總價</span><strong>{activeEstimate.budget.total ?? "無法估算"}</strong><small>{activeEstimate.budget.total ? `${estimateScope(activeEstimate)} · 你的預算 ${formatCurrency(buyer.needs.budget)} 萬` : activeEstimate.budget.detail}</small><b>怎麼算 ›</b>
                  </button>}
                  <button type="button" className="price" onClick={() => setDetailTab("price")}>
                    <span>成交價格</span><strong>{priceText(active)}</strong><small>{active.price ? `${priceComparison(active)} · ${active.price.count} 筆成交` : active.priceEvidence.statusLabel}{active.priceChange && <span className={`change-text-${active.priceChange.level}`}>同樣的房子{priceChangeText(active.priceChange)}</span>}</small><b>查看 ›</b>
                  </button>
                  <button type="button" className={activeDefectEvents.length || activeQualityAttention ? "attention" : active.quality.status === "reviewed" ? "clear" : "unavailable"} onClick={() => setDetailTab("quality")}>
                    <span>房屋品質</span><strong>{activeQualityHeadline}</strong><small>{activeContractEvents.length ? `另有 ${activeContractEvents.length} 筆官方合約抽查` : active.quality.status === "reviewed" ? "官方資料已查過一輪" : "尚未完成官方資料查核"}</small><b>查看 ›</b>
                  </button>
                  <button type="button" className={activeAmenityScore === null ? "unavailable" : "clear"} onClick={() => setDetailTab("amenity")}>
                    <span>生活機能</span><strong>{activeAmenityScore === null ? hasMapReferencePoint(active) ? "機能資料待補" : "位置未確認" : `${activeAmenityScore} 分 · ${amenityGrade(activeAmenityScore)}`}</strong><small>{activeAmenityScore === null ? locationLabel(active) : `${amenityReliabilityText(active)} · ${active.amenity.walk.station?.routes.walking ? `最近車站步行 ${active.amenity.walk.station.routes.walking.durationMinutes} 分` : locationLabel(active)}`}</small><b>查看 ›</b>
                  </button>
                  <button type="button" className="cost" onClick={() => setDetailTab("cost")}>
                    <span>每月固定支出</span><strong>用你的房型試算</strong><small>管理費、車位與稅金</small><b>試算 ›</b>
                  </button>
                </div>
                <button type="button" className="summary-data-confidence" onClick={() => setMethodOpen(true)}>資料完整度：{activeConfidence.label}（{activeConfidence.covered}／4 項可核對）<b>說明 →</b></button>
                <details className="summary-official-details">
                  <summary>查看官方基本資料</summary>
                  <div className={`stage-evidence ${projectStage(active)}`}><span>{projectStageText(active)}</span><strong>{active.firstRegistrationDate ? `已於 ${formatDate(active.firstRegistrationDate)} 首次登記` : "目前尚未有首次登記日期"}</strong></div>
                  {!detail ? detailPending : <><div className="drawer-facts"><div><span>申報備查</span><strong>{formatDate(active.declaredDate)}</strong></div><div><span>建照日期</span><strong>{formatDate(detail.permitDate)}</strong></div><div><span>首次登記</span><strong>{formatDate(active.firstRegistrationDate)}</strong></div><div><span>主要建材</span><strong>{detail.material}</strong></div><div><span>主要用途</span><strong>{detail.mainUse}</strong></div><div><span>使用分區</span><strong>{detail.zoning}</strong></div></div>
                  <div className="drawer-address"><span>坐落街道</span><strong>{active.city}{active.district}{active.address}</strong><span>坐落基地</span><strong>{detail.buildingLand}</strong><small>{locationLabel(active)}，非精確基地界址。</small>{detail.quality.locationReview.parcel && <a className="parcel-map-link" href={detail.quality.locationReview.parcel.officialMapUrl} target="_blank" rel="noreferrer">用國土測繪圖資服務雲核對地號 ↗</a>}</div>
                  <details><summary>建照與官方資料編號</summary><p>{detail.permitNo}</p><p>{detail.registryNumber}</p></details></>}
                </details>
                {active.amenity.location.method !== "region-center" && <details className="summary-visual-details">
                  <summary>查看附近實景</summary>
                  <section className={`project-visual ${streetViewInteractive ? "interactive" : ""}`} aria-label={`${active.name} 附近街景`}>
                    <iframe
                      key={active.id}
                      title={`${active.name} 附近 Google Street View`}
                      src={streetViewEmbedUrl(active)}
                      loading="lazy"
                      allowFullScreen
                      referrerPolicy="no-referrer-when-downgrade"
                      onLoad={(event) => { event.currentTarget.dataset.ready = "true"; }}
                    />
                    <span className="visual-source">附近實景 · Google Street View</span>
                    {!streetViewInteractive && <button type="button" className="visual-activate" onClick={() => setStreetViewInteractive(true)}><strong>查看建案附近實景</strong><small>點擊後可轉動與沿街查看</small></button>}
                  </section>
                  <p className="project-visual-note">顯示現有定位附近最近可用街景，不一定正對建案入口；預售屋可能是施工前或尚未更新的畫面。</p>
                </details>}
              </section>
            )}
            {detailTab === "builder" && <section><h3>建商履歷</h3><div className="builder-profile"><strong>{displayBuilder(active.builder)}</strong></div><div className="builder-service-status"><span>售後處理</span><strong>資料不足，暫不評分</strong><p>目前沒有足以核對處理速度、修繕結果與是否復發的完整紀錄；不以建案數量推測售後品質。</p></div><div className="builder-stats"><div><span>已收錄</span><strong>{builderProjects.length}</strong><small>個建案</small></div><div><span>已首次登記</span><strong>{builderCompletedCount}</strong><small>個建案</small></div><div><span>有成交</span><strong>{builderPricedCount}</strong><small>個建案</small></div></div><div className="builder-projects">{builderProjects.map((project) => <button type="button" className={project.id === active.id ? "active" : ""} onClick={() => selectBuilderProject(project)} key={project.id}><span className={projectStage(project)}>{projectStageText(project)}</span><div><strong>{project.name}</strong><small>{project.city}{project.district} · 備查 {formatDate(project.declaredDate)}</small></div><b>{priceText(project)}</b></button>)}</div><p className="builder-disclaimer">目前僅統計本資料庫已收錄的桃園、新竹縣市與雙北建案，不代表該建商的完整作品或品質排名。</p></section>}
            {detailTab === "price" && (
              <section>
                <h3>成交行情</h3>
                {activeEstimate && <div className={`price-estimate estimate-${activeEstimate.budget.level}`}><span>估計總價</span><strong>{activeEstimate.budget.total ?? "無法估算"}</strong><p>{activeEstimate.budget.detail}。{activeEstimate.budget.total && "這是歷史成交估算，不是開價。"}</p></div>}
                {buyer && <AskingPrice key={active.id} project={active} saved={buyer.visits[active.id]} today={buyer.today} sales={detail?.sales ?? (failedIds.includes(active.id) ? null : undefined)} />}
                {active.price && <PriceChangePanel key={`change-${active.id}`} project={active} today={site.generatedAt.slice(0, 10)} sales={detail?.sales ?? (failedIds.includes(active.id) ? null : undefined)} />}
                {active.price ? <>
                  <div className="drawer-price"><span>中位單價</span><strong>{active.price.median}</strong><small>萬／坪</small><p>{active.price.low}–{active.price.high} 萬／坪</p></div>
                  <div className="region-benchmark"><span>{benchmarkName(active)}中位數</span><strong>{activeRegionMedian ?? "待補"} 萬／坪</strong><b>{priceComparison(active)}</b></div>
                  <div className="drawer-facts two"><div><span>有效樣本</span><strong>{active.price.count} 筆</strong></div><div><span>最新交易</span><strong>{formatDate(active.price.latestDate)}</strong></div></div>
                  <p className="drawer-note">{priceSampleLabel(active.price)}。{active.price.count < 10 ? "少於 10 筆，個別樓層就可能影響中位數。" : ""}這是歷史成交，不是目前開價。來源：{active.price.source}。</p>
                </> : <div className="drawer-empty price-unavailable"><span>{active.priceEvidence.statusLabel}</span><strong>{onlySpecialSales(active) ? "官方有成交，但不是一般住宅的市場價" : active.priceEvidence.status === "official-no-match" ? "目前沒有可安全歸戶的官方成交" : "成交資料尚待配對"}</strong><p>{onlySpecialSales(active) ? "安置住宅、親友或地主的交易，以及店面和辦公室，價格和一般買方買住宅不同，所以不拿來當行情。" : active.priceEvidence.status === "official-no-match" ? "已核對官方已發布資料；這不代表建案沒有銷售，近期交易可能尚未申報或公開。" : "目前來源未成功配對，不代表沒有交易。"}</p>{detail && <small>查核更新 {formatDate(detail.priceEvidence.lastCheckedAt)} · {detail.priceEvidence.matchMethod}</small>}<a href={active.priceEvidence.sourceUrl} target="_blank" rel="noreferrer">查看官方資料入口 ↗</a></div>}
                {activeRegionalSupply && (
                  <details className="regional-supply-card" aria-label="區域待售新成屋">
                    <summary>區域新屋供給：{activeRegionalSupply.geography} {activeRegionalSupply.units === null ? "待補" : `${formatCurrency(activeRegionalSupply.units)} 宅`}</summary>
                    <p className={`supply-trend ${activeRegionalSupply.quarterlyChange?.direction ?? "unavailable"}`}>{supplyTrendText(activeRegionalSupply.quarterlyChange)}</p>
                    {activeRegionalSupply.fallbackReason && <p className="supply-scope-note">{activeRegionalSupply.fallbackReason}</p>}
                    {activeRegionalSupply.note && <p className="supply-scope-note">{activeRegionalSupply.note}</p>}
                    <aside>這是區域內可能待售的新成屋總量，不是本建案的剩餘戶數，也不能直接判斷本案賣得好不好。</aside>
                    <details>
                      <summary>這個數字怎麼算？</summary>
                      <p>{regionalSupplyData.definition}{regionalSupplyData.methodology.interpretation}</p>
                    </details>
                    <a href={regionalSupplyData.sources.bulletin.url} target="_blank" rel="noreferrer">查看內政部統計來源 ↗</a>
                  </details>
                )}
              </section>
            )}
            {detailTab === "cost" && (
              <section className="holding-cost-section">
                <div className="holding-cost-heading"><h3>買下後，每月還要付多少？</h3><p>只算自住。管理費先用示範值，稅金請照稅單填，不用買價推算。</p></div>
                <div className={`holding-cost-total ${taxesComplete ? "complete" : "partial"}`}>
                  <span>{taxesComplete ? "自住固定支出" : "目前算得到的固定支出"}</span>
                  <div><small>平均每月約</small><strong>NT$ {formatCurrency(monthlyHoldingCost)}</strong></div>
                  <p>一年約 NT$ {formatCurrency(annualHoldingCost)}</p>
                  {!taxesComplete && <b>尚未含完整稅金</b>}
                </div>

                <h4 className="holding-cost-subtitle">1. 填入你的房型與管理費</h4>
                <div className="holding-cost-inputs">
                  <label><span>權狀坪數</span><div><input type="number" min="1" max="300" step="0.1" value={costArea} onChange={(event) => setCostArea(clampNumber(Number(event.target.value), 1, 300))} /><small>坪</small></div></label>
                  <label><span>公設比</span><div><input type="number" min="0" max="60" step="0.1" value={publicRatio} onChange={(event) => setPublicRatio(clampNumber(Number(event.target.value), 0, 60))} /><small>%</small></div></label>
                  <label><span>管理費</span><div><input type="number" min="0" max="1000" step="1" value={managementFeePerPing} onChange={(event) => setManagementFeePerPing(clampNumber(Number(event.target.value), 0, 1000))} /><small>元／坪／月</small></div></label>
                  <label><span>車位管理費</span><div><input type="number" min="0" max="20000" step="100" value={parkingManagementFee} onChange={(event) => setParkingManagementFee(clampNumber(Number(event.target.value), 0, 20000))} /><small>元／月</small></div></label>
                </div>

                <div className="public-ratio-result">
                  <span>公設比換成白話</span>
                  <strong>權狀 {costArea} 坪，公設約 {estimatedPublicArea} 坪</strong>
                  <p>主建物＋附屬建物約 <b>{estimatedPrivateArea} 坪</b>。這不是室內淨坪，陽台等附屬空間仍算在裡面。</p>
                  {effectivePrivateUnitPrice !== null && <small>依本案成交中位數粗估，換算到主建物＋附屬建物約 {effectivePrivateUnitPrice} 萬／坪。</small>}
                </div>

                <h4 className="holding-cost-subtitle">2. 從稅單填入課稅金額</h4>
                <div className="holding-tax-inputs">
                  <label><span>房屋課稅現值</span><input type="number" min="0" step="1000" value={houseTaxableValue || ""} placeholder="看房屋稅單，不是買價" onChange={(event) => setHouseTaxableValue(clampNumber(Number(event.target.value), 0, 1000000000))} /><small>本站用自住 1.2% 保守試算；符合全國單一自住房屋等條件時，可能適用 1.0%。</small></label>
                  <label><span>土地課稅地價持分</span><input type="number" min="0" step="1000" value={landTaxableValue || ""} placeholder="看地價稅單上的持分" onChange={(event) => setLandTaxableValue(clampNumber(Number(event.target.value), 0, 1000000000))} /><small>本站用自用住宅用地 2‰ 試算，實際仍要符合資格並完成申請。</small></label>
                </div>

                <h4 className="holding-cost-subtitle">3. 一年固定支出拆開看</h4>
                <div className="holding-cost-breakdown">
                  <div><span>管理費</span><strong>NT$ {formatCurrency(annualManagementFee)}</strong><small>每年</small></div>
                  <div><span>車位管理費</span><strong>NT$ {formatCurrency(annualParkingManagementFee)}</strong><small>每年</small></div>
                  <div className={houseTaxableValue ? "" : "missing"}><span>房屋稅</span><strong>{houseTaxableValue ? `NT$ ${formatCurrency(annualHouseTax)}` : "待輸入"}</strong><small>每年</small></div>
                  <div className={landTaxableValue ? "" : "missing"}><span>地價稅</span><strong>{landTaxableValue ? `NT$ ${formatCurrency(annualLandTax)}` : "待輸入"}</strong><small>每年</small></div>
                </div>

                <div className="holding-cost-notes"><strong>這裡沒有算進去</strong><p>房貸本息、水電瓦斯、火災地震險、修繕基金與臨時增加的社區費用，因為它們不是每個建案都相同的固定金額。</p></div>
                <div className="holding-cost-sources"><a href="https://www.etax.nat.gov.tw/etwmain/tax-info/understanding/tax-saving-manual/local/house-tax/5qYVKWW" target="_blank" rel="noreferrer">財政部房屋稅說明 ↗</a><a href="https://www.etax.nat.gov.tw/etwmain/tax-info/understanding/tax-saving-secret/3A3RBO0" target="_blank" rel="noreferrer">財政部自用住宅地價稅說明 ↗</a></div>
                <p className="holding-cost-disclaimer">這是自住情境的概算，不是稅額核定；實際金額以稅捐機關稅單、社區規約與管委會公告為準。</p>
              </section>
            )}
            {detailTab === "quality" && !detail && detailPending}
            {detailTab === "quality" && detail && (
              <section>
                <h3>房屋問題與合約檢查</h3>
                <div className={`defect-summary ${activeDefectEvents.length ? "attention" : "reviewed"}`}>
                  <div>
                    <span>目前找到的房屋問題</span>
                    <strong>{activeDefectEvents.length ? `${activeDefectEvents.length} 筆` : "目前 0 筆"}</strong>
                    <b>{activeDefectEvents.length ? "有資料可核對" : active.quality.status === "reviewed" ? "目前沒有明確紀錄" : "尚未查核"}</b>
                  </div>
                  <p>{activeDefectEvents.length
                    ? "這些紀錄可以確認是哪個建案、發生什麼問題。仍要一起看是否修好、後來有沒有再發生。"
                    : active.quality.status !== "reviewed" ? "此案尚未完成品質來源查核，不能由 0 筆紀錄推論品質。" : "目前查過的官方資料裡，沒有找到能明確對上這個建案的漏水或施工問題。但沒有紀錄，不代表房屋一定沒有問題。"}</p>
                  {detail.quality.lastReviewedAt && <small>上次查資料：{formatDate(detail.quality.lastReviewedAt)}</small>}
                </div>

                {activeDefectEvents.length > 0 && (
                  <>
                    <h4 className="quality-section-title">實際瑕疵履歷</h4>
                    <div className="quality-events">
                      {detail.quality.events.filter((event) => event.eventType === "defect").map((event) => (
                        <article key={event.id}>
                          <header><span>{event.category}</span><b className={event.outcome === "符合" ? "pass" : "attention"}>{event.outcome}</b><i>證據 {event.level}</i></header>
                          <h5>{event.title}</h5>
                          <p>{event.summary}</p>
                          <dl className="quality-event-facts">
                            {event.defectCategory && <div><dt>問題</dt><dd>{event.defectCategory}</dd></div>}
                            {event.affectedArea && <div><dt>位置</dt><dd>{event.affectedArea}</dd></div>}
                            {event.repairStatus && <div><dt>修繕</dt><dd>{event.repairStatus}</dd></div>}
                            {event.recurrence && <div><dt>復發</dt><dd>{event.recurrence}</dd></div>}
                            {event.caseCount !== null && <div><dt>件數</dt><dd>{event.caseCount} 件</dd></div>}
                            {event.casesPer100Households !== null && <div><dt>每百戶</dt><dd>{event.casesPer100Households} 件</dd></div>}
                          </dl>
                          <aside><strong>判讀限制</strong>{event.limitation}</aside>
                          <footer>
                            <small>資料日期 {formatDate(event.sourceDate)}</small>
                            <div>{event.sources.map((source) => <a href={source.url} target="_blank" rel="noreferrer" key={source.url}>{source.name} ↗</a>)}</div>
                          </footer>
                        </article>
                      ))}
                    </div>
                  </>
                )}

                <details className="quality-contract-details">
                  <summary><span>官方有沒有查到合約問題？</span><b>{activeContractEvents.length} 筆</b></summary>
                  {activeContractEvents.length > 0 ? (
                    <div className="quality-events contract-events">
                      {detail.quality.events.filter((event) => event.eventType === "contract").map((event) => (
                        <article key={event.id}>
                          <header><span>官方抽查</span><b className={event.outcome === "符合" ? "pass" : "attention"}>{contractOutcomeText(event)}</b><i>官方資料</i></header>
                          <h5>{contractPlainTitle(event)}</h5>
                          <p>{contractPlainSummary(event)}</p>
                          <aside><strong>這不能代表什麼？</strong>{contractPlainLimitation(event)}</aside>
                          <details className="original-source-copy"><summary>查看政府原本怎麼寫</summary><p>{event.summary}</p><p>{event.limitation}</p></details>
                          <footer><small>查核日期 {formatDate(event.sourceDate)}</small><div>{event.sources.map((source) => <a href={source.url} target="_blank" rel="noreferrer" key={source.url}>查看政府原始資料 ↗</a>)}</div></footer>
                        </article>
                      ))}
                    </div>
                  ) : <p className="quality-empty-note">{active.quality.status === "reviewed" ? "目前沒有找到能明確對上這個建案的官方合約抽查資料。" : "此案的官方合約抽查資料尚未完成核對。"}</p>}
                </details>

                <details className="quality-advanced-details">
                  <summary>我們查了哪些資料？</summary>
                  <h4 className="quality-section-title">{active.quality.status === "reviewed" ? "已經查過的官方來源" : "待核對的官方來源"}</h4>
                  <div className="quality-source-checks">
                    {detail.quality.sourceChecks.map((check) => {
                      const source = qualityData.sources.find((item) => item.id === check.sourceId);
                      if (!source) return null;
                      return (
                        <a href={check.url || source.url} target="_blank" rel="noreferrer" key={check.sourceId}>
                          <div>
                            <strong>{source.name}</strong>
                            <small>{check.note || `${source.access} · 證據等級 ${source.level}`}</small>
                          </div>
                          <span className={check.status}>{check.resultLabel || (check.status === "not-reviewed" ? "待查核" : "已查核")}</span>
                        </a>
                      );
                    })}
                  </div>
                  <div className="defect-category-list" aria-label="已查核的瑕疵類型">{detail.quality.defectReview.categories.map((category) => <span key={category}>{active.quality.status === "reviewed" ? "✓ " : "待查 "}{category}</span>)}</div>
                  <details className="quality-review-details"><summary>實際瑕疵查核關鍵字</summary><div>{detail.quality.defectSearchTerms.map((term) => <span key={term}>{term}</span>)}</div></details>
                  <details className="quality-review-details"><summary>契約與行政查核關鍵字</summary><div>{detail.quality.searchTerms.map((term) => <span key={term}>{term}</span>)}</div></details>
                  <div className="evidence-levels">{(["A", "B", "C"] as const).map((level) => <article key={level}><b>{level}</b><div><strong>{{ A: "可直接核對", B: "多來源互證", C: "僅供追查" }[level]}</strong><p>{qualityData.methodology.evidenceLevels[level]}</p></div></article>)}</div>
                  <p className="quality-method-note">{qualityData.methodology.defectPublishRule}</p>
                  <p className="quality-method-note">{qualityData.methodology.publishRule}</p>
                  <p className="quality-method-note">{qualityData.methodology.normalizationDisclaimer}</p>
                </details>
              </section>
            )}
            {detailTab === "amenity" && !detail && detailPending}
            {detailTab === "amenity" && detail && (
              <section>
                <h3>生活機能</h3>
                {active.amenity.score === null ? (
                  <div className="amenity-unavailable"><span>等待地號核對</span><strong>暫不顯示精確機能分數</strong><p>{amenityData.methodology.scoreDisclaimer}</p><dl><div><dt>官方坐落街道</dt><dd>{active.city}{active.district}{active.address}</dd></div><div><dt>官方坐落基地</dt><dd>{detail.buildingLand}</dd></div></dl>{detail.quality.locationReview.parcel && <a href={detail.quality.locationReview.parcel.officialMapUrl} target="_blank" rel="noreferrer">用國土測繪圖資服務雲核對地號 ↗</a>}</div>
                ) : (
                  <>
                    <div className="amenity-score-card"><div className="amenity-score-ring" style={{ "--amenity-score": `${activeAmenityScore ?? 0}%` } as CSSProperties}><strong>{activeAmenityScore}</strong><span>分</span></div><div><span>{active.amenity.scoreReliability === "verified" ? "可信定位評估" : "概略位置估算"}</span><strong>{amenityGrade(activeAmenityScore)}</strong><p>{locationLabel(active)} · 資料更新 {formatDate(amenityData.generatedAt)}</p></div></div>
                    <div className="amenity-profile-block">
                      <span>依你的生活方式評分</span>
                      <div className="amenity-profiles">
                        {amenityProfileEntries.map(([profile, config]) => <button type="button" aria-pressed={amenityProfile === profile} className={amenityProfile === profile ? "active" : ""} onClick={() => applyAmenityProfile(profile)} key={profile}>{config.label}</button>)}
                      </div>
                      <p>{amenityProfile === "custom" ? "目前使用你調整後的自訂權重。" : amenityData.methodology.profiles[amenityProfile].description}</p>
                    </div>
                    <details className="amenity-weight-editor">
                      <summary>調整各項權重</summary>
                      <div>{amenityEntries.map(([category, meta]) => <label key={category}><span>{meta.label}</span><input type="range" min="0" max="30" step="1" value={amenityWeights[category]} onChange={(event) => updateAmenityWeight(category, Number(event.target.value))} /><strong>{amenityWeights[category]}</strong></label>)}</div>
                    </details>
                    <details className="amenity-score-breakdown">
                      <summary>查看 {activeAmenityScore} 分怎麼算</summary>
                      <div className="amenity-score-formula"><span><b>{amenityData.methodology.scoreFormula.routeWeightPercent}%</b> 路線時間</span><span><b>{amenityData.methodology.scoreFormula.densityWeightPercent}%</b> 附近選擇</span></div>
                      <div className="amenity-score-rows">
                        {amenityEntries.map(([category, meta]) => {
                          const nearest = detail.amenity.nearest[category];
                          return <div key={category}><strong>{meta.label}</strong><span>{nearest ? primaryRouteTimeText(category, nearest) : "附近資料不足"}</span><small>{amenityNearbyCountText(detail, category)} · 權重 {amenityWeights[category]}</small><b>{active.amenity.categoryScores[category]} 分</b></div>;
                        })}
                      </div>
                      <p>{amenityData.methodology.scoreFormula.description}</p>
                      <p>{amenityData.methodology.scoreFormula.densityDisclaimer}</p>
                    </details>
                    <h4 className="amenity-section-title">最常用的附近設施</h4>
                    <div className="drawer-amenities amenity-priority">{activePriorityAmenityEntries.map(([category, meta]) => { const nearest = detail.amenity.nearest[category]; return <div key={category}><i className={`poi-${category}`}>{meta.symbol}</i><span>{meta.label}</span>{nearest ? <><strong>{nearest.name}</strong><p>{primaryRouteTimeText(category, nearest)}</p><small>{amenityNearbyCountText(detail, category)}</small></> : <><strong>附近資料不足</strong><p>不計入分數</p></>}</div>; })}</div>
                    <details className="amenity-more-details">
                      <summary>查看其餘 {activeMoreAmenityEntries.length} 類設施</summary>
                      <div className="drawer-amenities">{activeMoreAmenityEntries.map(([category, meta]) => { const nearest = detail.amenity.nearest[category]; return <div key={category}><i className={`poi-${category}`}>{meta.symbol}</i><span>{meta.label}</span>{nearest ? <><strong>{nearest.name}</strong><p>{routeTimeText(nearest)}</p><small>{amenityNearbyCountText(detail, category)}</small></> : <><strong>附近資料不足</strong><p>不計入分數</p></>}</div>; })}</div>
                    </details>
                    <details className="amenity-advanced-details">
                      <summary>查看設施地圖與計算方式</summary>
                      <div className="drawer-map"><InteractiveMap projects={[active]} activeId={active.id} compact districtCenters={regionConfig.districtMap.centers} pois={activeNearestPois} visibleAmenityCategories={amenityEntries.map(([category]) => category)} /></div>
                      <small className="drawer-map-note">地圖標記為各類最近設施；時間依道路網預先估算，不是即時導航。{amenityData.methodology.locationDisclaimer}</small>
                      <div className="amenity-route-method"><strong>路線時間怎麼算</strong><p>{amenityData.methodology.disclaimer}</p><p>{amenityData.methodology.peakDisclaimer}</p><a href={amenityData.methodology.routing.providerUrl} target="_blank" rel="noreferrer">查看 {amenityData.methodology.routing.provider} 路線矩陣說明 ↗</a></div>
                    </details>
                  </>
                )}
                <a className="amenity-source-link" href={amenityData.source.url} target="_blank" rel="noreferrer">{amenityData.source.name} · {amenityData.source.license} ↗</a>
              </section>
            )}
          </div>
        </aside>
      </>)}

      {homeMode === "history" && compareIds.length > 0 && !detailOpen && !compareOpen && !methodOpen && !advancedFiltersOpen && <div className="compare-bar"><div>{compareProjects.map((project) => <button type="button" key={project.id} onClick={() => toggleCompare(project.id)}>{project.name}<span>×</span></button>)}</div><small>已選 {compareIds.length}／3</small><button type="button" disabled={compareIds.length < 2} onClick={() => setCompareOpen(true)}>{compareIds.length < 2 ? "再選 1 案" : "開始比較"}</button>{notice && <em role="status">{notice}</em>}</div>}

      {compareOpen && (
        <div className="modal-layer" role="presentation" onMouseDown={() => setCompareOpen(false)}>
          <section className="compare-modal" role="dialog" aria-modal="true" onMouseDown={(event) => event.stopPropagation()}>
            <button className="modal-close" type="button" onClick={() => setCompareOpen(false)}>×</button>
            <div className="compare-heading"><span>跨區保留選案</span><h2>建案比較</h2><p>{compareProjects.length < 2 ? "再選一個建案，就能看出差異。" : "價格、品質、生活與資料可信度分開比較；成交涵蓋期間與筆數可能不同，不宜直接視為區域漲跌。"}</p></div>
            <p className="compare-table-hint">手機上左右滑動表格，可查看其他建案</p>
            <div className="table-scroll"><table><thead><tr><th>項目</th>{compareProjects.map((p) => <th key={p.id}>{p.name}<small>{p.city}{p.district} · {p.region} · {projectStageText(p)}</small></th>)}</tr></thead><tbody>
              <tr><th>歷史成交中位單價</th>{compareProjects.map((p) => <td key={p.id}><strong>{priceText(p)}</strong><small>{p.price ? `${priceSampleLabel(p.price)} · ${p.price.source}` : p.priceEvidence.statusLabel}</small></td>)}</tr>
              {buyer && <tr><th>估計總價（室內至少 {buyer.needs.indoor} 坪）</th>{compareProjects.map((p) => { const estimate = estimateFor(p); return <td key={p.id}><strong>{estimate?.budget.total ?? "無法估算"}</strong><small>{estimate?.budget.total ? estimateScope(estimate) : estimate?.budget.detail}</small></td>; })}</tr>}
              <tr><th>同樣的房子和以前比</th>{compareProjects.map((p) => <td key={p.id}>{p.priceChange ? <><strong className={`change-text-${p.priceChange.level}`}>{priceChangeText(p.priceChange)}</strong><small>近一年 {p.priceChange.count} 筆成交可以比</small></> : <>還看不出來<small>{noChangeReason(p)}</small></>}</td>)}</tr>
              <tr><th>區域價格比較</th>{compareProjects.map((p) => <td key={p.id}>{priceComparison(p)}</td>)}</tr>
              <tr><th>品質紀錄</th>{compareProjects.map((p) => <td key={p.id}>{shortQualityText(p)}<small>{p.quality.contractEventCount ? `另有 ${p.quality.contractEventCount} 件契約查核` : p.quality.status === "reviewed" ? "官方來源已完成首輪查核" : "品質尚未查核"}</small></td>)}</tr>
              <tr><th>生活機能</th>{compareProjects.map((p) => { const score = amenityScoreFor(p, amenityWeights); return <td key={p.id}><strong>{amenityScoreText(p, amenityWeights)}</strong><small>{amenityGrade(score)}{p.amenity.walk.station?.routes.walking ? ` · 車站步行 ${p.amenity.walk.station.routes.walking.durationMinutes} 分` : ""}</small></td>; })}</tr>
              {(["convenience", "pxmart", "costco"] as AmenityCategory[]).map((category) => <tr key={category}><th>{amenityData.categories[category].label}</th>{compareProjects.map((p) => { const detail = details[p.id]; const nearest = detail?.amenity.nearest[category]; return <td key={p.id}>{p.amenity.score === null ? "定位／區域圖資待補" : !detail ? "載入中…" : nearest ? <>{nearest.name}<small>{primaryRouteTimeText(category, nearest)} · {amenityNearbyCountText(detail, category)}</small></> : "設施資料不足"}</td>; })}</tr>)}
              <tr><th>建商履歷</th>{compareProjects.map((p) => <td key={p.id}>{displayBuilder(p.builder)}<small>售後處理資料不足，暫不評分</small></td>)}</tr>
              <tr><th>資料可信度</th>{compareProjects.map((p) => { const confidence = dataConfidence(p); return <td key={p.id}><strong>{confidence.label}</strong><small>{confidence.covered}／4 項可核對</small></td>; })}</tr>
              <tr><th>基本資料</th>{compareProjects.map((p) => <td key={p.id}>{p.households > 0 ? `${p.households} 戶` : "戶數待補"}<small>備查 {formatDate(p.declaredDate)}</small></td>)}</tr>
            </tbody></table></div>
          </section>
        </div>
      )}

      {methodOpen && <div className="modal-layer" role="presentation" onMouseDown={() => setMethodOpen(false)}><section className="method-modal" role="dialog" aria-modal="true" onMouseDown={(event) => event.stopPropagation()}><button className="modal-close" type="button" onClick={() => setMethodOpen(false)}>×</button><h2>資料怎麼看？</h2>      <details className="regional-coverage"><summary>桃園・新竹・雙北｜{projects.length} 案 · {regionConfig.regions.length} 分區 · 完整匯入範圍與待補資料</summary><p>目前使用{site.sourceMode === "download" ? "官方下載資料" : "本機官方快照"}，匯入日期 {formatDate(site.generatedAt)} 不代表來源發布日期。已取消數量、戶數與申報日期門檻；現有來源中可安全辨識的住宅建案全部列入。另有 {updateReport.summary.ambiguousCount} 筆身分歧義待核對。來源仍不涵蓋所有既有社區。切換分區後仍可保留最多 3 案跨區比較。</p><p><strong>狀態口徑：</strong>這份名錄是 2021 年 7 月起的預售屋備查歷史，不是全區住宅存量，也不是目前仍在銷售的清單。{projects.filter((project) => project.firstRegistrationDate).length.toLocaleString("zh-TW")} 案已有首次登記日期；其餘 {(projects.length - projects.filter((project) => project.firstRegistrationDate).length).toLocaleString("zh-TW")} 案只代表官方欄位尚無首次登記資料，不能直接判定仍是預售屋。</p><p className="source-calendar">官方更新節奏：<a href="https://data.gov.tw/dataset/176351" target="_blank" rel="noreferrer">建案備查每月 1 日產製 ↗</a>；<a href="https://lvr.land.moi.gov.tw/jsp/index.jsp" target="_blank" rel="noreferrer">成交資料每月 1／11／21 日更新 ↗</a>。這是來源排程，不表示本目錄已取得最新一期；交易揭露有時間落差。</p></details><div><article><span>官方</span><strong>建案基本身分</strong><p>起造人、戶數、基地、建照與申報日期。</p></article><article><span className="coral">成交</span><strong>歷史季度＋本期實價樣本</strong><p>顯示筆數、區間與中位數；排除官方已標示的解約並去除重複；檔案公布後才解約的，可能還算在裡面。不代表目前開價。</p></article><article><span>機能</span><strong>十類設施＋道路路線時間</strong><p>以 OpenStreetMap 道路網估算步行、開車及平日 08:00 時間，並可依生活方式調整權重；不是即時導航。</p></article><article><span className="gray">品質</span><strong>實際瑕疵與契約查核分開</strong><p>只有能確認建案、問題與發生事實的證據才列入瑕疵履歷；契約違規不會被當成漏水證據。</p></article><article><span>租房</span><strong>租約實價登錄＋官方招租公告</strong><p>一般租屋、社會住宅和續租分開算，只在同一區、同條件比較；截止日與分級租金取自公告原文，申請前請再看官網。</p></article><article><span>維護</span><strong>安全更新已啟用</strong><p>更新於 {formatDate(updateReport.generatedAt)}。新案會自動加入；既有案不自動刪除，歧義資料不覆蓋。目前另保留 {updateReport.summary.historicalBacklogCount} 案歷史候選。</p></article></div><footer>{site.sources.map((source) => <a href={source.url} target="_blank" rel="noreferrer" key={source.url}>{source.name} ↗</a>)}{amenityData.methodology.locationSources.filter((source) => !site.sources.some((known) => known.url === source.url)).map((source) => <a href={source.url} target="_blank" rel="noreferrer" key={source.url}>{source.name} ↗</a>)}<a href="https://www.socialhousing.tw/portal" target="_blank" rel="noreferrer">住都中心社會住宅 ↗</a><a href="https://leasing-and-management.udd.gov.taipei/" target="_blank" rel="noreferrer">臺北市包租代管 ↗</a><a href={amenityData.source.url} target="_blank" rel="noreferrer">OpenStreetMap ↗</a><a href={amenityData.methodology.routing.providerUrl} target="_blank" rel="noreferrer">Valhalla 路線矩陣 ↗</a><a href="https://judgment.judicial.gov.tw/readme.aspx?ot=in" target="_blank" rel="noreferrer">司法院裁判查詢 ↗</a><a href="https://maps.google.com/help/terms_maps.html" target="_blank" rel="noreferrer">Google 地圖服務條款 ↗</a><a href="https://policies.google.com/privacy?hl=zh-TW" target="_blank" rel="noreferrer">Google 隱私權政策 ↗</a></footer></section></div>}
    </main>
  );
}
