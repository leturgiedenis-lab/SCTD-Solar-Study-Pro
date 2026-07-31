import { pointInPolygon, polygonArea, polygonsOverlapSAT } from "./layout/geometry.js";
import {
  latLngPolygonToLocalPolygon,
  localPolygonToLatLngPolygon,
  getRoofReferenceEdge,
  getEdgeAngle,
  getInsetRoofPolygon,
  isPointInsideRoof,
  isPolygonFullyInsideRoof,
  doesPolygonIntersectRoofBoundary,
} from "./layout/roof.js";
import {
  createPanelModel,
  DEFAULT_PANEL_PROFILE,
  getPanelCorners,
  getOrientedPanelDimensions,
  getPanelPolygon,
  clonePanel,
  clonePanels,
  getPanelsBounds,
  getPanelsCenter,
  doPanelsOverlap,
  doesPanelIntersectObstacles,
  isPanelPlacementValid as validatePanelPlacement
} from "./layout/panels.js";
import { LayoutEngine } from "./layout/layout-engine.js";
import { buildOffsetCandidates, optimizeLayout } from "./layout/optimizer.js";
import { createRotationController, rotatePanelGroup, rotateSinglePanel, validateRotatedPanels } from "./layout/rotation.js";
import { PanelSelectionManager } from "./layout/selection.js";
import {
  createPanelLayer,
  updatePanelLayer,
  removePanelLayer,
  renderPanels,
  clearRenderedPanels,
  setPanelsVisibility,
  attachPanelInteractionHandlers as attachPanelLayerInteractions
} from "./layout/render.js";
import { LayoutController } from "./layout-v11/LayoutController.js";
import { LayoutStore as LayoutStoreV11 } from "./layout-v11/LayoutStore.js";
import { GeometryEngine } from "./layout-v11/GeometryEngine.js";
import { MapRenderer } from "./layout-v11/MapRenderer.js";
import { InteractionController } from "./layout-v11/InteractionController.js";
import { UIController } from "./layout-v11/UIController.js";
import { PanelManager } from "./layout-v11/PanelManager.js";
import { PanelInteractionController } from "./layout-v11/PanelInteractionController.js";
import { createLayoutV41State } from "./layout-v41/RoofV41State.js";
import { RoofV41Manager } from "./layout-v41/RoofV41Manager.js";
import { RoofV41Renderer } from "./layout-v41/RoofV41Renderer.js";
import { RoofV41Controller } from "./layout-v41/RoofV41Controller.js";
import { PanelV41Manager } from "./layout-v41/PanelV41Manager.js?cb=20260729-group-rotate-v1";
import { PanelV41Renderer } from "./layout-v41/PanelV41Renderer.js";
import { PanelV41Controller } from "./layout-v41/PanelV41Controller.js?cb=20260729-precise-rotate-v2";
import { calculateProductionV41Base } from "./layout-v41/production/ProductionV41Calculator.js?cb=20260729-panel-duplication-v41-2";
import { StudyRendererV1 } from "./renderers/StudyRendererV1.js";
import { getOfficialSctdLogoUrl } from "./branding/BrandingManager.js";
import {
  ensureSingleLineDiagramStateV1,
  buildSingleLineDiagramDataV1,
  buildSingleLineDiagramSignatureV1,
  validateSingleLineDiagramDataV1
} from "./diagrams/SingleLineDiagramDataV1.js";
import { SingleLineDiagramV1 } from "./diagrams/SingleLineDiagramV1.js";
import {
  exportSingleLineDiagramToPngV1,
  downloadSingleLineDiagramSvgV1,
  downloadSingleLineDiagramPngV1
} from "./diagrams/SingleLineDiagramExportV1.js";
import { createSingleLineTwinViewerV1 } from "./diagrams/single-line-v2/index.js";
import { buildSctdPdfViewModel } from "./pdf-html/SctdPdfViewModel.js";
import { getSctdPdfModuleRegistry, normalizeSctdPdfModuleRegistry } from "./pdf-html/SctdPdfModuleRegistry.js";
import { buildSctdPdfManifestFromRegistry } from "./pdf-html/SctdPdfManifest.js";
import { createSctdPdfApiClient, getPreferredPdfEngine, setPreferredPdfEngine } from "./pdf-html/SctdPdfApiClient.js";
import { buildPdfFileName, triggerPdfDownload } from "./pdf-v2/PdfAssets.js";
import { createPdfEngineV2 } from "./pdf-v2/PdfEngine.js";
import { createStudyQuoteWorkspace } from "./study-quote/StudyQuoteWorkspace.js?cb=20260729-study-quote-v1";
import { createSavedQuotesWorkspace } from "./study-quote/SavedQuotesWorkspace.js?cb=20260731-saved-quotes-v1";
import { createCrmWorkspace } from "./crm/CrmWorkspace.js?cb=20260731-crm-pipeline-v3";
import { createDpMairieWorkspace } from "./dp-mairie/DpMairieWorkspace.js";

const PDF_RENDERER = "chromium-v2";
const PDF_DIAGNOSTICS_PATH_V2 = "pdf-server/debug/";
const htmlPdfApiClientV2 = createSctdPdfApiClient();
const pdfEngineV2 = createPdfEngineV2();

function buildPdfUserErrorMessageV2(error, prefix = "Erreur PDF") {
  const message = error?.message || String(error) || "Erreur inconnue";
  const diagnosticsPath = error?.diagnosticsPath || PDF_DIAGNOSTICS_PATH_V2;
  return `${prefix}: ${message}\nDiagnostics: ${diagnosticsPath}`;
}

async function ensurePdfServerHealthV2() {
  const health = await htmlPdfApiClientV2.getHealth();
  if (!health || health.status !== "ok" || health.engine !== "chromium-v2") {
    const error = new Error("Le serveur PDF V2 n'est pas disponible sur /api/pdf/health.");
    error.diagnosticsPath = PDF_DIAGNOSTICS_PATH_V2;
    throw error;
  }
  return health;
}
function startPerfMeasure(name) {
  if (!window?.performance?.mark) {
    return null;
  }

  const token = `${name}:start:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
  performance.mark(token);
  return token;
}

function endPerfMeasure(name, startToken, extra = null) {
  if (!startToken || !window?.performance?.mark || !window?.performance?.measure) {
    return null;
  }

  const endToken = `${name}:end:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
  performance.mark(endToken);
  performance.measure(name, startToken, endToken);
  const entries = performance.getEntriesByName(name);
  const duration = entries.length ? entries[entries.length - 1].duration : null;

  const payload = {
    name,
    durationMs: Number.isFinite(duration) ? Number(duration.toFixed(2)) : null,
    ...(extra && typeof extra === "object" ? extra : {})
  };

  if (typeof window !== "undefined") {
    window.__v40PerfLogs = window.__v40PerfLogs || [];
    window.__v40PerfLogs.push(payload);
  }

  console.log("[PERF]", payload);

  return duration;
}

function getRoofElementFromPoint(event) {
  const source = event?.originalEvent ?? event;
  const clientX = Number(source?.clientX);
  const clientY = Number(source?.clientY);
  if (!Number.isFinite(clientX) || !Number.isFinite(clientY) || !document?.elementFromPoint) {
    return null;
  }

  const element = document.elementFromPoint(clientX, clientY);
  if (!element) {
    return null;
  }

  return {
    tag: element.tagName,
    id: element.id || null,
    className: element.className || null
  };
}

function getRoofPointCountDebug() {
  const state = layoutV11Controller?.getState?.();
  const drawerCount = Array.isArray(state?.drawing?.drawer?._markers)
    ? state.drawing.drawer._markers.length
    : null;
  const stateCount = Array.isArray(state?.drawing?.points)
    ? state.drawing.points.length
    : 0;

  return {
    drawer: drawerCount,
    state: stateCount
  };
}

function logRoofClickDebug(event, source = "map") {
  const drawingState = layoutV11Controller?.getState?.()?.drawing;
  const latlng = event?.latlng ?? null;
  const pointCount = getRoofPointCountDebug();
  const roofState = ensureRoofStateMachine()?.getState?.() ?? "UNKNOWN";
  const handlerActive = Boolean(
    drawingState?.active
    && drawingState?.type === "roof"
    && drawingState?.drawer
    && typeof drawingState.drawer.enabled === "function"
    && drawingState.drawer.enabled()
  );

  const clickPayload = {
    source,
    lat: Number.isFinite(Number(latlng?.lat)) ? Number(latlng.lat) : null,
    lng: Number.isFinite(Number(latlng?.lng)) ? Number(latlng.lng) : null
  };
  const statePayload = {
    fsm: roofState,
    drawingActive: Boolean(drawingState?.active),
    drawingType: drawingState?.type ?? null
  };
  const handlerPayload = {
    active: handlerActive,
    tool: activeMapTool,
    roofDrawingInProgress
  };
  const elementPayload = getRoofElementFromPoint(event);

  if (typeof window !== "undefined") {
    window.__roofDebugLogs = window.__roofDebugLogs || [];
    window.__roofDebugLogs.push({
      click: clickPayload,
      pointCount,
      state: statePayload,
      handler: handlerPayload,
      element: elementPayload,
      timestamp: Date.now()
    });
  }

  console.log("[ROOF CLICK]", clickPayload);
  console.log("[ROOF POINT COUNT]", pointCount);
  console.log("[ROOF STATE]", statePayload);
  console.log("[ROOF HANDLER ACTIVE]", handlerPayload);
  console.log("[ROOF ELEMENT FROM POINT]", elementPayload);
}

const panelInteractionState = {
  mode: "selection",
  selectedPanelIds: new Set(),
  movingPanelId: null,
  movingRoofId: null,
  dragState: null
};

const PANEL_DRAG_THRESHOLD_PX = 4;
const PANEL_SNAP_DISTANCE_METERS = 0.15;
const PANEL_GAP_METERS = 0.02;

function getPanelDomainController() {
  if (panelDomainControllerV40) {
    return panelDomainControllerV40;
  }

  panelDomainManagerV40 = new PanelManager();
  panelDomainControllerV40 = new PanelInteractionController({
    panelManager: panelDomainManagerV40
  });

  return panelDomainControllerV40;
}

function toPanelDomainOrientation(value) {
  return String(value).toLowerCase() === "landscape" || String(value).toLowerCase() === "paysage"
    ? "paysage"
    : "portrait";
}

function getAllRoofRecordsForPanelDomain() {
  if (Array.isArray(workspaceProvider?.state?.drawing?.roofPolygons)) {
    return workspaceProvider.state.drawing.roofPolygons;
  }

  if (Array.isArray(applicationState?.roofs)) {
    return applicationState.roofs;
  }

  return [];
}

function getPanelCenterLatLngForDomain(panel) {
  const ring = Array.isArray(panel?.latLngCorners) ? panel.latLngCorners : [];
  if (ring.length === 0) {
    return null;
  }

  let latSum = 0;
  let lngSum = 0;
  let count = 0;
  ring.forEach((point) => {
    const lat = Number(point?.lat);
    const lng = Number(point?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return;
    }
    latSum += lat;
    lngSum += lng;
    count += 1;
  });

  if (count === 0) {
    return null;
  }

  return {
    lat: latSum / count,
    lng: lngSum / count
  };
}

function syncPanelDomainFromRuntimeState() {
  const controller = getPanelDomainController();
  const roofs = getAllRoofRecordsForPanelDomain();
  const snapshot = {
    panels: []
  };

  roofs.forEach((roof) => {
    const roofId = String(roof?.id ?? "");
    const roofLocked = roof?.panelsLocked === true;
    (roof?.panels || []).forEach((panel) => {
      snapshot.panels.push({
        id: String(panel?.id ?? ""),
        roofId,
        latlng: getPanelCenterLatLngForDomain(panel),
        rotation: Number(panel?.rotation ?? panel?.angle ?? 0),
        orientation: toPanelDomainOrientation(panel?.orientation),
        locked: panel?.locked === true || roofLocked,
        selected: selectedPanelIds.has(String(panel?.id))
      });
    });
  });

  controller.deserialize(snapshot);
  return controller;
}

function toDomainLatLngObject(latlng) {
  if (!latlng) {
    return null;
  }

  const lat = Number(latlng.lat);
  const lng = Number(latlng.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return null;
  }

  return { lat, lng };
}

function roofLocalCenterToLatLng(centerLocal, roof) {
  const basis = buildRoofLocalBasis(roof);
  if (!basis || !centerLocal) {
    return null;
  }

  const world = roofLocalToWorld(centerLocal, basis);
  return localMetersToLatLng(world, roof);
}

function movePanelPositionThroughDomain(panelController, panel, roof, centerLocal) {
  if (!panelController || !panel || !roof || !centerLocal) {
    return false;
  }

  const centerLatLng = roofLocalCenterToLatLng(centerLocal, roof);
  const latlng = toDomainLatLngObject(centerLatLng);
  if (!latlng) {
    return false;
  }

  const moved = panelController.movePanel(String(panel.id), latlng);
  if (!moved) {
    return false;
  }

  panel.centerLocal = { ...centerLocal };
  return true;
}

function updatePanelInteractionCursor() {
  const mapContainer = workspaceProvider?.map?.getContainer?.();
  if (!mapContainer) {
    return;
  }

  mapContainer.classList.toggle("layout-mode-move", panelInteractionState.mode === "move");
}

function setPanelInteractionMode(mode) {
  const allowed = new Set(["selection", "move", "manual-add", "rotate", "map-pan"]);
  panelInteractionState.mode = allowed.has(mode) ? mode : "selection";
  updatePanelInteractionCursor();
}

function syncPanelInteractionSelectedIds() {
  panelInteractionState.selectedPanelIds = new Set(getSelectedPanelIds().map(String));
}

function clearPanelDragPreview() {
  panelDragPreviewLayer?.remove?.();
  panelDragPreviewLayer = null;
}

function disableMapPanningForLayout() {
  const map = workspaceProvider?.map;
  if (!map) {
    return;
  }

  map.dragging?.disable();
  map.doubleClickZoom?.disable();
  map.boxZoom?.disable();
  map.keyboard?.disable();
  map.touchZoom?.disable();

  // Keep wheel zoom enabled in layout mode.
  map.scrollWheelZoom?.enable();

  if (map.tap?.disable) {
    map.tap.disable();
  }
}

function enableMapNavigation() {
  const map = workspaceProvider?.map;
  if (!map) {
    return;
  }

  map.dragging?.enable();
  map.scrollWheelZoom?.enable();
  map.doubleClickZoom?.enable();
  map.boxZoom?.enable();
  map.keyboard?.enable();
  map.touchZoom?.enable();

  if (map.tap?.enable) {
    map.tap.enable();
  }
}

function updateLayoutInteractionButtons() {
  const mapButton = document.getElementById("move-map-mode-button");

  if (!mapButton) {
    return;
  }

  const mapMode = layoutInteractionMode === "map";
  mapButton.classList.toggle("is-active", mapMode);
  mapButton.setAttribute("aria-pressed", mapMode ? "true" : "false");
  mapButton.textContent = mapMode
    ? "🖱 Sélection"
    : "🗺 Carte";
}

function showPanelV41Message(message, type = "info") {
  const element = document.querySelector("#panel-v41-message");
  if (!element) {
    return;
  }

  element.textContent = message || "";
  element.classList.remove("is-info", "is-warning", "is-error", "is-success");
  element.classList.add(`is-${type}`);
}

function disableLegacyPanelMoveControlsV41() {
  const selectors = [
    "#move-selected-panel-button",
    "#move-map-mode-button"
  ];

  let disabledCount = 0;
  for (const selector of selectors) {
    const element = document.querySelector(selector);
    if (!element) {
      continue;
    }

    element.hidden = true;
    element.disabled = true;
    element.style.display = "none";
    element.setAttribute("aria-hidden", "true");
    disabledCount += 1;
  }

  console.info("[PANEL_V41_UI] move controls disabled", {
    disabledCount
  });
}

function updateFloatingRoofSurfaceValue() {
  const roofAreaValue = document.getElementById("floating-roof-area-value");
  if (!roofAreaValue) {
    return;
  }

  const activeRoof = getActiveRoofRecord();
  const area = Number(activeRoof?.area);
  roofAreaValue.textContent = Number.isFinite(area) && area > 0
    ? formatArea(area)
    : "-";
}

function restoreMapNavigationAfterPanelDrag() {
  if (layoutInteractionMode === "map") {
    enableMapNavigation();
    return;
  }

  disableMapPanningForLayout();
}

function applyRoofPaneInteractionState() {
  const map = workspaceProvider?.map;
  const roofPane = map?.getPane?.("roofPane");

  if (!roofPane) {
    return;
  }

  roofPane.style.zIndex = "500";
  roofPane.style.pointerEvents = "auto";
}

function applyLayoutInteractionMode() {
  const map = workspaceProvider?.map;
  const mapContainer = map?.getContainer?.();

  applyRoofPaneInteractionState();

  if (!map || workspaceMode !== "layout" || !isRoofValidated()) {
    mapContainer?.classList.remove("layout-mode-panels", "layout-mode-map");
    enableMapNavigation();
    setActiveRoofPanelsInteractive(false);
    return;
  }

  if (layoutInteractionMode === "panels") {
    disableMapPanningForLayout();
    map.scrollWheelZoom?.enable();
    setActiveRoofPanelsInteractive(true);

    mapContainer?.classList.add("layout-mode-panels");
    mapContainer?.classList.remove("layout-mode-map");

    setLayoutStatus?.(
      "Carte verrouillée. Cliquez et glissez un panneau pour le déplacer.",
      "info"
    );

    return;
  }

  enableMapNavigation();
  map.scrollWheelZoom?.enable();
  setActiveRoofPanelsInteractive(false);
  mapContainer?.classList.add("layout-mode-map");
  mapContainer?.classList.remove("layout-mode-panels");

  setLayoutStatus?.(
    "Mode déplacement de la carte actif.",
    "info"
  );
}

function setLayoutInteractionMode(mode) {
  layoutInteractionMode = mode === "map"
    ? "map"
    : "panels";

  if (layoutInteractionMode === "map") {
    setPanelInteractionMode("map-pan");
  } else if (panelInteractionState.mode === "map-pan") {
    setPanelInteractionMode("selection");
  }

  applyLayoutInteractionMode();
  updateLayoutInteractionButtons();
  updateManualPanelControlsState();
}

function cancelBoxSelection() {
  finishBoxSelection();
}

function toggleMapMoveMode() {
  if (manualPanelPlacementState?.active) {
    cancelManualPanelPlacement();
  }

  if (layoutInteractionMode === "map") {
    setLayoutInteractionMode("panels");
    setPanelInteractionMode("selection");

    setLayoutStatus(
      "Sélectionnez les panneaux avec un rectangle ou déplacez la sélection.",
      "info"
    );

    return;
  }

  cancelActivePanelDrag?.();
  cancelBoxSelection?.();

  setLayoutInteractionMode("map");
  setPanelInteractionMode("map-pan");

  setLayoutStatus(
    "Déplacement de la carte actif. Cliquez à nouveau pour revenir au calepinage.",
    "info"
  );
}

const descriptions = {
  Projets: "Retrouvez et pilotez les dossiers photovoltaïques de SCTD INDUSTRIES.",
  Clients: "Gérez les clients, contacts et informations de référence.",
  Cartographie: "Visualisez et corrigez les coordonnées GPS sur une carte OpenStreetMap en temps réel.",
  Calepinage: "Construisez les futures implantations photovoltaïques versionnées.",
  Production: "Suivez les futures estimations de production énergétique.",
  Dimensionnement: "Préparez les futurs schémas et contrôles électriques.",
  Devis: "Composez les futures propositions commerciales des projets.",
  DP: "Préparez les futurs dossiers de déclaration préalable.",
  CERFA: "Centralisez les futurs formulaires administratifs officiels.",
  Rapport: "Assemblez les futurs rapports et livrables de l'étude.",
  Planning: "Organisez les futures échéances et interventions.",
  Paramètres: "Configurez les futurs référentiels et paramètres de l'application."
};

const title = document.querySelector("#module-title");
const breadcrumb = document.querySelector("#breadcrumb-module");
const description = document.querySelector("#module-description");
const modulePlaceholder = document.querySelector(".module-placeholder");
const cartographyModule = document.querySelector("#cartography-module");
const clientStepButton = document.querySelector("#client-step-button");
const layoutStepButton = document.querySelector("#layout-step-button");
const productionStepButton = document.querySelector("#production-step-button");
const financialStepButton = document.querySelector("#financial-step-button");
const studyQuoteMainButton = document.querySelector("#study-quote-main-button");
const crmMainButton = document.querySelector("#crm-main-button");
const dpMairieMainButton = document.querySelector("#dp-mairie-main-button");
const studyQuoteStepProxy = document.querySelector("#study-quote-step-proxy");
const clientStepView = document.querySelector("#client-page") || document.querySelector("#client-step-view");
const clientStepSidebar = document.querySelector("#client-step-sidebar");
const layoutStepView = document.querySelector("#layout-page-v11") || document.querySelector("#layout-step-view");
const productionStepView = document.querySelector("#production-study-page") || document.querySelector("#production-step-view");
const financialStepView = document.querySelector("#financial-data-page") || document.querySelector("#financial-step-view");
const cartographyTools = document.querySelector("#cartography-tools");
const layoutTools = document.querySelector("#layout-page-v11") || document.querySelector("#layout-step-view");
const navigation = document.querySelectorAll(".nav-item");
const GOOGLE_MAPS_SCRIPT_ID = "google-maps-js-api";
const GEOCODING_ENDPOINT = window.__APP_CONFIG__?.geocodingEndpoint || "https://data.geopf.fr/geocodage/search";
const APPLICATION_PAGE_IDS = [
  "client-page",
  "layout-page-v11",
  "production-study-page",
  "financial-data-page",
  "quote-page",
  "saved-quotes-page",
  "report-page",
  "study-quote-page",
  "crm-page",
  "dp-mairie-page"
];

const DP_MAIRIE_PAGE_IDS = ["dp-mairie-page"];
const STUDY_QUOTE_NAV_PAGE_IDS = [
  "client-page",
  "layout-page-v11",
  "production-study-page",
  "financial-data-page",
  "quote-page",
  "saved-quotes-page",
  "report-page",
  "study-quote-page"
];
const STEP_PAGE_MAP = {
  client: "client-page",
  layout: "layout-page-v11",
  production: "production-study-page",
  financial: "financial-data-page"
};
let workspaceMode = "client";
let workspaceState = null;
let workspaceProvider = null;
let layoutMapV11 = null;
let layoutMapResizeObserver = null;
let v11BaseLayersInstalled = false;
let v11MapEventsInstalled = false;
let v11TileErrorCount = 0;
let v11MapOpenInProgress = false;
let layoutPageInitializedV11 = false;
const v11BaseLayers = {
  osm: null,
  ignPlan: null,
  ignOrtho: null,
  cadastre: null,
  googleSatellite: null,
  appleSatellite: null
};
let clientLocationMarker = null;
let projectSiteMarker = null;
let selectedClientAddressResult = null;
let automaticMarkerDragListenerBound = false;
let stepNavigationListenersBound = false;
let clientFormListenersBound = false;
let financialListenersBound = false;
let panelDeletionKeyListenerBound = false;
let quoteSyncListenersBound = false;
let workspaceMainNavigationBound = false;
let dpMairieWorkspace = null;
let layoutV11Controller = null;
let layoutStoreV11 = null;
let geometryEngineV11 = null;
let mapRendererV11 = null;
let interactionControllerV11 = null;
let uiControllerV11 = null;
let layoutV41State = null;
let roofV41Manager = null;
let roofV41Renderer = null;
let roofV41Controller = null;
let roofV41ToolbarBound = false;
let panelV41Manager = null;
let panelV41Renderer = null;
let panelV41Controller = null;
let panelV41ToolbarBound = false;
let pendingRoofsV41Payload = null;
let layoutEngine = null;
let roofLayers = [];
const roofLayersById = new Map();
const panelLayersById = new Map();
let obstacleLayers = [];
let panels = [];
const roofPanelsPersistentStore = new Map();
let activeRoofId = null;
let panelLayerGroup = null;
const selectedPanelIds = new Set();
let panelDragState = null;
let panelDragPreviewLayer = null;
let boxSelectionState = null;
let suppressNextMapClick = false;
let documentPanelDragListenersAttached = false;
let boxSelectionDocumentListenersAttached = false;
let boxSelectionMapListenerBound = false;
let panelMoveMapClickBound = false;
let layoutInteractionMode = "panels";
let layoutInteractionButtonsBound = false;
let panelDomainManagerV40 = null;
let panelDomainControllerV40 = null;
let activeMapTool = "hand";
let activeDrawHandler = null;
let activeEditHandler = null;
let activeDeleteHandler = null;
let mapToolListenersBound = false;
let roofDrawEventsInstalled = false;
let v11RoofDrawingEventsInstalled = false;
let v11DrawingEscapeListenerBound = false;
let v11RoofDomDoubleClickFallbackBound = false;
let roofDrawingInProgress = false;
let isProcessingCreatedRoof = false;
let activeRoofDrawer = null;
let v11ActiveRoofDrawer = null;
let v11RoofCompletionInProgress = false;
let v11RoofButtonSyncTimer = null;
let createRoofButtonInstalled = false;
const processedRoofLayerIds = new Set();
let manualPanelPlacementState = null;
let manualPanelListenersBound = false;
let panelMoveEscapeListenerBound = false;
let roofPointPerfPendingStart = null;
let v11FirstVertexFallbackListener = null;
let v11FirstVertexFallbackArmed = false;
let v11FallbackLastAppliedAt = 0;
let v11FallbackLastAppliedLatLng = null;
let productionLayoutCaptureInProgress = false;
let studyRendererV1 = null;
let studyImageButtonBound = false;
let singleLineDiagramRendererV1 = null;
let studyQuoteWorkspace = null;
let savedQuotesWorkspace = null;
let crmWorkspace = null;
let pdfPreviewStateV1 = {
  url: "",
  pageCount: 0,
  templateVersion: "-",
  sectionsIncluded: [],
  estimatedBytes: 0,
  generatedAt: "",
  warnings: []
};

const DEFAULT_ELECTRICITY_PRICE_EURO_PER_KWH = 0.24;
const DEFAULT_FINANCIAL_PROJECTION_YEARS = 20;
const DEFAULT_ELECTRICITY_ANNUAL_INCREASE_PERCENT = 4;
const DEFAULT_ROOF_SLOPE_PERCENT = 30;
const DEFAULT_ROOF_SLOPE_PERCENT_V11 = 30;
const DEFAULT_PANEL_POWER_WP = 500;
const USE_LAYOUT_ENGINE_V11 = true;
const SCTD_BUILD_VERSION = window.SCTD_BUILD_VERSION || "20260728-nav-stable-restore-1";
const OFFICIAL_LOGO_DEFAULT_URL = "/assets/logo-officiel.jpg";
const RESET_APPLICATION_STATE_ON_START = false;

window.SCTD_BUILD_VERSION = SCTD_BUILD_VERSION;
window.SCTD_USE_ROOF_V41 = true;
window.SCTD_USE_PANEL_V41 = true;

const applicationState = {
  layoutVersion: USE_LAYOUT_ENGINE_V11 ? 11 : 10,
  roofs: [],
  activeRoofId: null,
  roofValidated: false,
  currentStep: "client",
  currentPage: "client-page",
  currentMainWorkspace: "studyQuote",
  studyQuoteLastPageId: "client-page",
  crmLastModuleId: "dashboard",
  production: null,
  productionStale: true,
  profitability: null,
  profitabilityStale: true,
  clientLatitude: null,
  clientLongitude: null,
  projectReference: null,
  clientAddressSignature: "",
  project: {
    id: null,
    siteAddressSameAsClient: true,
    siteAddress: {
      street: "",
      postalCode: "",
      city: "",
      country: "France",
      formattedAddress: "",
      latitude: null,
      longitude: null,
      geocodedAt: null
    }
  },
  layoutState: {
    roofs: [],
    panels: [],
    captureAnchor: null,
    zoom: 20,
    address: "",
    project: null,
    orientation: "-",
    pente: "-",
    studyImage: null,
    studyImageMeta: null,
    studyImageStale: true,
    reportOptions: {
      cover: true,
      projectSummary: true,
      layout: true,
      production: true,
      finance: true,
      quotation: true,
      electricalDiagram: true,
      equipment: true,
      warranties: true,
      terms: false,
      annexes: true
    },
    singleLineDiagramV1: null
  },
  layoutCapture: {
    dataUrl: null,
    mimeType: "image/png",
    width: null,
    height: null,
    createdAt: null,
    projectId: null,
    roofIds: [],
    panelCount: 0,
    roofCount: 0,
    installedPowerKwp: 0,
    stale: true,
    backgroundIncluded: false,
    warning: ""
  },
  productionLayoutImage: null,
  financialData: {
    clientConsumption: {
      annualConsumptionKwh: null,
      electricityPriceEuroPerKwh: DEFAULT_ELECTRICITY_PRICE_EURO_PER_KWH,
      annualElectricityCostEuro: null,
      source: "client-invoice"
    },
    battery: {
      enabled: false,
      capacityKwh: null,
      maximumChargePowerKw: 5,
      maximumDischargePowerKw: 5,
      minimumSocPercent: 15,
      maximumDepthOfDischargePercent: 85,
      chargeEfficiencyPercent: 95,
      dischargeEfficiencyPercent: 95
    },
    investment: {
      quoteId: null,
      quoteReference: null,
      installationCostTtc: null,
      source: "quote"
    },
    assumptions: {
      projectionYears: 20,
      annualElectricityIncreasePercent: 4,
      annualPanelDegradationPercent: 0.5
    }
  },
  client: {
    firstName: "",
    lastName: "",
    phone: "",
    email: "",
    street: "",
    postcode: "",
    city: "",
    confirmedAddress: "",
    latitude: null,
    longitude: null,
    annualConsumptionKwh: null,
    consumptionSource: "client-invoice"
  },
  crmPersistence: {
    clientId: null,
    clientReference: null,
    projectId: null,
    projectReference: null,
    quoteId: null,
    quoteNumber: null,
    quoteVersion: 0,
    quoteStatus: "not_saved",
    quoteValidatedAt: null,
    quoteValidatedBy: null,
    quoteLastSyncedAt: null,
    clientSavedAt: null,
    projectSavedAt: null,
    quoteSavedAt: null,
    quoteDirty: false
  }
};

const DRAW_MODES = {
  SELECTION: "selection",
  POINT: "point",
  LINE: "line",
  POLYGON: "polygon",
  RECTANGLE: "rectangle",
  CIRCLE: "circle",
  MEASURE: "measure",
  ERASE: "erase"
};

const DRAW_MODE_LABELS = {
  [DRAW_MODES.SELECTION]: "Sélection",
  [DRAW_MODES.POINT]: "Point",
  [DRAW_MODES.LINE]: "Ligne",
  [DRAW_MODES.POLYGON]: "Polygone",
  [DRAW_MODES.RECTANGLE]: "Rectangle",
  [DRAW_MODES.CIRCLE]: "Cercle",
  [DRAW_MODES.MEASURE]: "Mesure",
  [DRAW_MODES.ERASE]: "Effacer"
};

const DRAW_TOOL_REGISTRY = {
  [DRAW_MODES.SELECTION]: { category: "edition" },
  [DRAW_MODES.POINT]: { category: "geometrie" },
  [DRAW_MODES.LINE]: { category: "geometrie" },
  [DRAW_MODES.POLYGON]: { category: "geometrie" },
  [DRAW_MODES.RECTANGLE]: { category: "geometrie" },
  [DRAW_MODES.CIRCLE]: { category: "geometrie" },
  [DRAW_MODES.MEASURE]: { category: "mesure" },
  [DRAW_MODES.ERASE]: { category: "edition" }
};

const ROOF_POLYGON_SCHEMA = {
  id: "string",
  points: "LatLng[]",
  area: "number",
  perimeter: "number",
  orientation: "number",
  obstacles: "array"
};

const PANEL_ORIENTATION = {
  PORTRAIT: "portrait",
  LANDSCAPE: "landscape"
};

const PANEL_SCHEMA = {
  id: "string",
  x: "number",
  y: "number",
  width: "number",
  height: "number",
  rotation: "number",
  selected: "boolean"
};

const PANEL_LAYOUT_SCHEMA = {
  roofPolygonId: "string",
  panels: "Panel[]",
  panelCount: "number",
  installedPower: "number",
  usedArea: "number",
  remainingArea: "number"
};

const LAYOUT_OPTIMIZATION_RESULT_SCHEMA = {
  orientation: "string",
  panels: "Panel[]",
  panelCount: "number",
  installedPower: "number",
  usedArea: "number",
  occupancyRate: "number",
  excludedByObstacles: "number"
};

const DEFAULT_MAP_CENTER_FRANCE = {
  latitude: 46.603354,
  longitude: 1.888334,
  zoom: 6
};

const DEFAULT_FRANCE_VIEW = DEFAULT_MAP_CENTER_FRANCE;

const PROJECT_STATE_STORAGE_PREFIX = "sctd-solar-study-pro-v10";
const PROJECT_STATE_LAST_KEY = `${PROJECT_STATE_STORAGE_PREFIX}:last`;

const GPS_STATUS = {
  MISSING: "NON RENSEIGNE",
  PENDING: "NON VALIDE",
  VALIDATED: "VALIDE"
};

const PROVIDER_ARCHITECTURE = {
  leaflet: {
    id: "leaflet",
    engine: "leaflet-core",
    integrationStatus: "active"
  },
  wmtsIgn: {
    id: "wmtsIgn",
    engine: "wmts",
    integrationStatus: "active"
  },
  googleMaps: {
    id: "googleMaps",
    engine: "google-maps-js-api",
    integrationStatus: "active"
  },
  appleMapKit: {
    id: "appleMapKit",
    engine: "mapkit-js",
    integrationStatus: "planned"
  }
};

const MAP_LAYERS = {
  osm: {
    id: "osm",
    label: "OpenStreetMap",
    availability: "available",
    providerKey: "leaflet-osm",
    providerFamily: PROVIDER_ARCHITECTURE.leaflet.id,
    sourceType: "leaflet",
    createTileLayer(leaflet) {
      return leaflet.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxNativeZoom: 19,
        maxZoom: 22,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
      });
    }
  },
  ignPlan: {
    id: "ignPlan",
    label: "Plan IGN",
    availability: "available",
    providerKey: "wmts-ign-plan",
    providerFamily: PROVIDER_ARCHITECTURE.wmtsIgn.id,
    sourceType: "wmts",
    createTileLayer(leaflet) {
      return leaflet.tileLayer(
        "https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&TILEMATRIXSET=PM&FORMAT=image/png&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}",
        {
          maxNativeZoom: 18,
          maxZoom: 22,
          attribution: '&copy; <a href="https://geoservices.ign.fr/">IGN</a>'
        }
      );
    }
  },
  ignOrthophoto: {
    id: "ignOrthophoto",
    label: "Orthophoto IGN",
    availability: "available",
    providerKey: "wmts-ign-orthophoto",
    providerFamily: PROVIDER_ARCHITECTURE.wmtsIgn.id,
    sourceType: "wmts",
    createTileLayer(leaflet) {
      return leaflet.tileLayer(
        "https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&TILEMATRIXSET=PM&FORMAT=image/jpeg&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}",
        {
          maxNativeZoom: 19,
          maxZoom: 22,
          attribution: '&copy; <a href="https://geoservices.ign.fr/">IGN</a>'
        }
      );
    }
  },
  cadastre: {
    id: "cadastre",
    label: "Cadastre",
    availability: "available",
    providerKey: "wmts-cadastre",
    providerFamily: PROVIDER_ARCHITECTURE.wmtsIgn.id,
    sourceType: "wmts",
    createTileLayer(leaflet) {
      return leaflet.tileLayer(
        "https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=CADASTRALPARCELS.PARCELLAIRE_EXPRESS&STYLE=normal&TILEMATRIXSET=PM&FORMAT=image/png&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}",
        {
          maxNativeZoom: 20,
          maxZoom: 22,
          attribution: '&copy; <a href="https://geoservices.ign.fr/">IGN</a>'
        }
      );
    }
  },
  googleSatellite: {
    id: "googleSatellite",
    label: "Google Satellite",
    availability: "available",
    providerKey: "google-maps-satellite",
    providerFamily: PROVIDER_ARCHITECTURE.googleMaps.id,
    sourceType: "google"
  },
  appleSatellite: {
    id: "appleSatellite",
    label: "Apple Satellite",
    availability: "coming_soon",
    providerKey: "apple-mapkit-satellite",
    providerFamily: PROVIDER_ARCHITECTURE.appleMapKit.id,
    sourceType: "apple"
  }
};

function parseCoordinate(value) {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatCoordinate(value) {
  return Number.isFinite(value) ? value.toFixed(6) : "";
}

function formatDistance(meters) {
  if (!Number.isFinite(meters)) {
    return "0 m";
  }
  if (meters < 1000) {
    return `${meters.toFixed(1)} m`;
  }
  return `${(meters / 1000).toFixed(3)} km`;
}

function formatArea(squareMeters) {
  if (!Number.isFinite(squareMeters)) {
    return "0 m2";
  }
  if (squareMeters < 10000) {
    return `${squareMeters.toFixed(1)} m2`;
  }
  return `${(squareMeters / 10000).toFixed(3)} ha`;
}

async function apiRequestJson(path, options = {}) {
  const response = await fetch(path, {
    method: options.method || "GET",
    headers: {
      "Content-Type": "application/json",
      "X-SCTD-User-Id": options.userId || "study-quote-ui",
      "X-SCTD-Permissions": "crm.clients.read,crm.clients.update,crm.clients.documents.read,crm.clients.documents.write,supplier.wattuneed.read",
      ...(options.headers || {})
    },
    body: options.body ? JSON.stringify(options.body) : undefined
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = String(payload?.detail || `HTTP ${response.status}`);
    throw new Error(detail);
  }
  return payload;
}

function ensureCrmPersistenceState() {
  if (!applicationState.crmPersistence || typeof applicationState.crmPersistence !== "object") {
    applicationState.crmPersistence = {};
  }

  const target = applicationState.crmPersistence;
  target.clientId = target.clientId || null;
  target.clientReference = target.clientReference || null;
  target.projectId = target.projectId || null;
  target.projectReference = target.projectReference || null;
  target.quoteId = target.quoteId || null;
  target.quoteNumber = target.quoteNumber || null;
  target.quoteVersion = Number.isFinite(Number(target.quoteVersion)) ? Number(target.quoteVersion) : 0;
  target.quoteStatus = target.quoteStatus || "not_saved";
  target.quoteValidatedAt = target.quoteValidatedAt || null;
  target.quoteValidatedBy = target.quoteValidatedBy || null;
  target.quoteLastSyncedAt = target.quoteLastSyncedAt || null;
  target.clientSavedAt = target.clientSavedAt || null;
  target.projectSavedAt = target.projectSavedAt || null;
  target.quoteSavedAt = target.quoteSavedAt || null;
  target.quoteDirty = target.quoteDirty === true;
  return target;
}

function markQuoteDirty() {
  const persistence = ensureCrmPersistenceState();
  persistence.quoteDirty = true;
}

function mapClientTypeForApi(client) {
  if (String(client?.company || "").trim()) {
    return "ENTREPRISE";
  }
  return "PARTICULIER";
}

function formatDateTimeFr(dateIso) {
  if (!dateIso) {
    return "-";
  }
  const parsed = new Date(dateIso);
  if (Number.isNaN(parsed.getTime())) {
    return String(dateIso);
  }
  return parsed.toLocaleString("fr-FR");
}

function normalizeProjectSiteAddress(currentAddress) {
  return {
    street: currentAddress?.street ?? "",
    postalCode: currentAddress?.postalCode ?? "",
    city: currentAddress?.city ?? "",
    country: currentAddress?.country ?? "France",
    formattedAddress: currentAddress?.formattedAddress ?? "",
    latitude: Number.isFinite(Number(currentAddress?.latitude)) ? Number(currentAddress.latitude) : null,
    longitude: Number.isFinite(Number(currentAddress?.longitude)) ? Number(currentAddress.longitude) : null,
    geocodedAt: currentAddress?.geocodedAt ?? null
  };
}

function ensureProjectState() {
  if (!applicationState.project || typeof applicationState.project !== "object") {
    applicationState.project = {};
  }

  applicationState.project.id = applicationState.project.id ?? applicationState.projectReference ?? null;
  applicationState.project.siteAddressSameAsClient = applicationState.project.siteAddressSameAsClient !== false;
  applicationState.project.siteAddress = normalizeProjectSiteAddress(applicationState.project.siteAddress);

  return applicationState.project;
}

function ensureProjectIdentity() {
  applicationState.projectReference = applicationState.projectReference || createProjectReference();
  const project = ensureProjectState();
  project.id = project.id || applicationState.projectReference;
  return project.id;
}

function getCurrentProjectId() {
  return ensureProjectIdentity() || "default-project";
}

function getProjectStorageKey() {
  return `${PROJECT_STATE_STORAGE_PREFIX}:${getCurrentProjectId()}`;
}

function getProjectSiteAddress() {
  return ensureProjectState().siteAddress ?? null;
}

function useClientAddressForSite() {
  return ensureProjectState().siteAddressSameAsClient === true;
}

function getSiteAddressFromClient() {
  const client = ensureClientState();
  return {
    street: client.street ?? "",
    postalCode: client.postcode ?? "",
    city: client.city ?? "",
    country: "France",
    formattedAddress: client.confirmedAddress ?? "",
    latitude: Number.isFinite(Number(client.latitude)) ? Number(client.latitude) : null,
    longitude: Number.isFinite(Number(client.longitude)) ? Number(client.longitude) : null,
    geocodedAt: null
  };
}

function getAddressSignature(address) {
  return [
    address?.street ?? "",
    address?.postalCode ?? "",
    address?.city ?? "",
    address?.country ?? "France"
  ]
    .map((value) => String(value).trim().toLowerCase())
    .join("|");
}

function syncProjectSiteAddressFromClientIfNeeded() {
  const project = ensureProjectState();
  if (!useClientAddressForSite()) {
    return project.siteAddress;
  }

  const previousSignature = getAddressSignature(project.siteAddress);
  const nextAddress = {
    ...project.siteAddress,
    ...getSiteAddressFromClient()
  };
  const nextSignature = getAddressSignature(nextAddress);

  project.siteAddress = normalizeProjectSiteAddress(nextAddress);

  if (previousSignature && previousSignature !== nextSignature) {
    invalidateSiteCoordinatesAfterAddressChange();
  }

  return project.siteAddress;
}

function buildSiteAddressQuery() {
  const siteAddress = getProjectSiteAddress();
  if (!siteAddress) {
    return "";
  }

  const query = [
    siteAddress.street,
    siteAddress.postalCode,
    siteAddress.city,
    siteAddress.country || "France"
  ]
    .map((value) => String(value ?? "").trim())
    .filter(Boolean)
    .join(", ");

  const sanitized = query.replace(/,/g, "").trim().toLowerCase();
  if (!sanitized || sanitized === "france") {
    return "";
  }

  return query;
}

function updateProjectSiteMarker(latitude, longitude) {
  if (!layoutMapV11 || !window.L) {
    return;
  }

  if (!projectSiteMarker) {
    projectSiteMarker = window.L.marker([latitude, longitude], { interactive: false }).addTo(layoutMapV11);
    return;
  }

  projectSiteMarker.setLatLng([latitude, longitude]);
  layoutMapV11.panTo([latitude, longitude], { animate: false });
}

function setLayoutMapLoading(loading, message = "") {
  const element = document.getElementById("layout-map-loading");
  if (!element) {
    return;
  }

  element.hidden = !loading;
  if (message) {
    element.textContent = message;
  }
}

function normalizeSiteCoordinate(value) {
  if (value === null || value === undefined || value === "") {
    return null;
  }
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function areValidSiteCoordinates(latitude, longitude) {
  return Number.isFinite(latitude)
    && Number.isFinite(longitude)
    && latitude >= -90
    && latitude <= 90
    && longitude >= -180
    && longitude <= 180
    && !(Math.abs(latitude) < 0.000001 && Math.abs(longitude) < 0.000001);
}

function getCurrentSiteLocation() {
  const siteAddress = applicationState.project?.siteAddress;
  const latitude = normalizeSiteCoordinate(siteAddress?.latitude);
  const longitude = normalizeSiteCoordinate(siteAddress?.longitude);

  return {
    address: siteAddress,
    latitude,
    longitude,
    valid: areValidSiteCoordinates(latitude, longitude)
  };
}

async function geocodeAddress(query, options = {}) {
  const postcode = String(options.postcode ?? "").trim();
  const city = String(options.city ?? "").trim();
  const results = normalizeAddressResults(await geocodeClientAddress({ query, postcode, city }));
  const bestResult = selectBestAutomaticAddressResult(results);

  if (!bestResult) {
    return null;
  }

  return {
    latitude: Number(bestResult.lat),
    longitude: Number(bestResult.lng),
    formattedAddress: bestResult.label,
    displayName: bestResult.label,
    raw: bestResult.raw
  };
}

async function geocodeCurrentSiteAddress() {
  syncProjectSiteAddressFromClientIfNeeded();
  const address = getProjectSiteAddress();
  const query = buildSiteAddressQuery();

  if (!query) {
    return {
      success: false,
      reason: "missing-address"
    };
  }

  const result = await geocodeAddress(query, {
    postcode: address?.postalCode,
    city: address?.city
  });

  const latitude = Number(result?.latitude ?? result?.lat);
  const longitude = Number(result?.longitude ?? result?.lng ?? result?.lon);

  if (!areValidSiteCoordinates(latitude, longitude)) {
    return {
      success: false,
      reason: "invalid-coordinates"
    };
  }

  address.latitude = latitude;
  address.longitude = longitude;
  address.formattedAddress = result?.formattedAddress ?? result?.displayName ?? query;
  address.geocodedAt = new Date().toISOString();

  applicationState.clientLatitude = latitude;
  applicationState.clientLongitude = longitude;

  persistProjectState?.();

  return {
    success: true,
    latitude,
    longitude,
    formattedAddress: address.formattedAddress
  };
}

async function resolveCurrentSiteLocation() {
  const current = getCurrentSiteLocation();
  if (current.valid) {
    return current;
  }

  const geocoding = await geocodeCurrentSiteAddress();
  if (!geocoding?.success) {
    return {
      valid: false,
      reason: geocoding?.reason ?? "geocoding-failed"
    };
  }

  return {
    valid: true,
    latitude: Number(geocoding.latitude),
    longitude: Number(geocoding.longitude),
    address: getProjectSiteAddress()
  };
}

function invalidateSiteCoordinatesAfterAddressChange() {
  const address = getProjectSiteAddress();
  if (!address) {
    return;
  }

  address.latitude = null;
  address.longitude = null;
  address.geocodedAt = null;

  applicationState.layoutCapture = applicationState.layoutCapture || {};
  applicationState.layoutCapture.stale = true;
  markProductionAsStale?.();
}

function updateProjectSiteAddressDisplay() {
  const address = getProjectSiteAddress();
  const value = String(address?.formattedAddress || buildSiteAddressQuery() || "Adresse site non localisée");

  const elements = [
    document.getElementById("layout-active-site-address"),
    document.getElementById("map-site-address"),
    document.getElementById("layout-site-address")
  ].filter(Boolean);

  elements.forEach((element) => {
    element.textContent = value;
  });
}

function syncMapLayerButtonsActiveState(activeLayer) {
  const normalizedLayer = activeLayer === "ignOrtho" ? "ignOrthophoto" : activeLayer;
  document.querySelectorAll(".map-layer-button").forEach((button) => {
    button.classList.toggle("is-active", button.dataset.layer === normalizedLayer);
  });
}

function waitForNextFrame() {
  return new Promise((resolve) => requestAnimationFrame(resolve));
}

function getMapV11Instance() {
  return layoutMapV11 || workspaceProvider?.map || null;
}

function refreshMapV11Size() {
  const map = getMapV11Instance();
  if (!map) {
    return false;
  }

  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      map.invalidateSize({
        animate: false,
        pan: false
      });

      const container = map.getContainer?.();
      const rect = container?.getBoundingClientRect?.();
      console.info("[MAP_V11] resized", {
        width: rect?.width ?? null,
        height: rect?.height ?? null
      });

      window.__MAP_V11_INVALIDATE_COUNT = Number(window.__MAP_V11_INVALIDATE_COUNT || 0) + 1;
    });
  });

  return true;
}

async function waitForLayoutPageVisibility() {
  await waitForNextFrame();
  await waitForNextFrame();

  const container = document.getElementById("layout-map-v11");
  if (!container) {
    return;
  }

  let attempts = 0;
  while (container.getBoundingClientRect().height < 100 && attempts < 10) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    attempts += 1;
  }
}

async function positionLayoutMapOnCurrentSite() {
  if (!layoutMapV11) {
    return false;
  }

  const roofs = Array.isArray(workspaceProvider?.state?.drawing?.roofPolygons)
    ? workspaceProvider.state.drawing.roofPolygons
    : [];
  const firstRoofPoints = normalizeRoofPoints(roofs[0]?.points);
  const roofBounds = firstRoofPoints.length
    ? {
        minLat: Math.min(...firstRoofPoints.map((point) => point.lat)),
        maxLat: Math.max(...firstRoofPoints.map((point) => point.lat)),
        minLng: Math.min(...firstRoofPoints.map((point) => point.lng)),
        maxLng: Math.max(...firstRoofPoints.map((point) => point.lng))
      }
    : null;

  const location = await resolveCurrentSiteLocation();
  if (!location.valid) {
    if (roofBounds && window.L?.latLngBounds) {
      await waitForLayoutPageVisibility();
      layoutMapV11.invalidateSize(true);
      layoutMapV11.fitBounds(
        window.L.latLngBounds(
          [roofBounds.minLat, roofBounds.minLng],
          [roofBounds.maxLat, roofBounds.maxLng]
        ),
        { animate: false, padding: [30, 30], maxZoom: 21 }
      );
      return true;
    }

    layoutMapV11.setView(
      [DEFAULT_MAP_CENTER_FRANCE.latitude, DEFAULT_MAP_CENTER_FRANCE.longitude],
      DEFAULT_MAP_CENTER_FRANCE.zoom,
      { animate: false }
    );
    setLayoutStatus("L’adresse du site n’a pas pu être localisée.", "warning");
    return false;
  }

  await waitForLayoutPageVisibility();
  layoutMapV11.invalidateSize(true);
  layoutMapV11.setView([location.latitude, location.longitude], 20, { animate: false });

  workspaceState.zoom = layoutMapV11.getZoom?.() ?? workspaceState.zoom;
  workspaceState.latitude = location.latitude;
  workspaceState.longitude = location.longitude;

  updateProjectSiteMarker(location.latitude, location.longitude);
  updateProjectSiteAddressDisplay();
  return true;
}

async function centerMapOnCurrentProjectSite() {
  syncProjectSiteAddressFromClientIfNeeded();
  const centered = await positionLayoutMapOnCurrentSite();
  if (!centered) {
    setLayoutStatus(
      "L’adresse n’a pas pu être localisée. Vérifiez le numéro, la rue, le code postal et la commune.",
      "warning"
    );
    return false;
  }

  persistProjectState?.();
  return true;
}

function showLayoutPage() {
  return showApplicationPage("layout-page-v11");
}

function ensureProfessionalLayoutArchitecture() {
  if (!USE_LAYOUT_ENGINE_V11) {
    return null;
  }

  const state = layoutV11Controller?.getState?.();
  if (!state) {
    return null;
  }

  if (!layoutStoreV11 || layoutStoreV11.getState() !== state) {
    layoutStoreV11 = new LayoutStoreV11(state);
  }

  if (!geometryEngineV11) {
    geometryEngineV11 = new GeometryEngine();
  }

  if (!mapRendererV11) {
    mapRendererV11 = new MapRenderer({
      getStoreState: () => layoutStoreV11?.getState?.() || null,
      clearVisualLayers: () => {
        workspaceProvider?.drawingLayerGroup?.clearLayers?.();
        workspaceProvider?.layoutLayerGroup?.clearLayers?.();
      },
      renderRoofs: () => {
        renderV11Roofs();
      },
      renderPanels: () => {
        renderV11Panels();
      },
      attachEvents: () => {
        installRoofDrawEvents();
      },
      restoreSelection: () => {
        updatePanelSelectionStyles();
      }
    });
  }

  if (!interactionControllerV11) {
    interactionControllerV11 = new InteractionController({
      store: layoutStoreV11,
      onRenderRequested: () => {
        renderLayoutFromStore();
      },
      onStatus: (message, type) => {
        setLayoutStatus(message, type || "info");
      }
    });
  }

  if (!uiControllerV11) {
    uiControllerV11 = new UIController({
      installClientNavigation,
      installClientFormNavigation,
      installApplicationStepNavigation,
      showApplicationPage,
      getInitialPageId: () => {
        const normalized = normalizeSavedPageId(applicationState.currentPage || getPageIdFromCurrentStep());
        return document.getElementById(normalized) ? normalized : "client-page";
      },
      onInitialized: () => {
        updateContinueToLayoutButton();
        updateProjectSummary();
      }
    });
  }

  return {
    store: layoutStoreV11,
    geometryEngine: geometryEngineV11,
    mapRenderer: mapRendererV11,
    interactionController: interactionControllerV11,
    uiController: uiControllerV11
  };
}

async function showLayoutPageAndCenterMap() {
  const opened = showLayoutPage();
  if (opened === false) {
    return false;
  }

  await waitForLayoutPageVisibility();
  layoutMapV11?.invalidateSize(false);

  if (hasValidActiveRoof()) {
    workspaceProvider?.zoomToRoof?.({ animate: false });
    return true;
  }

  return centerMapOnCurrentProjectSite();
}

function ensureLayoutV11Controller() {
  if (!USE_LAYOUT_ENGINE_V11 || !workspaceProvider?.state?.drawing) {
    return null;
  }

  if (!layoutV11Controller) {
    layoutV11Controller = new LayoutController({
      map: workspaceProvider?.map,
      legacyDrawingState: workspaceProvider.state.drawing
    });
  }

  const state = layoutV11Controller?.getState?.();
  if (state) {
    state.projectId = getCurrentProjectId();
    ensureProfessionalLayoutArchitecture();
  }

  return layoutV11Controller;
}

function migrateLayoutV10ToV11(oldState) {
  const controller = ensureLayoutV11Controller();
  if (!controller) {
    return;
  }

  controller.migrateLayoutV10ToV11(oldState || workspaceProvider?.state?.drawing || {});
  applicationState.layoutVersion = 11;
  syncRoofsToApplicationState();
}

function syncLayoutV11ProjectContext() {
  if (!USE_LAYOUT_ENGINE_V11) {
    return;
  }

  const controller = ensureLayoutV11Controller();
  const state = controller?.getState?.();
  if (!state) {
    return;
  }

  const currentProjectId = getCurrentProjectId();
  if (state.projectId && state.projectId !== currentProjectId) {
    destroyExistingLayoutMapV11();
    layoutMapResizeObserver?.disconnect?.();

    state.roofs = [];
    state.activeRoofId = null;
    state.selectedPanelIds?.clear?.();
    state.processedLayerIds?.clear?.();

    if (workspaceProvider?.state?.drawing) {
      workspaceProvider.state.drawing.roofPolygons = [];
      workspaceProvider.state.drawing.selectedRoofPolygonId = null;
    }

    processedRoofLayerIds.clear();
  }

  state.projectId = currentProjectId;
}

function persistProjectState() {
  try {
    if (!window?.localStorage) {
      return false;
    }

    ensureProjectIdentity();
    syncProjectSiteAddressFromClientIfNeeded();
    updateProjectSiteAddressDisplay();

    syncRoofsToApplicationState();

    const controllerState = ensureLayoutV11Controller?.()?.getState?.();
    const roofsV40 = Array.isArray(controllerState?.roofs)
      ? controllerState.roofs.map((roof) => serializeRoofV40(roof))
      : [];

    const v41State = roofV41Controller?.exportState?.()
      || roofV41Manager?.serialize?.()
      || null;
    const roofsV41 = v41State
      ? {
          activeRoofId: v41State.activeRoofId ?? null,
          roofs: Array.isArray(v41State.roofs)
            ? v41State.roofs.map((roof) => ({
                id: roof.id,
                pointsLatLng: Array.isArray(roof.pointsLatLng)
                  ? roof.pointsLatLng.map((point) => ({ lat: point.lat, lng: point.lng }))
                  : [],
                validated: roof.validated === true,
                locked: roof.locked === true,
                slopePercent: Number.isFinite(Number(roof.slopePercent)) ? Number(roof.slopePercent) : DEFAULT_ROOF_SLOPE_PERCENT,
                tiltDeg: Number.isFinite(Number(roof.tiltDeg)) ? Number(roof.tiltDeg) : getDefaultRoofTiltDeg(),
                azimuthDeg: Number.isFinite(Number(roof.azimuthDeg)) ? Number(roof.azimuthDeg) : null,
                orientationMethod: typeof roof.orientationMethod === "string" ? roof.orientationMethod : null,
                orientationSegmentSource: roof.orientationSegmentSource && typeof roof.orientationSegmentSource === "object"
                  ? {
                      method: roof.orientationSegmentSource.method || null,
                      segmentStartIndex: Number(roof.orientationSegmentSource.segmentStartIndex),
                      segmentEndIndex: Number(roof.orientationSegmentSource.segmentEndIndex),
                      rawBearing: Number.isFinite(Number(roof.orientationSegmentSource.rawBearing))
                        ? Number(roof.orientationSegmentSource.rawBearing)
                        : null,
                      inversion: Number.isFinite(Number(roof.orientationSegmentSource.inversion))
                        ? Number(roof.orientationSegmentSource.inversion)
                        : null,
                      calculatedAt: roof.orientationSegmentSource.calculatedAt || null
                    }
                  : null,
                area: Number.isFinite(Number(roof.area)) ? Number(roof.area) : 0,
                perimeter: Number.isFinite(Number(roof.perimeter)) ? Number(roof.perimeter) : 0,
                panels: Array.isArray(roof.panels)
                  ? roof.panels.map((panel) => ({
                      ...panel,
                      latLng: panel?.latLng
                        ? {
                            lat: Number(panel.latLng.lat),
                            lng: Number(panel.latLng.lng)
                          }
                        : null,
                      latLngs: Array.isArray(panel?.latLngs)
                        ? panel.latLngs.map((point) => ({ lat: Number(point.lat), lng: Number(point.lng) }))
                        : null
                    }))
                  : []
              }))
            : []
        }
      : null;

    const payload = {
      applicationState,
      roofsV40,
      roofsV41,
      roofs: (workspaceProvider?.state?.drawing?.roofPolygons ?? []).map((roof) => serializeRoof(roof))
    };
    const storageKey = getProjectStorageKey();
    window.localStorage.setItem(storageKey, JSON.stringify(payload));
    window.localStorage.setItem(PROJECT_STATE_LAST_KEY, storageKey);
    return true;
  } catch (error) {
    console.warn("Persistence failed", error);
    return false;
  }
}

function loadPersistedProjectState() {
  try {
    if (!window?.localStorage) {
      return;
    }

    const storageKey = window.localStorage.getItem(PROJECT_STATE_LAST_KEY) || getProjectStorageKey();
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) {
      return;
    }
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      return;
    }

    if (parsed.applicationState && typeof parsed.applicationState === "object") {
      Object.assign(applicationState, parsed.applicationState);
      applicationState.currentPage = normalizeSavedPageId(
        applicationState.currentPage || STEP_PAGE_MAP[applicationState.currentStep] || "client-page"
      );
      ensureProjectIdentity();
      applicationState.client = {
        ...applicationState.client,
        annualConsumptionKwh: applicationState.client?.annualConsumptionKwh ?? null,
        consumptionSource: applicationState.client?.consumptionSource ?? "client-invoice"
      };

      const project = ensureProjectState();
      if (!project.siteAddress.formattedAddress && applicationState.client?.confirmedAddress) {
        project.siteAddress.formattedAddress = applicationState.client.confirmedAddress;
      }
      if (!Number.isFinite(Number(project.siteAddress.latitude)) && Number.isFinite(Number(applicationState.client?.latitude))) {
        project.siteAddress.latitude = Number(applicationState.client.latitude);
      }
      if (!Number.isFinite(Number(project.siteAddress.longitude)) && Number.isFinite(Number(applicationState.client?.longitude))) {
        project.siteAddress.longitude = Number(applicationState.client.longitude);
      }

      applicationState.financialData = applicationState.financialData || {};
      applicationState.financialData.clientConsumption = {
        annualConsumptionKwh: applicationState.client?.annualConsumptionKwh ?? null,
        electricityPriceEuroPerKwh: Number.isFinite(Number(applicationState.financialData.clientConsumption?.electricityPriceEuroPerKwh))
          ? Number(applicationState.financialData.clientConsumption.electricityPriceEuroPerKwh)
          : DEFAULT_ELECTRICITY_PRICE_EURO_PER_KWH,
        annualElectricityCostEuro: applicationState.financialData.clientConsumption?.annualElectricityCostEuro ?? null,
        source: "client-invoice"
      };
      applicationState.financialData.battery = {
        enabled: Boolean(applicationState.financialData.battery?.enabled),
        capacityKwh: applicationState.financialData.battery?.capacityKwh ?? null,
        maximumChargePowerKw: 5,
        maximumDischargePowerKw: 5,
        minimumSocPercent: 15,
        maximumDepthOfDischargePercent: 85,
        chargeEfficiencyPercent: 95,
        dischargeEfficiencyPercent: 95
      };
      applicationState.financialData.investment = {
        quoteId: applicationState.financialData.investment?.quoteId ?? null,
        quoteReference: applicationState.financialData.investment?.quoteReference ?? null,
        installationCostTtc: applicationState.financialData.investment?.installationCostTtc ?? null,
        source: applicationState.financialData.investment?.source ?? "quote"
      };
      applicationState.financialData.assumptions = {
        projectionYears: Number(applicationState.financialData.assumptions?.projectionYears) || 20,
        annualElectricityIncreasePercent: Number(applicationState.financialData.assumptions?.annualElectricityIncreasePercent) || 4,
        annualPanelDegradationPercent: Number(applicationState.financialData.assumptions?.annualPanelDegradationPercent) || 0.5
      };
    }

    const hasRoofsV41Payload = parsed.roofsV41 && typeof parsed.roofsV41 === "object";
    if (hasRoofsV41Payload) {
      pendingRoofsV41Payload = parsed.roofsV41;
      if (useRoofV41Engine()) {
        const v41 = ensureRoofV41Engine();
        if (v41) {
          v41.importState(parsed.roofsV41);
          pendingRoofsV41Payload = null;
        }
      }
    }

    const shouldPrioritizeV41Restore = hasRoofsV41Payload && useRoofV41Engine();

    const loadedV40Roofs = Array.isArray(parsed.roofsV40)
      ? deduplicateRoofsByGeometry(
          deduplicateRoofsById(parsed.roofsV40.map((roof, index) => normalizeLoadedRoofV40(roof, index)))
        )
      : [];

    if (!shouldPrioritizeV41Restore) {
      if (USE_LAYOUT_ENGINE_V11 && loadedV40Roofs.length > 0) {
        const controller = ensureLayoutV11Controller?.();
        const state = controller?.getState?.();
        if (state) {
          state.roofs = loadedV40Roofs;
          state.activeRoofId = loadedV40Roofs[0]?.id ?? null;
          controller.syncToLegacyState?.();
        }
        applicationState.layoutVersion = 11;
        syncRoofsToApplicationState();
      } else {
        const roofPolygons = parsed.roofs;
        if (workspaceProvider?.state?.drawing && Array.isArray(roofPolygons)) {
          workspaceProvider.state.drawing.roofPolygons = deduplicateRoofsByGeometry(
            deduplicateRoofsById(roofPolygons.map((roof, index) => normalizeLoadedRoof(roof, index)))
          );

          if (USE_LAYOUT_ENGINE_V11) {
            migrateLayoutV10ToV11({
              roofPolygons: workspaceProvider.state.drawing.roofPolygons
            });
          }

          syncRoofsToApplicationState();
        }
      }
    }

    syncProjectSiteAddressFromClientIfNeeded();
    updateProjectSiteAddressDisplay();
  } catch (error) {
    console.warn("Load persisted state failed", error);
  }
}

function clearPersistedProjectStateStorage() {
  if (!window?.localStorage) {
    return;
  }

  const keysToDelete = [];
  for (let index = 0; index < window.localStorage.length; index += 1) {
    const key = window.localStorage.key(index);
    if (!key) {
      continue;
    }
    if (key.startsWith(`${PROJECT_STATE_STORAGE_PREFIX}:`) || key === PROJECT_STATE_LAST_KEY) {
      keysToDelete.push(key);
    }
  }

  keysToDelete.forEach((key) => {
    window.localStorage.removeItem(key);
  });
}

function resetLayoutCaptureState() {
  applicationState.layoutState = {
    ...applicationState.layoutState,
    studyImage: null,
    studyImageMeta: null,
    studyImageStale: true
  };
  applicationState.layoutCapture = {
    dataUrl: null,
    mimeType: "image/png",
    width: null,
    height: null,
    createdAt: null,
    projectId: null,
    roofIds: [],
    panelCount: 0,
    roofCount: 0,
    installedPowerKwp: 0,
    stale: true,
    backgroundIncluded: false,
    warning: ""
  };
  applicationState.productionLayoutImage = null;
}

function ensureRendererLayoutStateV1() {
  applicationState.layoutState = applicationState.layoutState || {};
  applicationState.layoutState.roofs = Array.isArray(applicationState.layoutState.roofs)
    ? applicationState.layoutState.roofs
    : [];
  applicationState.layoutState.panels = Array.isArray(applicationState.layoutState.panels)
    ? applicationState.layoutState.panels
    : [];
  applicationState.layoutState.captureAnchor = applicationState.layoutState.captureAnchor || null;
  applicationState.layoutState.zoom = Number.isFinite(Number(applicationState.layoutState.zoom))
    ? Number(applicationState.layoutState.zoom)
    : 20;
  applicationState.layoutState.address = typeof applicationState.layoutState.address === "string"
    ? applicationState.layoutState.address
    : "";
  applicationState.layoutState.orientation = typeof applicationState.layoutState.orientation === "string"
    ? applicationState.layoutState.orientation
    : "-";
  applicationState.layoutState.pente = typeof applicationState.layoutState.pente === "string"
    ? applicationState.layoutState.pente
    : "-";
  applicationState.layoutState.project = applicationState.layoutState.project || null;
  const currentOptions = applicationState.layoutState.reportOptions || {};
  applicationState.layoutState.reportOptions = {
    cover: currentOptions.cover !== false,
    companyPresentation: currentOptions.companyPresentation !== false,
    projectSummary: currentOptions.projectSummary !== false,
    layout: currentOptions.layout !== false,
    production: currentOptions.production !== false,
    finance: currentOptions.finance !== false,
    quotation: currentOptions.quotation !== false,
    options: currentOptions.options !== false,
    recap: currentOptions.recap !== false,
    cgv: currentOptions.cgv !== false,
    electricalDiagram: currentOptions.electricalDiagram !== false,
    equipment: currentOptions.equipment !== false,
    warranties: currentOptions.warranties !== false,
    terms: currentOptions.terms === true,
    annexes: currentOptions.annexes !== false
  };
  ensureSingleLineDiagramStateV1(applicationState.layoutState);
  applicationState.layoutState.studyImage = applicationState.layoutState.studyImage || null;
  applicationState.layoutState.studyImageMeta = applicationState.layoutState.studyImageMeta || null;
  applicationState.layoutState.studyImageStale = applicationState.layoutState.studyImageStale !== false;
  return applicationState.layoutState;
}

function getStudyRendererV1() {
  if (!studyRendererV1) {
    studyRendererV1 = new StudyRendererV1({ width: 1600, height: 900 });
  }
  return studyRendererV1;
}

function normalizeRendererLatLngRing(points) {
  if (!Array.isArray(points)) {
    return [];
  }

  const source = Array.isArray(points[0]) ? points[0] : points;
  return source
    .map((point) => ({ lat: Number(point?.lat), lng: Number(point?.lng) }))
    .filter((point) => Number.isFinite(point.lat) && Number.isFinite(point.lng));
}

function getRoofPanelsForRendererV1(roof) {
  if (Array.isArray(roof?.panels) && roof.panels.length > 0) {
    return roof.panels;
  }
  return getRoofPanelsForProduction(roof);
}

function normalizeRendererSubdomainsV1(subdomains) {
  if (Array.isArray(subdomains)) {
    return subdomains.map((value) => String(value));
  }
  if (typeof subdomains === "string") {
    return subdomains.split("");
  }
  return ["a", "b", "c"];
}

function buildRendererBaseLayerConfigV1() {
  const map = workspaceProvider?.map || layoutMapV11 || null;
  const layoutState = getLayoutV11State();
  const activeBaseLayerKey = normalizeV11LayerKey(layoutState?.activeBaseLayer || "ignOrtho");
  const fallbackLayer = v11BaseLayers?.ignOrtho || v11BaseLayers?.osm || null;
  const activeLayer = v11BaseLayers?.[activeBaseLayerKey] || fallbackLayer;

  const tileSizeOption = activeLayer?.options?.tileSize;
  const tileSize = Number.isFinite(Number(tileSizeOption))
    ? Number(tileSizeOption)
    : (Number.isFinite(Number(tileSizeOption?.x)) ? Number(tileSizeOption.x) : 256);

  const center = map?.getCenter?.();
  const bounds = map?.getBounds?.();
  const pixelOrigin = map?.getPixelOrigin?.();
  const viewportSize = map?.getSize?.();
  const layerLabelByKey = {
    osm: "OpenStreetMap",
    ignPlan: "Plan IGN",
    ignOrtho: "Orthophoto IGN",
    cadastre: "Cadastre",
    googleSatellite: "Google Satellite",
    appleSatellite: "Apple Satellite"
  };

  return {
    id: activeBaseLayerKey,
    label: layerLabelByKey[activeBaseLayerKey] || activeBaseLayerKey,
    urlTemplate: activeLayer?._url || getSatelliteTileUrl(),
    tileSize,
    subdomains: normalizeRendererSubdomainsV1(activeLayer?.options?.subdomains),
    minZoom: Number.isFinite(Number(activeLayer?.options?.minZoom)) ? Number(activeLayer.options.minZoom) : 0,
    maxZoom: Number.isFinite(Number(activeLayer?.options?.maxZoom)) ? Number(activeLayer.options.maxZoom) : 22,
    maxNativeZoom: Number.isFinite(Number(activeLayer?.options?.maxNativeZoom)) ? Number(activeLayer.options.maxNativeZoom) : 22,
    center: center ? { lat: Number(center.lat), lng: Number(center.lng) } : null,
    zoom: Number.isFinite(Number(map?.getZoom?.())) ? Number(map.getZoom()) : null,
    pixelOrigin: pixelOrigin ? { x: Number(pixelOrigin.x), y: Number(pixelOrigin.y) } : null,
    bounds: bounds
      ? {
          north: Number(bounds.getNorth?.()),
          south: Number(bounds.getSouth?.()),
          east: Number(bounds.getEast?.()),
          west: Number(bounds.getWest?.())
        }
      : null,
    viewport: viewportSize ? { width: Number(viewportSize.x), height: Number(viewportSize.y) } : null
  };
}

function getRepresentativeOrientationAndSlopeV1(roofs) {
  const source = Array.isArray(roofs) ? roofs : [];
  const first = source.length > 0 ? source[0] : null;
  const representative = source.find((roof) =>
    Number.isFinite(Number(roof?.azimuthDeg))
    || Number.isFinite(Number(roof?.slopePercent))
    || Number.isFinite(Number(roof?.tiltDeg))
  ) || first;

  const azimuth = Number.isFinite(Number(representative?.azimuthDeg))
    ? Math.round(Number(representative.azimuthDeg))
    : null;

  const rawSlope = Number(representative?.slopePercent);
  const rawTilt = Number(representative?.tiltDeg);
  let slope = Number.isFinite(rawSlope) ? rawSlope : null;

  if (Number.isFinite(rawTilt) && rawTilt > 0 && (!Number.isFinite(slope) || slope <= 0)) {
    const derivedSlope = slopeDegreesToPercent(rawTilt);
    slope = Number.isFinite(derivedSlope) ? derivedSlope : slope;
  }

  return {
    orientation: azimuth == null ? "-" : `${azimuth} deg`,
    pente: Number.isFinite(slope) ? `${slope.toFixed(1)} %` : "-"
  };
}

function getOfficialLogoUrl() {
  return getOfficialSctdLogoUrl("main") || OFFICIAL_LOGO_DEFAULT_URL;
}

function getSingleLineDiagramRendererV1() {
  if (!singleLineDiagramRendererV1) {
    singleLineDiagramRendererV1 = new SingleLineDiagramV1({
      width: 1600,
      height: 900,
      margin: 40
    });
  }
  return singleLineDiagramRendererV1;
}

function getSelectedPanelProductForSingleLineDiagramV1() {
  const quote = ensureQuoteState?.();
  const panelItem = Array.isArray(quote?.items)
    ? quote.items.find((item) => /panneau|photovolta/i.test(String(item?.designation || "")))
    : null;

  if (!panelItem) {
    return {
      manufacturer: "Jinko Solar",
      model: "À définir",
      powerWp: Number(DEFAULT_PANEL_POWER_WP)
    };
  }

  const designation = String(panelItem.designation || "");
  const manufacturerMatch = designation.match(/(JINKO|Jinko|Jinko Solar|DMEGC|Longi|Trina|SunPower)/i);
  const powerMatch = designation.match(/(\d{3,4})\s*Wc?/i);

  return {
    manufacturer: manufacturerMatch ? manufacturerMatch[0].replace(/\s+/g, " ").trim() : "Jinko Solar",
    model: designation || "À définir",
    powerWp: Number(powerMatch?.[1] || DEFAULT_PANEL_POWER_WP)
  };
}

function getSelectedInverterForSingleLineDiagramV1() {
  const quote = ensureQuoteState?.();
  const inverterItem = Array.isArray(quote?.items)
    ? quote.items.find((item) => /onduleur|deye|hybride/i.test(String(item?.designation || "")))
    : null;

  const designation = String(inverterItem?.designation || "");
  const nominalKwMatch = designation.match(/(\d+(?:[\.,]\d+)?)\s*kVA/i) || designation.match(/(\d+(?:[\.,]\d+)?)\s*kW/i);
  const nominalPowerW = nominalKwMatch
    ? Math.round(Number(String(nominalKwMatch[1]).replace(",", ".")) * 1000)
    : null;

  return {
    manufacturer: /deye/i.test(designation) ? "DEYE" : "À définir",
    model: designation || "À définir",
    nominalPowerW,
    phaseType: /tri/i.test(designation) ? "Triphasé" : "Monophasé",
    mpptCount: null,
    maxDcVoltage: null,
    maxCurrentPerMppt: null,
    quantity: 1
  };
}

function getSelectedBatteryForSingleLineDiagramV1() {
  const financialBattery = applicationState.financialData?.battery || {};
  const capacity = Number(financialBattery.capacityKwh);
  const enabled = Boolean(financialBattery.enabled) || (Number.isFinite(capacity) && capacity > 0);

  return {
    enabled,
    manufacturer: enabled ? "À définir" : "",
    model: enabled ? "À définir" : "",
    capacityKwh: Number.isFinite(capacity) ? capacity : null,
    chemistry: enabled ? "À définir" : "",
    quantity: enabled ? 1 : null,
    bmsModel: enabled ? "À définir" : ""
  };
}

function getPanelsForSingleLineDiagramV1() {
  const roofs = getProductionRoofsSnapshot();
  return roofs.flatMap((roof) =>
    (Array.isArray(roof?.panels) ? roof.panels : []).map((panel) => ({
      ...panel,
      roofId: panel?.roofId || panel?.roofPolygonId || roof?.id || "À définir",
      deleted: panel?.deleted === true,
      valid: panel?.valid
    }))
  );
}

function buildSingleLineDiagramContextV1() {
  const layoutState = ensureRendererLayoutStateV1();
  const panelProduct = getSelectedPanelProductForSingleLineDiagramV1();

  return {
    layoutState: {
      ...layoutState,
      client: applicationState.client,
      reference: applicationState.projectReference,
      projectReference: applicationState.projectReference,
      panels: getPanelsForSingleLineDiagramV1()
    },
    projectState: applicationState,
    selectedPanel: {
      manufacturer: panelProduct.manufacturer,
      model: panelProduct.model,
      powerWp: panelProduct.powerWp,
      unitPowerWp: panelProduct.powerWp,
      voc: null,
      vmp: null,
      isc: null,
      imp: null
    },
    selectedInverter: getSelectedInverterForSingleLineDiagramV1(),
    selectedBattery: getSelectedBatteryForSingleLineDiagramV1(),
    projectPanelPowerWp: panelProduct.powerWp
  };
}

function markSingleLineDiagramDirtyV1(reason) {
  const layoutState = ensureRendererLayoutStateV1();
  const diagramState = ensureSingleLineDiagramStateV1(layoutState);
  diagramState.dirty = true;
  diagramState.dirtyReason = reason || "Mise à jour des données";
  persistProjectState?.();
}

function syncSingleLineDiagramDirtyStateV1() {
  const layoutState = ensureRendererLayoutStateV1();
  const diagramState = ensureSingleLineDiagramStateV1(layoutState);
  const context = buildSingleLineDiagramContextV1();
  const data = buildSingleLineDiagramDataV1(context);
  const signature = buildSingleLineDiagramSignatureV1(data);

  if (!diagramState.sourceSignature) {
    diagramState.dirty = true;
    diagramState.dirtyReason = "Première génération requise";
    return diagramState;
  }

  if (diagramState.sourceSignature !== signature) {
    diagramState.dirty = true;
    diagramState.dirtyReason = "Données techniques modifiées";
  }

  return diagramState;
}

async function generateSingleLineDiagramV1({ force = false } = {}) {
  const layoutState = ensureRendererLayoutStateV1();
  const diagramState = ensureSingleLineDiagramStateV1(layoutState);
  const context = buildSingleLineDiagramContextV1();
  const diagramData = buildSingleLineDiagramDataV1(context);
  const sourceSignature = buildSingleLineDiagramSignatureV1(diagramData);
  const validation = validateSingleLineDiagramDataV1(diagramData);

  if (!validation.valid) {
    throw new Error(validation.errors.join(" "));
  }

  if (!force && diagramState.dirty === false && diagramState.sourceSignature === sourceSignature && diagramState.svgMarkup) {
    return diagramState;
  }

  const generated = await getSingleLineDiagramRendererV1().generate(diagramData);
  const pngDataUrl = await exportSingleLineDiagramToPngV1(generated.svgMarkup, 2400);

  Object.assign(diagramState, {
    enabled: true,
    revision: Number(diagramState.revision || 0) + 1,
    generatedAt: new Date().toISOString(),
    svgMarkup: generated.svgMarkup,
    pngDataUrl,
    dirty: false,
    dirtyReason: "",
    sourceSignature,
    client: diagramData.client,
    project: diagramData.project,
    pv: diagramData.pv,
    inverter: diagramData.inverter,
    battery: diagramData.battery,
    dcProtection: diagramData.dcProtection,
    acProtection: diagramData.acProtection,
    cabling: diagramData.cabling,
    grounding: diagramData.grounding,
    displayOptions: diagramData.displayOptions,
    warnings: validation.warnings,
    errors: validation.errors
  });

  persistProjectState?.();
  return diagramState;
}

function getSingleLineDiagramSummaryV1() {
  const layoutState = ensureRendererLayoutStateV1();
  const diagramState = ensureSingleLineDiagramStateV1(layoutState);
  const inverterRef = diagramState.inverter?.model || "À définir";
  const panelRef = diagramState.pv?.model || "À définir";
  const panelCount = Number(diagramState.pv?.panelCount || 0);
  const battery = diagramState.battery?.enabled ? "Présente" : "Absente";

  return {
    status: diagramState.svgMarkup ? (diagramState.dirty ? "Obsolète" : "À jour") : "Non généré",
    generatedAt: diagramState.generatedAt ? new Date(diagramState.generatedAt).toLocaleString("fr-FR") : "-",
    inverterRef,
    panelRef,
    panelCount,
    battery,
    dirtyReason: diagramState.dirtyReason || ""
  };
}

function renderSingleLineDiagramCardHtmlV1() {
  const layoutState = ensureRendererLayoutStateV1();
  const diagramState = ensureSingleLineDiagramStateV1(layoutState);
  const summary = getSingleLineDiagramSummaryV1();
  const checked = layoutState.reportOptions?.electricalDiagram === true ? "checked" : "";

  return `<section class="study-page single-line-diagram-card-v1" aria-label="Schéma unifilaire">
    <h3>SCHÉMA UNIFILAIRE</h3>
    <div class="single-line-diagram-meta-v1">
      <p><strong>Statut :</strong> ${summary.status}</p>
      <p><strong>Date de génération :</strong> ${summary.generatedAt}</p>
      <p><strong>Onduleur :</strong> ${summary.inverterRef}</p>
      <p><strong>Panneau :</strong> ${summary.panelRef}</p>
      <p><strong>Nombre de panneaux :</strong> ${summary.panelCount}</p>
      <p><strong>Batterie :</strong> ${summary.battery}</p>
    </div>
    <label class="single-line-diagram-toggle-v1">
      <input id="single-line-diagram-include-report-v1" type="checkbox" ${checked}>
      Inclure le schéma unifilaire dans le rapport client
    </label>
    <div class="single-line-diagram-actions-v1">
      <button id="single-line-diagram-generate-v1" type="button" class="secondary-action">Générer le schéma</button>
      <button id="single-line-diagram-regenerate-v1" type="button" class="secondary-action">Régénérer</button>
      <button id="single-line-diagram-preview-button-v1" type="button" class="secondary-action">Aperçu</button>
      <button id="single-line-diagram-download-svg-v1" type="button" class="secondary-action">Télécharger en SVG</button>
      <button id="single-line-diagram-download-png-v1" type="button" class="secondary-action">Télécharger en PNG</button>
      <button id="single-line-digital-twin-open-v1" type="button" class="secondary-action">Digital Twin électrique</button>
    </div>
    ${summary.dirtyReason ? `<p class="single-line-diagram-warning-v1">${summary.dirtyReason}</p>` : ""}
    <div id="single-line-diagram-preview-v1" class="single-line-diagram-preview-v1"></div>
  </section>`;
}

function updateSingleLineDiagramPreviewV1() {
  const preview = document.getElementById("single-line-diagram-preview-v1");
  if (!preview) {
    return;
  }

  const diagramState = ensureSingleLineDiagramStateV1(ensureRendererLayoutStateV1());
  if (!diagramState.svgMarkup) {
    preview.innerHTML = "<p>Aucun schéma généré.</p>";
    return;
  }

  preview.innerHTML = diagramState.svgMarkup;
}

async function ensureSingleLineDiagramForReportV1() {
  const layoutState = ensureRendererLayoutStateV1();
  const diagramState = ensureSingleLineDiagramStateV1(layoutState);
  syncSingleLineDiagramDirtyStateV1();

  if (layoutState.reportOptions?.electricalDiagram !== true) {
    return diagramState;
  }

  const context = buildSingleLineDiagramContextV1();
  const diagramData = buildSingleLineDiagramDataV1(context);
  if (Number(diagramData?.pv?.panelCount) <= 0) {
    diagramState.dirty = false;
    diagramState.dirtyReason = "Schéma non généré: aucun panneau actif.";
    diagramState.svgMarkup = "";
    diagramState.pngDataUrl = "";
    diagramState.warnings = ["Aucun panneau actif."];
    diagramState.errors = [];
    return diagramState;
  }

  if (diagramState.dirty || !diagramState.pngDataUrl) {
    await generateSingleLineDiagramV1({ force: true });
  }

  return diagramState;
}

function bindSingleLineDiagramActionsV1() {
  const includeCheckbox = document.getElementById("single-line-diagram-include-report-v1");
  includeCheckbox?.addEventListener("change", () => {
    const layoutState = ensureRendererLayoutStateV1();
    layoutState.reportOptions.electricalDiagram = includeCheckbox.checked === true;
    persistProjectState?.();
  });

  const generateButton = document.getElementById("single-line-diagram-generate-v1");
  generateButton?.addEventListener("click", async () => {
    try {
      await generateSingleLineDiagramV1({ force: false });
      renderStudyReportPage();
    } catch (error) {
      window.alert(`Erreur génération schéma unifilaire: ${error?.message || error}`);
    }
  });

  const regenerateButton = document.getElementById("single-line-diagram-regenerate-v1");
  regenerateButton?.addEventListener("click", async () => {
    try {
      await generateSingleLineDiagramV1({ force: true });
      renderStudyReportPage();
    } catch (error) {
      window.alert(`Erreur régénération schéma unifilaire: ${error?.message || error}`);
    }
  });

  const previewButton = document.getElementById("single-line-diagram-preview-button-v1");
  previewButton?.addEventListener("click", () => {
    updateSingleLineDiagramPreviewV1();
  });

  const downloadSvgButton = document.getElementById("single-line-diagram-download-svg-v1");
  downloadSvgButton?.addEventListener("click", async () => {
    try {
      const state = await generateSingleLineDiagramV1({ force: false });
      downloadSingleLineDiagramSvgV1(state.svgMarkup, state.project?.dossierReference || applicationState.projectReference || "schema");
    } catch (error) {
      window.alert(`Erreur export SVG: ${error?.message || error}`);
    }
  });

  const downloadPngButton = document.getElementById("single-line-diagram-download-png-v1");
  downloadPngButton?.addEventListener("click", async () => {
    try {
      const state = await generateSingleLineDiagramV1({ force: false });
      downloadSingleLineDiagramPngV1(state.pngDataUrl, state.project?.dossierReference || applicationState.projectReference || "schema");
    } catch (error) {
      window.alert(`Erreur export PNG: ${error?.message || error}`);
    }
  });

  const digitalTwinButton = document.getElementById("single-line-digital-twin-open-v1");
  digitalTwinButton?.addEventListener("click", async () => {
    try {
      const projectId = String(applicationState?.project?.id || "").trim();
      if (!projectId) {
        window.alert("Digital Twin indisponible: projectId manquant.");
        return;
      }
      const viewer = createSingleLineTwinViewerV1({ projectId });
      await viewer.open();
    } catch (error) {
      window.alert(`Erreur ouverture Digital Twin: ${error?.message || error}`);
    }
  });

  updateSingleLineDiagramPreviewV1();
}

function getDefaultReportOptionsV1() {
  return {
    cover: true,
    companyPresentation: true,
    projectSummary: true,
    layout: true,
    production: true,
    finance: true,
    quotation: true,
    options: true,
    recap: true,
    cgv: true,
    electricalDiagram: true,
    equipment: true,
    warranties: true,
    terms: false,
    annexes: true
  };
}

function getReportProfileOptionsV1(profile) {
  const base = getDefaultReportOptionsV1();
  if (profile === "commercial") {
    return {
      ...base,
      cover: true,
      projectSummary: true,
      layout: true,
      production: true,
      finance: true,
      quotation: true,
      electricalDiagram: false,
      equipment: false,
      warranties: true,
      terms: false,
      annexes: false
    };
  }
  if (profile === "technical") {
    return {
      ...base,
      cover: false,
      projectSummary: false,
      layout: true,
      production: true,
      finance: false,
      quotation: false,
      electricalDiagram: true,
      equipment: true,
      warranties: false,
      terms: false,
      annexes: true
    };
  }
  return base;
}

function getReportOptionInputIdV1(key) {
  return `report-option-${key}-v1`;
}

function syncReportOptionsInputsFromStateV1() {
  const layoutState = ensureRendererLayoutStateV1();
  const options = {
    ...getDefaultReportOptionsV1(),
    ...(layoutState.reportOptions || {})
  };

  Object.keys(options).forEach((key) => {
    const checkbox = document.getElementById(getReportOptionInputIdV1(key));
    if (checkbox) {
      checkbox.checked = options[key] === true;
    }
  });
}

function syncReportOptionsStateFromInputsV1() {
  const layoutState = ensureRendererLayoutStateV1();
  const next = {};
  Object.keys(getDefaultReportOptionsV1()).forEach((key) => {
    const checkbox = document.getElementById(getReportOptionInputIdV1(key));
    next[key] = checkbox ? checkbox.checked === true : layoutState.reportOptions?.[key] === true;
  });
  layoutState.reportOptions = next;
  persistProjectState();
  return next;
}

function applyReportProfileV1(profile) {
  const layoutState = ensureRendererLayoutStateV1();
  layoutState.reportOptions = getReportProfileOptionsV1(profile);
  persistProjectState();
  syncReportOptionsInputsFromStateV1();
}

function buildPdfProductionRoofsV1() {
  const roofs = Array.isArray(applicationState.production?.roofs) ? applicationState.production.roofs : [];
  return roofs.map((roof, index) => ({
    name: roof?.name || `Toiture ${index + 1}`,
    panelCount: Number(roof?.panelCount || 0),
    installedPowerKwp: Number(roof?.installedPowerKwp || 0),
    orientationLabel: formatStudyOrientationLabel(roof?.azimuthDeg),
    tiltLabel: formatStudyTiltLabel(roof?.tiltDeg)
  }));
}

function buildPdfReportSourceContextV1() {
  const quote = ensureQuoteState();
  calculateQuoteTotals(quote);
  const production = getProjectProductionSummary();
  const profitability = applicationState.profitability?.summary || {};
  const capture = getCurrentStudyImageV1() || {};
  const roofMeta = getStudyRepresentativeRoofMeta();
  const selectedInverter = getSelectedInverterForSingleLineDiagramV1();

  return {
    applicationState,
    layoutState: ensureRendererLayoutStateV1(),
    branding: {
      companyName: "SCTD INDUSTRIES",
      website: "www.installationpanneausolaire.fr",
      phone: "04 84 80 01 28",
      email: "sctd.pro@gmail.com",
      address: "699 Route des 4 Marronniers, 74800 Saint-Pierre-en-Faucigny",
      logoUrl: getOfficialLogoUrl()
    },
    client: ensureClientState(),
    quote,
    quoteValidityDate: getQuoteValidityDate(quote),
    production,
    profitability,
    profitabilityYearly: Array.isArray(applicationState.profitability?.yearly)
      ? applicationState.profitability.yearly
      : [],
    capture,
    roofMeta: {
      orientationLabel: formatStudyOrientationLabel(roofMeta.azimuthDeg),
      tiltLabel: formatStudyTiltLabel(roofMeta.tiltDeg)
    },
    inverter: selectedInverter,
    productionRoofs: buildPdfProductionRoofsV1(),
    cgvText: SCTD_CGV_2026_TEXT
  };
}

let pdfBridgeListenerBoundV1 = false;

function createPdfBridgeResponseV1(requestId, ok, payload = null, error = "") {
  return {
    type: "SCTD_PDF_BRIDGE_RESPONSE",
    requestId,
    ok,
    payload,
    error
  };
}

async function buildSctdPdfViewModelForBridgeV1(fixture = "") {
  if (fixture) {
    return buildSctdPdfViewModel(buildPdfFixtureReportDataV1(fixture), {
      documentType: fixture === "complete" ? "fixture-complete" : "fixture-incomplete",
      documentTitle: fixture === "complete" ? "TEST B DOSSIER COMPLET" : "TEST A DOSSIER VIDE"
    });
  }
  await ensureSingleLineDiagramForReportV1();
  return buildSctdPdfViewModel(buildPdfReportSourceContextV1(), {
    documentType: "full-report",
    documentTitle: "Étude photovoltaïque personnalisée"
  });
}

function buildPdfFixtureReportDataV1(fixture = "incomplete") {
  const tinyPng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wf2m2QAAAAASUVORK5CYII=";
  const nowIso = new Date().toISOString();

  if (fixture === "complete") {
    return {
      template: { version: "2.0.0", engine: "Chromium V2" },
      branding: {
        companyName: "SCTD INDUSTRIES",
        website: "www.installationpanneausolaire.fr",
        phone: "04 84 80 01 28",
        email: "sctd.pro@gmail.com",
        address: "699 Route des 4 Marronniers, 74800 Saint-Pierre-en-Faucigny",
        logoUrl: tinyPng
      },
      client: {
        fullName: "Jean Dupont",
        fullAddress: "12 rue des Lilas, 75015 Paris",
        phone: "06 12 34 56 78",
        email: "jean.dupont@email.fr"
      },
      project: {
        reference: "SCTD-TEST-B-20260730",
        date: "30/07/2026",
        installationType: "Photovoltaïque avec stockage",
        batteryLabel: "Avec batterie",
        installedPowerKwp: 6.3,
        inverterModel: "SUN2000-6KTL-L1"
      },
      layout: {
        roofCount: 2,
        panelCount: 14,
        installedPowerKwp: 6.3,
        studyImage: tinyPng,
        roofTable: [
          { roofLabel: "Toiture Sud", panelCount: 8, powerKwp: 3.6, orientation: "Sud", slope: "30%" },
          { roofLabel: "Toiture Ouest", panelCount: 6, powerKwp: 2.7, orientation: "Ouest", slope: "20%" }
        ]
      },
      production: {
        annualProductionKwh: 7420,
        installedPowerKwp: 6.3,
        specificYield: 1177.8,
        monthlyProductionKwh: [310, 420, 620, 740, 810, 860, 900, 870, 710, 560, 380, 240],
        autoconsumptionRatePercent: 62.5,
        assumptions: {
          lossesPercent: 14.2,
          priceEuroPerKwh: 0.24
        }
      },
      finance: {
        installationCostTtc: 14990,
        annualSavingEuro: 1680,
        monthlySavingEuro: 140,
        simplePaybackYears: 8.9,
        yearly: [
          { year: 1, annualCostBeforePv: 2900, annualCostAfterPv: 1220, annualSavingEuro: 1680, cumulativeSavings: 1680 },
          { year: 2, annualCostBeforePv: 2990, annualCostAfterPv: 1260, annualSavingEuro: 1730, cumulativeSavings: 3410 },
          { year: 3, annualCostBeforePv: 3080, annualCostAfterPv: 1300, annualSavingEuro: 1780, cumulativeSavings: 5190 }
        ]
      },
      quotation: {
        reference: "DEV-2026-071",
        date: "30/07/2026",
        validityDate: "30/09/2026",
        items: [
          { code: 1, designation: "Panneaux photovoltaïques 450Wc", quantity: 14, unit: "u", unitPriceHt: 180, vatRate: 10, totalHt: 2520 },
          { code: 2, designation: "Onduleur hybride 6kVA", quantity: 1, unit: "u", unitPriceHt: 1950, vatRate: 10, totalHt: 1950 },
          { code: 3, designation: "Option batterie 10kWh", quantity: 1, unit: "u", unitPriceHt: 4200, vatRate: 10, totalHt: 4200 }
        ],
        totals: { totalHt: 11200, totalVat: 1120, totalTtc: 12320, netPayableTtc: 12320 },
        payment: { deposit30: 3696, deposit50: 6160, deposit20: 2464 }
      },
      electricalDiagram: {
        pngDataUrl: tinyPng,
        generatedAt: nowIso,
        revision: 2
      },
      equipment: {
        panneaux: [{ title: "Panneau 450Wc", reference: "PV-450", quantity: 14, warranty: "25 ans", characteristics: "Monocristallin" }],
        onduleur: [{ title: "Onduleur 6kVA", reference: "INV-6K", quantity: 1, warranty: "10 ans", characteristics: "Hybride" }],
        batterie: [{ title: "Batterie 10kWh", reference: "BAT-10", quantity: 1, warranty: "10 ans", characteristics: "LiFePO4" }]
      },
      warranties: {
        panneaux: "25 ans",
        performance: "25 ans",
        onduleur: "10 ans",
        batterie: "10 ans",
        pose: "10 ans",
        assistance: "04 84 80 01 28"
      },
      terms: {
        cgvText: "Conditions générales de vente\n\nArticle 1 - Objet\n\nArticle 2 - Prix et paiement\n\nArticle 3 - Délais de réalisation.",
        annexes: ["Hypothèses de calcul", "Schéma unifilaire", "Fiches techniques"]
      },
      generatedAt: nowIso
    };
  }

  return {
    template: { version: "2.0.0", engine: "Chromium V2" },
    branding: {
      companyName: "SCTD INDUSTRIES",
      website: "www.installationpanneausolaire.fr",
      phone: "04 84 80 01 28",
      email: "sctd.pro@gmail.com",
      address: "699 Route des 4 Marronniers, 74800 Saint-Pierre-en-Faucigny",
      logoUrl: tinyPng
    },
    client: { fullName: "Client incomplet", fullAddress: "", phone: "", email: "" },
    project: { reference: "SCTD-TEST-A-20260730", date: "30/07/2026", installedPowerKwp: 0 },
    layout: { roofCount: 0, panelCount: 0, installedPowerKwp: 0, studyImage: "", roofTable: [] },
    production: { annualProductionKwh: 0, installedPowerKwp: 0, specificYield: 0, monthlyProductionKwh: Array(12).fill(0), autoconsumptionRatePercent: 0, assumptions: { lossesPercent: 0, priceEuroPerKwh: 0 } },
    finance: { installationCostTtc: 0, annualSavingEuro: 0, monthlySavingEuro: 0, simplePaybackYears: 0, yearly: [] },
    quotation: { reference: "DEV-TEST-A", date: "30/07/2026", validityDate: "-", items: [], totals: { totalHt: 0, totalVat: 0, totalTtc: 0, netPayableTtc: 0 }, payment: { deposit30: 0, deposit50: 0, deposit20: 0 } },
    electricalDiagram: { pngDataUrl: "", generatedAt: nowIso, revision: 1 },
    equipment: { panneaux: [], onduleur: [], batterie: [], protections: [], structure: [], accessoires: [] },
    warranties: { panneaux: "", performance: "", onduleur: "", batterie: "", pose: "", assistance: "" },
    terms: { cgvText: "", annexes: [] },
    generatedAt: nowIso
  };
}

function normalizeBridgeRegistryV1(registry = null) {
  if (!Array.isArray(registry) || registry.length === 0) {
    return normalizeSctdPdfModuleRegistry(getSctdPdfModuleRegistry());
  }
  return normalizeSctdPdfModuleRegistry(registry);
}

function normalizeHtmlBridgeRegistryV1(registry = null) {
  if (!Array.isArray(registry) || registry.length === 0) {
    return getSctdPdfModuleRegistry();
  }
  return normalizeSctdPdfModuleRegistry(registry);
}

function toSerializableBridgeRegistryV1(registry = []) {
  return registry.map((item) => ({
    id: item.id,
    label: item.label,
    enabled: item.enabled !== false,
    order: Number(item.order || 0)
  }));
}

function postBridgeResponseV1(sourceWindow, sourceOrigin, response) {
  if (!sourceWindow || typeof sourceWindow.postMessage !== "function") {
    return;
  }
  sourceWindow.postMessage(response, sourceOrigin || "*");
}

function bindPdfPreviewBridgeV1() {
  if (pdfBridgeListenerBoundV1) {
    return;
  }

  window.addEventListener("message", async (event) => {
    const message = event?.data;
    if (!message || message.type !== "SCTD_PDF_BRIDGE_REQUEST") {
      return;
    }

    const requestId = String(message.requestId || "");
    const action = String(message.action || "");

    try {
      if (action === "GET_MODULE_REGISTRY") {
        const registry = normalizeBridgeRegistryV1(message.registry);
        postBridgeResponseV1(event.source, event.origin, createPdfBridgeResponseV1(requestId, true, {
          registry: toSerializableBridgeRegistryV1(registry),
          defaultManifest: buildSctdPdfManifestFromRegistry(registry, "Etude photovoltaique SCTD")
        }));
        return;
      }

      if (action === "GET_HTML_PDF_REGISTRY") {
        const registry = normalizeHtmlBridgeRegistryV1(message.registry);
        postBridgeResponseV1(event.source, event.origin, createPdfBridgeResponseV1(requestId, true, {
          engine: getPreferredPdfEngine(),
          renderer: PDF_RENDERER,
          registry: toSerializableBridgeRegistryV1(registry)
        }));
        return;
      }

      if (action === "SET_PREFERRED_PDF_ENGINE") {
        setPreferredPdfEngine(String(message.engine || "chromium"));
        postBridgeResponseV1(event.source, event.origin, createPdfBridgeResponseV1(requestId, true, {
          engine: getPreferredPdfEngine()
        }));
        return;
      }

      if (action === "GET_HTML_PDF_VIEW_MODEL" || action === "GET_HTML_PDF_FIXTURE") {
        const viewModel = await buildSctdPdfViewModelForBridgeV1(action === "GET_HTML_PDF_FIXTURE" ? String(message.fixture || "incomplete") : "");
        postBridgeResponseV1(event.source, event.origin, createPdfBridgeResponseV1(requestId, true, {
          engine: getPreferredPdfEngine(),
          renderer: PDF_RENDERER,
          data: JSON.parse(JSON.stringify(viewModel))
        }));
        return;
      }

      const fixture = action === "GENERATE_FIXTURE_PREVIEW" || action === "DOWNLOAD_FIXTURE"
        ? String(message.fixture || "incomplete")
        : "";
      const viewModel = await buildSctdPdfViewModelForBridgeV1(fixture);

      if (action === "GENERATE_MANIFEST_PREVIEW" || action === "GENERATE_FIXTURE_PREVIEW") {
        const registry = normalizeBridgeRegistryV1(message.registry);
        const manifest = buildSctdPdfManifestFromRegistry(registry, message.documentTitle || "Etude photovoltaique SCTD");
        const html = await htmlPdfApiClientV2.renderHtml({
          output: "html",
          documentType: fixture ? `fixture-${fixture}` : "full-report",
          modules: manifest.modules,
          data: viewModel,
          manifest
        });
        postBridgeResponseV1(event.source, event.origin, createPdfBridgeResponseV1(requestId, true, {
          html,
          previewUrl: "",
          pageCount: manifest.modules.length,
          templateVersion: "2.0.0",
          generatedAt: new Date().toISOString(),
          estimatedBytes: html.length,
          modulesIncluded: manifest.modules,
          modulesSkipped: [],
          sectionsIncluded: manifest.modules,
          validation: {
            modules: manifest.modules.map((moduleId) => ({
              id: moduleId,
              validation: {
                dataState: viewModel?.modules?.[moduleId] === false ? "absent" : "complete"
              }
            }))
          }
        }));
        return;
      }

      if (action === "DOWNLOAD_MANIFEST" || action === "DOWNLOAD_FIXTURE") {
        const registry = normalizeBridgeRegistryV1(message.registry);
        const manifest = buildSctdPdfManifestFromRegistry(registry, message.documentTitle || "Etude photovoltaique SCTD");
        const blob = await htmlPdfApiClientV2.generatePdf({
          output: "pdf",
          documentType: fixture ? `fixture-${fixture}` : "full-report",
          modules: manifest.modules,
          data: viewModel,
          manifest
        });
        triggerPdfDownload(blob, buildPdfFileName(viewModel));
        postBridgeResponseV1(event.source, event.origin, createPdfBridgeResponseV1(requestId, true, {
          downloaded: true,
          manifest
        }));
        return;
      }

      if (action === "DOWNLOAD_MODULE") {
        const moduleId = String(message.moduleId || "");
        const registry = normalizeBridgeRegistryV1(message.registry).map((item) => ({
          ...item,
          enabled: item.id === moduleId
        }));
        const manifest = buildSctdPdfManifestFromRegistry(registry, message.documentTitle || moduleId || "Etude photovoltaique SCTD");
        const blob = await htmlPdfApiClientV2.generatePdf({
          output: "pdf",
          documentType: "module",
          moduleId,
          modules: manifest.modules,
          data: viewModel,
          manifest
        });
        triggerPdfDownload(blob, `${moduleId || "module"}.pdf`);
        postBridgeResponseV1(event.source, event.origin, createPdfBridgeResponseV1(requestId, true, {
          downloaded: true,
          moduleId
        }));
        return;
      }

      throw new Error(`Action de bridge non supportee: ${action}`);
    } catch (error) {
      postBridgeResponseV1(event.source, event.origin, createPdfBridgeResponseV1(requestId, false, null, error?.message || String(error)));
    }
  });

  pdfBridgeListenerBoundV1 = true;
}

function setPdfPreviewModalVisibilityV1(visible) {
  const modal = document.getElementById("pdf-report-preview-modal-v1");
  if (!modal) {
    return;
  }
  modal.hidden = !visible;
  modal.classList.toggle("is-hidden", !visible);
  modal.setAttribute("aria-hidden", visible ? "false" : "true");
}

function updatePdfPreviewMetaV1(payload = {}) {
  const meta = document.getElementById("pdf-report-preview-meta-v1");
  if (!meta) {
    return;
  }

  const kb = Number(payload.estimatedBytes || 0) / 1024;
  const sizeLabel = Number.isFinite(kb) ? `${kb.toFixed(1)} KB` : "-";
  const sections = Array.isArray(payload.sectionsIncluded) ? payload.sectionsIncluded.join(", ") : "-";
  const warnings = Array.isArray(payload.warnings) ? payload.warnings : [];

  meta.innerHTML = `
    <p><strong>Template PDF :</strong> ${payload.templateVersion || "-"}</p>
    <p><strong>Pages :</strong> ${payload.pageCount || 0}</p>
    <p><strong>Sections :</strong> ${sections}</p>
    <p><strong>Généré le :</strong> ${payload.generatedAt ? new Date(payload.generatedAt).toLocaleString("fr-FR") : "-"}</p>
    <p><strong>Taille :</strong> ${sizeLabel}</p>
    <p><strong>Avertissements :</strong> ${warnings.length > 0 ? warnings.join(" | ") : "Aucun"}</p>
  `;
}

function cleanupPdfPreviewStateV1() {
  if (pdfPreviewStateV1.url) {
    URL.revokeObjectURL(pdfPreviewStateV1.url);
  }
  pdfPreviewStateV1 = {
    url: "",
    pageCount: 0,
    templateVersion: "-",
    sectionsIncluded: [],
    estimatedBytes: 0,
    generatedAt: "",
    warnings: []
  };
}

async function generateProfessionalPdfPreviewV1() {
  syncReportOptionsStateFromInputsV1();
  await ensureSingleLineDiagramForReportV1();

  return pdfEngineV2.generate({
    sourceContext: buildPdfReportSourceContextV1(),
    requestedModules: ensureRendererLayoutStateV1().reportOptions || {},
    documentType: "full-report",
    documentTitle: "Étude photovoltaïque personnalisée",
    mode: "html"
  });
}

async function downloadProfessionalPdfReportV1() {
  await ensurePdfServerHealthV2();
  syncReportOptionsStateFromInputsV1();
  await ensureSingleLineDiagramForReportV1();

  const result = await pdfEngineV2.generate({
    sourceContext: buildPdfReportSourceContextV1(),
    requestedModules: ensureRendererLayoutStateV1().reportOptions || {},
    documentType: "full-report",
    documentTitle: "Étude photovoltaïque personnalisée",
    mode: "download",
    debug: true
  });

  setLayoutStatus(`Rapport PDF généré avec succès : ${result.filename}`, "success");
  window.alert(`Rapport PDF généré avec succès\n${result.filename}`);
  return result;
}

function closePdfReportPreviewV1() {
  setPdfPreviewModalVisibilityV1(false);
  const iframe = document.getElementById("pdf-report-preview-frame-v1");
  if (iframe) {
    iframe.src = "about:blank";
  }
  cleanupPdfPreviewStateV1();
}

function bindProfessionalPdfControlsV1() {
  syncReportOptionsInputsFromStateV1();

  Object.keys(getDefaultReportOptionsV1()).forEach((key) => {
    const checkbox = document.getElementById(getReportOptionInputIdV1(key));
    checkbox?.addEventListener("change", () => {
      syncReportOptionsStateFromInputsV1();
    });
  });

  document.getElementById("report-options-select-all-v1")?.addEventListener("click", () => {
    applyReportProfileV1("complete");
  });

  document.getElementById("report-options-clear-all-v1")?.addEventListener("click", () => {
    const layoutState = ensureRendererLayoutStateV1();
    layoutState.reportOptions = Object.fromEntries(Object.keys(getDefaultReportOptionsV1()).map((key) => [key, false]));
    persistProjectState();
    syncReportOptionsInputsFromStateV1();
  });

  document.getElementById("report-profile-commercial-v1")?.addEventListener("click", () => {
    applyReportProfileV1("commercial");
  });

  document.getElementById("report-profile-technical-v1")?.addEventListener("click", () => {
    applyReportProfileV1("technical");
  });

  document.getElementById("report-profile-complete-v1")?.addEventListener("click", () => {
    applyReportProfileV1("complete");
  });

  document.getElementById("report-download-pdf-v1")?.addEventListener("click", async () => {
    try {
      await downloadProfessionalPdfReportV1();
    } catch (error) {
      setLayoutStatus("Echec de génération PDF. Consultez les diagnostics serveur.", "error");
      window.alert(buildPdfUserErrorMessageV2(error, "Erreur téléchargement PDF"));
    }
  });
}

function buildRendererLayoutStateV1() {
  const validatedRoofs = getValidatedRoofs();
  const map = workspaceProvider?.map || layoutMapV11 || null;
  const roofs = validatedRoofs.map((roof) => {
    const points = normalizeRendererLatLngRing(roof?.points || roof?.pointsLatLng || roof?.latlngs || []);
    const panelsForRoof = getRoofPanelsForRendererV1(roof);
    const panels = panelsForRoof.map((panel) => {
      let panelPoints = normalizeRendererLatLngRing(panel?.latLngs || panel?.latLngCorners || panel?.geometry || panel?.polygon || panel?.points || []);

      if (panelPoints.length < 3 && map) {
        const localCorners = getPanelLocalCorners(panel);
        if (Array.isArray(localCorners) && localCorners.length >= 3) {
          try {
            panelPoints = normalizeRendererLatLngRing(localPolygonToLatLngPolygon(map, localCorners));
          } catch {
            panelPoints = [];
          }
        }
      }

      return {
        id: panel?.id || null,
        points: panelPoints
      };
    }).filter((panel) => panel.points.length >= 3);

    return {
      id: roof?.id || null,
      points,
      panels,
      azimuthDeg: roof?.azimuthDeg,
      slopePercent: roof?.slopePercent
    };
  }).filter((roof) => roof.points.length >= 3);

  const panels = roofs.flatMap((roof) => roof.panels);
  const projectSite = getProjectSiteAddress();
  const mapCenter = map?.getCenter?.();
  const anchor = Number.isFinite(Number(mapCenter?.lat)) && Number.isFinite(Number(mapCenter?.lng))
    ? { lat: Number(mapCenter.lat), lng: Number(mapCenter.lng) }
    : (Number.isFinite(Number(projectSite?.latitude)) && Number.isFinite(Number(projectSite?.longitude))
      ? { lat: Number(projectSite.latitude), lng: Number(projectSite.longitude) }
      : null);
  const mapZoom = map?.getZoom?.();
  const zoom = Number.isFinite(Number(mapZoom)) ? Number(mapZoom) : 20;
  const address = String(projectSite?.formattedAddress || applicationState.client?.confirmedAddress || "");
  const roofMeta = getRepresentativeOrientationAndSlopeV1(validatedRoofs);
  const baseLayer = buildRendererBaseLayerConfigV1();

  return {
    roofs,
    panels,
    captureAnchor: anchor,
    zoom,
    address,
    orientation: roofMeta.orientation,
    pente: roofMeta.pente,
    project: {
      id: getCurrentProjectId(),
      reference: applicationState.projectReference || null,
      baseLayer,
      logoUrl: getOfficialLogoUrl()
    }
  };
}

function syncStudyImageToLegacyCaptureV1(studyImage) {
  if (!studyImage?.dataUrl) {
    return;
  }

  const target = getLayoutCaptureTarget();
  const legacyPayload = {
    dataUrl: studyImage.dataUrl,
    mimeType: studyImage.mimeType || "image/png",
    width: studyImage.width,
    height: studyImage.height,
    createdAt: studyImage.createdAt || new Date().toISOString(),
    projectId: getCurrentProjectId(),
    projectReference: applicationState.projectReference || null,
    roofIds: target.roofIds,
    panelCount: target.panelCount,
    roofCount: target.roofCount,
    installedPowerKwp: target.installedPowerKwp,
    stale: false,
    warning: studyImage.warning || null,
    captureVersion: "study-renderer-v1"
  };

  applicationState.layoutCapture = legacyPayload;
  applicationState.productionLayoutImage = legacyPayload;
  window.layoutPreviewCaptureV41 = legacyPayload;
}

function getCurrentStudyImageV1() {
  const state = ensureRendererLayoutStateV1();
  if (state?.studyImage?.dataUrl) {
    return state.studyImage;
  }

  if (applicationState.layoutCapture?.dataUrl) {
    return {
      dataUrl: applicationState.layoutCapture.dataUrl,
      mimeType: applicationState.layoutCapture.mimeType || "image/png",
      width: applicationState.layoutCapture.width,
      height: applicationState.layoutCapture.height,
      createdAt: applicationState.layoutCapture.createdAt,
      warning: applicationState.layoutCapture.warning || null,
      captureVersion: applicationState.layoutCapture.captureVersion || "legacy",
      panelCount: Number(applicationState.layoutCapture.panelCount) || 0,
      roofCount: Number(applicationState.layoutCapture.roofCount) || 0,
      projectId: applicationState.layoutCapture.projectId || null
    };
  }

  return null;
}

async function generateStudyImageV1({ force = false } = {}) {
  const state = ensureRendererLayoutStateV1();
  if (!force && state.studyImage?.dataUrl && state.studyImageStale === false) {
    return state.studyImage;
  }

  const rendererInput = buildRendererLayoutStateV1();
  state.roofs = rendererInput.roofs;
  state.panels = rendererInput.panels;
  state.captureAnchor = rendererInput.captureAnchor;
  state.zoom = rendererInput.zoom;
  state.address = rendererInput.address;
  state.orientation = rendererInput.orientation;
  state.pente = rendererInput.pente;
  state.project = rendererInput.project;

  if (rendererInput.roofs.length === 0 || rendererInput.panels.length === 0) {
    throw new Error("Aucune implantation valide disponible pour générer l'image de l'étude.");
  }

  const result = await getStudyRendererV1().generate(rendererInput);
  state.studyImage = {
    ...result,
    panelCount: rendererInput.panels.length,
    roofCount: rendererInput.roofs.length,
    projectId: rendererInput.project?.id || null,
    captureVersion: "study-renderer-v1"
  };
  state.studyImageMeta = {
    roofCount: rendererInput.roofs.length,
    panelCount: rendererInput.panels.length,
    projectId: rendererInput.project?.id || null,
    captureVersion: "study-renderer-v1"
  };
  state.studyImageStale = false;

  syncStudyImageToLegacyCaptureV1(state.studyImage);
  persistProjectState();
  return state.studyImage;
}

function bindStudyImageGenerationButtonV1() {
  if (studyImageButtonBound) {
    return;
  }

  const button = document.getElementById("generate-study-image-button");
  if (!button) {
    return;
  }

  button.addEventListener("click", async () => {
    try {
      button.disabled = true;
      await generateStudyImageV1({ force: true });
      setLayoutStatus("Image d’étude générée avec StudyRendererV1.", "success");
      renderProductionLayoutImage();
      renderStudyReportPage?.();
    } catch (error) {
      setLayoutStatus(error?.message || "Impossible de générer l’image d’étude.", "error");
    } finally {
      button.disabled = false;
    }
  });

  studyImageButtonBound = true;
}

function resetLayoutV41State() {
  cancelManualPanelPlacement?.();
  cancelActivePanelDrag?.();
  finishBoxSelection?.();
  clearPanelDragPreview?.();

  clearPanelSelection?.();
  selectedPanelIds.clear();
  panels = [];
  activeRoofId = null;
  suppressNextMapClick = false;

  panelDragState = null;
  boxSelectionState = null;
  manualPanelPlacementState = null;

  roofPanelsPersistentStore.clear();
  pendingRoofsV41Payload = null;

  if (roofV41Manager?.deserialize) {
    roofV41Manager.deserialize({
      roofs: [],
      activeRoofId: null,
      drawing: false,
      editing: false
    });
  } else {
    layoutV41State?.clearRoofs?.();
  }

  panelV41Controller?.resetPointerInteraction?.();
  panelV41Renderer?.clear?.();
  roofV41Renderer?.clear?.();

  const layoutController = ensureLayoutV11Controller?.();
  const layoutState = layoutController?.getState?.();
  if (layoutState) {
    layoutState.roofs = [];
    layoutState.activeRoofId = null;
    layoutState.selectedPanelIds?.clear?.();
    layoutState.processedLayerIds?.clear?.();
    if (layoutState.drawing && typeof layoutState.drawing === "object") {
      layoutState.drawing.active = false;
      layoutState.drawing.type = null;
      layoutState.drawing.drawer = null;
    }
    layoutController.syncToLegacyState?.();
  }

  if (workspaceProvider?.state?.drawing) {
    workspaceProvider.state.drawing.roofPolygons = [];
    workspaceProvider.state.drawing.selectedRoofPolygonId = null;
    workspaceProvider.state.drawing.selectedPanelId = null;
    workspaceProvider.state.drawing.selectedPanelIds = [];
    workspaceProvider.state.drawing.currentPoints = [];
    workspaceProvider.state.drawing.currentVertex = null;
    workspaceProvider.state.drawing.liveAreaSquareMeters = 0;
    workspaceProvider.state.drawing.livePerimeterMeters = 0;
  }

  clearRenderedPanelLayers?.();
  workspaceProvider?.clearDrawingPreview?.();
  workspaceProvider?.renderDrawnObjects?.();
  workspaceProvider?.renderEditableHandles?.();
  workspaceProvider?.renderPanelLayouts?.();
  workspaceProvider?.renderRoofPolygons?.();

  processedRoofLayerIds.clear();

  applicationState.roofs = [];
  applicationState.activeRoofId = null;
  applicationState.roofValidated = false;
  applicationState.production = null;
  applicationState.productionStale = true;
  applicationState.profitability = null;
  applicationState.profitabilityStale = true;
  resetLayoutCaptureState();

  roofV41Controller?.updateToolbarUiTexts?.();
  panelV41Controller?.updateToolbarUiTexts?.();
  refreshProductionV41?.();
  updateLayoutStatistics?.();
  updateLocationAndLayoutActionsState?.();
  updateRoofValidationButtons?.();
  updateRoofEditingControls?.();
  updateRoofLayoutProgress?.();
  updateContinueToLayoutButton?.();

  persistProjectState?.();
  updateProjectSummary?.();
  setLayoutStatus?.("Calepinage réinitialisé: toitures et panneaux effacés pour ce projet.", "success");
}

function handleResetLayoutV41ButtonClick(event) {
  event?.preventDefault?.();
  event?.stopPropagation?.();

  const confirmed = window.confirm(
    "Réinitialiser le calepinage de ce projet ? Cette action efface toutes les toitures et tous les panneaux."
  );

  if (!confirmed) {
    return;
  }

  resetLayoutV41State();
}

function handleResetMapBeforeNewRoofButtonClick(event) {
  event?.preventDefault?.();
  event?.stopPropagation?.();

  const confirmed = window.confirm(
    "Réinitialiser la carte avant nouvelle toiture ? Cette action efface toutes les toitures et tous les panneaux du projet."
  );

  if (!confirmed) {
    return;
  }

  resetLayoutV41State();
  setLayoutStatus?.("Carte réinitialisée. Vous pouvez tracer une nouvelle toiture.", "success");
}

function latLngToPlanarMeters(latLng, originLat) {
  const earthRadius = 6378137;
  const x = (latLng.lng * Math.PI / 180) * earthRadius * Math.cos(originLat * Math.PI / 180);
  const y = (latLng.lat * Math.PI / 180) * earthRadius;
  return { x, y };
}

function planarMetersToLatLng(point, originLat) {
  const earthRadius = 6378137;
  const lat = (point.y / earthRadius) * (180 / Math.PI);
  const lng = (point.x / (earthRadius * Math.cos(originLat * Math.PI / 180))) * (180 / Math.PI);
  return { lat, lng };
}

function pointInPolygonXY(point, polygon) {
  if (!Array.isArray(polygon) || polygon.length < 3) {
    return false;
  }

  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;
    const intersects = ((yi > point.y) !== (yj > point.y))
      && (point.x < ((xj - xi) * (point.y - yi)) / ((yj - yi) || Number.EPSILON) + xi);
    if (intersects) {
      inside = !inside;
    }
  }
  return inside;
}

function pointOnSegmentWithToleranceXY(point, start, end, tolerance = 1e-6) {
  const cross = ((end.y - start.y) * (point.x - start.x)) - ((end.x - start.x) * (point.y - start.y));
  if (Math.abs(cross) > tolerance) {
    return false;
  }

  const dot = ((point.x - start.x) * (end.x - start.x)) + ((point.y - start.y) * (end.y - start.y));
  if (dot < -tolerance) {
    return false;
  }

  const squaredLength = ((end.x - start.x) ** 2) + ((end.y - start.y) ** 2);
  if (dot - squaredLength > tolerance) {
    return false;
  }

  return true;
}

function pointInPolygonInclusiveXY(point, polygon) {
  if (!Array.isArray(polygon) || polygon.length < 3) {
    return false;
  }

  for (let i = 0; i < polygon.length; i += 1) {
    const start = polygon[i];
    const end = polygon[(i + 1) % polygon.length];
    if (pointOnSegmentWithToleranceXY(point, start, end)) {
      return true;
    }
  }

  return pointInPolygonXY(point, polygon);
}

function orientationXY(a, b, c) {
  const value = (b.y - a.y) * (c.x - b.x) - (b.x - a.x) * (c.y - b.y);
  if (Math.abs(value) < 1e-9) {
    return 0;
  }
  return value > 0 ? 1 : 2;
}

function onSegmentXY(a, b, c) {
  return b.x <= Math.max(a.x, c.x)
    && b.x >= Math.min(a.x, c.x)
    && b.y <= Math.max(a.y, c.y)
    && b.y >= Math.min(a.y, c.y);
}

function segmentsIntersectXY(a1, a2, b1, b2) {
  const o1 = orientationXY(a1, a2, b1);
  const o2 = orientationXY(a1, a2, b2);
  const o3 = orientationXY(b1, b2, a1);
  const o4 = orientationXY(b1, b2, a2);

  if (o1 !== o2 && o3 !== o4) {
    return true;
  }

  if (o1 === 0 && onSegmentXY(a1, b1, a2)) {
    return true;
  }
  if (o2 === 0 && onSegmentXY(a1, b2, a2)) {
    return true;
  }
  if (o3 === 0 && onSegmentXY(b1, a1, b2)) {
    return true;
  }
  if (o4 === 0 && onSegmentXY(b1, a2, b2)) {
    return true;
  }

  return false;
}

function polygonsIntersectXY(firstPolygon, secondPolygon) {
  if (!Array.isArray(firstPolygon) || !Array.isArray(secondPolygon) || firstPolygon.length < 3 || secondPolygon.length < 3) {
    return false;
  }

  for (let i = 0; i < firstPolygon.length; i += 1) {
    const a1 = firstPolygon[i];
    const a2 = firstPolygon[(i + 1) % firstPolygon.length];
    for (let j = 0; j < secondPolygon.length; j += 1) {
      const b1 = secondPolygon[j];
      const b2 = secondPolygon[(j + 1) % secondPolygon.length];
      if (segmentsIntersectXY(a1, a2, b1, b2)) {
        return true;
      }
    }
  }

  if (pointInPolygonXY(firstPolygon[0], secondPolygon)) {
    return true;
  }
  if (pointInPolygonXY(secondPolygon[0], firstPolygon)) {
    return true;
  }

  return false;
}

function rectangleCornersXY(x, y, width, height) {
  return [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height }
  ];
}

function polygonBoundsXY(polygon) {
  const xs = polygon.map((point) => point.x);
  const ys = polygon.map((point) => point.y);
  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys)
  };
}

function destinationLatLng(origin, bearingDeg, distanceMeters) {
  const earthRadius = 6378137;
  const bearingRad = bearingDeg * (Math.PI / 180);
  const lat1 = origin.lat * (Math.PI / 180);
  const lon1 = origin.lng * (Math.PI / 180);
  const angularDistance = distanceMeters / earthRadius;

  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(angularDistance)
    + Math.cos(lat1) * Math.sin(angularDistance) * Math.cos(bearingRad)
  );
  const lon2 = lon1 + Math.atan2(
    Math.sin(bearingRad) * Math.sin(angularDistance) * Math.cos(lat1),
    Math.cos(angularDistance) - Math.sin(lat1) * Math.sin(lat2)
  );

  return window.L.latLng(lat2 * (180 / Math.PI), lon2 * (180 / Math.PI));
}

class PanelLayoutEngine {
  constructor(mapAccessor = null) {
    this.mapAccessor = mapAccessor;
  }

  setMapAccessor(mapAccessor) {
    this.mapAccessor = mapAccessor;
  }

  getMap() {
    return typeof this.mapAccessor === "function" ? this.mapAccessor() : this.mapAccessor;
  }

  createPanel(payload) {
    const panel = createPanelModel({
      id: payload.id,
      center: payload.center || { x: payload.x, y: payload.y },
      width: payload.width,
      height: payload.height,
      angle: payload.rotation || payload.angle || 0,
      orientation: payload.orientation || PANEL_ORIENTATION.PORTRAIT,
      row: payload.row,
      column: payload.column,
      selected: Boolean(payload.selected),
      valid: payload.valid !== false,
      layer: payload.layer || null,
      latLngCorners: payload.latLngCorners || []
    });
    panel.x = panel.center.x;
    panel.y = panel.center.y;
    panel.rotation = panel.angle;
    return panel;
  }

  createPanelLayout(payload) {
    return {
      roofPolygonId: payload.roofPolygonId,
      panels: payload.panels,
      panelCount: payload.panelCount,
      installedPower: payload.installedPower,
      usedArea: payload.usedArea,
      remainingArea: payload.remainingArea,
      orientation: payload.orientation,
      panelWidth: payload.panelWidth,
      panelHeight: payload.panelHeight,
      horizontalGap: payload.horizontalGap,
      verticalGap: payload.verticalGap,
      edgeSetback: payload.edgeSetback,
      powerPerPanelKw: payload.powerPerPanelKw,
      occupancyRate: payload.occupancyRate || 0,
      excludedByObstacles: payload.excludedByObstacles || 0,
      startOffsetX: payload.startOffsetX || 0,
      startOffsetY: payload.startOffsetY || 0,
      angle: Number.isFinite(payload.angle) ? payload.angle : 0
    };
  }

  createLayoutOptimizationResult(payload) {
    return {
      orientation: payload.orientation,
      panels: payload.panels,
      panelCount: payload.panelCount,
      installedPower: payload.installedPower,
      usedArea: payload.usedArea,
      occupancyRate: payload.occupancyRate,
      excludedByObstacles: payload.excludedByObstacles,
      startOffsetX: payload.startOffsetX || 0,
      startOffsetY: payload.startOffsetY || 0,
      angle: Number.isFinite(payload.angle) ? payload.angle : 0
    };
  }

  compareLayoutCandidates(currentBest, candidate) {
    if (!currentBest) {
      return candidate;
    }
    if (candidate.panelCount > currentBest.panelCount) {
      return candidate;
    }
    if (candidate.panelCount < currentBest.panelCount) {
      return currentBest;
    }
    if (candidate.installedPower > currentBest.installedPower) {
      return candidate;
    }
    if (candidate.installedPower < currentBest.installedPower) {
      return currentBest;
    }
    if (candidate.usedArea > currentBest.usedArea) {
      return candidate;
    }
    return currentBest;
  }

  buildOffsetCandidates(step) {
    const safeStep = Number.isFinite(step) && step > 0 ? step : 1;
    return [0, 0.25, 0.5, 0.75].map((factor) => factor * safeStep);
  }

  createEngine(roofPolygon, config) {
    const map = this.getMap();
    const roofLocalPolygon = map ? latLngPolygonToLocalPolygon(map, roofPolygon.points) : [];
    const obstaclePolygons = [
      ...(Array.isArray(roofPolygon.obstacles) ? roofPolygon.obstacles : []),
      ...(Array.isArray(config.forbiddenZones) ? config.forbiddenZones : [])
    ].map((zone) => latLngPolygonToLocalPolygon(map, zone.points || []));

    return new LayoutEngine({
      map,
      roofPolygon: roofLocalPolygon,
      obstacles: obstaclePolygons,
      panelProfile: DEFAULT_PANEL_PROFILE,
      panelWidth: config.panelWidth,
      panelHeight: config.panelHeight,
      horizontalGap: config.horizontalGap,
      verticalGap: config.verticalGap,
      margin: config.edgeSetback,
      orientation: config.orientation,
      angle: Number.isFinite(config.angle) ? config.angle : getEdgeAngle(getRoofReferenceEdge(roofLocalPolygon)),
      referenceEdgeIndex: Number.isFinite(config.referenceEdgeIndex) ? config.referenceEdgeIndex : null
    });
  }

  generateLayout(roofPolygon, config) {
    const map = this.getMap();
    if (!map || !roofPolygon || !Array.isArray(roofPolygon.points) || roofPolygon.points.length < 3) {
      return this.createPanelLayout({
        roofPolygonId: roofPolygon ? roofPolygon.id : null,
        panels: [],
        panelCount: 0,
        installedPower: 0,
        usedArea: 0,
        remainingArea: 0,
        orientation: config.orientation,
        panelWidth: config.panelWidth,
        panelHeight: config.panelHeight,
        horizontalGap: config.horizontalGap,
        verticalGap: config.verticalGap,
        edgeSetback: config.edgeSetback,
        powerPerPanelKw: config.powerPerPanelKw,
        occupancyRate: 0,
        excludedByObstacles: 0,
        startOffsetX: config.startOffsetX || 0,
        startOffsetY: config.startOffsetY || 0,
        angle: Number.isFinite(config.angle) ? config.angle : 0
      });
    }
    const engine = this.createEngine(roofPolygon, config);
    const offsetX = Number.isFinite(config.startOffsetX) ? config.startOffsetX : 0;
    const offsetY = Number.isFinite(config.startOffsetY) ? config.startOffsetY : 0;
    const enginePanels = engine.generateLayout({
      offsetX,
      offsetY,
      targetPanelCount: Number.isFinite(config.targetPanelCount) ? config.targetPanelCount : null,
      stopWhenTargetReached: true,
      preferCompactLayout: true
    });
    const roofLocalPolygon = latLngPolygonToLocalPolygon(map, roofPolygon.points);
    const insetRoofPolygon = getInsetRoofPolygon(roofLocalPolygon, config.edgeSetback || 0);
    const exclusionPolygons = [
      ...(Array.isArray(roofPolygon.obstacles) ? roofPolygon.obstacles : []),
      ...(Array.isArray(config.forbiddenZones) ? config.forbiddenZones : [])
    ].map((zone) => latLngPolygonToLocalPolygon(map, zone.points || []));
    const roofArea = polygonArea(roofLocalPolygon);
    const panels = enginePanels.map((panel, panelIndex) => {
      const panelCorners = getPanelCorners(panel);
      const latLngCorners = localPolygonToLatLngPolygon(map, panelCorners);
      const normalized = this.createPanel({
        ...panel,
        id: `panel-${roofPolygon.id}-${panelIndex + 1}`,
        center: panel.center,
        x: panel.center.x,
        y: panel.center.y,
        rotation: panel.angle,
        latLngCorners,
        valid: validatePanelPlacement(panel, {
          roofPolygon: roofLocalPolygon,
          insetRoofPolygon,
          obstacles: exclusionPolygons,
          panels: enginePanels,
          ignoredPanelId: panel.id
        })
      });
      normalized.row = panel.row;
      normalized.column = panel.column;
      normalized.orientation = panel.orientation;
      normalized.angle = panel.angle;
      return normalized;
    });

    const panelArea = (config.panelWidth || 0) * (config.panelHeight || 0);
    const usedArea = panels.length * panelArea;
    const occupancyRate = roofArea > 0 ? Math.min((usedArea / roofArea) * 100, 100) : 0;
    return this.createPanelLayout({
      roofPolygonId: roofPolygon.id,
      panels,
      panelCount: panels.length,
      installedPower: panels.length * config.powerPerPanelKw,
      usedArea,
      remainingArea: Math.max(roofPolygon.area - usedArea, 0),
      orientation: config.orientation,
      panelWidth: config.panelWidth,
      panelHeight: config.panelHeight,
      horizontalGap: config.horizontalGap,
      verticalGap: config.verticalGap,
      edgeSetback: config.edgeSetback,
      powerPerPanelKw: config.powerPerPanelKw,
      occupancyRate,
      excludedByObstacles: exclusionPolygons.length,
      startOffsetX: offsetX,
      startOffsetY: offsetY,
      angle: engine.getReferenceAngle()
    });
  }

  optimizeLayout(roofPolygon, config) {
    const engine = this.createEngine(roofPolygon, config);
    const bestLayout = optimizeLayout(engine, {
      horizontalStep: config.panelWidth + config.horizontalGap,
      verticalStep: config.panelHeight + config.verticalGap,
      targetPanelCount: Number.isFinite(config.targetPanelCount) ? config.targetPanelCount : null
    }) || {
      panels: this.generateLayout(roofPolygon, config).panels,
      panelCount: 0,
      installedPower: 0,
      usedArea: 0,
      occupancyRate: 0,
      excludedByObstacles: 0,
      offsetX: 0,
      offsetY: 0,
      angle: engine.getReferenceAngle()
    };
    return this.createLayoutOptimizationResult({
      orientation: config.orientation,
      panels: bestLayout.panels,
      panelCount: bestLayout.panelCount,
      installedPower: bestLayout.installedPower,
      usedArea: bestLayout.usedArea,
      occupancyRate: bestLayout.occupancyRate,
      excludedByObstacles: bestLayout.excludedByObstacles || 0,
      startOffsetX: bestLayout.offsetX,
      startOffsetY: bestLayout.offsetY,
      angle: bestLayout.angle
    });
  }

  realignExistingPanels(roofPolygon, config, existingPanels) {
    const engine = this.createEngine(roofPolygon, config);
    return engine.realignExistingPanels(existingPanels || []);
  }
}

function computePolygonAreaSquareMeters(points) {
  if (!Array.isArray(points) || points.length < 3) {
    return 0;
  }

  const originLat = points[0].lat;
  const projected = points.map((point) => latLngToPlanarMeters(point, originLat));
  let twiceArea = 0;
  for (let index = 0; index < projected.length; index += 1) {
    const current = projected[index];
    const next = projected[(index + 1) % projected.length];
    twiceArea += (current.x * next.y) - (next.x * current.y);
  }
  return Math.abs(twiceArea / 2);
}

function computePerimeterMeters(points, map) {
  if (!Array.isArray(points) || points.length < 2 || !map) {
    return 0;
  }

  let perimeter = 0;
  for (let index = 1; index < points.length; index += 1) {
    perimeter += map.distance(points[index - 1], points[index]);
  }
  perimeter += map.distance(points[points.length - 1], points[0]);
  return perimeter;
}

function computePolygonOrientation(points) {
  if (!Array.isArray(points) || points.length < 2) {
    return 0;
  }

  let longestDistance = 0;
  let orientation = 0;
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const current = points[index];
    const deltaLat = current.lat - previous.lat;
    const deltaLng = current.lng - previous.lng;
    const distance = Math.hypot(deltaLat, deltaLng);
    if (distance > longestDistance) {
      longestDistance = distance;
      orientation = Math.atan2(deltaLng, deltaLat) * (180 / Math.PI);
    }
  }

  if (orientation < 0) {
    orientation += 360;
  }
  return orientation;
}

function getGoogleMapsApiKey() {
  if (window.__APP_CONFIG__ && typeof window.__APP_CONFIG__.googleMapsApiKey === "string") {
    return window.__APP_CONFIG__.googleMapsApiKey.trim();
  }
  return "";
}

let googleMapsLoaderPromise = null;

function loadGoogleMapsApi() {
  if (window.google && window.google.maps) {
    return Promise.resolve(window.google.maps);
  }

  if (googleMapsLoaderPromise) {
    return googleMapsLoaderPromise;
  }

  const apiKey = getGoogleMapsApiKey();
  if (!apiKey) {
    return Promise.reject(new Error("Clé Google Maps manquante. Renseignez window.__APP_CONFIG__.googleMapsApiKey."));
  }

  googleMapsLoaderPromise = new Promise((resolve, reject) => {
    const existing = document.getElementById(GOOGLE_MAPS_SCRIPT_ID);
    if (existing) {
      existing.addEventListener("load", () => resolve(window.google.maps));
      existing.addEventListener("error", () => reject(new Error("Chargement Google Maps impossible.")));
      return;
    }

    const script = document.createElement("script");
    script.id = GOOGLE_MAPS_SCRIPT_ID;
    script.async = true;
    script.defer = true;
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&v=weekly`;
    script.addEventListener("load", () => resolve(window.google.maps));
    script.addEventListener("error", () => reject(new Error("Chargement Google Maps impossible.")));
    document.head.appendChild(script);
  });

  return googleMapsLoaderPromise;
}

function getV11MapOptions() {
  return {
    zoomControl: true,
    attributionControl: true,
    doubleClickZoom: true,
    scrollWheelZoom: true,
    preferCanvas: false,
    maxZoom: 22
  };
}

function getSatelliteTileUrl() {
  return "https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&TILEMATRIXSET=PM&FORMAT=image/jpeg&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}";
}

function getSatelliteAttribution() {
  return '&copy; <a href="https://geoservices.ign.fr/">IGN</a>';
}

function createIgnOrthophotoLayer() {
  return window.L.tileLayer(getSatelliteTileUrl(), {
    maxZoom: 22,
    maxNativeZoom: 19,
    attribution: getSatelliteAttribution()
  });
}

function createV11FallbackOsmLayer() {
  return window.L.tileLayer(
    "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
    {
      maxNativeZoom: 19,
      maxZoom: 22,
      attribution: "&copy; OpenStreetMap contributors"
    }
  );
}

function assertLeafletAvailable() {
  if (typeof window.L === "undefined" || typeof window.L.map !== "function") {
    throw new Error("Leaflet n’est pas chargé.");
  }
}

function destroyExistingLayoutMapV11() {
  if (layoutMapV11) {
    layoutMapV11.off();
    layoutMapV11.remove();
    layoutMapV11 = null;
  }

  const container = document.getElementById("layout-map-v11");
  if (container && container._leaflet_id) {
    delete container._leaflet_id;
  }

  projectSiteMarker = null;
  Object.keys(v11BaseLayers).forEach((key) => {
    v11BaseLayers[key] = null;
  });
  v11TileErrorCount = 0;
  v11BaseLayersInstalled = false;
  v11MapEventsInstalled = false;
}

function normalizeV11LayerKey(layerKey) {
  if (layerKey === "ignOrthophoto") {
    return "ignOrtho";
  }
  return layerKey;
}

function getLayoutV11State() {
  return ensureLayoutV11Controller()?.getState?.() ?? null;
}

function handleV11TileError(event) {
  v11TileErrorCount += 1;
  console.warn("[V11 TILE ERROR]", {
    count: v11TileErrorCount,
    activeBaseLayer: getLayoutV11State()?.activeBaseLayer ?? null,
    tileUrl: event?.tile?.src ?? null
  });
}

function initializeV11BaseLayerRegistry() {
  assertLeafletAvailable();

  if (!v11BaseLayers.osm) {
    v11BaseLayers.osm = createV11FallbackOsmLayer();
  }
  if (!v11BaseLayers.ignPlan) {
    v11BaseLayers.ignPlan = MAP_LAYERS.ignPlan?.createTileLayer?.(window.L) ?? null;
  }
  if (!v11BaseLayers.ignOrtho) {
    v11BaseLayers.ignOrtho = createIgnOrthophotoLayer();
  }
  if (!v11BaseLayers.cadastre) {
    v11BaseLayers.cadastre = MAP_LAYERS.cadastre?.createTileLayer?.(window.L) ?? null;
  }

  Object.values(v11BaseLayers)
    .filter((layer) => Boolean(layer?.on))
    .forEach((layer) => {
      layer.off?.("tileerror", handleV11TileError);
      layer.on?.("tileerror", handleV11TileError);
    });
}

function activateV11FallbackLayer() {
  if (!layoutMapV11) {
    return false;
  }

  if (!v11BaseLayers.osm) {
    v11BaseLayers.osm = createV11FallbackOsmLayer();
  }

  v11BaseLayers.osm.addTo(layoutMapV11);

  const state = getLayoutV11State();
  if (state) {
    state.activeBaseLayer = "osm";
  }

  setLayoutStatus(
    "Le fond satellite est indisponible. OpenStreetMap est utilisé temporairement.",
    "warning"
  );

  return true;
}

function activateV11BaseLayer(layerKey) {
  const perfToken = startPerfMeasure("v40.layer.switch");
  if (!layoutMapV11) {
    endPerfMeasure("v40.layer.switch", perfToken, { ok: false, reason: "no-map", layerKey });
    return false;
  }

  const normalizedLayerKey = normalizeV11LayerKey(layerKey);
  v11TileErrorCount = 0;

  Object.values(v11BaseLayers)
    .filter(Boolean)
    .forEach((layer) => {
      if (layoutMapV11.hasLayer(layer)) {
        layoutMapV11.removeLayer(layer);
      }
    });

  const requestedLayer = v11BaseLayers[normalizedLayerKey];
  if (!requestedLayer) {
    if (normalizedLayerKey === "googleSatellite" || normalizedLayerKey === "appleSatellite") {
      const state = getLayoutV11State();
      const fallbackLayer = state?.activeBaseLayer || "osm";
      const fallbackInputValue = fallbackLayer === "ignOrtho" ? "ignOrthophoto" : fallbackLayer;
      const fallbackInput = document.querySelector(`input[name="cartography-layer"][value="${fallbackInputValue}"]`);
      if (fallbackInput) {
        fallbackInput.checked = true;
      }
      syncMapLayerButtonsActiveState(fallbackInputValue);
      setLayoutStatus(
        `${normalizedLayerKey === "googleSatellite" ? "Google Satellite" : "Apple Satellite"} indisponible dans ce mode. La couche actuelle est conservée.`,
        "info"
      );
      endPerfMeasure("v40.layer.switch", perfToken, { ok: false, reason: "unavailable-layer", layerKey: normalizedLayerKey });
      return false;
    }

    console.error("[V11 BASE LAYER] Couche introuvable :", normalizedLayerKey);
    endPerfMeasure("v40.layer.switch", perfToken, { ok: false, reason: "missing-layer", layerKey: normalizedLayerKey });
    return false;
  }

  requestedLayer.addTo(layoutMapV11);

  const providerLabel = {
    osm: "OpenStreetMap",
    ignPlan: "Plan IGN",
    ignOrtho: "Orthophoto IGN",
    cadastre: "Cadastre",
    googleSatellite: "Google Satellite",
    appleSatellite: "Apple Satellite"
  }[normalizedLayerKey] || "OpenStreetMap";

  const providerElement = document.getElementById("active-map-provider");
  if (providerElement) {
    providerElement.textContent = providerLabel;
  }

  const chip = document.querySelector(".map-provider-chip");
  if (chip) {
    chip.textContent = `Fournisseur actif : ${providerLabel}`;
  }

  syncMapLayerButtonsActiveState(layerKey);

  const state = getLayoutV11State();
  if (state) {
    state.activeBaseLayer = normalizedLayerKey;
  }

  endPerfMeasure("v40.layer.switch", perfToken, { ok: true, layerKey: normalizedLayerKey });

  return true;
}

function ensureLayoutMapV11() {
  const container = document.getElementById("layout-map-v11");
  if (!container) {
    console.error("[V11 MAP] Conteneur absent.");
    return null;
  }

  if (layoutMapV11) {
    return layoutMapV11;
  }

  if (container._leaflet_id) {
    console.warn("[V11 MAP] Ancienne instance détectée, nettoyage.");
    delete container._leaflet_id;
  }

  layoutMapV11 = window.L.map(container, getV11MapOptions());
  layoutMapV11.setView(
    [DEFAULT_MAP_CENTER_FRANCE.latitude, DEFAULT_MAP_CENTER_FRANCE.longitude],
    DEFAULT_MAP_CENTER_FRANCE.zoom,
    { animate: false }
  );
  return layoutMapV11;
}

function installV11BaseLayers() {
  if (!layoutMapV11) {
    return false;
  }

  if (!v11BaseLayersInstalled) {
    initializeV11BaseLayerRegistry();
    v11BaseLayersInstalled = true;
  }

  const selectedLayerInput = document.querySelector('input[name="cartography-layer"]:checked');
  const selectedLayer = normalizeV11LayerKey(selectedLayerInput?.value || "ignOrthophoto");
  return activateV11BaseLayer(selectedLayer || "ignOrtho");
}

function installV11MapEvents() {
  if (!layoutMapV11 || v11MapEventsInstalled) {
    return false;
  }

  installRoofDrawEvents();

  document.querySelectorAll('input[name="cartography-layer"]').forEach((input) => {
    input.addEventListener("change", () => {
      if (!input.checked) {
        return;
      }
      activateV11BaseLayer(input.value);
      refreshV11MapSize();
    });
  });

  document.querySelectorAll(".map-layer-button").forEach((button) => {
    button.addEventListener("click", () => {
      const layer = button.dataset.layer;
      if (!layer) {
        return;
      }

      const input = document.querySelector(`input[name="cartography-layer"][value="${layer}"]`);
      if (input) {
        input.checked = true;
        input.dispatchEvent(new Event("change", { bubbles: true }));
      } else {
        activateV11BaseLayer(layer);
        refreshV11MapSize();
      }
    });
  });

  window.addEventListener("resize", () => {
    refreshV11MapSize();
  });

  document.querySelectorAll(".layout-map-options-toolbar").forEach((detailsElement) => {
    detailsElement.addEventListener("toggle", () => {
      refreshV11MapSize();
    });
  });

  document.getElementById("layout-toggle-panel")?.addEventListener("click", () => {
    refreshV11MapSize();
  });

  v11MapEventsInstalled = true;
  return true;
}

function installV11MapResizeObserver() {
  const container = document.getElementById("layout-map-v11");
  if (!container || typeof ResizeObserver === "undefined") {
    return;
  }

  layoutMapResizeObserver?.disconnect();
  layoutMapResizeObserver = new ResizeObserver(() => {
    refreshMapV11Size();
  });
  layoutMapResizeObserver.observe(container);
}

function toggleV11MapExpanded() {
  const mapColumn = document.querySelector(".layout-map-column-v11");
  const button = document.getElementById("toggle-layout-map-height-button");

  if (!mapColumn) {
    return;
  }

  const expanded = mapColumn.classList.toggle("is-expanded");
  if (button) {
    button.textContent = expanded ? "Réduire la carte" : "Agrandir la carte";
  }

  refreshV11MapSize();
}

function waitForMapContainerSize() {
  return new Promise((resolve) => {
    const mapElement = document.querySelector("#layout-map-v11");

    console.info("[MAP_V11] dimensions", {
      exists: Boolean(mapElement),
      clientWidth: mapElement?.clientWidth ?? null,
      clientHeight: mapElement?.clientHeight ?? null,
      offsetWidth: mapElement?.offsetWidth ?? null,
      offsetHeight: mapElement?.offsetHeight ?? null,
      rect: mapElement?.getBoundingClientRect?.() ?? null,
      display: mapElement
        ? getComputedStyle(mapElement).display
        : null,
      visibility: mapElement
        ? getComputedStyle(mapElement).visibility
        : null
    });

    let currentNode = mapElement;
    while (currentNode) {
      const rect = currentNode.getBoundingClientRect();
      const style = getComputedStyle(currentNode);

      console.info("[MAP_V11] parent", {
        tag: currentNode.tagName,
        id: currentNode.id,
        className: currentNode.className,
        width: rect.width,
        height: rect.height,
        display: style.display,
        visibility: style.visibility,
        position: style.position
      });

      currentNode = currentNode.parentElement;
    }

    function waitForValidMapSize(element, callback, attempts = 30) {
      if (!element) {
        console.error("[MAP_V11] container missing");
        callback(false);
        return;
      }

      const rect = element.getBoundingClientRect();

      if (rect.width > 0 && rect.height > 0) {
        callback(true);
      return;
    }

      if (attempts <= 0) {
        console.error("[MAP_V11] invalid dimensions", {
          width: rect.width,
          height: rect.height
        });
        callback(false);
        return;
      }

      requestAnimationFrame(() => {
        waitForValidMapSize(element, callback, attempts - 1);
      });
    }

    waitForValidMapSize(mapElement, resolve);
  });
}

async function refreshV11MapSize() {
  if (!getMapV11Instance()) {
    return false;
  }

  await waitForNextFrame();
  await waitForNextFrame();

  return refreshMapV11Size();
}

async function initializeLayoutMapV11() {
  assertLeafletAvailable();

  const container = document.getElementById("layout-map-v11");
  if (!container) {
    throw new Error("Le conteneur de la carte V11 est introuvable.");
  }

  const computedStyle = window.getComputedStyle(container);
  const rect = container.getBoundingClientRect();
  if (computedStyle.display === "none" || rect.height < 100 || rect.width < 100) {
    console.warn("[V11 MAP] Conteneur masqué ou sans hauteur.", {
      display: computedStyle.display,
      height: rect.height,
      width: rect.width
    });
  }

  const map = ensureLayoutMapV11();
  if (!map) {
    return false;
  }

  initializeV11BaseLayerRegistry();
  installV11BaseLayers();
  installV11MapEvents();
  installV11MapResizeObserver();
  await refreshV11MapSize();

  await positionLayoutMapOnCurrentSite();
  await refreshV11MapSize();

  return true;
}

function renderV11Roofs() {
  workspaceProvider?.renderRoofPolygons?.();
}

function useRoofV41Engine() {
  return window.SCTD_USE_ROOF_V41 === true;
}

function usePanelV41Engine() {
  return window.SCTD_USE_PANEL_V41 === true;
}

function getOfficialPanelsV41() {
  if (!usePanelV41Engine()) {
    return [];
  }

  const directPanels = Array.isArray(layoutV41State?.state?.panels)
    ? layoutV41State.state.panels.filter((panel) => panel && panel.deleted !== true && panel.id)
    : [];

  if (directPanels.length > 0) {
    return directPanels;
  }

  const roofs = Array.isArray(layoutV41State?.state?.roofs) ? layoutV41State.state.roofs : [];
  return roofs.flatMap((roof) => {
    const roofPanels = Array.isArray(roof?.panels) ? roof.panels : [];
    return roofPanels.filter((panel) => panel && panel.deleted !== true && panel.id);
  });
}

function getOfficialPanelCountV41() {
  return getOfficialPanelsV41().length;
}

function getActiveV41RoofRecord() {
  const manager = roofV41Manager || window.__SCTD_ROOF_V41__?.manager;
  const stateStore = window.__SCTD_ROOF_V41__?.state;

  const active = manager?.getActiveRoof?.();
  if (active) {
    return active;
  }

  const roofs = Array.isArray(stateStore?.state?.roofs) ? stateStore.state.roofs : [];
  if (!roofs.length) {
    return null;
  }

  if (roofs.length === 1) {
    manager?.setActiveRoof?.(roofs[0].id);
    return roofs[0];
  }

  const validated = roofs.find((roof) => roof?.validated === true) || null;
  if (validated) {
    manager?.setActiveRoof?.(validated.id);
    return validated;
  }

  return roofs[0];
}

function isV41EngineFullyEnabled() {
  return useRoofV41Engine() && usePanelV41Engine();
}

function updateEngineModeBadge() {
  const badge = document.querySelector(".module-status");
  if (!badge) {
    return;
  }

  const v41Enabled = isV41EngineFullyEnabled();
  badge.textContent = v41Enabled ? "Moteur V41 actif" : "Socle V40";
  badge.dataset.engineMode = v41Enabled ? "v41" : "v40";
}

function ensureV41ToolbarBindings() {
  if (!useRoofV41Engine()) {
    return;
  }

  if (!roofV41ToolbarBound) {
    bindRoofV41Toolbar();
  }

  if (usePanelV41Engine() && !panelV41ToolbarBound) {
    bindPanelV41Toolbar();
  }
}

function ensurePanelV41Engine() {
  if (!useRoofV41Engine() || !usePanelV41Engine()) {
    return null;
  }

  const map = workspaceProvider?.map || layoutMapV11;
  if (!map || !window?.L || !layoutV41State || !roofV41Manager) {
    return null;
  }

  if (!panelV41Manager) {
    panelV41Manager = new PanelV41Manager({
      roofStateStore: layoutV41State
    });
  }

  if (!panelV41Renderer) {
    panelV41Renderer = new PanelV41Renderer({
      map,
      roofStateStore: layoutV41State,
      panelManager: panelV41Manager
    });
  }

  if (!panelV41Controller) {
    panelV41Controller = new PanelV41Controller({
      map,
      roofStateStore: layoutV41State,
      roofManager: roofV41Manager,
      panelManager: panelV41Manager,
      panelRenderer: panelV41Renderer,
      onStatus: (message, type) => {
        setLayoutStatus?.(message, type || "info");
        showPanelV41Message(message, type || "info");
      },
      onUiUpdate: () => {
        panelV41Controller?.updateToolbarUiTexts?.();
        persistProjectState?.();
      },
      onPanelsChanged: () => {
        refreshProductionV41();
        markProductionAsStale("Le calepinage a changé. Recalculez la production.");
        markProfitabilityAsStale("Les données ont changé. Recalculez les résultats.");
        markLayoutCaptureAsStale("Le calepinage a changé.");
        updateLayoutStatistics?.();

        if (applicationState.quote) {
          syncQuoteItemsWithLayout(applicationState.quote);
          calculateQuoteTotals(applicationState.quote);
          renderQuotePage?.();
        }

        persistProjectState?.();
      },
      onNavigateBack: () => {
        showApplicationPage("client-page");
      },
      onDeleteActiveRoof: () => roofV41Controller?.deleteActiveRoof?.() === true
    });

    panelV41Renderer.onPanelClick = (payload) => {
      panelV41Controller?.onPanelClicked?.(payload);
    };
    panelV41Renderer.onPanelPointerDown = (payload) => {
      panelV41Controller?.onPanelPointerDown?.(payload);
    };
  } else {
    panelV41Renderer.setMap(map);
    panelV41Controller.setMap(map);
  }

  panelV41Manager.setNextIdFromState();
  panelV41Controller.bindMapEvents();
  panelV41Controller.onRoofImportedOrRendered();

  window.__SCTD_PANEL_V41__ = {
    manager: panelV41Manager,
    renderer: panelV41Renderer,
    controller: panelV41Controller
  };

  return panelV41Controller;
}

function prepareV41RoofDrawingActivation() {
  // Neutraliser toute consommation du clic par les outils panneaux avant
  // l'activation du drawer V41.
  suppressNextMapClick = false;

  panelV41Controller?.setMoveMode?.(false);
  panelV41Controller?.deselectAll?.();

  cancelActivePanelDrag?.();
  cancelBoxSelection?.();
  cancelPanelMoveMode?.();

  setLayoutInteractionMode?.("panels");
  setPanelInteractionMode?.("selection");
}

function ensureRoofV41Engine() {
  if (!useRoofV41Engine()) {
    return null;
  }

  const map = workspaceProvider?.map || layoutMapV11;
  if (!map || !window?.L) {
    return null;
  }

  if (!layoutV41State) {
    layoutV41State = createLayoutV41State();
  }

  if (!roofV41Manager) {
    roofV41Manager = new RoofV41Manager(layoutV41State);
  }

  if (!roofV41Renderer) {
    roofV41Renderer = new RoofV41Renderer({
      map,
      stateStore: layoutV41State
    });
  }

  if (!roofV41Controller) {
    roofV41Controller = new RoofV41Controller({
      map,
      stateStore: layoutV41State,
      manager: roofV41Manager,
      renderer: roofV41Renderer,
      onUiUpdate: () => {
        roofV41Controller?.updateToolbarUiTexts?.();
        panelV41Controller?.updateToolbarUiTexts?.();
        persistProjectState?.();
      },
      onStatus: (message, type) => {
        setLayoutStatus?.(message, type || "info");
      },
      onActiveRoofChanged: (roofId) => {
        panelV41Controller?.setActiveRoof?.(roofId);
      },
      onBeforeDeleteRoof: (roofId) => {
        panelV41Controller?.handleRoofDeleted?.(roofId);
      },
      onBeforeStartDrawing: () => {
        prepareV41RoofDrawingActivation();
      },
      onAfterStartDrawing: () => {
        // Ne rien ajouter ici: le drawer est deja actif, la carte peut
        // recevoir directement le premier clic de dessin.
      }
    });
  } else {
    roofV41Renderer?.setMap?.(map);
    roofV41Controller?.setMap?.(map);
  }

  roofV41Controller.bindDrawEvents();

  if (pendingRoofsV41Payload) {
    roofV41Controller.importState(pendingRoofsV41Payload);
    pendingRoofsV41Payload = null;
  } else {
    roofV41Renderer.renderAll();
    const activeRoof = roofV41Manager.getActiveRoof();
    if (activeRoof) {
      roofV41Renderer.setSelectedStyle(activeRoof.id);
    }
    roofV41Controller.updateToolbarUiTexts();
  }

  window.__SCTD_ROOF_V41__ = {
    state: layoutV41State,
    manager: roofV41Manager,
    renderer: roofV41Renderer,
    controller: roofV41Controller
  };

  ensurePanelV41Engine();

  return roofV41Controller;
}

function bindRoofV41Toolbar() {
  if (!useRoofV41Engine()) {
    return false;
  }

  const controller = ensureRoofV41Engine();
  if (!controller) {
    return false;
  }

  if (!roofV41ToolbarBound) {
    controller.bindToolbar();
    roofV41ToolbarBound = true;
  } else {
    controller.updateToolbarUiTexts();
  }

  return true;
}

function bindPanelV41Toolbar() {
  if (!useRoofV41Engine() || !usePanelV41Engine()) {
    return false;
  }

  const controller = ensurePanelV41Engine();
  if (!controller) {
    return false;
  }

  if (!panelV41ToolbarBound) {
    controller.bindToolbar();
    panelV41ToolbarBound = true;
  } else {
    controller.bindToolbar();
  }

  return true;
}

function renderV11Panels() {
  workspaceProvider?.renderPanelLayouts?.();
}

function renderLayoutFromStore() {
  if (!USE_LAYOUT_ENGINE_V11 || !mapRendererV11) {
    return false;
  }

  return mapRendererV11.renderLayoutFromStore();
}

async function openLayoutPageV11() {
  const perfToken = startPerfMeasure("v40.layout.open");
  if (v11MapOpenInProgress) {
    endPerfMeasure("v40.layout.open", perfToken, { ok: true, skipped: "already-opening" });
    return true;
  }

  v11MapOpenInProgress = true;
  setLayoutMapLoading(true, "Chargement de la carte…");

  try {
    const sizeReady = await waitForMapContainerSize();
    if (!sizeReady) {
      throw new Error("La zone de carte n’a pas de dimensions valides.");
    }

    if (!workspaceProvider) {
      renderCartographyModule();
    }
    workspaceProvider?.init?.();
    await initializeLayoutMapV11();

    if (!renderLayoutFromStore()) {
      renderV11Roofs();
      renderV11Panels();
    }

    setLayoutMapLoading(false);
    endPerfMeasure("v40.layout.open", perfToken, { ok: true });
    return true;
  } catch (error) {
    console.error("[V11 MAP OPEN ERROR]", error);
    setLayoutMapLoading(true, error.message ?? "Impossible d’afficher la carte.");
    setLayoutStatus(error.message ?? "Erreur lors du chargement de la carte.", "error");
    endPerfMeasure("v40.layout.open", perfToken, { ok: false, error: error?.message || String(error) });
    return false;
  } finally {
    v11MapOpenInProgress = false;
  }
}

function openLayoutPageV10() {
  return showLayoutPageAndCenterMap();
}

function initializeActiveLayoutEngine() {
  console.log("[LAYOUT ENGINE ACTIVE]", {
    version: USE_LAYOUT_ENGINE_V11 ? 11 : 10,
    containerId: USE_LAYOUT_ENGINE_V11 ? "layout-map-v11" : "layout-map-v10"
  });

  if (USE_LAYOUT_ENGINE_V11 === true) {
    return openLayoutPageV11();
  }

  return openLayoutPageV10();
}

function normalizeSavedPageId(pageId) {
  const aliases = {
    "cartography-page": "layout-page-v11",
    "layout-page": "layout-page-v11",
    "client-step": "client-page",
    "production-page": "production-study-page",
    "production-page-v10": "production-study-page",
    "devis-enregistres-page": "saved-quotes-page"
  };

  const normalized = aliases[pageId] ?? pageId;
  return APPLICATION_PAGE_IDS.includes(normalized)
    ? normalized
    : "client-page";
}

function getStepFromPageId(pageId) {
  if (DP_MAIRIE_PAGE_IDS.includes(pageId)) {
    return "dp-mairie";
  }
  if (pageId === "layout-page-v11") {
    return "layout";
  }
  if (pageId === "production-study-page") {
    return "production";
  }
  if (pageId === "study-quote-page" || pageId === "crm-page") {
    return "client";
  }
  if (pageId === "saved-quotes-page") {
    return "client";
  }
  if (pageId === "financial-data-page" || pageId === "quote-page" || pageId === "report-page") {
    return "financial";
  }
  return "client";
}

function getPageIdFromCurrentStep() {
  return STEP_PAGE_MAP[applicationState.currentStep] || "client-page";
}

function clearTransientPrintClasses() {
  document.body.classList.remove(
    "printing-quote",
    "printing-study",
    "printing-global-dossier"
  );
}

function showApplicationPage(pageId) {
  const perfToken = startPerfMeasure("v40.navigation.page");
  const previousPageId = normalizeSavedPageId(applicationState.currentPage || "client-page");
  const normalizedPageId = normalizeSavedPageId(pageId);
  const targetPage = document.getElementById(normalizedPageId);

  console.log("PAGE DEMANDEE", normalizedPageId);
  console.log("PAGE ACTUELLE", previousPageId);

  console.log("[NAVIGATION]", {
    from: previousPageId,
    to: normalizedPageId
  });

  if (!targetPage) {
    console.error("[NAVIGATION] Page introuvable :", normalizedPageId);
    endPerfMeasure("v40.navigation.page", perfToken, { ok: false, reason: "missing-page", pageId: normalizedPageId });
    return false;
  }

  const step = getStepFromPageId(normalizedPageId);
  let updated = true;
  try {
    updated = setApplicationStep(step);
  } catch (error) {
    console.error(error);
  }
  if (updated === false) {
    endPerfMeasure("v40.navigation.page", perfToken, { ok: false, reason: "step-update-failed", pageId: normalizedPageId });
    return false;
  }

  if (previousPageId !== normalizedPageId && document.getElementById(previousPageId)) {
    console.log("[PAGE CLOSE]", previousPageId);
  }

  APPLICATION_PAGE_IDS.forEach((id) => {
    const page = document.getElementById(id);
    if (!page) {
      return;
    }

    const active = id === normalizedPageId;
    page.hidden = !active;
    page.classList.toggle("is-active", active);
    page.classList.toggle("is-hidden", !active);
    page.setAttribute("aria-hidden", String(!active));
  });

  document
    .querySelectorAll("[data-page-target]")
    .forEach((button) => {
      const buttonTarget = normalizeSavedPageId(button.dataset.pageTarget);
      const active = buttonTarget === normalizedPageId;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-selected", active ? "true" : "false");
    });

  applicationState.currentPage = normalizedPageId;
  if (["client-page", "layout-page-v11", "production-study-page", "financial-data-page", "quote-page", "saved-quotes-page", "report-page"].includes(normalizedPageId)) {
    applicationState.studyQuoteLastPageId = normalizedPageId;
  }
  persistProjectState?.();

  if (normalizedPageId === "study-quote-page") {
    title.textContent = "ETUDE DEVIS";
    breadcrumb.textContent = "ETUDE DEVIS";
    description.textContent = "Pilotez les 6 pages etude/devis existantes depuis un espace unique.";
  }

  if (normalizedPageId === "saved-quotes-page") {
    title.textContent = "Devis enregistres";
    breadcrumb.textContent = "Devis enregistres";
    description.textContent = "Tableau backend des devis versionnes: recherche, filtres, edition et liaison vers DP Mairie.";
    mountSavedQuotesWorkspaceV1();
  }

  if (normalizedPageId === "crm-page") {
    title.textContent = "CRM SCTD INDUSTRIES";
    breadcrumb.textContent = "CRM";
    description.textContent = "Centre de gestion clients, facturation, fournisseurs, poseurs, banque et assistant IA.";
  }

  if (normalizedPageId === "layout-page-v11") {
    refreshMapV11Size();
  }

  updateMainWorkspaceNavigationState?.();

  console.log("PAGE ACTIVEE", applicationState.currentPage);
  console.log("[PAGE OPEN]", normalizedPageId);
  console.log("[CURRENT PAGE]", applicationState.currentPage);
  endPerfMeasure("v40.navigation.page", perfToken, { ok: true, from: previousPageId, to: normalizedPageId });
  return true;
}

function getCartographyState(latitudeInput, longitudeInput) {
  return {
    activeLayer: "osm",
    activeProvider: MAP_LAYERS.osm.providerKey,
    zoom: DEFAULT_MAP_CENTER_FRANCE.zoom,
    status: GPS_STATUS.MISSING,
    drawing: {
      mode: DRAW_MODES.SELECTION,
      objects: [],
      roofPolygons: [],
      panelLayouts: [],
      forbiddenZones: [],
      currentPoints: [],
      selectedRoofPolygonId: null,
      selectedPanelId: null,
      selectedPanelIds: [],
      optimizationResult: null,
      liveAreaSquareMeters: 0,
      livePerimeterMeters: 0,
      currentVertex: null,
      history: [],
      nextId: 1,
      snapTolerancePx: 14,
      panelConfig: {
        orientation: PANEL_ORIENTATION.PORTRAIT,
        panelWidth: DEFAULT_PANEL_PROFILE.widthM,
        panelHeight: DEFAULT_PANEL_PROFILE.lengthM,
        horizontalGap: 0,
        verticalGap: 0,
        edgeSetback: 0,
        powerPerPanelKw: DEFAULT_PANEL_PROFILE.powerKwp
      }
    },
    get latitude() {
      return latitudeInput ? parseCoordinate(latitudeInput.value) : null;
    },
    set latitude(value) {
      if (latitudeInput) {
        latitudeInput.value = formatCoordinate(value);
      }
    },
    get longitude() {
      return longitudeInput ? parseCoordinate(longitudeInput.value) : null;
    },
    set longitude(value) {
      if (longitudeInput) {
        longitudeInput.value = formatCoordinate(value);
      }
    }
  };
}

class LeafletProvider {
  constructor(state, dom) {
    this.state = state;
    this.dom = dom;
    this.panelLayoutEngine = new PanelLayoutEngine(() => this.map);
    this.selectionManager = new PanelSelectionManager();
    this.rotationController = null;
    this.map = null;
    this.marker = null;
    this.baseLayer = null;
    this.googleMap = null;
    this.googleMarker = null;
    this.googleListenersBound = false;
    this.drawingLayerGroup = null;
    this.roofLayerGroup = null;
    this.editLayerGroup = null;
    this.layoutLayerGroup = null;
    this.panelRenderer = null;
    this.previewLayer = null;
    this._boundKeydownHandler = null;
    this._activePanelDrag = null;
    this._panelRotationHandle = null;
    this.roofMeasurementsControl = null;
    this.roofMeasurementsContentVisible = true;
    this.roofMeasurementsElements = null;
  }

  init() {
    this.dom.map = document.getElementById("layout-map-v11") || this.dom.map;
    this.dom.error = document.getElementById("leaflet-error") || this.dom.error;

    if (!this.dom.map) {
      const shell = document.querySelector(".layout-map-shell-v11");
      if (shell) {
        const mapContainer = document.createElement("div");
        mapContainer.id = "layout-map-v11";
        mapContainer.className = "leaflet-map layout-map-v11";
        mapContainer.setAttribute("aria-label", "Carte de calepinage photovoltaïque");
        shell.appendChild(mapContainer);
        this.dom.map = mapContainer;
      }
    }

    if (!this.dom.error) {
      const shell = document.querySelector(".layout-map-shell-v11");
      if (shell) {
        const errorElement = document.createElement("div");
        errorElement.id = "leaflet-error";
        errorElement.className = "map-error";
        errorElement.hidden = true;
        errorElement.setAttribute("role", "status");
        shell.prepend(errorElement);
        this.dom.error = errorElement;
      }
    }

    if (!this.dom.map || !this.dom.error || !window.L) {
      if (this.dom.error) {
        this.dom.error.textContent = "Impossible de charger Leaflet. Verifiez votre connexion puis rechargez la page.";
        this.dom.error.hidden = false;
      }
      if (this.dom.map) {
        this.dom.map.hidden = true;
      }
      return;
    }

    if (this.map) {
      this.refreshWorkspaceMode();
      return;
    }

    if (!window.L) {
      this.dom.error.textContent = "Impossible de charger Leaflet. Verifiez votre connexion puis rechargez la page.";
      this.dom.error.hidden = false;
      this.dom.map.hidden = true;
      return;
    }

    this.dom.error.hidden = true;
    this.dom.map.hidden = false;

    this.map = ensureLayoutMapV11();
    layoutMapV11 = this.map;
    if (!this.map) {
      this.dom.error.textContent = "Le conteneur de carte V11 est introuvable.";
      this.dom.error.hidden = false;
      return;
    }
    if (!this.map.getPane("solarPanelsPane")) {
      this.map.createPane("solarPanelsPane");
      this.map.getPane("solarPanelsPane").style.zIndex = "650";
    }
    const panelPane = this.map.getPane("solarPanelsPane");
    if (panelPane) {
      panelPane.style.pointerEvents = "auto";
      panelPane.style.zIndex = "650";
    }
    this.panelRenderer = undefined;
    if (!this.map.getPane("roofPane")) {
      this.map.createPane("roofPane");
    }
    const roofPane = this.map.getPane("roofPane");
    if (roofPane) {
      roofPane.style.zIndex = "500";
      roofPane.style.pointerEvents = isRoofValidated() ? "none" : "auto";
    }
    if (!this.map.getPane("panelHandlesPane")) {
      this.map.createPane("panelHandlesPane");
      this.map.getPane("panelHandlesPane").style.zIndex = "710";
    }
    this.rotationController = createRotationController({
      map: this.map,
      selectionManager: this.selectionManager,
      getPanels: () => panels,
      getContext: () => ({
        roofPolygon: activeRoofId
          ? latLngPolygonToLocalPolygon(this.map, (this.getSelectedRoofPolygon()?.points || []))
          : [],
        obstacles: this.getSelectedRoofPolygon()
          ? this.getExclusionPolygonsXY(this.getSelectedRoofPolygon())
          : [],
        panels
      }),
      onChange: (rotatedPanels) => {
        if (!Array.isArray(rotatedPanels)) {
          return;
        }
        rotatedPanels.forEach((rotatedPanel) => {
          const target = panels.find((panel) => panel.id === rotatedPanel.id);
          if (!target) {
            return;
          }
          target.center = { ...rotatedPanel.center };
          target.x = rotatedPanel.center.x;
          target.y = rotatedPanel.center.y;
          target.angle = rotatedPanel.angle;
          target.rotation = rotatedPanel.angle;
          const localCorners = getPanelCorners(target);
          target.latLngCorners = localPolygonToLatLngPolygon(this.map, localCorners);
        });
        this.renderPanelLayouts();
        this.updateLayoutPanel();
      },
      onInvalid: (message) => {
        if (this.dom.layoutExclusionSummary) {
          this.dom.layoutExclusionSummary.textContent = message;
        }
      }
    });
    this.drawingLayerGroup = window.L.layerGroup().addTo(this.map);
    this.roofLayerGroup = window.L.layerGroup().addTo(this.map);
    this.editLayerGroup = window.L.layerGroup().addTo(this.map);
    this.layoutLayerGroup = window.L.layerGroup().addTo(this.map);
    panelLayerGroup = this.layoutLayerGroup;
    this.initRoofMeasurementsControl();

    this.bindLayerSelector();
    this.bindDrawingControls();
    this.bindDrawingKeyboardShortcuts();
    this.bindLayoutControls();
    this.setBaseLayer(this.state.activeLayer);

    const siteAddress = getProjectSiteAddress();
    const latitude = normalizeSiteCoordinate(siteAddress?.latitude);
    const longitude = normalizeSiteCoordinate(siteAddress?.longitude);
    if (areValidSiteCoordinates(latitude, longitude)) {
      this.state.latitude = latitude;
      this.state.longitude = longitude;
      this.state.zoom = 20;
      updateProjectSiteMarker(latitude, longitude);
    }

    this.map.on("zoomend", () => {
      this.state.zoom = this.map.getZoom();
    });

    this.map.on("mousemove", (event) => {
      this.dom.cursor.textContent = `Curseur : ${event.latlng.lat.toFixed(6)}, ${event.latlng.lng.toFixed(6)}`;
      this.renderDrawingPreview(event.latlng);
      updateManualPanelPreview(event);
    });

    this.map.on("mouseout", () => {
      this.dom.cursor.textContent = "Curseur : --.--, --.--";
    });

    this.map.on("click", (event) => {
      if (handleManualPanelPlacementClick(event)) {
        return;
      }

      // In V41 mode, panel/roof clicks are handled by dedicated V41 controllers.
      // Running the legacy V40 map-click path here can disable panel interaction states.
      if (isV41EngineFullyEnabled()) {
        this.state.zoom = this.map.getZoom();
        return;
      }

      this.handleLeafletMapClick(event.latlng);
      this.state.zoom = this.map.getZoom();
    });

    this.map.on("contextmenu", (event) => {
      if (manualPanelPlacementState?.active) {
        window.L?.DomEvent?.stopPropagation?.(event);
        window.L?.DomEvent?.preventDefault?.(event);
        cancelManualPanelPlacement();
      }
    });
    installRoofDrawEvents();

    if (this.dom.correct) {
      this.dom.correct.addEventListener("click", () => {
        const hasKnownGps = Number.isFinite(this.state.latitude) && Number.isFinite(this.state.longitude);
        if (!hasKnownGps) {
          this.setMarker(DEFAULT_MAP_CENTER_FRANCE.latitude, DEFAULT_MAP_CENTER_FRANCE.longitude);
        }
        this.setStatus(GPS_STATUS.PENDING);
      });
    }

    if (this.dom.validate) {
      this.dom.validate.addEventListener("click", () => {
        const hasKnownGps = Number.isFinite(this.state.latitude) && Number.isFinite(this.state.longitude);
        if (!hasKnownGps) {
          this.setMarker(DEFAULT_MAP_CENTER_FRANCE.latitude, DEFAULT_MAP_CENTER_FRANCE.longitude);
        }
        this.setStatus(GPS_STATUS.VALIDATED);
      });
    }

    if (this.dom.cancel) {
      this.dom.cancel.addEventListener("click", () => {
        this.clearMarker();
        this.map.setView([DEFAULT_FRANCE_VIEW.latitude, DEFAULT_FRANCE_VIEW.longitude], DEFAULT_FRANCE_VIEW.zoom);
        this.state.zoom = this.map.getZoom();
        this.setStatus(GPS_STATUS.MISSING);
      });
    }

    if (this.dom.recenter) {
      this.dom.recenter.addEventListener("click", () => {
        this.recenterActiveMap();
      });
    }

    if (this.dom.roofZoomButton) {
      this.dom.roofZoomButton.addEventListener("click", () => {
        this.zoomToRoof();
      });
    }

    const apiKey = getGoogleMapsApiKey();
    if (apiKey) {
      loadGoogleMapsApi().catch(() => {
        // The dedicated error message is displayed only when Google layer is selected.
      });
    }

    requestAnimationFrame(() => {
      this.map.invalidateSize();
    });

    this.renderAllDrawingLayers();
    this.renderPanelLayouts();
    this.updateDrawingPanel();
    this.updateLayoutPanel();
    this.updateRoofMeasurementsControl();
    this.updateRoofZoomButtonState();
    this.refreshWorkspaceMode();
    activateHandTool();
    updateContinueToLayoutButton();

    if (this.state.drawing.roofPolygons.length) {
      this.zoomToRoof({ animate: false });
    }
  }

  refreshWorkspaceMode() {
    this.updatePanelLayersVisibility();
    applyLayoutInteractionMode();
    updateLayoutInteractionButtons();
    window.setTimeout(() => {
      if (this.map) {
        this.map.invalidateSize();
      }
    }, 100);
  }

  updatePanelLayersVisibility() {
    if (!this.layoutLayerGroup) {
      return;
    }
    if (workspaceMode !== "layout") {
      clearRenderedPanels(panels);
      this.layoutLayerGroup.clearLayers();
      panelLayersById.clear();
      return;
    }
    this.renderPanelLayouts();
  }

  initRoofMeasurementsControl() {
    if (!this.map || this.roofMeasurementsControl) {
      return;
    }

    const RoofMeasurementsControl = window.L.Control.extend({
      onAdd: () => {
        const container = window.L.DomUtil.create("section", "leaflet-control roof-measurements-control");
        container.id = "roof-measurements-control";
        container.innerHTML = `
          <header id="roof-measurements-header" class="roof-measurements-header">
            <strong>Mesures de la toiture</strong>
            <button
              id="roof-measurements-toggle"
              type="button"
              aria-label="Replier le panneau des mesures"
              aria-expanded="true"
              title="Replier le panneau des mesures"
            >−</button>
          </header>
          <div id="roof-measurements-content" class="roof-measurements-content">
            <p>Périmètre : <strong id="roof-perimeter-value">0 m</strong></p>
            <p>Surface : <strong id="roof-area-value">0 m2</strong></p>
          </div>
        `;

        window.L.DomEvent.disableClickPropagation(container);
        window.L.DomEvent.disableScrollPropagation(container);
        return container;
      }
    });

    this.roofMeasurementsControl = new RoofMeasurementsControl({ position: "topright" });
    this.roofMeasurementsControl.addTo(this.map);

    const controlRoot = this.map.getContainer().querySelector("#roof-measurements-control");
    if (!controlRoot) {
      return;
    }
    this.roofMeasurementsElements = {
      root: controlRoot,
      header: controlRoot.querySelector("#roof-measurements-header"),
      content: controlRoot.querySelector("#roof-measurements-content"),
      toggle: controlRoot.querySelector("#roof-measurements-toggle"),
      perimeter: controlRoot.querySelector("#roof-perimeter-value"),
      area: controlRoot.querySelector("#roof-area-value")
    };

    this.roofMeasurementsElements.toggle.addEventListener("click", () => {
      this.roofMeasurementsContentVisible = !this.roofMeasurementsContentVisible;
      this.updateRoofMeasurementsControl();
    });
  }

  getActiveRoofForMeasurements() {
    const v40Roof = getActiveRoofRecord?.();
    if (v40Roof) {
      return v40Roof;
    }

    if (this.state.drawing.selectedRoofPolygonId) {
      const selected = this.state.drawing.roofPolygons.find(
        (polygon) => polygon.id === this.state.drawing.selectedRoofPolygonId
      );
      if (selected) {
        return selected;
      }
    }
    if (this.state.drawing.roofPolygons.length) {
      return this.state.drawing.roofPolygons[this.state.drawing.roofPolygons.length - 1];
    }
    return null;
  }

  updateRoofMeasurementsControl() {
    if (!this.roofMeasurementsElements) {
      return;
    }

    const activeRoof = this.getActiveRoofForMeasurements();
    const hasLivePolygonMetrics = this.state.drawing.livePerimeterMeters > 0 || this.state.drawing.liveAreaSquareMeters > 0;
    const shouldDisplay = Boolean(activeRoof) || hasLivePolygonMetrics;
    this.roofMeasurementsElements.root.hidden = !shouldDisplay;

    if (!shouldDisplay) {
      return;
    }

    const perimeter = activeRoof ? activeRoof.perimeter : this.state.drawing.livePerimeterMeters;
    const area = activeRoof ? activeRoof.area : this.state.drawing.liveAreaSquareMeters;
    this.roofMeasurementsElements.perimeter.textContent = formatDistance(perimeter);
    this.roofMeasurementsElements.area.textContent = formatArea(area);

    this.roofMeasurementsElements.root.classList.toggle("is-collapsed", !this.roofMeasurementsContentVisible);
    this.roofMeasurementsElements.content.hidden = !this.roofMeasurementsContentVisible;
    this.roofMeasurementsElements.toggle.textContent = this.roofMeasurementsContentVisible ? "−" : "+";
    this.roofMeasurementsElements.toggle.setAttribute("aria-expanded", this.roofMeasurementsContentVisible ? "true" : "false");
  }

  bindLayerSelector() {
    if (!this.dom.layerInputs) {
      return;
    }
    this.dom.layerInputs.forEach((input) => {
      input.addEventListener("change", () => {
        if (!input.checked) {
          return;
        }
        if (USE_LAYOUT_ENGINE_V11) {
          activateV11BaseLayer(input.value);
          refreshV11MapSize();
          return;
        }
        this.setBaseLayer(input.value);
      });
    });
  }

  bindDrawingControls() {
    bindMapToolListeners();
    this.refreshDrawingModeButtons();
  }

  bindLayoutControls() {
    if (usePanelV41Engine()) {
      ensurePanelV41Engine();
      bindPanelV41Toolbar();
      disableLegacyPanelMoveControlsV41();
    }

    if (!layoutInteractionButtonsBound) {
      document
        .getElementById("move-map-mode-button")
        ?.addEventListener("click", (event) => {
          event.preventDefault();
          toggleMapMoveMode();
        });

      layoutInteractionButtonsBound = true;
    }

    if (!usePanelV41Engine()) {
      installMovePanelButton();
      bindPanelMoveEscapeListener();

      if (!panelMoveMapClickBound) {
        workspaceProvider?.map?.on("click", handleMapClickForPanelMove);
        panelMoveMapClickBound = true;
      }

      if (!boxSelectionMapListenerBound) {
        workspaceProvider?.map?.getContainer?.()?.addEventListener("pointerdown", (event) => {
          handleMapPointerDownForBoxSelection(event);
        }, {
          capture: true,
          passive: false
        });
        boxSelectionMapListenerBound = true;
      }
    }

    if (this.dom.layoutOrientationInputs) {
      this.dom.layoutOrientationInputs.forEach((input) => {
        input.addEventListener("change", () => {
          if (!input.checked) {
            return;
          }
          setPanelOrientation(input.value);
          const panelOrientationSelect = document.getElementById("panel-orientation");
          if (panelOrientationSelect) {
            panelOrientationSelect.value = input.value;
          }
          const manualOrientation = document.getElementById("manual-panel-orientation");
          if (manualOrientation) {
            manualOrientation.value = input.value;
          }
          this.updateLayoutPanel();
          updateGenerateLayoutButtonState();
          setLayoutStatus("Format modifié. Cliquez sur Générer pour appliquer.", "info");
        });
      });
    }

    document.getElementById("panel-orientation")?.addEventListener("change", (event) => {
      const value = event?.target?.value === "landscape" ? "landscape" : "portrait";
      const portrait = document.getElementById("panel-orientation-portrait");
      const landscape = document.getElementById("panel-orientation-landscape");
      if (portrait) {
        portrait.checked = value === "portrait";
      }
      if (landscape) {
        landscape.checked = value === "landscape";
      }
      const manualOrientation = document.getElementById("manual-panel-orientation");
      if (manualOrientation) {
        manualOrientation.value = value;
      }
      setPanelOrientation(value);
      this.updateLayoutPanel();
      updateGenerateLayoutButtonState();
      markProductionAsStale("Le calepinage a changé. Recalculez la production.");
      markProfitabilityAsStale();
      setLayoutStatus("Format modifié. Cliquez sur Générer pour appliquer.", "info");
    });

    const numericFields = [
      this.dom.panelWidth,
      this.dom.panelHeight,
      this.dom.panelGapHorizontal,
      this.dom.panelGapVertical,
      this.dom.panelEdgeSetback,
      this.dom.panelPowerKw
    ];
    numericFields.forEach((field) => {
      if (!field) {
        return;
      }
      field.addEventListener("input", () => {
        this.syncPanelConfigFromDom();
        updateGenerateLayoutButtonState();
        markProductionAsStale("Les données ont changé. Recalculez les résultats.");
        markProfitabilityAsStale();
      });
      field.addEventListener("change", () => {
        this.syncPanelConfigFromDom();
        updateGenerateLayoutButtonState();
        markProductionAsStale("Les données ont changé. Recalculez les résultats.");
        markProfitabilityAsStale();
      });
    });

    if (this.dom.layoutGenerate && !usePanelV41Engine()) {
      this.dom.layoutGenerate.addEventListener("click", (event) => {
        if (usePanelV41Engine()) {
          return;
        }
        event.preventDefault();
        generatePanelsOnUserRequest();
      });
    }

    if (this.dom.layoutOptimize) {
      this.dom.layoutOptimize.addEventListener("click", (event) => {
        event.preventDefault();
        optimizeCurrentLayout();
      });
    }

    this.dom.alignToRoofButton?.addEventListener("click", () => {
      alignLayoutToRoof();
    });
    this.dom.rotateLayoutLeftButton?.addEventListener("click", () => {
      rotateLayoutAngleBy(-5);
    });
    this.dom.rotateLayoutRightButton?.addEventListener("click", () => {
      rotateLayoutAngleBy(5);
    });
    this.dom.selectionRotateLeftButton?.addEventListener("click", () => {
      rotateSelectionBy(-5);
    });
    this.dom.selectionRotateRightButton?.addEventListener("click", () => {
      rotateSelectionBy(5);
    });
    this.dom.panelLayoutAngle?.addEventListener("input", () => {
      syncLayoutAngleFromRange();
      setLayoutStatus("Angle modifié. Cliquez sur Générer pour appliquer.", "info");
    });
    this.dom.panelLayoutAngleValue?.addEventListener("input", () => {
      syncLayoutAngleFromNumber();
      setLayoutStatus("Angle modifié. Cliquez sur Générer pour appliquer.", "info");
    });

    this.dom.desiredPanelCount?.addEventListener("input", () => {
      saveRequestedPanelCountToActiveRoof();
      updateGenerateLayoutButtonState();
      updateManualPanelControlsState();
    });
    this.dom.desiredPanelCount?.addEventListener("change", () => {
      saveRequestedPanelCountToActiveRoof();
      updateGenerateLayoutButtonState();
      updateManualPanelControlsState();
    });

    const requestedCountInput = document.getElementById("requested-panel-count");
    requestedCountInput?.addEventListener("input", () => {
      const desired = document.getElementById("desired-panel-count");
      if (desired) {
        desired.value = requestedCountInput.value;
      }
      saveRequestedPanelCountToActiveRoof();
      updateGenerateLayoutButtonState();
      updateManualPanelControlsState();
    });
    requestedCountInput?.addEventListener("change", () => {
      const desired = document.getElementById("desired-panel-count");
      if (desired) {
        desired.value = requestedCountInput.value;
      }
      saveRequestedPanelCountToActiveRoof();
      updateGenerateLayoutButtonState();
      updateManualPanelControlsState();
    });

    if (!manualPanelListenersBound) {
      document.getElementById("add-manual-panels-button")?.addEventListener("click", (event) => {
        event.preventDefault();
        startManualPanelPlacement();
      });

      document.getElementById("cancel-manual-panel-placement-button")?.addEventListener("click", (event) => {
        event.preventDefault();
        cancelManualPanelPlacement();
      });

      document.getElementById("manual-panel-orientation")?.addEventListener("change", () => {
        updateManualPanelControlsState();
      });

      document.getElementById("manual-panel-count")?.addEventListener("input", () => {
        updateManualPanelControlsState();
      });

      document.getElementById("manual-panel-count")?.addEventListener("change", () => {
        updateManualPanelControlsState();
      });

      document.getElementById("active-roof-azimuth-mode")?.addEventListener("change", () => {
        saveRoofEnergyInputsToActiveRoof();
      });

      document.getElementById("active-roof-azimuth")?.addEventListener("change", () => {
        saveRoofEnergyInputsToActiveRoof();
      });

      document.getElementById("active-roof-tilt")?.addEventListener("change", () => {
        saveRoofEnergyInputsToActiveRoof();
      });

      document.getElementById("active-roof-slope-percent")?.addEventListener("input", () => {
        saveRoofEnergyInputsToActiveRoof();
      });

      document.getElementById("delete-selected-panels-button")?.addEventListener("click", (event) => {
        event.preventDefault();
        deleteSelectedPanels();
      });

      const resetLayoutButton = document.getElementById("reset-layout-v41-button");
      if (resetLayoutButton && resetLayoutButton.dataset.resetLayoutBound !== "1") {
        resetLayoutButton.dataset.resetLayoutBound = "1";
        resetLayoutButton.addEventListener("click", handleResetLayoutV41ButtonClick);
      }

      const resetMapBeforeRoofButton = document.getElementById("reset-map-before-new-roof-button");
      if (resetMapBeforeRoofButton && resetMapBeforeRoofButton.dataset.resetBeforeRoofBound !== "1") {
        resetMapBeforeRoofButton.dataset.resetBeforeRoofBound = "1";
        resetMapBeforeRoofButton.addEventListener("click", handleResetMapBeforeNewRoofButtonClick);
      }

      document.getElementById("reverse-active-roof-azimuth-button")?.addEventListener("click", (event) => {
        event.preventDefault();
        const roof = ensureRoofEnergyState(getActiveRoofRecord());
        if (!roof) {
          return;
        }
        const azimuthModeInput = document.getElementById("active-roof-azimuth-mode");
        const azimuthInput = document.getElementById("active-roof-azimuth");
        roof.orientationSource = "manual";
        roof.azimuthDeg = normalizeAzimuthDeg((Number(roof.azimuthDeg) || 0) + 180);
        if (azimuthModeInput) {
          azimuthModeInput.value = "manual";
        }
        if (azimuthInput && Number.isFinite(roof.azimuthDeg)) {
          azimuthInput.value = String(Math.round(roof.azimuthDeg));
        }
        saveRoofEnergyInputsToActiveRoof();
      });

      document.getElementById("calculate-project-production-button")?.addEventListener("click", async (event) => {
        event.preventDefault();
        await calculateProjectProduction();
      });

      document.getElementById("calculate-project-production-button-page")?.addEventListener("click", async (event) => {
        event.preventDefault();
        await calculateProjectProduction();
      });

      document.getElementById("calculate-profitability-button")?.addEventListener("click", (event) => {
        event.preventDefault();
        calculateProjectProfitability();
      });

      document.getElementById("battery-capacity-kwh")?.addEventListener("change", () => {
        handleBatteryCapacityChange();
      });

      document.getElementById("refresh-installation-cost-from-quote-button")?.addEventListener("click", () => {
        syncInstallationCostFromQuote();
      });

      manualPanelListenersBound = true;
    }

  }

  syncPanelConfigFromDom() {
    const current = this.state.drawing.panelConfig;
    const parsePositive = (value, fallback) => {
      const parsed = Number.parseFloat(value);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
    };

    const orientationInput = Array.from(this.dom.layoutOrientationInputs).find((input) => input.checked);
    current.orientation = orientationInput ? orientationInput.value : current.orientation;
    const orientedDimensions = getOrientedPanelDimensions(DEFAULT_PANEL_PROFILE, current.orientation);
    current.panelWidth = parsePositive(this.dom.panelWidth?.value, orientedDimensions.widthM);
    current.panelHeight = parsePositive(this.dom.panelHeight?.value, orientedDimensions.heightM);
    current.horizontalGap = parsePositive(this.dom.panelGapHorizontal?.value, current.horizontalGap);
    current.verticalGap = parsePositive(this.dom.panelGapVertical?.value, current.verticalGap);
    current.edgeSetback = parsePositive(this.dom.panelEdgeSetback?.value, current.edgeSetback);
    current.powerPerPanelKw = parsePositive(this.dom.panelPowerKw?.value, DEFAULT_PANEL_PROFILE.powerKwp);
  }

  applyPanelProfileOrientation(orientation) {
    const dimensions = getOrientedPanelDimensions(DEFAULT_PANEL_PROFILE, orientation);
    this.state.drawing.panelConfig.panelWidth = dimensions.widthM;
    this.state.drawing.panelConfig.panelHeight = dimensions.heightM;
    this.state.drawing.panelConfig.powerPerPanelKw = DEFAULT_PANEL_PROFILE.powerKwp;
    if (this.dom.panelWidth) {
      this.dom.panelWidth.value = dimensions.widthM.toFixed(3);
    }
    if (this.dom.panelHeight) {
      this.dom.panelHeight.value = dimensions.heightM.toFixed(3);
    }
    if (this.dom.panelPowerKw) {
      this.dom.panelPowerKw.value = DEFAULT_PANEL_PROFILE.powerKwp.toFixed(3);
    }
  }

  bindDrawingKeyboardShortcuts() {
    if (this._boundKeydownHandler) {
      return;
    }

    this._boundKeydownHandler = (event) => {
      if (event.key === "Escape") {
        if (manualPanelPlacementState?.active) {
          cancelManualPanelPlacement();
          event.preventDefault();
          return;
        }

        if (boxSelectionState) {
          finishBoxSelection();
          setLayoutInteractionMode("panels");
          event.preventDefault();
          return;
        }

        if (panelDragState) {
          cancelActivePanelDrag();
          setLayoutInteractionMode("panels");
          event.preventDefault();
          return;
        }

        this.cancelCurrentDrawing();
        event.preventDefault();
        return;
      }

      if (event.key === "Backspace") {
        if (this.state.drawing.mode === DRAW_MODES.POLYGON && this.state.drawing.currentPoints.length) {
          this.deleteLastDrawingPoint();
          event.preventDefault();
        }
        return;
      }

      if (event.key === "Delete") {
        handlePanelDeletionKey(event);
        if (selectedPanelIds.size === 0) {
          this.deleteSelectedRoofPolygon();
        }
      }
    };

    document.addEventListener("keydown", this._boundKeydownHandler);
  }

  cancelCurrentDrawing() {
    if (!this.state.drawing.currentPoints.length) {
      return;
    }
    this.snapshotDrawingState();
    this.state.drawing.currentPoints = [];
    this.state.drawing.currentVertex = null;
    this.state.drawing.liveAreaSquareMeters = 0;
    this.state.drawing.livePerimeterMeters = 0;
    this.clearDrawingPreview();
    this.updateDrawingPanel();
  }

  setDrawingMode(mode) {
    if (!DRAW_TOOL_REGISTRY[mode]) {
      return;
    }

    this.state.drawing.mode = mode;
    this.state.drawing.currentPoints = [];
    this.state.drawing.currentVertex = null;
    this.state.drawing.liveAreaSquareMeters = 0;
    this.state.drawing.livePerimeterMeters = 0;
    this.clearDrawingPreview();
    this.refreshDrawingModeButtons();
    this.renderEditableHandles();
    this.updateDrawingPanel();
    this.updateRoofMeasurementsControl();
  }

  refreshDrawingModeButtons() {
    updateMapToolButtons();
  }

  snapshotDrawingState() {
    const snapshot = {
      mode: this.state.drawing.mode,
      currentPoints: this.state.drawing.currentPoints.map((point) => ({ lat: point.lat, lng: point.lng })),
      roofPolygons: this.state.drawing.roofPolygons.map((polygon) => ({
        id: polygon.id,
        points: polygon.points.map((point) => ({ lat: point.lat, lng: point.lng })),
        validated: polygon.validated === true,
        orientationSource: polygon.orientationSource || "auto",
        azimuthDeg: Number.isFinite(polygon.azimuthDeg) ? polygon.azimuthDeg : null,
        tiltDeg: Number.isFinite(polygon.tiltDeg) ? polygon.tiltDeg : 30,
        requestedPanelCount: Number.isInteger(polygon.requestedPanelCount) ? polygon.requestedPanelCount : null,
        panels: Array.isArray(polygon.panels)
          ? polygon.panels.map((panel) => ({
              ...panel,
              center: panel.center ? { ...panel.center } : null,
              corners: Array.isArray(panel.corners) ? panel.corners.map((corner) => ({ ...corner })) : [],
              latLngCorners: Array.isArray(panel.latLngCorners)
                ? panel.latLngCorners.map((corner) => ({ lat: corner.lat, lng: corner.lng }))
                : []
            }))
          : [],
        area: polygon.area,
        perimeter: polygon.perimeter,
        orientation: polygon.orientation,
        obstacles: Array.isArray(polygon.obstacles) ? [...polygon.obstacles] : []
      })),
      panelLayouts: this.state.drawing.panelLayouts.map((layout) => ({
        roofPolygonId: layout.roofPolygonId,
        panels: layout.panels.map((panel) => ({
          id: panel.id,
          x: panel.x,
          y: panel.y,
          width: panel.width,
          height: panel.height,
          rotation: panel.rotation,
          selected: panel.selected,
          latLngCorners: Array.isArray(panel.latLngCorners)
            ? panel.latLngCorners.map((corner) => ({ lat: corner.lat, lng: corner.lng }))
            : []
        })),
        panelCount: layout.panelCount,
        installedPower: layout.installedPower,
        usedArea: layout.usedArea,
        remainingArea: layout.remainingArea,
        orientation: layout.orientation,
        panelWidth: layout.panelWidth,
        panelHeight: layout.panelHeight,
        horizontalGap: layout.horizontalGap,
        verticalGap: layout.verticalGap,
        edgeSetback: layout.edgeSetback,
        powerPerPanelKw: layout.powerPerPanelKw,
        occupancyRate: layout.occupancyRate,
        excludedByObstacles: layout.excludedByObstacles,
        startOffsetX: layout.startOffsetX,
        startOffsetY: layout.startOffsetY
      })),
      forbiddenZones: this.state.drawing.forbiddenZones.map((zone) => ({
        id: zone.id,
        points: Array.isArray(zone.points)
          ? zone.points.map((point) => ({ lat: point.lat, lng: point.lng }))
          : []
      })),
      selectedRoofPolygonId: this.state.drawing.selectedRoofPolygonId,
      selectedPanelId: this.state.drawing.selectedPanelId,
      optimizationResult: this.state.drawing.optimizationResult
        ? {
            orientation: this.state.drawing.optimizationResult.orientation,
            panelCount: this.state.drawing.optimizationResult.panelCount,
            installedPower: this.state.drawing.optimizationResult.installedPower,
            usedArea: this.state.drawing.optimizationResult.usedArea,
            occupancyRate: this.state.drawing.optimizationResult.occupancyRate,
            excludedByObstacles: this.state.drawing.optimizationResult.excludedByObstacles,
            startOffsetX: this.state.drawing.optimizationResult.startOffsetX,
            startOffsetY: this.state.drawing.optimizationResult.startOffsetY
          }
        : null,
      liveAreaSquareMeters: this.state.drawing.liveAreaSquareMeters,
      livePerimeterMeters: this.state.drawing.livePerimeterMeters,
      currentVertex: this.state.drawing.currentVertex
        ? { lat: this.state.drawing.currentVertex.lat, lng: this.state.drawing.currentVertex.lng }
        : null,
      objects: this.state.drawing.objects.map((object) => ({
        id: object.id,
        type: object.type,
        points: object.points ? object.points.map((point) => ({ lat: point.lat, lng: point.lng })) : null,
        center: object.center ? { lat: object.center.lat, lng: object.center.lng } : null,
        radius: object.radius || null
      })),
      nextId: this.state.drawing.nextId,
      panelConfig: {
        orientation: this.state.drawing.panelConfig.orientation,
        panelWidth: this.state.drawing.panelConfig.panelWidth,
        panelHeight: this.state.drawing.panelConfig.panelHeight,
        horizontalGap: this.state.drawing.panelConfig.horizontalGap,
        verticalGap: this.state.drawing.panelConfig.verticalGap,
        edgeSetback: this.state.drawing.panelConfig.edgeSetback,
        powerPerPanelKw: this.state.drawing.panelConfig.powerPerPanelKw
      }
    };
    this.state.drawing.history.push(snapshot);
    if (this.state.drawing.history.length > 60) {
      this.state.drawing.history.shift();
    }
  }

  undoDrawingAction() {
    if (!this.state.drawing.history.length) {
      return;
    }

    const snapshot = this.state.drawing.history.pop();
    this.state.drawing.mode = snapshot.mode;
    this.state.drawing.currentPoints = snapshot.currentPoints.map((point) => window.L.latLng(point.lat, point.lng));
    this.state.drawing.roofPolygons = (snapshot.roofPolygons || []).map((polygon) => ({
      id: polygon.id,
      points: polygon.points.map((point) => window.L.latLng(point.lat, point.lng)),
      validated: polygon.validated === true,
      orientationSource: polygon.orientationSource || "auto",
      azimuthDeg: Number.isFinite(polygon.azimuthDeg) ? polygon.azimuthDeg : null,
      tiltDeg: Number.isFinite(polygon.tiltDeg) ? polygon.tiltDeg : 30,
      requestedPanelCount: Number.isInteger(polygon.requestedPanelCount) ? polygon.requestedPanelCount : null,
      panels: Array.isArray(polygon.panels)
        ? polygon.panels.map((panel) => ({
            ...panel,
            center: panel.center ? { ...panel.center } : null,
            corners: Array.isArray(panel.corners) ? panel.corners.map((corner) => ({ ...corner })) : [],
            latLngCorners: Array.isArray(panel.latLngCorners)
              ? panel.latLngCorners.map((corner) => window.L.latLng(corner.lat, corner.lng))
              : []
          }))
        : [],
      area: polygon.area,
      perimeter: polygon.perimeter,
      orientation: polygon.orientation,
      obstacles: Array.isArray(polygon.obstacles) ? [...polygon.obstacles] : []
    }));
    this.state.drawing.panelLayouts = (snapshot.panelLayouts || []).map((layout) => ({
      roofPolygonId: layout.roofPolygonId,
      panels: layout.panels.map((panel) => ({
        id: panel.id,
        x: panel.x,
        y: panel.y,
        width: panel.width,
        height: panel.height,
        rotation: panel.rotation,
        selected: panel.selected,
        latLngCorners: Array.isArray(panel.latLngCorners)
          ? panel.latLngCorners.map((corner) => window.L.latLng(corner.lat, corner.lng))
          : []
      })),
      panelCount: layout.panelCount,
      installedPower: layout.installedPower,
      usedArea: layout.usedArea,
      remainingArea: layout.remainingArea,
      orientation: layout.orientation,
      panelWidth: layout.panelWidth,
      panelHeight: layout.panelHeight,
      horizontalGap: layout.horizontalGap,
      verticalGap: layout.verticalGap,
      edgeSetback: layout.edgeSetback,
      powerPerPanelKw: layout.powerPerPanelKw,
      occupancyRate: layout.occupancyRate,
      excludedByObstacles: layout.excludedByObstacles,
      startOffsetX: layout.startOffsetX,
      startOffsetY: layout.startOffsetY
    }));
    this.state.drawing.forbiddenZones = (snapshot.forbiddenZones || []).map((zone) => ({
      id: zone.id,
      points: Array.isArray(zone.points)
        ? zone.points.map((point) => window.L.latLng(point.lat, point.lng))
        : []
    }));
    this.state.drawing.selectedRoofPolygonId = snapshot.selectedRoofPolygonId || null;
    this.state.drawing.selectedPanelId = snapshot.selectedPanelId || null;
    this.state.drawing.optimizationResult = snapshot.optimizationResult || null;
    this.state.drawing.liveAreaSquareMeters = snapshot.liveAreaSquareMeters || 0;
    this.state.drawing.livePerimeterMeters = snapshot.livePerimeterMeters || 0;
    this.state.drawing.currentVertex = snapshot.currentVertex
      ? window.L.latLng(snapshot.currentVertex.lat, snapshot.currentVertex.lng)
      : null;
    this.state.drawing.objects = snapshot.objects.map((object) => ({
      id: object.id,
      type: object.type,
      points: object.points ? object.points.map((point) => window.L.latLng(point.lat, point.lng)) : null,
      center: object.center ? window.L.latLng(object.center.lat, object.center.lng) : null,
      radius: object.radius
    }));
    this.state.drawing.nextId = snapshot.nextId;
    if (snapshot.panelConfig) {
      this.state.drawing.panelConfig = { ...this.state.drawing.panelConfig, ...snapshot.panelConfig };
    }
    applicationState.activeRoofId = this.state.drawing.selectedRoofPolygonId
      || (this.state.drawing.roofPolygons[0]?.id || null);
    activeRoofId = applicationState.activeRoofId;
    this.refreshDrawingModeButtons();
    this.renderAllDrawingLayers();
    this.renderEditableHandles();
    this.renderPanelLayouts();
    this.updateDrawingPanel();
    this.updateLayoutPanel();
    updateContinueToLayoutButton();
    markProductionAsStale("Le calepinage a changé. Recalculez la production.");
  }

  resetDrawings() {
    if (!this.state.drawing.objects.length && !this.state.drawing.currentPoints.length) {
      return;
    }
    this.snapshotDrawingState();
    this.state.drawing.objects = [];
    this.state.drawing.roofPolygons = [];
    this.state.drawing.panelLayouts = [];
    this.state.drawing.forbiddenZones = [];
    this.state.drawing.selectedRoofPolygonId = null;
    this.state.drawing.selectedPanelId = null;
    this.state.drawing.optimizationResult = null;
    this.state.drawing.currentPoints = [];
    this.state.drawing.liveAreaSquareMeters = 0;
    this.state.drawing.livePerimeterMeters = 0;
    this.state.drawing.currentVertex = null;
    this.state.drawing.nextId = 1;
    applicationState.activeRoofId = null;
    activeRoofId = null;
    this.clearDrawingPreview();
    this.renderAllDrawingLayers();
    this.renderEditableHandles();
    this.renderPanelLayouts();
    this.updateDrawingPanel();
    this.updateLayoutPanel();
    this.updateRoofMeasurementsControl();
    markProductionAsStale("Le calepinage a changé. Recalculez la production.");
    this.updateRoofZoomButtonState();
    updateContinueToLayoutButton();
  }

  deleteLastDrawingPoint() {
    if (this.state.drawing.currentPoints.length) {
      this.snapshotDrawingState();
      this.state.drawing.currentPoints.pop();
      this.renderDrawingPreview();
      this.updateDrawingPanel();
      return;
    }

    if (this.state.drawing.objects.length) {
      this.snapshotDrawingState();
      this.state.drawing.objects.pop();
      this.rebuildForbiddenZonesFromObjects();
      this.recalculateAllPanelLayouts();
      this.renderAllDrawingLayers();
      this.updateDrawingPanel();
    }
  }

  getSnappedLatLng(latlng) {
    if (this.state.drawing.mode === DRAW_MODES.SELECTION) {
      return latlng;
    }

    const candidates = [];
    this.state.drawing.objects.forEach((object) => {
      if (object.points && object.points.length) {
        object.points.forEach((point) => candidates.push(point));
      }
      if (object.center) {
        candidates.push(object.center);
      }
    });
    this.state.drawing.currentPoints.forEach((point) => candidates.push(point));

    let closestPoint = null;
    let closestDistance = Number.POSITIVE_INFINITY;
    const clickPoint = this.map.latLngToContainerPoint(latlng);
    candidates.forEach((candidate) => {
      const candidatePoint = this.map.latLngToContainerPoint(candidate);
      const distance = clickPoint.distanceTo(candidatePoint);
      if (distance < closestDistance) {
        closestDistance = distance;
        closestPoint = candidate;
      }
    });

    if (closestPoint && closestDistance <= this.state.drawing.snapTolerancePx) {
      return window.L.latLng(closestPoint.lat, closestPoint.lng);
    }

    return latlng;
  }

  handleLeafletMapClick(rawLatLng) {
    // En mode V11, Leaflet.Draw est l'unique moteur autorisé à gérer les clics
    // de création de toiture. Cela empêche le moteur historique d'accumuler
    // des points et de recréer une ligne pointillée fantôme.
    const v11DrawingState = layoutV11Controller?.getState?.()?.drawing;
    if (USE_LAYOUT_ENGINE_V11 && v11DrawingState?.active && v11DrawingState?.type === "roof") {
      return;
    }

    const roofV41DrawerEnabled = Boolean(
      useRoofV41Engine()
      && roofV41Controller?.drawHandler
      && (
        roofV41Controller.drawHandler._enabled === true
        || (typeof roofV41Controller.drawHandler.enabled === "function" && roofV41Controller.drawHandler.enabled())
      )
    );
    if (roofV41DrawerEnabled || layoutV41State?.state?.drawing === true) {
      return;
    }

    const roofDrawingState = ensureRoofStateMachine()?.getState?.();
    const drawingRoof = Boolean(
      roofDrawingInProgress
      || (v11DrawingState?.active && v11DrawingState?.type === "roof")
      || workspaceProvider?.state?.drawing?.mode === DRAW_MODES.POLYGON
    );
    const leafletDrawActive = Boolean(
      v11DrawingState?.drawer
      && typeof v11DrawingState.drawer.enabled === "function"
      && v11DrawingState.drawer.enabled()
    );

    if (drawingRoof || roofDrawingState === ROOF_STATES.DRAWING || leafletDrawActive) {
      // Ne jamais bloquer un clic de dessin toiture avec le flag anti-clic fantôme.
      suppressNextMapClick = false;
    }

    if (suppressNextMapClick) {
      suppressNextMapClick = false;
      return;
    }

    if (panelInteractionState.mode === "move") {
      return;
    }

    // Sur la page calepinage, un clic dans une zone vide ne doit jamais
    // recalculer ou recharger les panneaux. Il ne fait que vider la sélection.
    // Les modes de dessin/ajout manuel restent traités plus haut.
    if (
      applicationState.currentStep === "layout"
      && !manualPanelPlacementState?.active
      && !roofDrawingInProgress
      && getAllInstalledPanels().length > 0
    ) {
      updateSelectionStateFromManager?.();
      updatePanelSelectionStyles?.();
      this.state.drawing.currentVertex = rawLatLng;
      this.updateDrawingPanel();
      return;
    }

    if (activeMapTool === "hand") {
      if (getSelectedPanelIds().length > 0) {
        // Garder la sélection visible tant que l'utilisateur n'a pas demandé
        // explicitement à la vider; cela évite de perdre un groupe sélectionné
        // après un clic proche du bloc.
        updateSelectionStateFromManager();
        updatePanelSelectionStyles();
      }
      this.state.drawing.currentVertex = rawLatLng;
      this.updateDrawingPanel();
      return;
    }

    const mode = this.state.drawing.mode;
    if (mode === DRAW_MODES.SELECTION) {
      this.state.drawing.currentVertex = rawLatLng;
      this.updateDrawingPanel();
      return;
    }

    if (mode === DRAW_MODES.ERASE) {
      this.deleteLastDrawingPoint();
      return;
    }

    const latlng = this.getSnappedLatLng(rawLatLng);
    if (mode === DRAW_MODES.POINT) {
      this.snapshotDrawingState();
      this.pushDrawObject({ type: DRAW_MODES.POINT, points: [latlng] });
      this.state.drawing.currentVertex = latlng;
      return;
    }

    if (mode === DRAW_MODES.LINE || mode === DRAW_MODES.POLYGON || mode === DRAW_MODES.MEASURE) {
      this.snapshotDrawingState();

      if (
        mode === DRAW_MODES.POLYGON
        && this.state.drawing.currentPoints.length >= 3
        && this.isNearFirstPoint(latlng)
      ) {
        this.finalizeCurrentDrawing();
        return;
      }

      this.state.drawing.currentPoints.push(latlng);
      this.state.drawing.currentVertex = latlng;
      this.renderDrawingPreview();
      this.updateDrawingPanel();
      return;
    }

    if (mode === DRAW_MODES.RECTANGLE || mode === DRAW_MODES.CIRCLE) {
      this.snapshotDrawingState();
      this.state.drawing.currentPoints.push(latlng);
      this.state.drawing.currentVertex = latlng;
      if (this.state.drawing.currentPoints.length >= 2) {
        this.finalizeCurrentDrawing();
        return;
      }
      this.renderDrawingPreview();
      this.updateDrawingPanel();
    }
  }

  isNearFirstPoint(latlng) {
    if (!this.state.drawing.currentPoints.length) {
      return false;
    }
    const first = this.state.drawing.currentPoints[0];
    const firstPx = this.map.latLngToContainerPoint(first);
    const currentPx = this.map.latLngToContainerPoint(latlng);
    return firstPx.distanceTo(currentPx) <= this.state.drawing.snapTolerancePx;
  }

  finalizeCurrentDrawing() {
    const mode = this.state.drawing.mode;
    const points = this.state.drawing.currentPoints;

    if (mode === DRAW_MODES.MEASURE && points.length >= 2) {
      this.pushDrawObject({ type: DRAW_MODES.MEASURE, points: [...points] });
      this.state.drawing.currentPoints = [];
      this.clearDrawingPreview();
      this.updateDrawingPanel();
      return;
    }

    if (mode === DRAW_MODES.LINE && points.length >= 2) {
      this.pushDrawObject({ type: DRAW_MODES.LINE, points: [...points] });
      this.state.drawing.currentPoints = [];
      this.clearDrawingPreview();
      this.updateDrawingPanel();
      return;
    }

    if (mode === DRAW_MODES.POLYGON && points.length >= 3) {
      if (USE_LAYOUT_ENGINE_V11) {
        handleRoofDrawCreated({
          eventType: "polygon-finalize",
          points: [...points]
        });
      } else {
        this.pushRoofPolygon(points);
      }
      this.state.drawing.currentPoints = [];
      this.state.drawing.currentVertex = null;
      this.state.drawing.liveAreaSquareMeters = 0;
      this.state.drawing.livePerimeterMeters = 0;
      this.clearDrawingPreview();
      this.updateDrawingPanel();
      this.zoomToRoof();
      return;
    }

    if (mode === DRAW_MODES.RECTANGLE && points.length >= 2) {
      const southWest = window.L.latLng(
        Math.min(points[0].lat, points[1].lat),
        Math.min(points[0].lng, points[1].lng)
      );
      const northEast = window.L.latLng(
        Math.max(points[0].lat, points[1].lat),
        Math.max(points[0].lng, points[1].lng)
      );
      const rectanglePoints = [
        southWest,
        window.L.latLng(southWest.lat, northEast.lng),
        northEast,
        window.L.latLng(northEast.lat, southWest.lng)
      ];
      this.pushDrawObject({ type: DRAW_MODES.RECTANGLE, points: rectanglePoints });
      this.state.drawing.currentPoints = [];
      this.clearDrawingPreview();
      this.updateDrawingPanel();
      this.zoomToRoof();
      return;
    }

    if (mode === DRAW_MODES.CIRCLE && points.length >= 2) {
      const radius = this.map.distance(points[0], points[1]);
      if (radius > 0) {
        this.pushDrawObject({ type: DRAW_MODES.CIRCLE, center: points[0], radius });
      }
      this.state.drawing.currentPoints = [];
      this.state.drawing.currentVertex = null;
      this.clearDrawingPreview();
      this.updateDrawingPanel();
    }
  }

  createRoofPolygon(points) {
    const roofPoints = points.map((point) => window.L.latLng(point.lat, point.lng));
    const roof = {
      id: `roof-${this.state.drawing.nextId}`,
      points: roofPoints,
      validated: false,
      orientationSource: "auto",
      azimuthDeg: null,
      tiltDeg: 30,
      requestedPanelCount: null,
      panels: [],
      area: computePolygonAreaSquareMeters(roofPoints),
      perimeter: computePerimeterMeters(roofPoints, this.map),
      orientation: computePolygonOrientation(roofPoints),
      obstacles: []
    };

    ensureRoofEnergyState(roof, this.map);
    if (roof.orientationSource === "auto") {
      roof.azimuthDeg = calculateRoofAzimuthFromGeometry(roof, this.map);
    }

    return roof;
  }

  updateRoofPolygonMetrics(roofPolygon) {
    roofPolygon.area = computePolygonAreaSquareMeters(roofPolygon.points);
    roofPolygon.perimeter = computePerimeterMeters(roofPolygon.points, this.map);
    roofPolygon.orientation = computePolygonOrientation(roofPolygon.points);
    ensureRoofEnergyState(roofPolygon, this.map);
    if (roofPolygon.orientationSource === "auto") {
      roofPolygon.azimuthDeg = calculateRoofAzimuthFromGeometry(roofPolygon, this.map);
    }

    if (USE_LAYOUT_ENGINE_V11) {
      const controller = ensureLayoutV11Controller?.();
      const state = controller?.getState?.();
      const roofV40 = (state?.roofs || []).find((roof) => String(roof?.id) === String(roofPolygon?.id)) || null;
      if (roofV40) {
        const normalized = normalizeRoofPoints(roofPolygon.points);
        roofV40.pointsLatLng = normalized;
        roofV40.points = normalized;
        roofV40.area = Number(roofPolygon.area) || 0;
        roofV40.perimeter = Number(roofPolygon.perimeter) || 0;
        roofV40.validated = roofPolygon.validated === true;
        roofV40.locked = roofPolygon.validated === true;
      }
    }

    markProductionAsStale("La géométrie a changé. Recalculez la production.");
  }

  getSelectedRoofPolygon() {
    return this.state.drawing.roofPolygons.find(
      (polygon) => polygon.id === this.state.drawing.selectedRoofPolygonId
    ) || null;
  }

  getPanelLayoutByRoofId(roofPolygonId) {
    const roof = this.state.drawing.roofPolygons.find((polygon) => String(polygon.id) === String(roofPolygonId)) || null;
    if (!roof) {
      return null;
    }
    ensureRoofLayoutState(roof);
    return {
      roofPolygonId: roof.id,
      panels: roof.panels,
      panelCount: roof.panels.length,
      installedPower: calculatePanelsInstalledPowerKwp(roof.panels),
      usedArea: roof.panels.length * DEFAULT_PANEL_PROFILE.areaM2,
      remainingArea: Math.max((roof.area || 0) - (roof.panels.length * DEFAULT_PANEL_PROFILE.areaM2), 0),
      orientation: roof.panels[0]?.orientation || PANEL_ORIENTATION.PORTRAIT,
      panelWidth: roof.panels[0]?.width || this.state.drawing.panelConfig.panelWidth,
      panelHeight: roof.panels[0]?.height || this.state.drawing.panelConfig.panelHeight,
      horizontalGap: this.state.drawing.panelConfig.horizontalGap,
      verticalGap: this.state.drawing.panelConfig.verticalGap,
      edgeSetback: this.state.drawing.panelConfig.edgeSetback,
      powerPerPanelKw: this.state.drawing.panelConfig.powerPerPanelKw,
      occupancyRate: roof.area > 0 ? Math.min(((roof.panels.length * DEFAULT_PANEL_PROFILE.areaM2) / roof.area) * 100, 100) : 0,
      excludedByObstacles: 0,
      startOffsetX: 0,
      startOffsetY: 0,
      angle: getRoofLocalAngle(roof)
    };
  }

  getCurrentRoofBounds() {
    if (!this.map || !window.L) {
      return null;
    }

    const selectedRoof = this.getSelectedRoofPolygon();
    if (selectedRoof && Array.isArray(selectedRoof.points) && selectedRoof.points.length >= 3) {
      return window.L.polygon(selectedRoof.points).getBounds();
    }

    if (this.state.drawing.roofPolygons.length) {
      const fallbackRoof = this.state.drawing.roofPolygons[this.state.drawing.roofPolygons.length - 1];
      return window.L.polygon(fallbackRoof.points).getBounds();
    }

    const rectangleCandidate = [...this.state.drawing.objects]
      .reverse()
      .find((object) => object.type === DRAW_MODES.RECTANGLE && Array.isArray(object.points) && object.points.length >= 3);
    if (rectangleCandidate) {
      return window.L.polygon(rectangleCandidate.points).getBounds();
    }

    return null;
  }

  zoomToRoof(options = {}) {
    if (!this.map) {
      return;
    }

    const bounds = this.getCurrentRoofBounds();
    if (!bounds || !bounds.isValid()) {
      return;
    }

    const shellSidebar = document.querySelector(".sidebar");
    const shellSidebarWidth = shellSidebar ? shellSidebar.getBoundingClientRect().width : 0;
    const layoutPanelOpen = this.dom.layoutPanel && !this.dom.layoutPanel.classList.contains("is-collapsed");
    const leftPadding = layoutPanelOpen
      ? Math.max(32, Math.round(shellSidebarWidth * 0.14) + 32)
      : 32;

    const measureControlWidth = this.roofMeasurementsElements && !this.roofMeasurementsElements.root.hidden
      ? this.roofMeasurementsElements.root.getBoundingClientRect().width
      : 0;
    const rightPadding = Math.max(80, Math.round(measureControlWidth) + 24);
    const maxZoom = Math.min(21, this.map.getMaxZoom());

    this.map.fitBounds(bounds, {
      paddingTopLeft: [leftPadding, 80],
      paddingBottomRight: [rightPadding, 100],
      maxZoom,
      animate: options.animate !== false,
      duration: 0.5
    });

    this.map.once("moveend", () => {
      if (!bounds.isValid()) {
        return;
      }
      const currentZoom = this.map.getZoom();
      const hardMaxZoom = this.map.getMaxZoom();
      if (currentZoom >= hardMaxZoom) {
        return;
      }
      const southWest = this.map.latLngToContainerPoint(bounds.getSouthWest());
      const northEast = this.map.latLngToContainerPoint(bounds.getNorthEast());
      const widthPx = Math.abs(northEast.x - southWest.x);
      const heightPx = Math.abs(southWest.y - northEast.y);
      if (Math.max(widthPx, heightPx) < 240) {
        this.map.setZoom(Math.min(currentZoom + 1, hardMaxZoom), { animate: true });
      }
    });
  }

  updateRoofZoomButtonState() {
    if (!this.dom.roofZoomButton) {
      return;
    }
    const bounds = this.getCurrentRoofBounds();
    this.dom.roofZoomButton.disabled = !(bounds && bounds.isValid());
  }

  recalculateSelectedPanelLayout() {
    let selected = this.getSelectedRoofPolygon();
    if (!selected && this.state.drawing.roofPolygons.length === 1) {
      selected = this.state.drawing.roofPolygons[0];
      this.state.drawing.selectedRoofPolygonId = selected.id;
    }
    if (!selected) {
      this.state.drawing.selectedPanelId = null;
      this.renderPanelLayouts();
      this.updateLayoutPanel();
      return;
    }
    this.recalculatePanelLayoutForRoof(selected.id);
  }

  recalculatePanelLayoutForRoof(roofPolygonId) {
    const roofPolygon = this.state.drawing.roofPolygons.find((polygon) => polygon.id === roofPolygonId);
    if (!roofPolygon) {
      this.state.drawing.selectedPanelId = null;
      panels = [];
      this.renderPanelLayouts();
      this.updateLayoutPanel();
      updateGenerateLayoutButtonState();
      return;
    }

    const normalizedRoof = ensureRoofLayoutState(roofPolygon);
    const existingLayout = this.getPanelLayoutByRoofId(roofPolygonId);
    activeRoofId = roofPolygon.id;
    applicationState.activeRoofId = roofPolygon.id;

    if (existingLayout && Array.isArray(normalizedRoof.panels)) {
      panels = normalizedRoof.panels;
      this.recalculatePanelLayoutMetrics(existingLayout);
      this.state.drawing.optimizationResult = this.panelLayoutEngine.createLayoutOptimizationResult({
        orientation: existingLayout.orientation,
        panels: existingLayout.panels,
        panelCount: existingLayout.panelCount,
        installedPower: existingLayout.installedPower,
        usedArea: existingLayout.usedArea,
        occupancyRate: existingLayout.occupancyRate,
        excludedByObstacles: existingLayout.excludedByObstacles,
        startOffsetX: existingLayout.startOffsetX,
        startOffsetY: existingLayout.startOffsetY,
        angle: existingLayout.angle
      });
    } else {
      panels = [];
      this.state.drawing.optimizationResult = null;
    }

    this.renderPanelLayouts();
    this.updateLayoutPanel();
    updateGenerateLayoutButtonState();
    updateContinueToLayoutButton();
  }

  optimizeSelectedPanelLayout() {
    let selected = this.getSelectedRoofPolygon();
    if (!selected && this.state.drawing.roofPolygons.length === 1) {
      selected = this.state.drawing.roofPolygons[0];
      this.state.drawing.selectedRoofPolygonId = selected.id;
    }
    if (!selected) {
      this.updateLayoutPanel();
      return;
    }

    this.snapshotDrawingState();
    const config = {
      ...this.state.drawing.panelConfig,
      forbiddenZones: this.state.drawing.forbiddenZones,
      targetPanelCount: getDesiredPanelCount()
    };
    const best = this.panelLayoutEngine.optimizeLayout(selected, config);
    const layout = this.panelLayoutEngine.createPanelLayout({
      roofPolygonId: selected.id,
      panels: best.panels,
      panelCount: best.panelCount,
      installedPower: best.installedPower,
      usedArea: best.usedArea,
      remainingArea: Math.max(selected.area - best.usedArea, 0),
      orientation: best.orientation,
      panelWidth: this.state.drawing.panelConfig.panelWidth,
      panelHeight: this.state.drawing.panelConfig.panelHeight,
      horizontalGap: this.state.drawing.panelConfig.horizontalGap,
      verticalGap: this.state.drawing.panelConfig.verticalGap,
      edgeSetback: this.state.drawing.panelConfig.edgeSetback,
      powerPerPanelKw: this.state.drawing.panelConfig.powerPerPanelKw,
      occupancyRate: best.occupancyRate,
      excludedByObstacles: best.excludedByObstacles,
      startOffsetX: best.startOffsetX,
      startOffsetY: best.startOffsetY,
      angle: best.angle
    });

    const existingIndex = this.state.drawing.panelLayouts.findIndex((item) => item.roofPolygonId === selected.id);
    if (existingIndex >= 0) {
      this.state.drawing.panelLayouts[existingIndex] = layout;
    } else {
      this.state.drawing.panelLayouts.push(layout);
    }

    this.state.drawing.panelConfig.orientation = best.orientation;
    this.state.drawing.optimizationResult = best;
    this.state.drawing.selectedPanelId = null;
    this.selectionManager.clear();
    selectedPanelIds.clear();
    this.state.drawing.selectedPanelIds = [];
    panels = layout.panels;
    this.renderPanelLayouts();
    this.updateLayoutPanel();
  }

  realignSelectedPanels() {
    const selectedRoof = this.getSelectedRoofPolygon();
    if (!selectedRoof) {
      return;
    }
    const layout = this.getPanelLayoutByRoofId(selectedRoof.id);
    if (!layout || !layout.panels.length) {
      return;
    }

    const config = {
      ...this.state.drawing.panelConfig,
      forbiddenZones: this.state.drawing.forbiddenZones
    };
    const realigned = this.panelLayoutEngine.realignExistingPanels(selectedRoof, config, layout.panels);
    if (!Array.isArray(realigned) || !realigned.length) {
      if (this.dom.layoutExclusionSummary) {
        this.dom.layoutExclusionSummary.textContent = "Réalignement impossible, lancer l'optimisation complète.";
      }
      return;
    }

    layout.panels = realigned.map((panel, index) => {
      const localCorners = getPanelCorners(panel);
      const latLngCorners = localPolygonToLatLngPolygon(this.map, localCorners);
      const normalized = this.panelLayoutEngine.createPanel({
        ...panel,
        id: layout.panels[index] ? layout.panels[index].id : panel.id,
        center: panel.center,
        x: panel.center.x,
        y: panel.center.y,
        rotation: panel.angle,
        latLngCorners,
        selected: false
      });
      normalized.valid = true;
      return normalized;
    });
    panels = layout.panels;
    this.recalculatePanelLayoutMetrics(layout);
    this.renderPanelLayouts();
    this.updateLayoutPanel();
  }

  getExclusionPolygonsXY(roofPolygon) {
    if (!roofPolygon || !Array.isArray(roofPolygon.points) || roofPolygon.points.length < 3) {
      return [];
    }
    const originLat = roofPolygon.points[0].lat;
    const allExclusions = [
      ...(Array.isArray(roofPolygon.obstacles) ? roofPolygon.obstacles : []),
      ...(Array.isArray(this.state.drawing.forbiddenZones) ? this.state.drawing.forbiddenZones : [])
    ];

    return allExclusions
      .filter((zone) => zone && Array.isArray(zone.points) && zone.points.length >= 3)
      .map((zone) => zone.points.map((point) => latLngToPlanarMeters(point, originLat)));
  }

  isPanelPlacementValid(layout, panelId, candidateCorners) {
    const roofPolygon = this.state.drawing.roofPolygons.find((polygon) => polygon.id === layout.roofPolygonId);
    if (!roofPolygon || !Array.isArray(candidateCorners) || candidateCorners.length < 4) {
      return false;
    }
    const roofLocalPolygon = latLngPolygonToLocalPolygon(this.map, roofPolygon.points);
    const insetRoofPolygon = getInsetRoofPolygon(roofLocalPolygon, layout.edgeSetback || this.state.drawing.panelConfig.edgeSetback || 0);
    const obstaclePolygons = this.getExclusionPolygonsXY(roofPolygon);
    const candidateLocalCorners = candidateCorners.map((point) => {
      const projected = this.map.options.crs.project(point);
      return { x: projected.x, y: projected.y };
    });
    const center = getPanelsCenter([createPanelModel({
      id: panelId,
      center: {
        x: candidateLocalCorners.reduce((sum, corner) => sum + corner.x, 0) / candidateLocalCorners.length,
        y: candidateLocalCorners.reduce((sum, corner) => sum + corner.y, 0) / candidateLocalCorners.length
      },
      width: layout.panelWidth,
      height: layout.panelHeight,
      angle: layout.angle || 0,
      orientation: layout.orientation
    })]);
    const candidatePanel = createPanelModel({
      id: panelId,
      center,
      width: layout.panelWidth,
      height: layout.panelHeight,
      angle: layout.angle || 0,
      orientation: layout.orientation
    });
    return validatePanelPlacement(candidatePanel, {
      roofPolygon: roofLocalPolygon,
      insetRoofPolygon,
      obstacles: obstaclePolygons,
      panels: layout.panels,
      ignoredPanelId: panelId
    });
  }

  beginPanelDrag(_layout, panel, eventOrLatLng) {
    startPanelDrag(eventOrLatLng, panel?.id);
  }

  handlePanelDragMove(eventOrLatLng) {
    moveSelectedPanelsDuringDrag(eventOrLatLng);
  }

  finishPanelDrag() {
    finishPanelDrag();
  }

  recalculateAllPanelLayouts() {
    this.state.drawing.selectedPanelId = null;

    const selectedRoof = this.getSelectedRoofPolygon();
    if (selectedRoof) {
      const selectedLayout = this.getPanelLayoutByRoofId(selectedRoof.id);
      this.state.drawing.optimizationResult = selectedLayout
        ? this.panelLayoutEngine.createLayoutOptimizationResult({
            orientation: selectedLayout.orientation,
            panels: selectedLayout.panels,
            panelCount: selectedLayout.panelCount,
            installedPower: selectedLayout.installedPower,
            usedArea: selectedLayout.usedArea,
            occupancyRate: selectedLayout.occupancyRate,
            excludedByObstacles: selectedLayout.excludedByObstacles,
            startOffsetX: selectedLayout.startOffsetX,
            startOffsetY: selectedLayout.startOffsetY
          })
        : null;
    } else {
      this.state.drawing.optimizationResult = null;
    }

    panels = selectedRoof ? (ensureRoofLayoutState(selectedRoof)?.panels || []) : [];

    this.renderPanelLayouts();
    this.updateLayoutPanel();
    updateGenerateLayoutButtonState();
  }

  rebuildForbiddenZonesFromObjects() {
    const zones = [];
    this.state.drawing.objects.forEach((object) => {
      if (object.type === DRAW_MODES.RECTANGLE && Array.isArray(object.points) && object.points.length >= 3) {
        zones.push({
          id: `forbidden-${object.id}`,
          points: object.points.map((point) => window.L.latLng(point.lat, point.lng))
        });
      }

      if (object.type === DRAW_MODES.CIRCLE && object.center && Number.isFinite(object.radius) && object.radius > 0) {
        const ringPoints = [];
        const segments = 24;
        for (let i = 0; i < segments; i += 1) {
          const angle = (i / segments) * 360;
          ringPoints.push(destinationLatLng(object.center, angle, object.radius));
        }
        zones.push({
          id: `forbidden-${object.id}`,
          points: ringPoints
        });
      }
    });

    this.state.drawing.forbiddenZones = zones;
  }

  recalculatePanelLayoutMetrics(layout) {
    if (!layout) {
      return;
    }
    const selectedRoof = this.state.drawing.roofPolygons.find((polygon) => polygon.id === layout.roofPolygonId);
    const panelAreaM2 = DEFAULT_PANEL_PROFILE.lengthM * DEFAULT_PANEL_PROFILE.widthM;
    const usedArea = layout.panels.length * panelAreaM2;
    layout.panelCount = layout.panels.length;
    layout.usedArea = usedArea;
    layout.installedPower = calculatePanelsInstalledPowerKwp(layout.panels);
    layout.remainingArea = selectedRoof ? Math.max(selectedRoof.area - usedArea, 0) : 0;
    layout.occupancyRate = selectedRoof && selectedRoof.area > 0 ? Math.min((usedArea / selectedRoof.area) * 100, 100) : 0;
  }

  deleteSelectedPanel() {
    const selectedRoof = this.getSelectedRoofPolygon();
    const selectedPanelId = this.state.drawing.selectedPanelId;
    if (!selectedRoof || !selectedPanelId) {
      return;
    }

    const roof = ensureRoofLayoutState(selectedRoof);
    const layout = this.getPanelLayoutByRoofId(selectedRoof.id);
    if (!layout) {
      return;
    }

    const panelIndex = roof.panels.findIndex((panel) => panel.id === selectedPanelId);
    if (panelIndex < 0) {
      return;
    }

    this.snapshotDrawingState();
    roof.panels.splice(panelIndex, 1);
    panels = roof.panels;
    this.state.drawing.selectedPanelId = null;
    this.recalculatePanelLayoutMetrics(layout);
    this.state.drawing.optimizationResult = this.panelLayoutEngine.createLayoutOptimizationResult({
      orientation: layout.orientation,
      panels: layout.panels,
      panelCount: layout.panelCount,
      installedPower: layout.installedPower,
      usedArea: layout.usedArea,
      occupancyRate: layout.occupancyRate,
      excludedByObstacles: layout.excludedByObstacles,
      startOffsetX: layout.startOffsetX,
      startOffsetY: layout.startOffsetY
    });
    this.renderPanelLayouts();
    this.updateLayoutPanel();
    savePanelsToActiveRoof();
    markProductionAsStale();
  }

  clearSelectedRoofGrid() {
    const selectedRoof = this.getSelectedRoofPolygon();
    if (!selectedRoof) {
      return;
    }

    const roof = ensureRoofLayoutState(selectedRoof);
    if (!Array.isArray(roof.panels) || roof.panels.length === 0) {
      return;
    }

    this.snapshotDrawingState();
    roof.panels = [];
    panels = roof.panels;
    this.state.drawing.optimizationResult = null;
    this.state.drawing.selectedPanelId = null;
    selectedPanelIds.clear();
    this.renderPanelLayouts();
    this.updateLayoutPanel();
    savePanelsToActiveRoof();
    markProductionAsStale();
  }

  pushRoofPolygon(points) {
    this.snapshotDrawingState();
    savePanelsToActiveRoof();
    const roofPolygon = this.createRoofPolygon(points);
    this.state.drawing.nextId += 1;
    this.state.drawing.roofPolygons.push(roofPolygon);
    this.state.drawing.roofPolygons = deduplicateRoofsByGeometry(deduplicateRoofsById(this.state.drawing.roofPolygons));
    syncRoofsToApplicationState();
    this.state.drawing.selectedRoofPolygonId = roofPolygon.id;
    applicationState.activeRoofId = roofPolygon.id;
    activeRoofId = roofPolygon.id;
    roofLayersById.set(roofPolygon.id, {
      id: roofPolygon.id,
      layer: null
    });
    roofLayers[roofPolygon.id] = roofLayersById.get(roofPolygon.id);
    updateContinueToLayoutButton();
    this.renderAllDrawingLayers();
    this.renderEditableHandles();
    selectedPanelIds.clear();
    activateRoofForLayout(roofPolygon.id);
    this.updateLayoutPanel();
    this.updateRoofMeasurementsControl();
    this.updateRoofZoomButtonState();
    this.zoomToRoof();
    handleValidRoofCreated(roofPolygon.id);
    activateHandTool();
    updateLocationAndLayoutActionsState();
    updateGenerateLayoutButtonState();
    updateRoofValidationButtons();
    updateRoofEditingControls();
    setLayoutStatus("Toiture prête. Validez la toiture pour activer le calepinage.", "info");
    markProductionAsStale("La géométrie a changé. Recalculez la production.");
  }

  deleteSelectedRoofPolygon() {
    const selectedId = this.state.drawing.selectedRoofPolygonId;
    if (!selectedId) {
      return;
    }

    const selectedRoof = this.state.drawing.roofPolygons.find((polygon) => polygon.id === selectedId) || null;
    if (!canEditRoof(selectedRoof)) {
      setLayoutStatus("Cette toiture est validée et verrouillée.", "info");
      return;
    }

    const index = this.state.drawing.roofPolygons.findIndex((polygon) => polygon.id === selectedId);
    if (index < 0) {
      return;
    }

    this.snapshotDrawingState();
    this.state.drawing.roofPolygons.splice(index, 1);
    syncRoofsToApplicationState();
    roofLayersById.delete(selectedId);
    delete roofLayers[selectedId];

    const nextActiveRoof = this.state.drawing.roofPolygons[index]
      || this.state.drawing.roofPolygons[index - 1]
      || null;

    this.state.drawing.selectedRoofPolygonId = nextActiveRoof?.id ?? null;
    applicationState.activeRoofId = nextActiveRoof?.id ?? null;
    activeRoofId = nextActiveRoof?.id ?? null;
    this.state.drawing.selectedPanelId = null;
    this.state.drawing.optimizationResult = nextActiveRoof
      ? (this.getPanelLayoutByRoofId(nextActiveRoof.id)
        ? this.panelLayoutEngine.createLayoutOptimizationResult({
            ...this.getPanelLayoutByRoofId(nextActiveRoof.id)
          })
        : null)
      : null;
    panels = nextActiveRoof ? (ensureRoofLayoutState(nextActiveRoof)?.panels || []) : [];
    selectedPanelIds.clear();
    this.renderAllDrawingLayers();
    this.renderEditableHandles();
    this.renderPanelLayouts();
    this.updateDrawingPanel();
    this.updateLayoutPanel();
    this.updateRoofMeasurementsControl();
    this.updateRoofZoomButtonState();
    loadActiveRoofPanels();
    updateContinueToLayoutButton();
    updateGenerateLayoutButtonState();
    updateRoofValidationButtons();
    updateRoofEditingControls();
    updateProjectSummary();
    updateLocationAndLayoutActionsState();
    setClientLocationStatus(
      nextActiveRoof
        ? "Toiture active mise à jour."
        : "Aucune toiture active. Dessinez une toiture pour continuer.",
      nextActiveRoof ? "info" : "warning"
    );
    markProductionAsStale("Une toiture a été supprimée. Recalculez la production.");
  }

  pushDrawObject(payload) {
    const object = {
      id: `draw-${this.state.drawing.nextId}`,
      ...payload
    };
    this.state.drawing.nextId += 1;
    this.state.drawing.objects.push(object);
    this.rebuildForbiddenZonesFromObjects();
    this.recalculateAllPanelLayouts();
    this.renderDrawnObjects();
    this.updateDrawingPanel();
    updateRoofValidationButtons();
    updateRoofEditingControls();
    markProductionAsStale("Les zones de toiture ont changé. Recalculez la production.");
  }

  renderAllDrawingLayers() {
    renderV11Roofs();
    this.renderDrawnObjects();
  }

  renderRoofPolygons() {
    if (!this.roofLayerGroup) {
      return;
    }

    this.roofLayerGroup.clearLayers();
    this.state.drawing.roofPolygons.forEach((roofPolygon) => {
      const canonicalPoints = normalizeRoofPoints(roofPolygon.points ?? roofPolygon.pointsLatLng);
      roofPolygon.points = canonicalPoints;
      roofPolygon.pointsLatLng = canonicalPoints;
      if (canonicalPoints.length < 3) {
        return;
      }

      const isSelected = roofPolygon.id === this.state.drawing.selectedRoofPolygonId;
      const lockedRoof = roofPolygon.validated === true;
      const polygonLayer = window.L.polygon(canonicalPoints, {
        pane: "roofPane",
        color: lockedRoof ? "#166534" : (isSelected ? "#064e3b" : "#065f46"),
        weight: lockedRoof ? 2 : 3,
        opacity: lockedRoof ? 0.95 : 1,
        fill: true,
        fillColor: lockedRoof ? "#22c55e" : "#16a34a",
        fillOpacity: lockedRoof ? 0.16 : (isSelected ? 0.24 : 0.30),
        interactive: true,
        className: "roof-layer"
      });

      polygonLayer.addTo(this.roofLayerGroup);
      roofLayersById.set(roofPolygon.id, {
        id: roofPolygon.id,
        layer: polygonLayer
      });
      roofLayers[roofPolygon.id] = roofLayersById.get(roofPolygon.id);
      if (polygonLayer.getElement?.()) {
        polygonLayer.getElement().classList.add("roof-layer");
        polygonLayer.getElement().style.pointerEvents = "auto";
      }
      polygonLayer.bindTooltip(
        `Perimetre: ${formatDistance(roofPolygon.perimeter)} | Surface: ${formatArea(roofPolygon.area)}`,
        { permanent: false, direction: "top", className: "draw-metrics-tooltip" }
      );

      polygonLayer.on("click", (event) => {
        if (roofDrawingInProgress || activeMapTool === "roof-draw") {
          window.L?.DomEvent?.stopPropagation?.(event);
          return;
        }

        if (panelInteractionState.mode === "move") {
          return;
        }

        if (manualPanelPlacementState?.active) {
          window.L?.DomEvent?.stopPropagation?.(event);
          return;
        }

        if (this.state.drawing.mode === DRAW_MODES.ERASE) {
          if (roofPolygon.validated === true) {
            setLayoutStatus("Déverrouillez d’abord la toiture active pour la supprimer.", "warning");
            return;
          }
          this.state.drawing.selectedRoofPolygonId = roofPolygon.id;
          this.deleteSelectedRoofPolygon();
          if (event.originalEvent) {
            window.L.DomEvent.stopPropagation(event);
          }
          return;
        }

        this.state.drawing.selectedRoofPolygonId = roofPolygon.id;
        handleRoofClick(event, roofPolygon);
        clearPanelSelection();
        selectedPanelIds.clear();
        const selectedLayout = this.getPanelLayoutByRoofId(roofPolygon.id);
        this.state.drawing.optimizationResult = selectedLayout
          ? this.panelLayoutEngine.createLayoutOptimizationResult({
              orientation: selectedLayout.orientation,
              panels: selectedLayout.panels,
              panelCount: selectedLayout.panelCount,
              installedPower: selectedLayout.installedPower,
              usedArea: selectedLayout.usedArea,
              occupancyRate: selectedLayout.occupancyRate,
              excludedByObstacles: selectedLayout.excludedByObstacles,
              startOffsetX: selectedLayout.startOffsetX,
              startOffsetY: selectedLayout.startOffsetY
            })
          : null;
        this.renderAllDrawingLayers();
        this.renderEditableHandles();
        this.renderPanelLayouts();
        this.updateDrawingPanel();
        this.updateLayoutPanel();
        this.updateRoofMeasurementsControl();
        this.updateRoofZoomButtonState();
        this.zoomToRoof();
        prepareLayoutEngine();
        updateContinueToLayoutButton();
        updateRoofValidationButtons();
        updateLocationAndLayoutActionsState();
        if (event.originalEvent) {
          window.L.DomEvent.stopPropagation(event);
        }
      });

      let dragStart = null;
      let dragSnapshotDone = false;
      polygonLayer.on("mousedown", (event) => {
        if (roofDrawingInProgress || activeMapTool === "roof-draw") {
          window.L?.DomEvent?.stopPropagation?.(event);
          return;
        }

        if (manualPanelPlacementState?.active) {
          window.L?.DomEvent?.stopPropagation?.(event);
          return;
        }

        if (!canEditRoof(roofPolygon) || this.state.drawing.mode !== DRAW_MODES.SELECTION || !isSelected) {
          return;
        }
        if (!dragSnapshotDone) {
          this.snapshotDrawingState();
          dragSnapshotDone = true;
        }
        this.map.dragging.disable();
        dragStart = event.latlng;
      });

      polygonLayer.on("mousemove", (event) => {
        if (roofDrawingInProgress || activeMapTool === "roof-draw") {
          return;
        }

        if (manualPanelPlacementState?.active) {
          return;
        }

        if (!canEditRoof(roofPolygon) || !dragStart || this.state.drawing.mode !== DRAW_MODES.SELECTION || !isSelected) {
          return;
        }
        const deltaLat = event.latlng.lat - dragStart.lat;
        const deltaLng = event.latlng.lng - dragStart.lng;
        roofPolygon.points = roofPolygon.points.map((point) => window.L.latLng(point.lat + deltaLat, point.lng + deltaLng));
        roofPolygon.validated = false;
        dragStart = event.latlng;
        this.updateRoofPolygonMetrics(roofPolygon);
        this.recalculatePanelLayoutForRoof(roofPolygon.id);
        this.renderAllDrawingLayers();
        this.renderEditableHandles();
        this.updateDrawingPanel();
        this.updateRoofMeasurementsControl();
        prepareLayoutEngine();
        updateContinueToLayoutButton();
        updateRoofValidationButtons();
        updateRoofEditingControls();
      });

      polygonLayer.on("mouseup", () => {
        if (roofDrawingInProgress || activeMapTool === "roof-draw") {
          return;
        }

        dragStart = null;
        dragSnapshotDone = false;
        this.map.dragging.enable();
      });
    });

    this.updateRoofZoomButtonState();
  }

  renderDrawnObjects() {
    if (!this.drawingLayerGroup) {
      return;
    }

    this.drawingLayerGroup.clearLayers();

    this.state.drawing.objects.forEach((object) => {
      let layer = null;
      if (object.type === DRAW_MODES.POINT) {
        layer = window.L.circleMarker(object.points[0], { radius: 5, color: "#e17b3f", weight: 2 });
      }
      if (object.type === DRAW_MODES.LINE) {
        layer = window.L.polyline(object.points, { color: "#1e4b3b", weight: 3 });
      }
      if (object.type === DRAW_MODES.MEASURE) {
        layer = window.L.polyline(object.points, { color: "#2f5f86", weight: 3, dashArray: "5 4" });
      }
      if (object.type === DRAW_MODES.POLYGON) {
        return;
      }
      if (object.type === DRAW_MODES.RECTANGLE) {
        layer = window.L.polygon(object.points, { color: "#6d5d25", weight: 2, fillOpacity: 0.18 });
      }
      if (object.type === DRAW_MODES.CIRCLE) {
        layer = window.L.circle(object.center, { radius: object.radius, color: "#3a6e8c", weight: 2, fillOpacity: 0.15 });
      }

      if (!layer) {
        return;
      }

      const metrics = this.getDrawingMetrics(object);
      const tooltipParts = [];
      if (metrics.lengthMeters > 0) {
        tooltipParts.push(`Longueur: ${formatDistance(metrics.lengthMeters)}`);
      }
      if (metrics.areaSquareMeters > 0) {
        tooltipParts.push(`Surface: ${formatArea(metrics.areaSquareMeters)}`);
      }
      if (tooltipParts.length) {
        layer.bindTooltip(tooltipParts.join(" | "), { permanent: true, direction: "top", className: "draw-metrics-tooltip" });
      }

      layer.addTo(this.drawingLayerGroup);
    });

    this.renderDrawingPreview();
  }

  renderEditableHandles() {
    if (!this.editLayerGroup) {
      return;
    }
    this.editLayerGroup.clearLayers();

    if (this.state.drawing.mode !== DRAW_MODES.SELECTION) {
      return;
    }

    const selected = this.state.drawing.roofPolygons.find(
      (polygon) => polygon.id === this.state.drawing.selectedRoofPolygonId
    );
    if (!selected || selected.validated === true) {
      return;
    }

    selected.points.forEach((point, index) => {
      const handle = window.L.marker(point, {
        draggable: true,
        icon: window.L.divIcon({ className: "roof-vertex-handle", iconSize: [12, 12] })
      }).addTo(this.editLayerGroup);

      handle.on("drag", (event) => {
        if (!canEditRoof(selected)) {
          setLayoutStatus("Cette toiture est validée et verrouillée.", "info");
          return;
        }

        selected.validated = false;
        selected.points[index] = event.latlng;
        this.state.drawing.currentVertex = event.latlng;
        this.updateRoofPolygonMetrics(selected);
        this.recalculatePanelLayoutForRoof(selected.id);
        this.renderAllDrawingLayers();
        this.renderEditableHandles();
        this.updateDrawingPanel();
        this.updateRoofMeasurementsControl();
        prepareLayoutEngine();
        updateContinueToLayoutButton();
        updateRoofValidationButtons();
        updateRoofEditingControls();
      });

      handle.on("dragstart", () => {
        this.snapshotDrawingState();
      });

      handle.on("click", (event) => {
        this.state.drawing.currentVertex = event.latlng;
        this.updateDrawingPanel();
      });
    });
  }

  clearDrawingPreview() {
    if (this.previewLayer) {
      this.drawingLayerGroup.removeLayer(this.previewLayer);
      this.previewLayer = null;
    }
  }

  renderDrawingPreview(cursorLatLng) {
    this.clearDrawingPreview();
    const mode = this.state.drawing.mode;
    const points = [...this.state.drawing.currentPoints];
    if (cursorLatLng) {
      this.state.drawing.currentVertex = cursorLatLng;
    }
    if (!points.length) {
      this.updateLiveDrawingMetrics();
      this.updateDrawingPanel();
      return;
    }

    if (cursorLatLng && mode !== DRAW_MODES.POINT && mode !== DRAW_MODES.SELECTION) {
      points.push(cursorLatLng);
    }

    if ((mode === DRAW_MODES.LINE || mode === DRAW_MODES.MEASURE) && points.length >= 2) {
      this.previewLayer = window.L.polyline(points, { color: "#e17b3f", dashArray: "4 4", weight: 2 }).addTo(this.drawingLayerGroup);
    }

    if (mode === DRAW_MODES.POLYGON && points.length >= 3) {
      this.previewLayer = window.L.polygon(points, { color: "#e17b3f", dashArray: "4 4", weight: 2, fillOpacity: 0.08 }).addTo(this.drawingLayerGroup);
    } else if (mode === DRAW_MODES.POLYGON && points.length >= 2) {
      this.previewLayer = window.L.polyline(points, { color: "#e17b3f", dashArray: "4 4", weight: 2 }).addTo(this.drawingLayerGroup);
    }

    if (mode === DRAW_MODES.RECTANGLE && points.length >= 2) {
      this.previewLayer = window.L.rectangle([points[0], points[1]], { color: "#e17b3f", dashArray: "4 4", weight: 2, fillOpacity: 0.08 }).addTo(this.drawingLayerGroup);
    }

    if (mode === DRAW_MODES.CIRCLE && points.length >= 2) {
      const radius = this.map.distance(points[0], points[1]);
      this.previewLayer = window.L.circle(points[0], { radius, color: "#e17b3f", dashArray: "4 4", weight: 2, fillOpacity: 0.08 }).addTo(this.drawingLayerGroup);
    }

    this.updateLiveDrawingMetrics(points);
    this.updateDrawingPanel();
  }

  updateLiveDrawingMetrics(previewPoints) {
    if (
      this.state.drawing.mode !== DRAW_MODES.POLYGON
      || !Array.isArray(previewPoints)
      || previewPoints.length < 2
    ) {
      this.state.drawing.liveAreaSquareMeters = 0;
      this.state.drawing.livePerimeterMeters = 0;
      return;
    }

    this.state.drawing.livePerimeterMeters = computePerimeterMeters(previewPoints, this.map);
    this.state.drawing.liveAreaSquareMeters = previewPoints.length >= 3
      ? computePolygonAreaSquareMeters(previewPoints)
      : 0;
  }

  getDrawingMetrics(object) {
    let lengthMeters = 0;
    let areaSquareMeters = 0;

    if (object.points && object.points.length >= 2) {
      for (let index = 1; index < object.points.length; index += 1) {
        lengthMeters += this.map.distance(object.points[index - 1], object.points[index]);
      }
      if (object.type === DRAW_MODES.POLYGON || object.type === DRAW_MODES.RECTANGLE) {
        lengthMeters += this.map.distance(object.points[object.points.length - 1], object.points[0]);
        areaSquareMeters = computePolygonAreaSquareMeters(object.points);
      }
    }

    if (object.type === DRAW_MODES.CIRCLE && Number.isFinite(object.radius)) {
      lengthMeters = 2 * Math.PI * object.radius;
      areaSquareMeters = Math.PI * object.radius * object.radius;
    }

    return { lengthMeters, areaSquareMeters };
  }

  updateDrawingPanel() {
    // Certains éléments du panneau historique V10 ne sont pas présents dans
    // l'interface V11. Leur absence ne doit jamais interrompre la navigation
    // ni l'initialisation de la carte.
    this.dom.drawObjects = this.dom.drawObjects || document.querySelector("#draw-objects-list");
    this.dom.drawTotalLength = this.dom.drawTotalLength || document.querySelector("#draw-total-length");
    this.dom.drawTotalArea = this.dom.drawTotalArea || document.querySelector("#draw-total-area");
    this.dom.drawModeStatus = this.dom.drawModeStatus || document.querySelector("#draw-mode-status");
    this.dom.drawPendingPoints = this.dom.drawPendingPoints || document.querySelector("#draw-pending-points");
    this.dom.drawLivePerimeter = this.dom.drawLivePerimeter || document.querySelector("#draw-live-perimeter");
    this.dom.drawLiveArea = this.dom.drawLiveArea || document.querySelector("#draw-live-area");
    this.dom.drawCurrentVertex = this.dom.drawCurrentVertex || document.querySelector("#draw-current-vertex");

    const rows = [];
    let totalLength = 0;
    let totalArea = 0;
    this.state.drawing.roofPolygons.forEach((roofPolygon) => {
      const isActiveRoof = roofPolygon.id === activeRoofId;
      rows.push(
        `<li><button type="button" class="roof-list-select" data-roof-id="${roofPolygon.id}" aria-pressed="${isActiveRoof ? "true" : "false"}"><strong>${roofPolygon.id}</strong> - RoofPolygon (${formatDistance(roofPolygon.perimeter)} | ${formatArea(roofPolygon.area)} | orientation ${roofPolygon.orientation.toFixed(1)}deg)</button></li>`
      );
      totalLength += roofPolygon.perimeter;
      totalArea += roofPolygon.area;
    });

    this.state.drawing.objects.forEach((object) => {
      const metrics = this.getDrawingMetrics(object);
      totalLength += metrics.lengthMeters;
      totalArea += metrics.areaSquareMeters;
      const detail = [];
      if (metrics.lengthMeters > 0) {
        detail.push(`L ${formatDistance(metrics.lengthMeters)}`);
      }
      if (metrics.areaSquareMeters > 0) {
        detail.push(`S ${formatArea(metrics.areaSquareMeters)}`);
      }
      rows.push(`<li><strong>${object.id}</strong> - ${DRAW_MODE_LABELS[object.type]}${detail.length ? ` (${detail.join(" | ")})` : ""}</li>`);
    });

    if (this.dom.drawObjects) {
      this.dom.drawObjects.innerHTML = rows.length ? rows.join("") : "<li>Aucun objet dessiné.</li>";
      this.dom.drawObjects.querySelectorAll("[data-roof-id]").forEach((roofButton) => {
      roofButton.addEventListener("click", () => {
        const selectedRoofId = roofButton.getAttribute("data-roof-id");
        if (!selectedRoofId) {
          return;
        }
        activateRoofForLayout(selectedRoofId);
        clearPanelSelection();
        selectedPanelIds.clear();
        this.renderAllDrawingLayers();
        this.renderEditableHandles();
        this.renderPanelLayouts();
        this.updateLayoutPanel();
        updateContinueToLayoutButton();
        prepareLayoutEngine();
        });
      });
    }
    if (this.dom.drawTotalLength) this.dom.drawTotalLength.textContent = formatDistance(totalLength);
    if (this.dom.drawTotalArea) this.dom.drawTotalArea.textContent = formatArea(totalArea);
    if (this.dom.drawModeStatus) this.dom.drawModeStatus.textContent = DRAW_MODE_LABELS[this.state.drawing.mode];
    if (this.dom.drawPendingPoints) this.dom.drawPendingPoints.textContent = String(this.state.drawing.currentPoints.length);
    if (this.dom.drawLivePerimeter) this.dom.drawLivePerimeter.textContent = formatDistance(this.state.drawing.livePerimeterMeters);
    if (this.dom.drawLiveArea) this.dom.drawLiveArea.textContent = formatArea(this.state.drawing.liveAreaSquareMeters);
    if (this.dom.drawCurrentVertex) {
      this.dom.drawCurrentVertex.textContent = this.state.drawing.currentVertex
        ? `${this.state.drawing.currentVertex.lat.toFixed(6)}, ${this.state.drawing.currentVertex.lng.toFixed(6)}`
        : "--.--, --.--";
    }

    this.updateRoofMeasurementsControl();
    this.updateRoofZoomButtonState();
  }

  renderPanelLayouts() {
    if (!this.layoutLayerGroup) {
      return;
    }
    this.layoutLayerGroup.clearLayers();
    panelLayersById.clear();
    clearRenderedPanels(panels);

    if (workspaceMode !== "layout") {
      return;
    }

    this.state.drawing.roofPolygons.forEach((roofPolygon) => {
      const normalizedRoof = ensureRoofLayoutState(roofPolygon);
      const isSelectedLayout = normalizedRoof.id === this.state.drawing.selectedRoofPolygonId;
      normalizedRoof.panels.forEach((panel) => {
        panel.selected = isSelectedLayout && this.selectionManager.isSelected(panel.id);
        if (!Array.isArray(panel.latLngCorners) || panel.latLngCorners.length < 4) {
          return;
        }
        const isSelectedPanel = panel.selected;
        panel.layer = createPanelLayer(this.layoutLayerGroup, panel, {
          pane: "solarPanelsPane",
          renderer: this.panelRenderer ?? undefined,
          interactive: isSelectedLayout,
          state: {
            selected: isSelectedPanel,
            invalid: panel.valid === false,
            visible: isSelectedLayout
          }
        });
        const layer = panel.layer;
        panelLayersById.set(String(panel.id), layer);
        layer.options.panelId = panel.id;
        layer.options.panel = panel;
        layer.options.layer = layer;
        layer.options.interactive = true;
        layer.options.bubblingMouseEvents = false;

        layer.bindTooltip(
          `Panneau ${panel.id} | ${panel.width.toFixed(2)}x${panel.height.toFixed(2)} m | rot ${panel.rotation}deg`,
          { direction: "center", className: "draw-metrics-tooltip" }
        );

        const element = layer.getElement?.();
        if (element) {
          element.style.pointerEvents = isSelectedLayout ? "auto" : "none";
        }

        if (isSelectedLayout) {
          bindPanelLayerInteractions(layer, panel, normalizedRoof);
        }
      });
    });
    const activeRoof = ensureRoofLayoutState(this.getSelectedRoofPolygon());
    panels = Array.isArray(activeRoof?.panels) ? activeRoof.panels : [];
  }

  updateLayoutPanel() {
    const selectedRoof = this.getSelectedRoofPolygon();
    const layout = selectedRoof ? this.getPanelLayoutByRoofId(selectedRoof.id) : null;
    const optimization = this.state.drawing.optimizationResult;

    if (this.dom.layoutRoofSelect) {
      const options = ["<option value=\"\">Aucune toiture sélectionnée</option>"];
      this.state.drawing.roofPolygons.forEach((polygon) => {
        const selectedAttribute = polygon.id === this.state.drawing.selectedRoofPolygonId ? " selected" : "";
        options.push(`<option value="${polygon.id}"${selectedAttribute}>${polygon.id}</option>`);
      });
      this.dom.layoutRoofSelect.innerHTML = options.join("");
    }

    this.dom.layoutOrientationInputs?.forEach((input) => {
      input.checked = input.value === this.state.drawing.panelConfig.orientation;
    });
    const panelOrientationSelect = document.getElementById("panel-orientation");
    if (panelOrientationSelect) {
      panelOrientationSelect.value = this.state.drawing.panelConfig.orientation === PANEL_ORIENTATION.LANDSCAPE
        ? PANEL_ORIENTATION.LANDSCAPE
        : PANEL_ORIENTATION.PORTRAIT;
    }
    if (this.dom.panelWidth) this.dom.panelWidth.value = this.state.drawing.panelConfig.panelWidth.toFixed(3);
    if (this.dom.panelHeight) this.dom.panelHeight.value = this.state.drawing.panelConfig.panelHeight.toFixed(3);
    if (this.dom.panelGapHorizontal) this.dom.panelGapHorizontal.value = this.state.drawing.panelConfig.horizontalGap.toFixed(2);
    if (this.dom.panelGapVertical) this.dom.panelGapVertical.value = this.state.drawing.panelConfig.verticalGap.toFixed(2);
    if (this.dom.panelEdgeSetback) this.dom.panelEdgeSetback.value = this.state.drawing.panelConfig.edgeSetback.toFixed(2);
    if (this.dom.panelPowerKw) this.dom.panelPowerKw.value = this.state.drawing.panelConfig.powerPerPanelKw.toFixed(3);

    if (this.dom.layoutRoofId) {
      this.dom.layoutRoofId.textContent = selectedRoof ? selectedRoof.id : "Aucune toiture sélectionnée";
    }
    if (this.dom.activeRoofStatus) {
      this.dom.activeRoofStatus.textContent = !selectedRoof
        ? "Non dessinée"
        : (selectedRoof.validated ? "Validée" : "Dessinée");
    }
    syncRoofEnergyInputsFromActiveRoof();
    renderProductionResults();
    if (this.dom.layoutRequestedPanelCount) {
      const requested = getDesiredPanelCount();
      this.dom.layoutRequestedPanelCount.textContent = Number.isFinite(requested) ? String(requested) : "-";
      const requestedInput = document.getElementById("requested-panel-count");
      if (requestedInput) {
        if (!usePanelV41Engine()) {
          requestedInput.value = Number.isFinite(requested) ? String(requested) : "";
        } else if (document.activeElement !== requestedInput) {
          const v41Roof = getActiveV41RoofRecord();
          const preservedValue = Number.isInteger(v41Roof?.requestedPanelCount) && v41Roof.requestedPanelCount > 0
            ? String(v41Roof.requestedPanelCount)
            : String(requestedInput.value ?? "").trim();
          requestedInput.value = preservedValue;
        }
      }
    }
    if (this.dom.panelSelectionStatus) {
      this.dom.panelSelectionStatus.textContent = selectedPanelIds.size > 1
        ? `${selectedPanelIds.size} panneaux sélectionnés`
        : (this.state.drawing.selectedPanelId ? `Panneau sélectionné : ${this.state.drawing.selectedPanelId}` : "Aucun panneau sélectionné");
    }
    if (this.dom.panelRotationAngle) {
      const selectedPanel = layout && this.state.drawing.selectedPanelId
        ? layout.panels.find((panel) => panel.id === this.state.drawing.selectedPanelId)
        : null;
      this.dom.panelRotationAngle.textContent = selectedPanel
        ? `${Math.round(selectedPanel.rotation || selectedPanel.angle || 0)}°`
        : "0°";
    }
    this.dom.selectionToolbar?.classList.toggle("is-hidden", selectedPanelIds.size === 0);
    if (this.dom.layoutOptimizedOrientation) {
      this.dom.layoutOptimizedOrientation.textContent = layout
        ? (layout.orientation === PANEL_ORIENTATION.LANDSCAPE ? "Paysage" : "Portrait")
        : "-";
    }
    if (this.dom.layoutPanelCount) {
      this.dom.layoutPanelCount.textContent = layout ? String(layout.panelCount) : "0";
    }
    if (this.dom.layoutInstalledPower) {
      this.dom.layoutInstalledPower.textContent = layout ? `${layout.installedPower.toFixed(2)} kWc` : "0.00 kWc";
    }
    if (this.dom.layoutUsedArea) {
      this.dom.layoutUsedArea.textContent = layout ? `${layout.usedArea.toFixed(2)} m2` : "0.00 m2";
    }
    if (this.dom.layoutRemainingArea) {
      this.dom.layoutRemainingArea.textContent = layout ? `${layout.remainingArea.toFixed(2)} m2` : "0.00 m2";
    }
    if (this.dom.layoutOccupancyRate) {
      this.dom.layoutOccupancyRate.textContent = layout ? `${(layout.occupancyRate || 0).toFixed(1)} %` : "0.0 %";
    }
    if (this.dom.layoutExcludedObstacles) {
      this.dom.layoutExcludedObstacles.textContent = layout ? String(layout.excludedByObstacles || 0) : "0";
    }

    if (optimization && layout && optimization.orientation) {
      if (this.dom.layoutOptimizedOrientation) {
        this.dom.layoutOptimizedOrientation.textContent = optimization.orientation === PANEL_ORIENTATION.LANDSCAPE
          ? "Paysage"
          : "Portrait";
      }
      if (this.dom.layoutOccupancyRate) {
        this.dom.layoutOccupancyRate.textContent = `${(optimization.occupancyRate || 0).toFixed(1)} %`;
      }
      if (this.dom.layoutExcludedObstacles) {
        this.dom.layoutExcludedObstacles.textContent = String(optimization.excludedByObstacles || 0);
      }
    }

    const obstacleCount = selectedRoof && Array.isArray(selectedRoof.obstacles) ? selectedRoof.obstacles.length : 0;
    const forbiddenCount = this.state.drawing.forbiddenZones.length;
    if (this.dom.layoutExclusionSummary) {
      this.dom.layoutExclusionSummary.textContent = `Obstacles exclus : ${obstacleCount} | Zones interdites : ${forbiddenCount}`;
    }

    if (this.dom.layoutTogglePanel && this.dom.layoutPanel.classList.contains("is-collapsed")) {
      this.dom.layoutPanelBody.hidden = true;
      this.dom.layoutTogglePanel.textContent = "Déplier";
      this.dom.layoutTogglePanel.setAttribute("aria-expanded", "false");
    } else if (this.dom.layoutTogglePanel) {
      this.dom.layoutPanelBody.hidden = false;
      this.dom.layoutTogglePanel.textContent = "Replier";
      this.dom.layoutTogglePanel.setAttribute("aria-expanded", "true");
    }
  }

  setBaseLayer(layerId) {
    const layer = MAP_LAYERS[layerId];
    if (!layer) {
      return;
    }

    if (layer.availability !== "available") {
      this.dom.layerAvailability.textContent = `${layer.label} : Disponible prochainement`;
      this.dom.layerAvailability.hidden = false;
      this.dom.layerAvailability.dataset.providerFamily = layer.providerFamily;
      this.syncLayerSelector(this.state.activeLayer);
      return;
    }

    this.dom.layerAvailability.hidden = true;
    this.dom.layerAvailability.textContent = "";
    delete this.dom.layerAvailability.dataset.providerFamily;

    if (layer.sourceType === "google") {
      this.activateGoogleSatelliteLayer(layer);
      return;
    }

    this.activateLeafletLayer(layer);
  }

  activateLeafletLayer(layer) {
    this.dom.googleMap.hidden = true;
    this.dom.map.hidden = false;
    this.dom.error.hidden = true;

    if (this.baseLayer) {
      this.map.removeLayer(this.baseLayer);
    }

    this.baseLayer = layer.createTileLayer(window.L);
    this.baseLayer.addTo(this.map);

    const hasKnownGps = Number.isFinite(this.state.latitude) && Number.isFinite(this.state.longitude);
    if (hasKnownGps) {
      this.map.setView([this.state.latitude, this.state.longitude], this.state.zoom);
      this.setMarker(this.state.latitude, this.state.longitude, true);
    }

    this.state.activeLayer = layer.id;
    this.state.activeProvider = layer.providerKey;
    this.dom.map.dataset.provider = this.state.activeProvider;
    this.dom.providerChip.textContent = `Fournisseur actif : ${this.state.activeProvider}`;
    this.syncLayerSelector(layer.id);

    requestAnimationFrame(() => {
      this.map.invalidateSize();
    });
  }

  activateGoogleSatelliteLayer(layer) {
    loadGoogleMapsApi()
      .then(() => {
        this.dom.map.hidden = true;
        this.dom.googleMap.hidden = false;
        this.dom.error.hidden = true;

        if (!this.googleMap) {
          const address = getProjectSiteAddress();
          const latitude = Number(address?.latitude);
          const longitude = Number(address?.longitude);
          const hasProjectCoordinates = Number.isFinite(latitude) && Number.isFinite(longitude);
          const center = hasProjectCoordinates
            ? { lat: latitude, lng: longitude }
            : { lat: DEFAULT_MAP_CENTER_FRANCE.latitude, lng: DEFAULT_MAP_CENTER_FRANCE.longitude };
          const zoom = hasProjectCoordinates ? 20 : DEFAULT_MAP_CENTER_FRANCE.zoom;

          this.googleMap = new window.google.maps.Map(this.dom.googleMap, {
            center,
            zoom,
            mapTypeId: window.google.maps.MapTypeId.SATELLITE,
            streetViewControl: false,
            fullscreenControl: false,
            mapTypeControl: false
          });
        }

        this.googleMap.setMapTypeId(window.google.maps.MapTypeId.SATELLITE);
        this.bindGoogleInteractions();

        const hasKnownGps = Number.isFinite(this.state.latitude) && Number.isFinite(this.state.longitude);
        if (hasKnownGps) {
          this.googleMap.setCenter({ lat: this.state.latitude, lng: this.state.longitude });
        } else {
          this.googleMap.setCenter({ lat: DEFAULT_MAP_CENTER_FRANCE.latitude, lng: DEFAULT_MAP_CENTER_FRANCE.longitude });
        }
        this.googleMap.setZoom(this.state.zoom);

        this.syncGoogleMarkerFromState();

        this.state.activeLayer = layer.id;
        this.state.activeProvider = layer.providerKey;
        this.dom.map.dataset.provider = this.state.activeProvider;
        this.dom.providerChip.textContent = `Fournisseur actif : ${this.state.activeProvider}`;
        this.syncLayerSelector(layer.id);

        window.google.maps.event.trigger(this.googleMap, "resize");
      })
      .catch((error) => {
        this.dom.error.textContent = error.message;
        this.dom.error.hidden = false;
        this.dom.googleMap.hidden = true;
        this.syncLayerSelector(this.state.activeLayer);
      });
  }

  bindGoogleInteractions() {
    if (!this.googleMap || this.googleListenersBound) {
      return;
    }

    this.googleMap.addListener("zoom_changed", () => {
      const zoom = this.googleMap.getZoom();
      if (Number.isFinite(zoom)) {
        this.state.zoom = zoom;
      }
    });

    this.googleMap.addListener("mousemove", (event) => {
      if (!event.latLng) {
        return;
      }
      this.dom.cursor.textContent = `Curseur : ${event.latLng.lat().toFixed(6)}, ${event.latLng.lng().toFixed(6)}`;
    });

    this.googleMap.addListener("click", (event) => {
      if (!event.latLng) {
        return;
      }
      this.setGoogleMarker(event.latLng.lat(), event.latLng.lng());
      const zoom = this.googleMap.getZoom();
      if (Number.isFinite(zoom)) {
        this.state.zoom = zoom;
      }
    });

    this.googleListenersBound = true;
  }

  setGoogleMarker(latitude, longitude, keepStatus) {
    this.state.latitude = latitude;
    this.state.longitude = longitude;
    if (!keepStatus) {
      this.setStatus(GPS_STATUS.PENDING);
    }

    const position = { lat: latitude, lng: longitude };

    if (!this.googleMarker) {
      this.googleMarker = new window.google.maps.Marker({
        position,
        map: this.googleMap,
        draggable: true
      });

      this.googleMarker.addListener("dragend", () => {
        const current = this.googleMarker.getPosition();
        if (!current) {
          return;
        }
        this.state.latitude = current.lat();
        this.state.longitude = current.lng();
        const zoom = this.googleMap.getZoom();
        if (Number.isFinite(zoom)) {
          this.state.zoom = zoom;
        }
        this.setStatus(GPS_STATUS.PENDING);
      });
      return;
    }

    this.googleMarker.setPosition(position);
    this.googleMarker.setMap(this.googleMap);
  }

  syncGoogleMarkerFromState() {
    const hasKnownGps = Number.isFinite(this.state.latitude) && Number.isFinite(this.state.longitude);
    if (!hasKnownGps) {
      if (this.googleMarker) {
        this.googleMarker.setMap(null);
      }
      return;
    }

    this.setGoogleMarker(this.state.latitude, this.state.longitude, true);
  }

  recenterActiveMap() {
    const address = getProjectSiteAddress();
    const latitude = Number(address?.latitude);
    const longitude = Number(address?.longitude);
    const hasKnownGps = Number.isFinite(latitude) && Number.isFinite(longitude);
    const center = hasKnownGps
      ? [latitude, longitude]
      : [DEFAULT_MAP_CENTER_FRANCE.latitude, DEFAULT_MAP_CENTER_FRANCE.longitude];

    const googleLayerActive = this.state.activeLayer === "googleSatellite" && this.googleMap;
    if (googleLayerActive) {
      this.googleMap.setCenter({ lat: center[0], lng: center[1] });
      this.googleMap.setZoom(hasKnownGps ? 20 : DEFAULT_MAP_CENTER_FRANCE.zoom);
      return;
    }

    this.map.setView(center, hasKnownGps ? 20 : DEFAULT_MAP_CENTER_FRANCE.zoom);
    this.state.zoom = this.map.getZoom();
  }

  syncLayerSelector(activeLayerId) {
    this.dom.layerInputs.forEach((input) => {
      input.checked = input.value === activeLayerId;
      const optionLabel = input.closest(".layer-option");
      if (optionLabel) {
        optionLabel.classList.toggle("is-active", input.value === activeLayerId);
      }
    });
  }

  setMarker(latitude, longitude, keepStatus) {
    this.state.latitude = latitude;
    this.state.longitude = longitude;
    if (!keepStatus) {
      this.setStatus(GPS_STATUS.PENDING);
    }

    if (!this.marker) {
      this.marker = window.L.marker([latitude, longitude], { draggable: true }).addTo(this.map);
      this.marker.on("dragend", () => {
        const position = this.marker.getLatLng();
        this.state.latitude = position.lat;
        this.state.longitude = position.lng;
        this.state.zoom = this.map.getZoom();
        this.setStatus(GPS_STATUS.PENDING);
      });
      return;
    }

    this.marker.setLatLng([latitude, longitude]);
  }

  clearMarker() {
    this.state.latitude = null;
    this.state.longitude = null;
    if (this.marker) {
      this.marker.remove();
      this.marker = null;
    }
    if (this.googleMarker) {
      this.googleMarker.setMap(null);
      this.googleMarker = null;
    }
  }

  setStatus(status) {
    this.state.status = status;
    if (!this.dom.statusValue) {
      return;
    }
    this.dom.statusValue.textContent = status;
    this.dom.statusValue.classList.remove("is-missing", "is-pending", "is-validated");
    if (status === GPS_STATUS.MISSING) {
      this.dom.statusValue.classList.add("is-missing");
    }
    if (status === GPS_STATUS.PENDING) {
      this.dom.statusValue.classList.add("is-pending");
    }
    if (status === GPS_STATUS.VALIDATED) {
      this.dom.statusValue.classList.add("is-validated");
    }
  }
}

function createMapProvider(providerName, state, dom) {
  if (providerName === "leaflet-osm") {
    return new LeafletProvider(state, dom);
  }
  throw new Error("Provider cartographique non supporte dans cette etape.");
}

function setAutomaticLocationStatus(message, type = "info") {
  const status = document.getElementById("automatic-location-status");
  if (!status) {
    return;
  }
  status.textContent = message;
  status.dataset.statusType = type;
}

function setClientLocationStatus(message, type = "info") {
  setAutomaticLocationStatus(message, type);
}

function setClientFormStatus(message, type = "info") {
  const status = document.getElementById("client-form-status");
  if (!status) {
    return;
  }
  status.textContent = message;
  status.classList.remove("is-loading", "is-success", "is-warning", "is-error");
  if (type !== "info") {
    status.classList.add(`is-${type}`);
  }
}

function showClientFormError(message) {
  setClientFormStatus(message, "error");
}

function setLayoutStatus(message, type = "info") {
  const element = document.getElementById("layout-status");
  if (!element) {
    return;
  }
  element.textContent = message;
  element.classList.remove("is-info", "is-success", "is-warning", "is-error");
  element.classList.add(`is-${type}`);
}

function isRoofValidated() {
  const roof = getActiveRoofRecord();

  return Boolean(
    roof
    && roof.validated === true
    && normalizeRoofPoints(roof.points).length >= 3
  );
}

function canEditRoof(roof) {
  return Boolean(
    roof
    && roof.validated !== true
  );
}

function getActiveRoofLayer() {
  const roofRecord = getActiveRoofRecord();
  const roofId = roofRecord?.id ?? activeRoofId ?? applicationState.activeRoofId ?? null;
  if (!roofId) {
    return null;
  }
  const layerRecord = roofLayersById.get(roofId) ?? roofLayers?.[roofId] ?? null;
  return layerRecord?.layer ?? null;
}

function lockActiveRoofLayer() {
  const roofLayer = getActiveRoofLayer?.();

  if (!roofLayer) {
    return;
  }

  if (roofLayer.editing?.disable) {
    roofLayer.editing.disable();
  }

  if (roofLayer.dragging?.disable) {
    roofLayer.dragging.disable();
  }

  roofLayer.options.interactive = true;
  roofLayer.options.className = "roof-layer";

  if (roofLayer.getElement?.()) {
    roofLayer.getElement().style.pointerEvents = "auto";
    roofLayer.getElement().classList.add("roof-layer");
  }

  roofLayer.setStyle?.({
    color: "#166534",
    weight: 2,
    opacity: 0.95,
    fillColor: "#22c55e",
    fillOpacity: 0.16
  });

  applyRoofPaneInteractionState();
}

function updateRoofLayoutProgress() {
  const roofStatus = document.getElementById("roof-step-status");
  const panelStatus = document.getElementById("panel-step-status");
  const activeRoof = getActiveRoofRecord();
  const isValidated = activeRoof?.validated === true;

  if (roofStatus) {
    roofStatus.textContent = isValidated
      ? "1. Toiture validée"
      : "1. Définir la toiture";
  }

  if (panelStatus) {
    panelStatus.textContent = isValidated
      ? "2. Calepinage disponible"
      : "2. Calepinage verrouillé";
  }
}

function updateRoofEditingControls() {
  const activeRoof = getActiveRoofRecord();
  const roofReady = normalizeRoofPoints(activeRoof?.points ?? activeRoof?.pointsLatLng).length >= 3;
  const locked = activeRoof?.validated === true;

  const editButton = document.getElementById("edit-roof-button");
  if (editButton) {
    editButton.disabled = !roofReady || locked;
  }

  const deleteButton = document.getElementById("draw-delete-polygon");
  if (deleteButton) {
    deleteButton.disabled = !roofReady || locked;
  }
}

function updateRoofValidationButtons() {
  const validateButton = document.getElementById("validate-roof-button");
  const unlockButton = document.getElementById("unlock-roof-button");

  const activeRoof = getActiveRoofRecord();
  const hasRoof = normalizeRoofPoints(activeRoof?.points ?? activeRoof?.pointsLatLng).length >= 3;
  const roofLocked = activeRoof?.validated === true;

  if (validateButton) {
    validateButton.disabled = !hasRoof || roofLocked;
    validateButton.classList.toggle("is-hidden", roofLocked);
  }

  if (unlockButton) {
    unlockButton.classList.toggle("is-hidden", !roofLocked);
  }

  applicationState.roofValidated = roofLocked;

  applyRoofPaneInteractionState();
  updateRoofLayoutProgress();
}

function stopAllPanelDragging() {
  finishPanelDrag?.();
}

function validateActiveRoof() {
  const roofFsm = ensureRoofStateMachine();
  if (USE_LAYOUT_ENGINE_V11) {
    const controller = ensureLayoutV11Controller();
    const validatedRoof = controller?.validateActiveRoof?.();

    if (!validatedRoof) {
      setLayoutStatus(
        "Dessinez d’abord une toiture valide.",
        "warning"
      );
      return false;
    }

    syncRoofsToApplicationState();
    applicationState.layoutVersion = 11;
    roofFsm.setSelection(validatedRoof.id);
    roofFsm.validateRoof();

    lockActiveRoofLayer();
    finishV11RoofDrawingMode();
    stopAllMapDrawingModes?.();
    clearV11RoofDrawingArtifacts();
    setActiveMapTool("hand");
    setLayoutInteractionMode("panels");
    updateRoofValidationButtons();
    updateRoofEditingControls();
    updateGenerateLayoutButtonState?.();

    setLayoutStatus(
      "Toiture validée et verrouillée (V11).",
      "success"
    );

    return true;
  }

  const activeRoof = getActiveRoofRecord();

  if (!activeRoof || normalizeRoofPoints(activeRoof.points).length < 3) {
    setLayoutStatus(
      "Dessinez d’abord une toiture valide.",
      "warning"
    );
    return false;
  }

  stopAllMapDrawingModes?.();

  activeRoof.validated = true;
  syncRoofsToApplicationState();
  roofFsm.setSelection(activeRoof.id);
  roofFsm.validateRoof();

  lockActiveRoofLayer();
  stopAllMapDrawingModes?.();
  setActiveMapTool("hand");
  setLayoutInteractionMode("panels");
  updateRoofValidationButtons();
  updateRoofEditingControls();
  updateGenerateLayoutButtonState?.();

  setLayoutStatus(
    "Toiture validée. Vous pouvez maintenant générer et déplacer les panneaux.",
    "success"
  );

  return true;
}

function unlockActiveRoof() {
  const roofFsm = ensureRoofStateMachine();
  const activeRoof = getActiveRoofRecord();
  if (!activeRoof) {
    return;
  }

  activeRoof.validated = false;
  if (USE_LAYOUT_ENGINE_V11) {
    activeRoof.locked = false;
    layoutV11Controller?.syncToLegacyState?.();
  }
  roofFsm.setSelection(activeRoof.id);
  setLayoutInteractionMode("panels");

  clearPanelSelection?.();
  stopAllPanelDragging?.();

  const roofLayer = getActiveRoofLayer?.();

  if (roofLayer) {
    roofLayer.options.interactive = true;
    roofLayer.options.className = "roof-layer";

    if (roofLayer.getElement?.()) {
      roofLayer.getElement().style.pointerEvents = "auto";
      roofLayer.getElement().classList.add("roof-layer");
    }

    roofLayer.setStyle?.({
      color: "#064e3b",
      weight: 3,
      opacity: 1,
      fillColor: "#16a34a",
      fillOpacity: 0.24
    });
  }

  applyRoofPaneInteractionState();

  updateRoofValidationButtons();
  updateRoofEditingControls();
  updateGenerateLayoutButtonState?.();

  setLayoutStatus(
    "Toiture déverrouillée. Modifiez-la puis validez-la de nouveau.",
    "info"
  );
}

function updateMapToolButtons() {
  const tools = {
    hand: "map-hand-tool-button",
    "roof-draw": "draw-roof-button",
    "roof-edit": "edit-roof-button",
    "roof-delete": "draw-delete-polygon"
  };

  Object.entries(tools).forEach(([tool, elementId]) => {
    const button = document.getElementById(elementId);
    if (!button) {
      return;
    }

    const active = activeMapTool === tool;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", active ? "true" : "false");
  });
}

function stopAllMapDrawingModes() {
  if (activeDrawHandler?.disable) {
    activeDrawHandler.disable();
  }

  if (activeEditHandler?.disable) {
    activeEditHandler.disable();
  }

  if (activeDeleteHandler?.disable) {
    activeDeleteHandler.disable();
  }

  activeDrawHandler = null;
  activeEditHandler = null;
  activeDeleteHandler = null;

  if (workspaceProvider?.state?.drawing) {
    workspaceProvider.state.drawing.currentPoints = [];
    workspaceProvider.state.drawing.currentVertex = null;
    workspaceProvider.state.drawing.liveAreaSquareMeters = 0;
    workspaceProvider.state.drawing.livePerimeterMeters = 0;
  }
  workspaceProvider?.clearDrawingPreview?.();

  const map = workspaceProvider?.map;
  if (!isRoofValidated()) {
    map?.doubleClickZoom?.enable();
    map?.dragging?.enable();
  } else {
    restoreMapNavigationAfterPanelDrag();
  }

  document.body.classList.remove(
    "is-drawing-roof",
    "is-editing-roof",
    "is-deleting-roof"
  );

  if (roofDrawingInProgress) {
    finishRoofDrawingSession();
  }
}

function updateMapInteractionMode() {
  const map = workspaceProvider?.map;
  const mapContainer = map?.getContainer?.();

  if (activeMapTool === "hand") {
    workspaceProvider?.setDrawingMode?.(DRAW_MODES.SELECTION);
    if (isRoofValidated()) {
      restoreMapNavigationAfterPanelDrag();
    } else {
      map?.doubleClickZoom?.enable();
      map?.dragging?.enable();
    }
    mapContainer?.classList.add("map-mode-hand");
    return;
  }

  mapContainer?.classList.remove("map-mode-hand");
  map?.doubleClickZoom?.disable();
  if (!isRoofValidated()) {
    map?.dragging?.enable();
  } else {
    restoreMapNavigationAfterPanelDrag();
  }
  document.body.classList.remove("is-drawing-roof", "is-editing-roof", "is-deleting-roof");

  if (activeMapTool === "roof-draw") {
    document.body.classList.add("is-drawing-roof");

    // V11 utilise Leaflet.Draw pour tracer la toiture. Ne jamais activer en
    // parallèle l'ancien moteur de dessin du workspaceProvider : il crée sa
    // propre prévisualisation pointillée qui reste attachée au curseur après
    // la fermeture du polygone.
    if (USE_LAYOUT_ENGINE_V11) {
      workspaceProvider?.setDrawingMode?.(DRAW_MODES.SELECTION);
      workspaceProvider?.clearDrawingPreview?.();
    } else {
      workspaceProvider?.setDrawingMode?.(DRAW_MODES.POLYGON);
    }
    return;
  }

  if (activeMapTool === "roof-edit") {
    const roof = getActiveRoofRecord();
    if (!canEditRoof(roof)) {
      setLayoutStatus("Cette toiture est validée et verrouillée.", "info");
      setActiveMapTool("hand");
      return;
    }
    document.body.classList.add("is-editing-roof");
    workspaceProvider?.setDrawingMode?.(DRAW_MODES.SELECTION);
    return;
  }

  if (activeMapTool === "roof-delete") {
    const roof = getActiveRoofRecord();
    if (!canEditRoof(roof)) {
      setLayoutStatus("Cette toiture est validée et verrouillée.", "info");
      setActiveMapTool("hand");
      return;
    }
    document.body.classList.add("is-deleting-roof");
    workspaceProvider?.setDrawingMode?.(DRAW_MODES.ERASE);
  }
}

function setActiveMapTool(tool) {
  if (manualPanelPlacementState?.active && tool !== "hand") {
    cancelManualPanelPlacement();
  }

  const allowedTools = new Set([
    "hand",
    "roof-draw",
    "roof-edit",
    "roof-delete"
  ]);

  activeMapTool = allowedTools.has(tool)
    ? tool
    : "hand";

  updateMapToolButtons();
  updateMapInteractionMode();
}

function activateHandTool() {
  stopAllMapDrawingModes();
  setActiveMapTool("hand");

  const mapContainer = workspaceProvider?.map?.getContainer?.();
  mapContainer?.classList.add("map-mode-hand");

  if (isRoofValidated()) {
    setLayoutInteractionMode("panels");
    return;
  }

  setLayoutStatus("Mode sélection actif : cliquez ou déplacez les panneaux.", "info");
}

function bindMapToolListeners() {
  if (mapToolListenersBound) {
    if (useRoofV41Engine()) {
      ensureV41ToolbarBindings();
    } else {
      installCreateRoofButton();
    }
    return;
  }

  document
    .getElementById("toggle-layout-map-height-button")
    ?.addEventListener("click", (event) => {
      event.preventDefault();
      toggleV11MapExpanded();
    });

  document
    .getElementById("map-hand-tool-button")
    ?.addEventListener("click", (event) => {
      event.preventDefault();
      activateHandTool();
    });

  if (useRoofV41Engine()) {
    ensureV41ToolbarBindings();
  } else {
    installCreateRoofButton();
  }

  if (useRoofV41Engine()) {
    mapToolListenersBound = true;
    return;
  }

  document
    .getElementById("edit-roof-button")
    ?.addEventListener("click", (event) => {
      event.preventDefault();
      if (!canEditRoof(getActiveRoofRecord())) {
        setLayoutStatus("Cette toiture est validée et verrouillée.", "info");
        return;
      }
      stopAllMapDrawingModes();
      setActiveMapTool("roof-edit");
    });

  document
    .getElementById("draw-delete-polygon")
    ?.addEventListener("click", (event) => {
      event.preventDefault();
      if (!canEditRoof(getActiveRoofRecord())) {
        setLayoutStatus("Cette toiture est validée et verrouillée.", "info");
        return;
      }
      stopAllMapDrawingModes();
      setActiveMapTool("roof-delete");
    });

  document
    .getElementById("validate-roof-button")
    ?.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();

      // Si le tracé est encore actif, ce bouton sert d'abord à fermer le
      // polygone. L'événement draw:created met ensuite la toiture en sélection.
      if (forceCompleteV11RoofDrawing(event)) {
        // La création Leaflet est asynchrone : attendre que draw:created ait
        // enregistré la toiture, puis la valider automatiquement.
        const finishAndValidate = () => {
          clearV11RoofDrawingArtifacts?.();
          workspaceProvider?.clearDrawingPreview?.();
          updateRoofValidationButtons?.();
          updateV11RoofButtons?.();
          const roof = getActiveRoofRecord?.();
          if (normalizeRoofPoints(roof?.points).length >= 3 && roof?.validated !== true) {
            validateActiveRoof();
          }
        };
        window.requestAnimationFrame?.(finishAndValidate);
        window.setTimeout?.(finishAndValidate, 120);
        window.setTimeout?.(finishAndValidate, 350);
        return;
      }

      clearV11RoofDrawingArtifacts?.();
      workspaceProvider?.clearDrawingPreview?.();
      validateActiveRoof();
    });

  document
    .getElementById("unlock-roof-button")
    ?.addEventListener("click", (event) => {
      event.preventDefault();
      unlockActiveRoof();
      setActiveMapTool("hand");
    });

  mapToolListenersBound = true;
}

function updateText(id, value) {
  const element = document.getElementById(id);
  if (element) {
    element.textContent = String(value);
  }
}

function setInputValue(id, value) {
  const input = document.getElementById(id);
  if (input && typeof value === "string") {
    input.value = value;
  }
}

function normalizeRoofPoints(points) {
  const normalizedPoints = [];

  const visit = (value) => {
    if (!value) {
      return;
    }

    if (Array.isArray(value)) {
      if (
        value.length >= 2
        && Number.isFinite(value[0])
        && Number.isFinite(value[1])
      ) {
        normalizedPoints.push({ lat: value[0], lng: value[1] });
        return;
      }

      for (const item of value) {
        visit(item);
      }
      return;
    }

    if (typeof value === "object") {
      const lat = Number.isFinite(value.lat)
        ? value.lat
        : (Number.isFinite(value.latitude) ? value.latitude : null);
      const lng = Number.isFinite(value.lng)
        ? value.lng
        : (Number.isFinite(value.longitude) ? value.longitude : null);

      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        normalizedPoints.push({ lat, lng });
      }
    }
  };

  visit(points);
  return normalizedPoints;
}

function deduplicateRoofsById(roofs) {
  const byId = new Map();

  (roofs || []).forEach((roof) => {
    const id = String(roof?.id ?? "").trim();
    if (!id || byId.has(id)) {
      return;
    }
    byId.set(id, roof);
  });

  return Array.from(byId.values());
}

function createRoofGeometrySignature(roof) {
  return normalizeRoofPoints(roof?.points ?? roof?.pointsLatLng)
    .map((point) => `${Number(point.lat).toFixed(7)},${Number(point.lng).toFixed(7)}`)
    .join("|");
}

function deduplicateRoofsByGeometry(roofs) {
  const signatures = new Set();
  const uniqueRoofs = [];

  (roofs || []).forEach((roof) => {
    const signature = createRoofGeometrySignature(roof);
    if (!signature || signatures.has(signature)) {
      return;
    }
    signatures.add(signature);
    uniqueRoofs.push(roof);
  });

  return uniqueRoofs;
}

function createUniqueRoofId() {
  const nextId = Number(workspaceProvider?.state?.drawing?.nextId ?? Date.now());
  return `roof-${nextId}`;
}

function normalizeLoadedRoof(roof, index = 0) {
  const normalizedPoints = normalizeRoofPoints(roof?.points ?? roof?.pointsLatLng);
  const fallbackId = `roof-loaded-${index + 1}`;
  const normalized = {
    ...roof,
    id: String(roof?.id ?? fallbackId),
    points: normalizedPoints,
    pointsLatLng: normalizedPoints,
    validated: roof?.validated === true,
    locked: roof?.locked === true || roof?.validated === true,
    orientationSource: roof?.orientationSource || "auto",
    azimuthDeg: Number.isFinite(Number(roof?.azimuthDeg)) ? Number(roof.azimuthDeg) : null,
    slopePercent: Number.isFinite(Number(roof?.slopePercent)) ? Number(roof.slopePercent) : DEFAULT_ROOF_SLOPE_PERCENT,
    tiltDeg: Number.isFinite(Number(roof?.tiltDeg)) ? Number(roof.tiltDeg) : getDefaultRoofTiltDeg(),
    requestedPanelCount: Number.isInteger(roof?.requestedPanelCount) ? roof.requestedPanelCount : null,
    area: Number.isFinite(Number(roof?.area)) ? Number(roof.area) : 0,
    perimeter: Number.isFinite(Number(roof?.perimeter)) ? Number(roof.perimeter) : 0,
    panels: Array.isArray(roof?.panels) ? roof.panels : [],
    obstacles: Array.isArray(roof?.obstacles) ? roof.obstacles : []
  };

  ensureRoofEnergyState(normalized, workspaceProvider?.map);
  return normalized;
}

function serializeRoof(roof) {
  return {
    ...roof,
    points: normalizeRoofPoints(roof?.points ?? roof?.pointsLatLng),
    panels: Array.isArray(roof?.panels) ? roof.panels : []
  };
}

function normalizeLoadedRoofV40(roof, index = 0) {
  const normalizedPoints = normalizeRoofPoints(roof?.pointsLatLng ?? roof?.points);
  const fallbackId = `roof-v40-loaded-${index + 1}`;
  return {
    id: String(roof?.id ?? fallbackId),
    pointsLatLng: normalizedPoints,
    points: normalizedPoints,
    validated: roof?.validated === true,
    locked: roof?.locked === true || roof?.validated === true,
    slopePercent: Number.isFinite(Number(roof?.slopePercent)) ? Number(roof.slopePercent) : DEFAULT_ROOF_SLOPE_PERCENT,
    azimuthDeg: Number.isFinite(Number(roof?.azimuthDeg)) ? Number(roof.azimuthDeg) : null,
    area: Number.isFinite(Number(roof?.area)) ? Number(roof.area) : 0,
    perimeter: Number.isFinite(Number(roof?.perimeter)) ? Number(roof.perimeter) : 0,
    panels: Array.isArray(roof?.panels) ? roof.panels : [],
    orientationSource: roof?.orientationSource || "auto",
    tiltDeg: Number.isFinite(Number(roof?.tiltDeg)) ? Number(roof.tiltDeg) : getDefaultRoofTiltDeg(),
    requestedPanelCount: Number.isInteger(roof?.requestedPanelCount) ? roof.requestedPanelCount : null,
    obstacles: Array.isArray(roof?.obstacles) ? roof.obstacles : []
  };
}

function serializeRoofV40(roof) {
  const points = normalizeRoofPoints(roof?.pointsLatLng ?? roof?.points);
  return {
    id: String(roof?.id ?? ""),
    pointsLatLng: points,
    validated: roof?.validated === true,
    locked: roof?.locked === true,
    slopePercent: Number.isFinite(Number(roof?.slopePercent)) ? Number(roof.slopePercent) : DEFAULT_ROOF_SLOPE_PERCENT,
    azimuthDeg: Number.isFinite(Number(roof?.azimuthDeg)) ? Number(roof.azimuthDeg) : null,
    area: Number.isFinite(Number(roof?.area)) ? Number(roof.area) : 0,
    perimeter: Number.isFinite(Number(roof?.perimeter)) ? Number(roof.perimeter) : 0,
    panels: Array.isArray(roof?.panels) ? roof.panels : []
  };
}

function getV40RoofsFromController() {
  if (!USE_LAYOUT_ENGINE_V11) {
    return [];
  }
  const state = ensureLayoutV11Controller?.()?.getState?.();
  return Array.isArray(state?.roofs) ? state.roofs : [];
}

function syncRoofsToApplicationState() {
  const v40Roofs = getV40RoofsFromController();
  if (v40Roofs.length > 0) {
    applicationState.roofs = deduplicateRoofsById(v40Roofs).map((roof) => serializeRoofV40(roof));
    return;
  }

  const roofs = Array.isArray(workspaceProvider?.state?.drawing?.roofPolygons)
    ? workspaceProvider.state.drawing.roofPolygons
    : [];

  applicationState.roofs = deduplicateRoofsById(roofs).map((roof) => serializeRoof(roof));
}

function setCreateRoofButtonDisabled(disabled) {
  const button = document.getElementById("draw-new-roof-button")
    || document.getElementById("draw-roof-button");
  if (!button) {
    return;
  }
  button.disabled = Boolean(disabled);
}

const ROOF_STATES = {
  IDLE: "IDLE",
  DRAWING: "DRAWING",
  DRAW_CREATED: "DRAW_CREATED",
  SELECTED: "SELECTED",
  VALIDATED: "VALIDATED",
  EDITING: "EDITING"
};

class RoofStateMachine {
  constructor() {
    this.state = ROOF_STATES.IDLE;
    this.activeRoofId = null;
  }

  getState() {
    return this.state;
  }

  canTransition(allowedFrom) {
    return allowedFrom.includes(this.state);
  }

  transition(nextState, allowedFrom, actionName) {
    if (!Object.values(ROOF_STATES).includes(nextState)) {
      console.warn("[ROOF FSM] Etat cible invalide", { nextState, actionName });
      return false;
    }

    if (!this.canTransition(allowedFrom)) {
      console.warn("[ROOF FSM] Transition interdite", {
        action: actionName,
        from: this.state,
        to: nextState
      });
      return false;
    }

    this.state = nextState;
    return true;
  }

  getLayoutState() {
    return ensureLayoutV11Controller()?.getState?.() ?? null;
  }

  setSelection(roofId, options = {}) {
    const id = roofId == null ? null : String(roofId);
    const syncController = options.syncController !== false;

    if (syncController && id) {
      ensureLayoutV11Controller()?.selectRoof?.(id);
    }

    const state = this.getLayoutState();
    if (state) {
      state.activeRoofId = id;
    }

    if (workspaceProvider?.state?.drawing) {
      workspaceProvider.state.drawing.selectedRoofPolygonId = id;
    }

    activeRoofId = id;
    applicationState.activeRoofId = id;
    this.activeRoofId = id;
    return id;
  }

  setDrawingState(payload) {
    const state = this.getLayoutState();
    if (state?.drawing) {
      state.drawing.active = Boolean(payload.active);
      state.drawing.type = payload.type ?? null;
      state.drawing.drawer = payload.drawer ?? null;
      state.drawing.processingCreatedLayer = Boolean(payload.processingCreatedLayer);
      state.drawing.points = Array.isArray(payload.points) ? payload.points : [];
    }
    if (state && payload.mode) {
      state.mode = payload.mode;
    }
    roofDrawingInProgress = Boolean(payload.active);
  }

  startDrawing(drawer) {
    const transitioned = this.transition(
      ROOF_STATES.DRAWING,
      [ROOF_STATES.IDLE, ROOF_STATES.SELECTED, ROOF_STATES.VALIDATED],
      "startDrawing"
    );
    if (!transitioned) {
      return false;
    }

    this.setDrawingState({
      active: true,
      type: "roof",
      drawer,
      processingCreatedLayer: false,
      points: [],
      mode: "roof-drawing"
    });

    v11ActiveRoofDrawer = drawer ?? null;
    v11RoofCompletionInProgress = false;
    setCreateRoofButtonDisabled(true);
    return true;
  }

  finishDrawing(options = {}) {
    const created = options.created === true;
    const allowFrom = [ROOF_STATES.DRAWING, ROOF_STATES.DRAW_CREATED];

    if (created) {
      if (!this.transition(ROOF_STATES.DRAW_CREATED, [ROOF_STATES.DRAWING], "finishDrawing")) {
        return false;
      }
    } else if (this.canTransition(allowFrom)) {
      this.state = ROOF_STATES.IDLE;
    }

    this.setDrawingState({
      active: false,
      type: null,
      drawer: null,
      processingCreatedLayer: false,
      points: [],
      mode: "selection"
    });

    v11ActiveRoofDrawer = null;
    v11RoofCompletionInProgress = false;
    setCreateRoofButtonDisabled(false);
    return true;
  }

  markDrawCreatedProcessing(enabled) {
    const state = this.getLayoutState();
    if (state?.drawing) {
      state.drawing.processingCreatedLayer = Boolean(enabled);
    }
    v11RoofCompletionInProgress = Boolean(enabled);
  }

  selectRoof(roofId, options = {}) {
    const fromDrawCreated = options.fromDrawCreated === true;
    const allowedFrom = fromDrawCreated
      ? [ROOF_STATES.DRAW_CREATED]
      : [ROOF_STATES.SELECTED, ROOF_STATES.VALIDATED, ROOF_STATES.EDITING, ROOF_STATES.IDLE];

    if (!this.transition(ROOF_STATES.SELECTED, allowedFrom, "selectRoof")) {
      return false;
    }

    this.setSelection(roofId, options);
    applicationState.roofValidated = false;
    return true;
  }

  validateRoof() {
    const transitioned = this.transition(
      ROOF_STATES.VALIDATED,
      [ROOF_STATES.SELECTED],
      "validateRoof"
    );
    if (!transitioned) {
      return false;
    }

    applicationState.roofValidated = true;
    document.body.classList.add("roof-is-validated");
    return true;
  }

  editRoof() {
    const transitioned = this.transition(
      ROOF_STATES.EDITING,
      [ROOF_STATES.VALIDATED],
      "editRoof"
    );
    if (!transitioned) {
      return false;
    }

    applicationState.roofValidated = false;
    document.body.classList.remove("roof-is-validated");
    return true;
  }

  deleteRoof(nextRoofId = null) {
    const hasNext = nextRoofId != null;
    const nextState = hasNext ? ROOF_STATES.SELECTED : ROOF_STATES.IDLE;

    if (!this.transition(nextState, [ROOF_STATES.SELECTED, ROOF_STATES.VALIDATED, ROOF_STATES.EDITING], "deleteRoof")) {
      return false;
    }

    this.setSelection(nextRoofId, { syncController: false });
    applicationState.roofValidated = false;
    if (!hasNext) {
      document.body.classList.remove("roof-is-validated");
    }
    return true;
  }
}

let roofStateMachine = null;

function ensureRoofStateMachine() {
  if (!roofStateMachine) {
    roofStateMachine = new RoofStateMachine();
  }
  return roofStateMachine;
}

function finishRoofDrawingSession() {
  v11ActiveRoofDrawer = null;
  roofDrawingInProgress = false;
  setCreateRoofButtonDisabled(false);

  if (activeRoofDrawer?.disable) {
    activeRoofDrawer.disable();
  }
  activeRoofDrawer = null;
}

function getLayoutMap() {
  return layoutMapV11;
}

function disableMapDoubleClickZoomForRoofDrawing() {
  const mapV11 = getLayoutMap();
  if (mapV11?.doubleClickZoom?.enabled?.()) {
    mapV11.doubleClickZoom.disable();
  }
}

function restoreMapDoubleClickZoomAfterRoofDrawing() {
  const mapV11 = getLayoutMap();
  if (mapV11?.doubleClickZoom && !mapV11.doubleClickZoom.enabled()) {
    mapV11.doubleClickZoom.enable();
  }
}

function getV11RoofDrawingOptions() {
  const vertexIcon = window.L?.divIcon
    ? window.L.divIcon({
        className: "leaflet-div-icon leaflet-editing-icon",
        iconSize: [10, 10],
        iconAnchor: [5, 5]
      })
    : undefined;

  return {
    allowIntersection: false,
    showArea: true,
    repeatMode: false,
    // Leaflet.Draw termine lui-même le polygone sur double-clic. Cela évite
    // d'appeler completeShape() depuis un second handler pendant que Leaflet
    // traite encore le dernier clic.
    finishOn: "dblclick",
    icon: vertexIcon,
    touchIcon: vertexIcon,
    shapeOptions: {
      color: "#065f46",
      weight: 3,
      opacity: 1,
      fillColor: "#16a34a",
      fillOpacity: 0.30
    }
  };
}

function clearV11FirstVertexFallback() {
  const mapV11 = getLayoutMap();
  if (mapV11 && v11FirstVertexFallbackListener) {
    mapV11.off("click", v11FirstVertexFallbackListener);
  }
  v11FirstVertexFallbackListener = null;
  v11FirstVertexFallbackArmed = false;
  v11FallbackLastAppliedAt = 0;
  v11FallbackLastAppliedLatLng = null;
}

function installV11FirstVertexFallback(mapV11, initialDrawer) {
  if (!mapV11) {
    return;
  }

  clearV11FirstVertexFallback();
  v11FirstVertexFallbackArmed = true;

  v11FirstVertexFallbackListener = (event) => {
    if (!v11FirstVertexFallbackArmed) {
      return;
    }

    const drawingStateBefore = layoutV11Controller?.getState?.()?.drawing;
    const drawerBefore = drawingStateBefore?.drawer || v11ActiveRoofDrawer || initialDrawer;
    const beforeMarkerCount = Array.isArray(drawerBefore?._markers) ? drawerBefore._markers.length : 0;

    window.setTimeout(() => {
      const drawingState = layoutV11Controller?.getState?.()?.drawing;
      const drawer = drawingState?.drawer || v11ActiveRoofDrawer || initialDrawer;
      const drawerActive = Boolean(
        drawingState?.active
        && drawingState?.type === "roof"
        && drawer
        && typeof drawer.enabled === "function"
        && drawer.enabled()
      );
      const markerCount = Array.isArray(drawer?._markers) ? drawer._markers.length : 0;

      if (!drawerActive || !event?.latlng) {
        return;
      }

      // Si Leaflet.Draw a déjà ajouté le sommet sur ce clic, ne rien faire.
      if (markerCount > beforeMarkerCount) {
        return;
      }

      // Garde-fou anti-double sommet sur double-clic rapide au même point.
      const now = Date.now();
      const last = v11FallbackLastAppliedLatLng;
      const samePoint = Boolean(
        last
        && Math.abs(Number(last.lat) - Number(event.latlng.lat)) < 1e-7
        && Math.abs(Number(last.lng) - Number(event.latlng.lng)) < 1e-7
      );
      if (samePoint && (now - v11FallbackLastAppliedAt) < 250) {
        return;
      }

      if (typeof drawer?.addVertex === "function") {
        drawer.addVertex(event.latlng);
        v11FallbackLastAppliedAt = now;
        v11FallbackLastAppliedLatLng = {
          lat: Number(event.latlng.lat),
          lng: Number(event.latlng.lng)
        };
        updateV11RoofButtons();
      }
    }, 0);
  };

  mapV11.on("click", v11FirstVertexFallbackListener);
}

function updateV11InteractionUi() {
  updateMapToolButtons?.();
  updateLayoutInteractionButtons?.();
}

function updateV11RoofButtons() {
  const validateButton = document.getElementById("validate-roof-button");
  const roof = getActiveRoofRecord();
  const drawingState = layoutV11Controller?.getState?.()?.drawing;
  // Fallback: dans certains enchainements Leaflet.Draw, le drawer actif n'est
  // pas encore recopie dans drawingState.drawer alors que les sommets existent.
  const drawerMarkers = Array.isArray(drawingState?.drawer?._markers)
    ? drawingState.drawer._markers.length
    : 0;
  const domMarkers = document.querySelectorAll?.(
    ".leaflet-marker-icon.leaflet-editing-icon"
  )?.length || 0;
  const drawingMarkerCount = Math.max(drawerMarkers, domMarkers);
  const drawButton = document.getElementById("draw-roof-button") || document.getElementById("draw-new-roof-button");
  const drawModeLikelyActive = Boolean(
    drawingState?.active
    || drawButton?.disabled === true
    || drawButton?.getAttribute?.("aria-pressed") === "true"
  );
  const canFinishActiveDrawing = Boolean(drawModeLikelyActive && drawingMarkerCount >= 3);

  if (validateButton) {
    // Le bouton reste utilisable pendant le tracé dès que 3 sommets existent :
    // il ferme alors le dessin avant de valider la toiture.
    if (canFinishActiveDrawing) {
      validateButton.disabled = false;
      validateButton.classList.remove("is-hidden");
    } else {
      validateButton.disabled = roof?.validated === true || !roof;
    }
  }
}

function startV11RoofButtonSyncLoop() {
  if (v11RoofButtonSyncTimer) {
    return;
  }

  v11RoofButtonSyncTimer = window.setInterval(() => {
    updateV11RoofButtons();

    const drawButton = document.getElementById("draw-roof-button") || document.getElementById("draw-new-roof-button");
    const drawModeStillActive = drawButton?.disabled === true
      || drawButton?.getAttribute?.("aria-pressed") === "true"
      || Boolean(layoutV11Controller?.getState?.()?.drawing?.active);

    if (!drawModeStillActive) {
      stopV11RoofButtonSyncLoop();
    }
  }, 120);
}

function stopV11RoofButtonSyncLoop() {
  if (!v11RoofButtonSyncTimer) {
    return;
  }
  window.clearInterval(v11RoofButtonSyncTimer);
  v11RoofButtonSyncTimer = null;
}

function clearV11RoofDrawingArtifacts(drawer = null) {
  const mapV11 = getLayoutMap();

  try {
    drawer?._clearGuides?.();

    // `_cleanUpShape()` lit `this._markers.length` dans Leaflet.Draw.
    // En fonction de l'ordre de désactivation, `_markers` peut déjà être
    // absent: on protège l'appel pour éviter une exception qui bloque l'UI.
    if (Array.isArray(drawer?._markers) && drawer._markers.length > 0) {
      drawer._cleanUpShape?.();
    }

    drawer?._tooltip?.dispose?.();

    if (drawer?._markerGroup && mapV11?.hasLayer?.(drawer._markerGroup)) {
      mapV11.removeLayer(drawer._markerGroup);
    }

    // Ne jamais supprimer drawer._poly ici : après completeShape(), cette
    // couche est la géométrie finale transmise par draw:created. Le nettoyage
    // doit viser uniquement les aides temporaires de Leaflet.Draw.
  } catch (error) {
    console.warn("[V11 DRAW CLEANUP]", error);
  }

  const container = mapV11?.getContainer?.();
  container?.querySelectorAll?.(
    ".leaflet-draw-guide-dash, .leaflet-draw-tooltip"
  )?.forEach?.((element) => element.remove());

  container?.classList.remove("leaflet-crosshair");
  if (container?.style) {
    container.style.cursor = "";
  }
}

// Contract marker: function finishV11RoofDrawingMode()
function finishV11RoofDrawingMode(drawerOverride = null) {
  const state = layoutV11Controller?.getState?.();
  const roofFsm = ensureRoofStateMachine();
  const drawer = drawerOverride || v11ActiveRoofDrawer || state?.drawing?.drawer;
  const previousState = roofFsm.getState();
  const eventName = "FINISH_V11_ROOF_DRAWING_MODE";

  // Laisser Leaflet.Draw gérer ses propres hooks. Les anciennes versions
  // appelaient removeHooks(), retiraient _mouseMarker/_markerGroup et
  // modifiaient le cycle pendant draw:created, ce qui pouvait supprimer tout
  // le bloc cartographie. Ici, seule l'API publique disable() est utilisée.
  try {
    if (drawer?.enabled?.()) {
      drawer.disable();
    }
  } catch (error) {
    console.warn("[ROOF DRAW DISABLE]", error);
  }

  if (workspaceProvider?.state?.drawing) {
    workspaceProvider.state.drawing.mode = DRAW_MODES.SELECTION;
    workspaceProvider.state.drawing.currentPoints = [];
    workspaceProvider.state.drawing.currentVertex = null;
    workspaceProvider.state.drawing.liveAreaSquareMeters = 0;
    workspaceProvider.state.drawing.livePerimeterMeters = 0;
  }
  workspaceProvider?.setDrawingMode?.(DRAW_MODES.SELECTION);
  workspaceProvider?.clearDrawingPreview?.();

  // Correction ciblée: ne tenter une sortie FSM vers IDLE que depuis
  // DRAWING/DRAW_CREATED. Après draw:created, l'état peut déjà être SELECTED.
  let nextState = previousState;
  if ([ROOF_STATES.DRAWING, ROOF_STATES.DRAW_CREATED].includes(previousState)) {
    roofFsm.finishDrawing({ created: false });
    nextState = roofFsm.getState();
    if (nextState !== ROOF_STATES.IDLE) {
      console.error(
        `Transition invalide :\nétat précédent: ${previousState}\névénement: ${eventName}\nfonction appelante: finishV11RoofDrawingMode`
      );
      return;
    }
  } else if (![ROOF_STATES.IDLE, ROOF_STATES.SELECTED, ROOF_STATES.VALIDATED, ROOF_STATES.EDITING].includes(previousState)) {
    console.error(
      `Transition invalide :\nétat précédent: ${previousState}\névénement: ${eventName}\nfonction appelante: finishV11RoofDrawingMode`
    );
    return;
  }

  console.info(`[ROOF FSM] ${previousState} -> ${eventName} -> ${nextState}`);
  restoreMapDoubleClickZoomAfterRoofDrawing();
  clearV11FirstVertexFallback();
  stopV11RoofButtonSyncLoop();

  if (activeMapTool === "roof-draw") {
    setActiveMapTool("hand");
  }

  if (isRoofValidated()) {
    setLayoutInteractionMode("panels");
  }

  // Nettoyage DOM uniquement après que Leaflet a terminé son événement.
  window.requestAnimationFrame?.(() => clearV11RoofDrawingArtifacts(drawer));
  updateV11InteractionUi();
  updateV11RoofButtons();
}

function createOneV11RoofFromLeafletLayer(layer) {
  const controller = ensureLayoutV11Controller();
  const state = controller?.getState?.();

  if (!controller || !state || !layer || typeof layer.getLatLngs !== "function") {
    return null;
  }

  const rawLatLngs = layer.getLatLngs();
  const pointsLatLng = normalizeRoofPoints(rawLatLngs);
  if (pointsLatLng.length < 3) {
    return null;
  }

  if (!state.processedLayerIds) {
    state.processedLayerIds = new Set();
  }

  const layerId = String(window.L?.stamp?.(layer) ?? layer?._leaflet_id ?? "");
  if (layerId && state.processedLayerIds.has(layerId)) {
    return null;
  }

  if (layerId) {
    state.processedLayerIds.add(layerId);
  }

  let roof = controller.createRoofFromLeafletLayer(layer);

  // Sécurité : selon l'ordre interne des événements Leaflet.Draw, le handler
  // peut être désactivé juste avant l'événement draw:created. Dans ce cas le
  // contrôleur refusait la création parce que drawing.active était déjà false,
  // puis la couche temporaire était retirée : la toiture semblait disparaître.
  // Créer alors directement la toiture dans le registre permanent V11.
  if (!roof && controller.roofManager?.createRoofFromPoints) {
    roof = controller.roofManager.createRoofFromPoints(pointsLatLng);
    if (roof) {
      controller.syncToLegacyState?.();
    }
  }

  // Le navigateur conserve parfois une toiture identique dans le registre V11
  // (localStorage / restauration de projet) alors que sa couche Leaflet n'est
  // plus visible. Dans ce cas RoofManager refuse le doublon, puis Leaflet.Draw
  // supprime sa couche temporaire : visuellement la toiture "disparaît".
  // On réutilise donc la toiture déjà enregistrée et on la rend à nouveau.
  if (!roof) {
    const signature = createRoofGeometrySignature(pointsLatLng);
    const existingRoof = Array.isArray(state.roofs)
      ? state.roofs.find((candidate) => (
          createRoofGeometrySignature(candidate?.pointsLatLng || []) === signature
        ))
      : null;

    if (existingRoof) {
      roof = controller.selectRoof(existingRoof.id) || existingRoof;
    }
  }

  if (!roof) {
    if (layerId) {
      state.processedLayerIds.delete(layerId);
    }
    return null;
  }

  applicationState.layoutVersion = 11;
  return roof;
}

function handleV11RoofDrawCreated(event) {
  const state = layoutV11Controller?.getState?.();
  const roofFsm = ensureRoofStateMachine();
  const completedDrawer = v11ActiveRoofDrawer || state?.drawing?.drawer || null;
  const previousState = roofFsm.getState();
  const eventName = "LEAFLET_DRAW_CREATED";

  if (previousState !== ROOF_STATES.DRAWING) {
    console.error(
      `Transition invalide :\nétat précédent: ${previousState}\névénement: ${eventName}\nfonction appelante: handleV11RoofDrawCreated`
    );
    return;
  }

  if (!event?.layer || !state?.drawing || state.drawing.processingCreatedLayer) {
    return;
  }

  roofFsm.markDrawCreatedProcessing(true);

  let createdRoof = null;
  let canonicalCreatedRoof = null;
  let created = false;
  try {
    // Enregistrer d'abord la géométrie dans le registre permanent.
    createdRoof = createOneV11RoofFromLeafletLayer(event.layer);
    created = Boolean(createdRoof?.id);
    if (!created) {
      setLayoutStatus("La toiture dessinée est invalide ou existe déjà.", "warning");
    }
  } catch (error) {
    console.error("[V11 ROOF DRAW CREATED]", error);
    setLayoutStatus("Impossible de créer la toiture dessinée.", "error");
  } finally {
    // Ne jamais démonter le handler Leaflet au milieu de draw:created. Le faire
    // au prochain tour de boucle préserve la carte et le polygone permanent.
    roofFsm.markDrawCreatedProcessing(false);
    window.setTimeout(() => {
      const stateBeforeFinish = roofFsm.getState();
      roofFsm.finishDrawing({ created });
      const stateAfterFinish = roofFsm.getState();

      if (created) {
        if (stateAfterFinish !== ROOF_STATES.DRAW_CREATED) {
          console.error(
            `Transition invalide :\nétat précédent: ${stateBeforeFinish}\névénement: ${eventName}\nfonction appelante: handleV11RoofDrawCreated`
          );
          return;
        }
        console.info(`[ROOF FSM] ${stateBeforeFinish} -> ${eventName} -> ${stateAfterFinish}`);
      } else {
        if (stateAfterFinish !== ROOF_STATES.IDLE) {
          console.error(
            `Transition invalide :\nétat précédent: ${stateBeforeFinish}\névénement: ${eventName}\nfonction appelante: handleV11RoofDrawCreated`
          );
          return;
        }
        console.info(`[ROOF FSM] ${stateBeforeFinish} -> ${eventName} -> ${stateAfterFinish}`);
      }

      if (created && createdRoof?.id) {
        const createdRoofId = String(createdRoof.id);
        if (createdRoofId) {
          const stateBeforeSelect = roofFsm.getState();
          roofFsm.selectRoof(createdRoofId, { fromDrawCreated: true });
          const stateAfterSelect = roofFsm.getState();
          if (stateAfterSelect !== ROOF_STATES.SELECTED) {
            console.error(
              `Transition invalide :\nétat précédent: ${stateBeforeSelect}\névénement: SELECT_CREATED_ROOF\nfonction appelante: handleV11RoofDrawCreated`
            );
            return;
          }
          console.info(`[ROOF FSM] ${stateBeforeSelect} -> SELECT_CREATED_ROOF -> ${stateAfterSelect}`);

          canonicalCreatedRoof = getCanonicalV11Roof(createdRoofId, {
            fallbackToFirst: false,
            syncLegacyState: false
          });
          if (!canonicalCreatedRoof) {
            setLayoutStatus("La toiture créée est introuvable après création.", "error");
            return;
          }

          layoutV11Controller?.syncToLegacyState?.();
        }
      }

      if (created) {
        const roof = canonicalCreatedRoof || createdRoof || getActiveRoofRecord?.();
        const pointsLatLng = normalizeRoofPoints(roof?.pointsLatLng ?? roof?.points);

        if (!roof || pointsLatLng.length < 3) {
          setLayoutStatus("La géométrie de toiture est incomplète après fermeture du polygone.", "warning");
          roofFsm.markDrawCreatedProcessing(false);
          return;
        }

        roof.pointsLatLng = pointsLatLng;
        roof.points = pointsLatLng;

        syncRoofsToApplicationState?.();
        renderV11Roofs?.();
        workspaceProvider?.renderEditableHandles?.();
        workspaceProvider?.updateDrawingPanel?.();
        workspaceProvider?.updateLayoutPanel?.();
        updateRoofValidationButtons?.();
        updateRoofEditingControls?.();
        updateContinueToLayoutButton?.();
        updateV11RoofButtons?.();
        setLayoutStatus(
          "Toiture dessinée. Vérifiez-la puis cliquez sur « Valider la toiture ».",
          "success"
        );
      }

      finishV11RoofDrawingMode(completedDrawer);
      roofFsm.markDrawCreatedProcessing(false);
    }, 0);
  }
}

function handleV11RoofDrawStop() {
  const state = layoutV11Controller?.getState?.();
  const roofFsm = ensureRoofStateMachine();
  if (!state?.drawing) {
    return;
  }

  if (state.drawing.processingCreatedLayer) {
    return;
  }

  roofFsm.finishDrawing({ created: false });
  restoreMapDoubleClickZoomAfterRoofDrawing();
  stopV11RoofButtonSyncLoop();
  updateV11InteractionUi();
  updateV11RoofButtons();
}

function forceCompleteV11RoofDrawing(event = null) {
  if (v11RoofCompletionInProgress) {
    return false;
  }

  const state = layoutV11Controller?.getState?.();
  const drawer = state?.drawing?.drawer;

  if (!state?.drawing?.active || state.drawing.type !== "roof" || !drawer) {
    return false;
  }

  event?.preventDefault?.();
  event?.stopPropagation?.();
  event?.stopImmediatePropagation?.();
  event?.originalEvent?.preventDefault?.();
  event?.originalEvent?.stopPropagation?.();
  event?.originalEvent?.stopImmediatePropagation?.();

  const markerCount = Array.isArray(drawer._markers) ? drawer._markers.length : 0;
  if (markerCount < 3) {
    setLayoutStatus("Ajoutez au moins 3 points avant de terminer la toiture.", "warning");
    return false;
  }

  v11RoofCompletionInProgress = true;

  // Ne pas nettoyer ici. completeShape() déclenche draw:created ; ce handler
  // enregistre d'abord la toiture finale, puis finishV11RoofDrawingMode()
  // détruit uniquement les aides temporaires.
  if (typeof drawer.completeShape === "function") {
    drawer.completeShape();
    return true;
  }
  if (typeof drawer._finishShape === "function") {
    drawer._finishShape();
    return true;
  }
  v11RoofCompletionInProgress = false;
  return false;
}

function handleV11RoofDrawingDoubleClick(event) {
  forceCompleteV11RoofDrawing(event);
}

function installV11RoofDrawingDomDoubleClickFallback() {
  if (v11RoofDomDoubleClickFallbackBound) {
    return;
  }

  const container = getLayoutMap()?.getContainer?.();
  if (!container) {
    return;
  }

  container.addEventListener("dblclick", (event) => {
    const completed = forceCompleteV11RoofDrawing(event);
    if (!completed) {
      return;
    }
    event.preventDefault?.();
    event.stopPropagation?.();
    event.stopImmediatePropagation?.();
  }, true);

  v11RoofDomDoubleClickFallbackBound = true;
}

function handleV11DrawingEscape(event) {
  const state = layoutV11Controller?.getState?.();
  if (event.key !== "Escape" || !state?.drawing?.active) {
    return;
  }

  event.preventDefault();
  state.drawing.drawer?.disable?.();
  finishV11RoofDrawingMode();
  v11RoofCompletionInProgress = false;
  setLayoutStatus("Dessin de toiture annulé.", "info");
}

function installV11DrawingEscapeListener() {
  if (v11DrawingEscapeListenerBound) {
    return;
  }

  document.addEventListener("keydown", handleV11DrawingEscape);
  v11DrawingEscapeListenerBound = true;
}

function installV11RoofDrawingEvents() {
  const mapV11 = getLayoutMap();
  if (!mapV11 || !window.L?.Draw?.Event || v11RoofDrawingEventsInstalled) {
    return;
  }

  mapV11.off(window.L.Draw.Event.CREATED, handleV11RoofDrawCreated);
  mapV11.on(window.L.Draw.Event.CREATED, handleV11RoofDrawCreated);
  mapV11.off(window.L.Draw.Event.DRAWVERTEX, handleV11RoofDrawVertexDebug);
  mapV11.on(window.L.Draw.Event.DRAWVERTEX, handleV11RoofDrawVertexDebug);
  mapV11.off(window.L.Draw.Event.DRAWSTOP, handleV11RoofDrawStop);
  mapV11.on(window.L.Draw.Event.DRAWSTOP, handleV11RoofDrawStop);
  mapV11.off("dblclick", handleV11RoofDrawingDoubleClick);
  mapV11.on("dblclick", handleV11RoofDrawingDoubleClick);

  installV11RoofDrawingDomDoubleClickFallback();
  installV11DrawingEscapeListener();
  v11RoofDrawingEventsInstalled = true;
}

function handleV11RoofDrawVertexDebug(event) {
  const drawingState = layoutV11Controller?.getState?.()?.drawing;
  if (!drawingState?.active || drawingState.type !== "roof") {
    return;
  }

  logRoofClickDebug(event, "draw.vertex");
  const pointCount = getRoofPointCountDebug();
  endPerfMeasure("v40.roof.point.add", roofPointPerfPendingStart, {
    pointCount
  });
  roofPointPerfPendingStart = null;

  // Réévalue le bouton de validation à chaque sommet ajouté.
  updateV11RoofButtons();
}

function startV11RoofDrawing() {
  const perfToken = startPerfMeasure("v40.roof.draw.start");
  const mapV11 = getLayoutMap();
  const controller = ensureLayoutV11Controller();
  const roofFsm = ensureRoofStateMachine();
  const state = controller?.getState?.();

  if (!mapV11 || !controller || !state || !window.L?.Draw?.Polygon) {
    endPerfMeasure("v40.roof.draw.start", perfToken, { ok: false, reason: "missing-prerequisites" });
    return false;
  }

  const staleDrawer = Boolean(
    state?.drawing?.drawer
    && typeof state.drawing.drawer.enabled === "function"
    && state.drawing.drawer.enabled() === false
  );
  if (staleDrawer) {
    roofFsm.finishDrawing({ created: false });
  }

  if (state.drawing.active || state.drawing.drawer) {
    endPerfMeasure("v40.roof.draw.start", perfToken, { ok: false, reason: "already-active" });
    return false;
  }

  if (!controller.startRoofDrawing()) {
    endPerfMeasure("v40.roof.draw.start", perfToken, { ok: false, reason: "controller-refused" });
    return false;
  }

  stopAllMapDrawingModes();
  clearPanelSelection();
  updateSelectionStateFromManager();

  // Le mode dessin toiture doit toujours démarrer sans anti-clic fantôme.
  suppressNextMapClick = false;

  disableMapDoubleClickZoomForRoofDrawing();

  const drawer = new window.L.Draw.Polygon(mapV11, getV11RoofDrawingOptions());
  v11ActiveRoofDrawer = drawer;

  if (!roofFsm.startDrawing(drawer)) {
    endPerfMeasure("v40.roof.draw.start", perfToken, { ok: false, reason: "fsm-refused" });
    return false;
  }

  if (!state.processedLayerIds) {
    state.processedLayerIds = new Set();
  }
  state.processedLayerIds.clear();

  setLayoutInteractionMode("panels");
  setActiveMapTool("roof-draw");

  // Le changement d'outil peut laisser la navigation carte active pendant un
  // instant. On verrouille explicitement le pan/zoom interactif avant le
  // premier clic pour garantir que le clic alimente le dessin immédiatement.
  disableMapPanningForLayout();

  drawer.enable();
  installV11FirstVertexFallback(mapV11, drawer);

  setLayoutStatus(
    "Cliquez pour tracer la toiture, puis double-cliquez sur le dernier point pour terminer.",
    "info"
  );

  updateV11InteractionUi();
  updateV11RoofButtons();
  startV11RoofButtonSyncLoop();
  endPerfMeasure("v40.roof.draw.start", perfToken, { ok: true });
  return true;
}

function createSingleRoofFromLayer(layerOrPoints) {
  if (USE_LAYOUT_ENGINE_V11) {
    const controller = ensureLayoutV11Controller();
    if (!controller) {
      return false;
    }

    const points = typeof layerOrPoints?.getLatLngs === "function"
      ? normalizeRoofPoints(layerOrPoints.getLatLngs())
      : normalizeRoofPoints(layerOrPoints);

    const created = controller.createRoofFromCurrentDrawing(points);
    if (created) {
      syncRoofsToApplicationState();
      workspaceProvider?.renderDrawnObjects?.();
      workspaceProvider?.renderEditableHandles?.();
      workspaceProvider?.updateDrawingPanel?.();
      updateRoofValidationButtons?.();
      updateRoofEditingControls?.();
      updateContinueToLayoutButton?.();
    }
    return Boolean(created);
  }

  const points = typeof layerOrPoints?.getLatLngs === "function"
    ? normalizeRoofPoints(layerOrPoints.getLatLngs())
    : normalizeRoofPoints(layerOrPoints);

  if (points.length < 3) {
    return false;
  }

  const roofs = workspaceProvider?.state?.drawing?.roofPolygons;
  if (!Array.isArray(roofs)) {
    return false;
  }

  const signature = createRoofGeometrySignature({ points });
  const duplicateGeometry = roofs.some((roof) => createRoofGeometrySignature(roof) === signature);
  if (duplicateGeometry) {
    return false;
  }

  workspaceProvider?.pushRoofPolygon?.(points);
  workspaceProvider.state.drawing.roofPolygons = deduplicateRoofsByGeometry(
    deduplicateRoofsById(workspaceProvider.state.drawing.roofPolygons)
  );
  syncRoofsToApplicationState();
  return true;
}

function processSingleCreatedRoof(event) {
  const layer = event?.layer;
  const fallbackPoints = workspaceProvider?.state?.drawing?.currentPoints ?? [];
  const points = Array.isArray(event?.points)
    ? event.points
    : (typeof layer?.getLatLngs === "function" ? layer.getLatLngs() : fallbackPoints);

  const normalizedPoints = normalizeRoofPoints(points);
  if (normalizedPoints.length < 3) {
    return false;
  }

  const eventType = String(event?.eventType ?? "draw");
  const signature = createRoofGeometrySignature({ points: normalizedPoints });
  const layerId = String(
    layer?._leaflet_id
    ?? window.L?.stamp?.(layer)
    ?? `${eventType}:${signature}`
  );

  if (processedRoofLayerIds.has(layerId)) {
    return false;
  }

  processedRoofLayerIds.add(layerId);

  try {
    return createSingleRoofFromLayer(normalizedPoints);
  } catch (error) {
    processedRoofLayerIds.delete(layerId);
    throw error;
  }
}

function handleRoofDrawCreated(event) {
  if (USE_LAYOUT_ENGINE_V11) {
    handleV11RoofDrawCreated(event);
    return true;
  }

  if (isProcessingCreatedRoof) {
    return false;
  }

  isProcessingCreatedRoof = true;

  try {
    if (!USE_LAYOUT_ENGINE_V11 && workspaceProvider?.state?.drawing?.mode !== DRAW_MODES.POLYGON) {
      return false;
    }

    const eventType = String(event?.eventType ?? "draw");
    const layerId = String(event?.layer?._leaflet_id ?? window.L?.stamp?.(event?.layer) ?? "no-layer");
    const roofPolygons = Array.isArray(workspaceProvider?.state?.drawing?.roofPolygons)
      ? workspaceProvider.state.drawing.roofPolygons
      : [];

    console.count("[ROOF CREATED EVENT]");
    console.log("[ROOF CREATED]", {
      eventType,
      layerId,
      currentRoofCount: roofPolygons.length
    });

    const created = processSingleCreatedRoof(event);
    if (created && workspaceProvider?.state?.drawing) {
      workspaceProvider.state.drawing.currentPoints = [];
      workspaceProvider.state.drawing.currentVertex = null;
      workspaceProvider.state.drawing.liveAreaSquareMeters = 0;
      workspaceProvider.state.drawing.livePerimeterMeters = 0;
      workspaceProvider.clearDrawingPreview?.();
      workspaceProvider.updateDrawingPanel?.();
    }
    return created;
  } finally {
    isProcessingCreatedRoof = false;
    finishRoofDrawingSession();
  }
}

function handleCreateRoofButtonClick(event) {
  event.preventDefault();
  event.stopPropagation();
  startNewRoofDrawing();
}

function installCreateRoofButton() {
  const button = document.getElementById("draw-new-roof-button")
    || document.getElementById("draw-roof-button");
  if (!button) {
    return;
  }

  button.removeEventListener("click", handleCreateRoofButtonClick);
  button.addEventListener("click", handleCreateRoofButtonClick);
  createRoofButtonInstalled = true;
}

function installRoofDrawEvents() {
  const map = workspaceProvider?.map;
  if (!map || roofDrawEventsInstalled) {
    return;
  }

  if (useRoofV41Engine()) {
    const controller = ensureRoofV41Engine();
    if (controller) {
      controller.bindDrawEvents();
      roofDrawEventsInstalled = true;
      return;
    }
  }

  if (USE_LAYOUT_ENGINE_V11) {
    installV11RoofDrawingEvents();
    roofDrawEventsInstalled = true;
    return;
  }

  map.off("dblclick", handleRoofDrawCreated);
  map.on("dblclick", handleRoofDrawCreated);
  roofDrawEventsInstalled = true;
}

function startNewRoofDrawing() {
  const map = workspaceProvider?.map;
  const roofFsm = ensureRoofStateMachine();
  const previousState = roofFsm.getState();
  const eventName = "START_NEW_ROOF_DRAWING";

  const allowedFrom = [ROOF_STATES.IDLE, ROOF_STATES.SELECTED, ROOF_STATES.VALIDATED];
  if (!allowedFrom.includes(previousState)) {
    console.error(
      `Transition invalide :\nétat précédent: ${previousState}\névénement: ${eventName}\nfonction appelante: startNewRoofDrawing`
    );
    return;
  }

  if (!map || roofDrawingInProgress) {
    return;
  }

  if (roofFsm.getState() === ROOF_STATES.DRAWING) {
    return;
  }

  if (USE_LAYOUT_ENGINE_V11) {
    if (!startV11RoofDrawing()) {
      return;
    }
    const nextState = roofFsm.getState();
    if (nextState !== ROOF_STATES.DRAWING) {
      console.error(
        `Transition invalide :\nétat précédent: ${previousState}\névénement: ${eventName}\nfonction appelante: startNewRoofDrawing`
      );
      return;
    }
    console.info(`[ROOF FSM] ${previousState} -> ${eventName} -> ${nextState}`);
    return;
  }

  if (activeRoofDrawer?.disable) {
    activeRoofDrawer.disable();
  }

  stopAllMapDrawingModes();
  clearPanelSelection();
  updateSelectionStateFromManager();

  roofDrawingInProgress = true;
  setCreateRoofButtonDisabled(true);
  processedRoofLayerIds.clear();

  activeRoofDrawer = {
    disable() {}
  };

  setLayoutInteractionMode("panels");
  setActiveMapTool("roof-draw");
}

function ensureRoofLayoutState(roof) {
  if (!roof) {
    return null;
  }

  const storedPanels = roofPanelsPersistentStore.get(String(roof.id));
  const runtimePanels = Array.isArray(roof.panels) ? roof.panels : null;

  if (Array.isArray(storedPanels) && !runtimePanels) {
    roof.panels = storedPanels;
  } else if (Array.isArray(storedPanels) && runtimePanels && runtimePanels.length === 0 && storedPanels.length > 0) {
    roof.panels = storedPanels;
  } else if (!runtimePanels) {
    roof.panels = [];
  }

  roofPanelsPersistentStore.set(String(roof.id), roof.panels);

  if (!Object.prototype.hasOwnProperty.call(roof, "requestedPanelCount")) {
    roof.requestedPanelCount = null;
  }

  if (!Object.prototype.hasOwnProperty.call(roof, "validated")) {
    roof.validated = false;
  }

  if (!Object.prototype.hasOwnProperty.call(roof, "panelsLocked")) {
    roof.panelsLocked = false;
  }

  return roof;
}

function normalizeAzimuthDeg(value) {
  const azimuth = Number(value);

  if (!Number.isFinite(azimuth)) {
    return null;
  }

  return ((azimuth % 360) + 360) % 360;
}

const MIN_ORIENTATION_SEGMENT_METERS_V41 = 0.05;

function normalizeOrientationDegreesV41(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return null;
  }
  return ((numeric % 360) + 360) % 360;
}

function normalizeRoofPointLatLngV41(point) {
  if (!point) {
    return null;
  }

  const lat = Number(point?.lat ?? point?.latitude);
  const lng = Number(point?.lng ?? point?.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return null;
  }

  return { lat, lng };
}

function calculateBearingV41(start, end) {
  if (!start || !end) {
    return null;
  }

  const lat1 = (start.lat * Math.PI) / 180;
  const lat2 = (end.lat * Math.PI) / 180;
  const deltaLng = ((end.lng - start.lng) * Math.PI) / 180;

  const y = Math.sin(deltaLng) * Math.cos(lat2);
  const x =
    (Math.cos(lat1) * Math.sin(lat2))
    - (Math.sin(lat1) * Math.cos(lat2) * Math.cos(deltaLng));

  const bearing = (Math.atan2(y, x) * 180) / Math.PI;
  return normalizeOrientationDegreesV41(bearing);
}

function computeGeoDistanceMetersV41(start, end) {
  if (!start || !end) {
    return 0;
  }

  const toRad = Math.PI / 180;
  const dLat = (Number(end.lat) - Number(start.lat)) * toRad;
  const dLng = (Number(end.lng) - Number(start.lng)) * toRad;
  const lat1 = Number(start.lat) * toRad;
  const lat2 = Number(end.lat) * toRad;
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function calculateRoofOrientationFromSecondSegmentV41(roofPoints) {
  if (!Array.isArray(roofPoints) || roofPoints.length < 3) {
    return null;
  }

  const secondPoint = normalizeRoofPointLatLngV41(roofPoints[1]);
  const thirdPoint = normalizeRoofPointLatLngV41(roofPoints[2]);
  if (!secondPoint || !thirdPoint) {
    return null;
  }

  const segmentMeters = computeGeoDistanceMetersV41(secondPoint, thirdPoint);
  if (!Number.isFinite(segmentMeters) || segmentMeters < MIN_ORIENTATION_SEGMENT_METERS_V41) {
    return null;
  }

  const rawBearing = calculateBearingV41(secondPoint, thirdPoint);
  if (!Number.isFinite(rawBearing)) {
    return null;
  }

  const finalOrientation = normalizeOrientationDegreesV41(rawBearing + 180);
  if (!Number.isFinite(finalOrientation)) {
    return null;
  }

  return {
    rawBearing: normalizeOrientationDegreesV41(rawBearing),
    finalOrientation,
    sourceSegment: {
      startIndex: 1,
      endIndex: 2
    },
    inversionApplied: 180
  };
}

function slopePercentToDegrees(slopePercent) {
  const percent = Number(slopePercent);

  if (!Number.isFinite(percent) || percent < 0) {
    return null;
  }

  return Math.atan(percent / 100) * 180 / Math.PI;
}

function slopeDegreesToPercent(degrees) {
  const angle = Number(degrees);

  if (!Number.isFinite(angle) || angle < 0 || angle >= 90) {
    return null;
  }

  return Math.tan(angle * Math.PI / 180) * 100;
}

function getDefaultRoofTiltDeg() {
  return slopePercentToDegrees(DEFAULT_ROOF_SLOPE_PERCENT) ?? 16.7;
}

function azimuthToCardinalLabel(azimuthDeg) {
  const normalized = normalizeAzimuthDeg(azimuthDeg);
  if (!Number.isFinite(normalized)) {
    return "-";
  }

  const labels = [
    "Nord",
    "Nord-Est",
    "Est",
    "Sud-Est",
    "Sud",
    "Sud-Ouest",
    "Ouest",
    "Nord-Ouest"
  ];
  const index = Math.round(normalized / 45) % 8;
  return labels[index];
}

function calculateRoofAzimuthFromGeometry(roof, map) {
  const roofPoints = normalizeRoofPoints(roof?.points ?? roof?.pointsLatLng ?? []);
  if (!roof || !map || roofPoints.length < 2) {
    return null;
  }

  const isRoofV41 = String(roof?.id ?? "").startsWith("roof-v41-");
  if (isRoofV41) {
    const computedV41 = calculateRoofOrientationFromSecondSegmentV41(roofPoints);
    if (!computedV41) {
      return null;
    }
    return computedV41.finalOrientation;
  }

  // Business rule: the 2nd drawn segment from the ridge sets roof orientation.
  if (roofPoints.length >= 3) {
    const first = roofPoints[1];
    const second = roofPoints[2];
    if (first && second) {
      const averageLatRad = ((first.lat + second.lat) / 2) * (Math.PI / 180);
      const deltaNorth = (second.lat - first.lat) * 110540;
      const deltaEast = (second.lng - first.lng) * 111320 * Math.cos(averageLatRad);
      const segmentAzimuth = normalizeAzimuthDeg((Math.atan2(deltaEast, deltaNorth) * 180) / Math.PI);
      if (Number.isFinite(segmentAzimuth)) {
        return segmentAzimuth;
      }
    }
  }

  const roofLocal = latLngPolygonToLocalPolygon(map, roofPoints);
  const referenceEdge = getRoofReferenceEdge(roofLocal);
  if (!Array.isArray(referenceEdge) || referenceEdge.length < 2) {
    return null;
  }

  const [firstPoint, secondPoint] = referenceEdge;
  const firstLatLng = localPolygonToLatLngPolygon(map, [firstPoint])?.[0];
  const secondLatLng = localPolygonToLatLngPolygon(map, [secondPoint])?.[0];
  if (!firstLatLng || !secondLatLng) {
    return null;
  }

  const averageLatRad = ((firstLatLng.lat + secondLatLng.lat) / 2) * (Math.PI / 180);
  const deltaNorth = (secondLatLng.lat - firstLatLng.lat) * 110540;
  const deltaEast = (secondLatLng.lng - firstLatLng.lng) * 111320 * Math.cos(averageLatRad);
  const edgeAzimuth = normalizeAzimuthDeg((Math.atan2(deltaEast, deltaNorth) * 180) / Math.PI);
  if (!Number.isFinite(edgeAzimuth)) {
    return null;
  }

  // The roof facing direction is orthogonal to the selected roof edge.
  return normalizeAzimuthDeg(edgeAzimuth + 90);
}

function ensureRoofEnergyState(roof, map = workspaceProvider?.map) {
  if (!roof) {
    return null;
  }

  ensureRoofLayoutState(roof);

  if (!Number.isFinite(roof.azimuthDeg)) {
    roof.azimuthDeg = null;
  }

  if (!Number.isFinite(roof.tiltDeg)) {
    roof.tiltDeg = getDefaultRoofTiltDeg();
  }

  if (!Number.isFinite(roof.slopePercent)) {
    const derivedSlope = slopeDegreesToPercent(roof.tiltDeg);
    roof.slopePercent = Number.isFinite(derivedSlope)
      ? derivedSlope
      : DEFAULT_ROOF_SLOPE_PERCENT;
  }

  if (!roof.orientationSource) {
    roof.orientationSource = "auto";
  }

  const isRoofV41 = String(roof?.id ?? "").startsWith("roof-v41-");
  if (roof.orientationSource === "auto" && map) {
    if (isRoofV41) {
      const hasStoredOrientation = Number.isFinite(Number(roof.azimuthDeg));
      const hasNewMethod = roof.orientationMethod === "second-segment-plus-180-v41";
      const shouldRecalculate = !hasStoredOrientation || hasNewMethod === true;

      if (shouldRecalculate) {
        const v41Result = calculateRoofOrientationFromSecondSegmentV41(normalizeRoofPoints(roof?.points ?? roof?.pointsLatLng ?? []));
        if (v41Result) {
          roof.azimuthDeg = v41Result.finalOrientation;
          roof.orientationMethod = "second-segment-plus-180-v41";
          roof.orientationSegmentSource = {
            method: "second-drawn-segment-plus-180",
            segmentStartIndex: 1,
            segmentEndIndex: 2,
            rawBearing: v41Result.rawBearing,
            inversion: 180,
            calculatedAt: new Date().toISOString()
          };
        } else if (!hasStoredOrientation) {
          roof.azimuthDeg = null;
          roof.orientationMethod = "second-segment-plus-180-v41";
          roof.orientationSegmentSource = null;
        }
      }
    } else {
      const autoAzimuth = calculateRoofAzimuthFromGeometry(roof, map);
      roof.azimuthDeg = Number.isFinite(autoAzimuth) ? autoAzimuth : roof.azimuthDeg;
    }
  }

  return roof;
}

function syncRoofEnergyInputsFromActiveRoof() {
  const roof = ensureRoofEnergyState(getActiveRoofRecord());
  const azimuthMode = document.getElementById("active-roof-azimuth-mode");
  const azimuthInput = document.getElementById("active-roof-azimuth");
  const tiltInput = document.getElementById("active-roof-tilt");
  const slopeInput = document.getElementById("active-roof-slope-percent");
  const tiltLabel = document.getElementById("active-roof-tilt-label");
  const azimuthLabel = document.getElementById("active-roof-azimuth-label");

  if (!roof) {
    if (azimuthMode) {
      azimuthMode.value = "auto";
      azimuthMode.disabled = true;
    }
    if (azimuthInput) {
      azimuthInput.value = "";
      azimuthInput.disabled = true;
    }
    if (tiltInput) {
      tiltInput.value = String(getDefaultRoofTiltDeg().toFixed(1));
      tiltInput.disabled = true;
    }
    if (slopeInput) {
      slopeInput.value = String(DEFAULT_ROOF_SLOPE_PERCENT.toFixed(1));
      slopeInput.disabled = true;
    }
    if (tiltLabel) {
      tiltLabel.textContent = `${DEFAULT_ROOF_SLOPE_PERCENT.toFixed(1)} % - ${getDefaultRoofTiltDeg().toFixed(1)}°`;
    }
    if (azimuthLabel) {
      azimuthLabel.textContent = "-";
    }
    return;
  }

  if (azimuthMode) {
    azimuthMode.disabled = false;
    azimuthMode.value = roof.orientationSource === "manual" ? "manual" : "auto";
  }

  if (azimuthInput) {
    azimuthInput.disabled = roof.orientationSource !== "manual";
    azimuthInput.value = Number.isFinite(roof.azimuthDeg)
      ? String(Math.round(normalizeAzimuthDeg(roof.azimuthDeg)))
      : "";
  }

  if (tiltInput) {
    tiltInput.disabled = false;
    tiltInput.value = Number.isFinite(roof.tiltDeg)
      ? String(Number(roof.tiltDeg).toFixed(1))
      : String(getDefaultRoofTiltDeg().toFixed(1));
  }

  if (slopeInput) {
    slopeInput.disabled = false;
    slopeInput.value = Number.isFinite(roof.slopePercent)
      ? String(Number(roof.slopePercent).toFixed(1))
      : String(DEFAULT_ROOF_SLOPE_PERCENT.toFixed(1));
  }

  if (tiltLabel) {
    const slopeText = Number.isFinite(roof.slopePercent)
      ? `${Number(roof.slopePercent).toFixed(1)} %`
      : "-";
    const tiltText = Number.isFinite(roof.tiltDeg)
      ? `${Number(roof.tiltDeg).toFixed(1)}°`
      : "-";
    tiltLabel.textContent = `${slopeText} - ${tiltText}`;
  }

  if (azimuthLabel) {
    const normalizedAzimuth = normalizeAzimuthDeg(roof.azimuthDeg);
    azimuthLabel.textContent = Number.isFinite(normalizedAzimuth)
      ? `${Math.round(normalizedAzimuth)}° — ${azimuthToCardinalLabel(normalizedAzimuth)}`
      : "-";
  }
}

function saveRoofEnergyInputsToActiveRoof() {
  const roof = ensureRoofEnergyState(getActiveRoofRecord());
  if (!roof) {
    return;
  }

  const azimuthMode = document.getElementById("active-roof-azimuth-mode")?.value;
  const azimuthRaw = document.getElementById("active-roof-azimuth")?.value;
  const tiltRaw = document.getElementById("active-roof-tilt")?.value;
  const slopeRaw = document.getElementById("active-roof-slope-percent")?.value;

  roof.orientationSource = azimuthMode === "manual" ? "manual" : "auto";

  if (roof.orientationSource === "auto") {
    const isRoofV41 = String(roof?.id ?? "").startsWith("roof-v41-");
    if (isRoofV41) {
      const v41Result = calculateRoofOrientationFromSecondSegmentV41(normalizeRoofPoints(roof?.points ?? roof?.pointsLatLng ?? []));
      if (v41Result) {
        roof.azimuthDeg = v41Result.finalOrientation;
        roof.orientationMethod = "second-segment-plus-180-v41";
        roof.orientationSegmentSource = {
          method: "second-drawn-segment-plus-180",
          segmentStartIndex: 1,
          segmentEndIndex: 2,
          rawBearing: v41Result.rawBearing,
          inversion: 180,
          calculatedAt: new Date().toISOString()
        };
      } else {
        roof.azimuthDeg = null;
        roof.orientationMethod = "second-segment-plus-180-v41";
        roof.orientationSegmentSource = null;
      }
    } else {
      roof.azimuthDeg = calculateRoofAzimuthFromGeometry(roof, workspaceProvider?.map);
    }
  } else {
    const manualAzimuth = normalizeAzimuthDeg(azimuthRaw);
    roof.azimuthDeg = Number.isFinite(manualAzimuth)
      ? manualAzimuth
      : roof.azimuthDeg;
  }

  const slope = Number(slopeRaw);
  const slopeDegrees = slopePercentToDegrees(slope);
  if (Number.isFinite(slope) && slope >= 0) {
    roof.slopePercent = slope;
  }

  if (Number.isFinite(slopeDegrees)) {
    roof.tiltDeg = Math.max(0, Math.min(89.9, slopeDegrees));
  } else {
    const tilt = Number(tiltRaw);
    roof.tiltDeg = Number.isFinite(tilt)
      ? Math.max(0, Math.min(89.9, tilt))
      : 30;
    const derivedSlope = slopeDegreesToPercent(roof.tiltDeg);
    roof.slopePercent = Number.isFinite(derivedSlope) ? derivedSlope : roof.slopePercent;
  }

  markProductionAsStale("Les paramètres énergétiques ont changé. Recalculez la production.");
  markProfitabilityAsStale("Les données ont changé. Recalculez les résultats.");
  syncRoofEnergyInputsFromActiveRoof();
}

function getActiveRoofRecord() {
  const roofFsm = ensureRoofStateMachine();

  if (USE_LAYOUT_ENGINE_V11) {
    const controller = ensureLayoutV11Controller?.();
    const state = controller?.getState?.();
    const roofs = Array.isArray(state?.roofs) ? state.roofs : [];
    const activeId = state?.activeRoofId ?? applicationState.activeRoofId ?? null;
    const roof = roofs.find((item) => String(item?.id) === String(activeId))
      || roofs[0]
      || null;

    if (roof) {
      const normalizedPoints = normalizeRoofPoints(roof.pointsLatLng ?? roof.points);
      roof.pointsLatLng = normalizedPoints;
      roof.points = normalizedPoints;

      if ((!Number.isFinite(Number(roof.area)) || Number(roof.area) <= 0)
        || (!Number.isFinite(Number(roof.perimeter)) || Number(roof.perimeter) <= 0)) {
        const metrics = controller?.roofManager?.computeRoofMetrics?.(normalizedPoints);
        if (metrics) {
          roof.area = Number(metrics.area) || 0;
          roof.perimeter = Number(metrics.perimeter) || 0;
        }
      }

      roofFsm.setSelection(roof.id, { syncController: false });
      return ensureRoofEnergyState(roof);
    }
  }

  const roofs = workspaceProvider?.state?.drawing?.roofPolygons ?? [];
  const activeId = applicationState.activeRoofId
    ?? workspaceProvider?.state?.drawing?.selectedRoofPolygonId
    ?? null;

  const roof = roofs.find((item) => String(item.id) === String(activeId)) ?? null;
  if (roof) {
    roofFsm.setSelection(roof.id);
    return ensureRoofEnergyState(roof);
  }

  const firstRoof = roofs[0] ?? null;
  if (!firstRoof) {
    return null;
  }

  roofFsm.setSelection(firstRoof.id);

  return ensureRoofEnergyState(firstRoof);
}

function getActiveRoofPoints() {
  const roofPolygons = Array.isArray(workspaceProvider?.state?.drawing?.roofPolygons)
    ? workspaceProvider.state.drawing.roofPolygons
    : [];
  const activeRoofRecord = getActiveRoofRecord();
  const activeRoofPoints = normalizeRoofPoints(activeRoofRecord?.points);
  if (activeRoofPoints.length >= 3) {
    return activeRoofPoints;
  }

  const firstValidRoofRecord = roofPolygons.find((roofPolygon) => normalizeRoofPoints(roofPolygon.points).length >= 3) || null;
  if (firstValidRoofRecord) {
    ensureRoofStateMachine().setSelection(firstValidRoofRecord.id);
    return normalizeRoofPoints(firstValidRoofRecord.points);
  }

  const fallbackRoofId = activeRoofRecord?.id ?? activeRoofId ?? applicationState?.activeRoofId ?? null;
  if (!fallbackRoofId) {
    return [];
  }

  const fallbackLayerRecord = roofLayersById?.get?.(fallbackRoofId)
    ?? roofLayers?.get?.(fallbackRoofId)
    ?? roofLayers?.[fallbackRoofId]
    ?? null;
  const fallbackLayer = fallbackLayerRecord?.layer
    ?? fallbackLayerRecord?.leafletLayer
    ?? fallbackLayerRecord?.polygon
    ?? fallbackLayerRecord;

  if (!fallbackLayer || typeof fallbackLayer.getLatLngs !== "function") {
    return [];
  }

  return normalizeRoofPoints(fallbackLayer.getLatLngs());
}

function hasUsableRoofForLayout() {
  const latLngs = getActiveRoofPoints();
  return latLngs.length >= 3;
}

function clearRenderedPanelLayers() {
  const map = workspaceProvider?.map;
  if (panelLayerGroup && map?.hasLayer?.(panelLayerGroup)) {
    panelLayerGroup.clearLayers();
  }
  panelLayersById.clear();
}

function saveVisiblePanelsToRoof(roofId) {
  const roofs = workspaceProvider?.state?.drawing?.roofPolygons;
  if (!Array.isArray(roofs)) {
    return;
  }

  const roof = roofs.find((item) => String(item.id) === String(roofId));
  if (!roof) {
    return;
  }

  ensureRoofLayoutState(roof);

  // Ne jamais écraser les panneaux d'une toiture avec la collection globale
  // appartenant à une autre toiture. Ce cas se produisait lors du changement
  // de toiture, car le contrôleur V11 changeait la sélection avant la sauvegarde.
  const visiblePanels = Array.isArray(panels) ? panels : [];
  const belongsToRoof = visiblePanels.length > 0
    && visiblePanels.every((panel) => String(panel?.roofPolygonId ?? panel?.roofId ?? roofId) === String(roofId));

  // roof.panels est la source canonique. Une collection globale vide ne doit
  // jamais effacer les panneaux déjà enregistrés sur une toiture.
  if (!belongsToRoof) {
    return;
  }

  roof.panels = visiblePanels;
  roofPanelsPersistentStore.set(String(roof.id), roof.panels);
}

function loadPanelsForRoof(roofId) {
  const roofs = workspaceProvider?.state?.drawing?.roofPolygons;
  if (!Array.isArray(roofs)) {
    panels = [];
    renderCurrentPanels?.();
    updateLayoutStatistics?.();
    return;
  }

  const roof = roofs.find((item) => String(item.id) === String(roofId)) || null;
  if (!roof) {
    panels = [];
    renderCurrentPanels?.();
    updateLayoutStatistics?.();
    return;
  }

  ensureRoofEnergyState(roof);
  const storedPanels = roofPanelsPersistentStore.get(String(roof.id));
  if ((!Array.isArray(roof.panels) || roof.panels.length === 0) && Array.isArray(storedPanels) && storedPanels.length > 0) {
    roof.panels = storedPanels;
  }
  roof.panels = Array.isArray(roof.panels) ? roof.panels : [];
  roofPanelsPersistentStore.set(String(roof.id), roof.panels);
  panels = roof.panels;
  renderCurrentPanels?.();
  updateLayoutStatistics?.();
}

function updateRoofLayerStyles() {
  renderV11Roofs();
}

function savePanelsToActiveRoof() {
  const roof = getActiveRoofRecord();
  if (!roof) {
    return false;
  }

  roof.panels = Array.isArray(panels) ? panels : [];
  roofPanelsPersistentStore.set(String(roof.id), roof.panels);
  return true;
}

const productionV41View = {
  render(result) {
    const panelCount = document.getElementById("production-v41-base-panel-count");
    const panelPower = document.getElementById("production-v41-base-panel-power");
    const installedWp = document.getElementById("production-v41-base-installed-power-wp");
    const installedKwp = document.getElementById("production-v41-base-installed-power-kwp");
    const byRoofList = document.getElementById("production-v41-base-roofs");

    const summaryPanels = document.getElementById("production-summary-total-panels");
    const summaryPower = document.getElementById("production-summary-installed-power");

    const powerFormatter = new Intl.NumberFormat("fr-FR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });

    if (panelCount) {
      panelCount.textContent = String(result.panelCount || 0);
    }

    if (panelPower) {
      panelPower.textContent = `${Math.round(result.panelPowerWp || 0)} Wc`;
    }

    if (installedWp) {
      installedWp.textContent = `${Math.round(result.installedPowerWp || 0)} Wc`;
    }

    if (installedKwp) {
      installedKwp.textContent = `${powerFormatter.format(result.installedPowerKwp || 0)} kWc`;
    }

    if (summaryPanels) {
      summaryPanels.textContent = String(result.panelCount || 0);
    }

    if (summaryPower) {
      summaryPower.textContent = `${powerFormatter.format(result.installedPowerKwp || 0)} kWc`;
    }

    if (byRoofList) {
      const entries = Object.values(result.panelsByRoof || {});
      byRoofList.innerHTML = entries.length
        ? entries.map((entry) => {
          return `<li>${entry.roofId}: ${entry.panelCount} panneau(x) - ${powerFormatter.format(entry.installedPowerKwp || 0)} kWc</li>`;
        }).join("")
        : "<li>Aucune toiture avec panneaux.</li>";
    }
  }
};

function refreshProductionV41() {
  if (!usePanelV41Engine() || !layoutV41State?.state) {
    return null;
  }

  const result = calculateProductionV41Base(layoutV41State.state, {
    panelPowerWp: DEFAULT_PANEL_POWER_WP
  });

  console.info("[PRODUCTION_V41] base calculation", result);
  productionV41View.render(result);
  return result;
}

function markProductionAsStale(message = "Le calepinage a changé. Recalculez la production.") {
  applicationState.productionStale = true;
  markLayoutCaptureAsStale(message);
  const status = document.getElementById("production-status");
  const pageStatus = document.getElementById("production-status-page");
  if (status) {
    status.textContent = message;
    status.dataset.statusType = "warning";
  }
  if (pageStatus) {
    pageStatus.textContent = message;
    pageStatus.dataset.statusType = "warning";
  }

  persistProjectState();
}

function markProfitabilityAsStale(message = "Les données ont changé. Recalculez les résultats.") {
  applicationState.profitabilityStale = true;
  const status = document.getElementById("profitability-status");
  if (status) {
    status.textContent = message;
    status.dataset.statusType = "warning";
  }
}

function getPanelsForRoof(roofId) {
  if (usePanelV41Engine()) {
    const panelManager = window.__SCTD_PANEL_V41__?.manager;
    if (panelManager?.getPanelsByRoofId) {
      return panelManager.getPanelsByRoofId(roofId) || [];
    }
  }

  const roofs = workspaceProvider?.state?.drawing?.roofPolygons;
  if (!Array.isArray(roofs)) {
    return [];
  }
  const roof = roofs.find((item) => String(item.id) === String(roofId));
  if (!roof) {
    return [];
  }
  ensureRoofEnergyState(roof);
  return Array.isArray(roof.panels) ? roof.panels : [];
}

function isRoofValidatedForProduction(roof) {
  return roof?.validated === true || roof?.validated === "true" || roof?.validated === 1;
}

function getRoofPanelsForProduction(roof) {
  if (!roof) {
    return [];
  }
  ensureRoofEnergyState(roof);
  return Array.isArray(roof.panels) ? roof.panels : [];
}

function getValidatedRoofs() {
  if (useRoofV41Engine()) {
    const roofsV41 = window.__SCTD_ROOF_V41__?.state?.state?.roofs;
    if (Array.isArray(roofsV41)) {
      return roofsV41
        .map((roof) => ensureRoofEnergyState(roof))
        .filter((roof) => isRoofValidatedForProduction(roof));
    }
  }

  const roofs = workspaceProvider?.state?.drawing?.roofPolygons;
  if (!Array.isArray(roofs)) {
    return [];
  }
  return roofs
    .map((roof) => ensureRoofEnergyState(roof))
    .filter((roof) => isRoofValidatedForProduction(roof));
}

function getProductionRoofsSnapshot() {
  if (useRoofV41Engine()) {
    const roofs = window.__SCTD_ROOF_V41__?.manager?.stateStore?.state?.roofs;
    if (Array.isArray(roofs)) {
      return roofs
        .filter((roof) => isRoofValidatedForProduction(roof))
        .map((roof) => ({
          ...roof,
          panels: Array.isArray(roof?.panels)
            ? roof.panels.map((panel) => ({ ...panel }))
            : []
        }));
    }
  }

  return getValidatedRoofs().map((roof) => ({
    ...roof,
    panels: Array.isArray(roof?.panels)
      ? roof.panels.map((panel) => ({ ...panel }))
      : []
  }));
}

function getCurrentProject() {
  const baseLatitude = Number.isFinite(applicationState.client?.latitude)
    ? applicationState.client.latitude
    : applicationState.clientLatitude;
  const baseLongitude = Number.isFinite(applicationState.client?.longitude)
    ? applicationState.client.longitude
    : applicationState.clientLongitude;

  if (Number.isFinite(baseLatitude) && Number.isFinite(baseLongitude)) {
    return { latitude: baseLatitude, longitude: baseLongitude };
  }

  const roofs = getValidatedRoofs();
  const fallbackRoofPoints = roofs.flatMap((roof) => normalizeRoofPoints(roof?.pointsLatLng ?? roof?.points ?? []));
  if (fallbackRoofPoints.length >= 1) {
    const sum = fallbackRoofPoints.reduce((acc, point) => {
      acc.lat += Number(point.lat) || 0;
      acc.lng += Number(point.lng) || 0;
      return acc;
    }, { lat: 0, lng: 0 });

    const latitude = sum.lat / fallbackRoofPoints.length;
    const longitude = sum.lng / fallbackRoofPoints.length;
    if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
      return { latitude, longitude };
    }
  }

  const mapCenter = workspaceProvider?.map?.getCenter?.();
  if (Number.isFinite(Number(mapCenter?.lat)) && Number.isFinite(Number(mapCenter?.lng))) {
    return {
      latitude: Number(mapCenter.lat),
      longitude: Number(mapCenter.lng)
    };
  }

  const latitude = Number.isFinite(baseLatitude) ? baseLatitude : null;
  const longitude = Number.isFinite(baseLongitude) ? baseLongitude : null;
  return { latitude, longitude };
}

function getProjectSystemLossPercent() {
  return 5;
}

function getActiveModuleProfile() {
  return {
    brand: "Jinko Solar",
    model: "Jinko 500 Wc",
    powerWp: 500,
    powerKwp: DEFAULT_PANEL_PROFILE.powerKwp
  };
}

function calculatePanelsInstalledPowerKwp(panelsList) {
  const moduleProfile = getActiveModuleProfile();
  const totalWp = (Array.isArray(panelsList) ? panelsList : []).reduce((sum, panel = {}) => {
    const panelPowerWp = Number(panel.powerWp ?? panel.modulePowerWp ?? moduleProfile.powerWp);
    return sum + panelPowerWp;
  }, 0);
  return totalWp / 1000;
}

function calculateRoofInstalledPowerKwp(roof) {
  const roofPanels = getPanelsForRoof(roof.id);
  return calculatePanelsInstalledPowerKwp(roofPanels);
}

function convertAzimuthToProductionConvention(azimuthDeg) {
  const normalized = normalizeAzimuthDeg(azimuthDeg);
  if (!Number.isFinite(normalized)) {
    return null;
  }
  // Converts from North=0/East=90 to South=0/East=-90 convention.
  const converted = normalized - 180;
  return ((converted + 540) % 360) - 180;
}

function buildRoofProductionInput(roof, project) {
  const roofPanels = getRoofPanelsForProduction(roof);
  const installedPowerKwp = calculatePanelsInstalledPowerKwp(roofPanels);
  return {
    roofId: roof.id,
    latitude: project.latitude,
    longitude: project.longitude,
    panelCount: roofPanels.length,
    installedPowerKwp,
    azimuthDeg: normalizeAzimuthDeg(roof.azimuthDeg),
    azimuthSouthConventionDeg: convertAzimuthToProductionConvention(roof.azimuthDeg),
    tiltDeg: Number(roof.tiltDeg),
    systemLossPercent: getProjectSystemLossPercent(),
    moduleProfile: getActiveModuleProfile()
  };
}

async function calculateProduction(input) {
  const azimuth = normalizeAzimuthDeg(input.azimuthDeg);
  const tilt = Number(input.tiltDeg);
  const power = Number(input.installedPowerKwp) || 0;
  const loss = Math.max(0, Math.min(100, Number(input.systemLossPercent) || 0));

  const monthlyWeights = [0.05, 0.06, 0.08, 0.1, 0.11, 0.12, 0.12, 0.11, 0.09, 0.07, 0.05, 0.04];
  const southDelta = Math.min(Math.abs(azimuth - 180), 360 - Math.abs(azimuth - 180));
  const orientationFactor = Math.max(0.72, 1 - (southDelta / 180) * 0.28);
  const tiltFactor = Math.max(0.78, 1 - (Math.abs(tilt - 30) / 60) * 0.22);
  const specificYield = 1250 * orientationFactor * tiltFactor * (1 - (loss / 100));
  const annualProductionKwh = power * specificYield;
  const monthlyProductionKwh = monthlyWeights.map((weight) => annualProductionKwh * weight);

  return {
    annualProductionKwh,
    monthlyProductionKwh,
    specificYieldKwhPerKwp: specificYield,
    losses: {
      systemLossPercent: loss
    }
  };
}

async function calculateProductionByRoof(roofSnapshots = null) {
  const roofs = Array.isArray(roofSnapshots) ? roofSnapshots : getValidatedRoofs();
  const project = getCurrentProject();
  const results = [];
  const hasLatitude = Number.isFinite(project.latitude);
  const hasLongitude = Number.isFinite(project.longitude);

  for (const roof of roofs) {
    const roofPanels = getRoofPanelsForProduction(roof);
    const installedPowerKwp = calculatePanelsInstalledPowerKwp(roofPanels);
    const azimuth = normalizeAzimuthDeg(roof.azimuthDeg);
    const tilt = Number(roof.tiltDeg);

    console.info(`[PRODUCTION]\nToiture : ${roof.id}\nNombre de panneaux : ${roofPanels.length}\nPuissance : ${installedPowerKwp.toFixed(2)} kWc\nOrientation : ${Number.isFinite(azimuth) ? `${Math.round(azimuth)}°` : "manquante"}\nInclinaison : ${Number.isFinite(tilt) ? `${Math.round(tilt)}°` : "manquante"}`);

    if (roofPanels.length === 0) {
      results.push({
        roofId: roof.id,
        panelCount: 0,
        installedPowerKwp: 0,
        annualProductionKwh: 0,
        monthlyProductionKwh: Array(12).fill(0),
        warning: "Aucun panneau sur cette toiture."
      });
      continue;
    }

    if (!hasLatitude || !hasLongitude) {
      results.push({
        roofId: roof.id,
        panelCount: roofPanels.length,
        installedPowerKwp,
        annualProductionKwh: null,
        monthlyProductionKwh: null,
        warning: !hasLatitude && !hasLongitude
          ? "Latitude et longitude projet manquantes."
          : (!hasLatitude ? "Latitude projet manquante." : "Longitude projet manquante.")
      });
      continue;
    }

    if (!Number.isFinite(azimuth)) {
      results.push({
        roofId: roof.id,
        panelCount: roofPanels.length,
        installedPowerKwp,
        annualProductionKwh: null,
        monthlyProductionKwh: null,
        warning: "Orientation de toiture manquante."
      });
      continue;
    }

    if (!Number.isFinite(tilt) || tilt < 0 || tilt > 90) {
      results.push({
        roofId: roof.id,
        panelCount: roofPanels.length,
        installedPowerKwp,
        annualProductionKwh: null,
        monthlyProductionKwh: null,
        warning: "Inclinaison de toiture manquante ou invalide."
      });
      continue;
    }

    const input = buildRoofProductionInput(roof, project);
    const production = await calculateProduction(input);

    results.push({
      roofId: roof.id,
      panelCount: input.panelCount,
      installedPowerKwp: input.installedPowerKwp,
      azimuthDeg: input.azimuthDeg,
      tiltDeg: input.tiltDeg,
      annualProductionKwh: production.annualProductionKwh,
      monthlyProductionKwh: production.monthlyProductionKwh,
      specificYieldKwhPerKwp: production.specificYieldKwhPerKwp,
      losses: production.losses ?? null,
      warning: null
    });
  }

  return results;
}

function aggregateRoofProduction(roofResults) {
  const validResults = roofResults.filter((result) => Number.isFinite(result.annualProductionKwh));
  const monthlyProductionKwh = Array(12).fill(0);

  validResults.forEach((result) => {
    result.monthlyProductionKwh?.forEach((value, monthIndex) => {
      monthlyProductionKwh[monthIndex] += Number(value) || 0;
    });
  });

  return {
    roofCount: roofResults.length,
    panelCount: roofResults.reduce((sum, result) => sum + (result.panelCount || 0), 0),
    installedPowerKwp: roofResults.reduce((sum, result) => sum + (result.installedPowerKwp || 0), 0),
    annualProductionKwh: validResults.reduce((sum, result) => sum + result.annualProductionKwh, 0),
    monthlyProductionKwh
  };
}

function validateProductionReadiness() {
  const warnings = [];

  const project = getCurrentProject();
  const hasLatitude = Number.isFinite(project.latitude);
  const hasLongitude = Number.isFinite(project.longitude);
  if (!hasLatitude) {
    warnings.push("Latitude projet manquante : impossible de calculer la production.");
  }
  if (!hasLongitude) {
    warnings.push("Longitude projet manquante : impossible de calculer la production.");
  }

  const validatedRoofs = getValidatedRoofs();

  if (validatedRoofs.length === 0) {
    warnings.push("Aucune toiture validée disponible pour le calcul de production.");
  }

  validatedRoofs.forEach((roof) => {
    const roofPanels = getRoofPanelsForProduction(roof);
    const panelCount = roofPanels.length;
    if (panelCount === 0) {
      warnings.push(`Toiture ${roof.id} : aucun panneau installé.`);
      return;
    }

    if (!Number.isFinite(roof.azimuthDeg)) {
      warnings.push(`Toiture ${roof.id} : orientation manquante.`);
    }
    if (!Number.isFinite(roof.tiltDeg) || roof.tiltDeg < 0 || roof.tiltDeg > 90) {
      warnings.push(`Toiture ${roof.id} : inclinaison manquante ou invalide.`);
    }
  });

  if (applicationState.productionStale) {
    warnings.push("Le calepinage a changé. Recalculez la production.");
  }

  return warnings;
}

function renderProductionResults() {
  const status = document.getElementById("production-status");
  const pageStatus = document.getElementById("production-status-page");
  const tableBody = document.getElementById("production-by-roof-body");
  const pageTableBody = document.getElementById("production-by-roof-body-page");
  const monthlyList = document.getElementById("production-total-monthly");
  const totalPanels = document.getElementById("production-total-panel-count");
  const totalPower = document.getElementById("production-total-installed-power");
  const totalAnnual = document.getElementById("production-total-annual");
  const summaryPanels = document.getElementById("production-summary-total-panels");
  const summaryPower = document.getElementById("production-summary-installed-power");
  const summaryAnnual = document.getElementById("production-summary-annual");
  const summarySavings = document.getElementById("production-summary-savings");
  const summaryRoi = document.getElementById("production-summary-roi");
  const chart = document.getElementById("production-monthly-chart");

  const production = applicationState.production;
  if (!production || !Array.isArray(production.roofs)) {
    if (tableBody) {
      tableBody.innerHTML = "<tr><td colspan=\"7\">Aucun calcul de production.</td></tr>";
    }
    if (pageTableBody) {
      pageTableBody.innerHTML = "<tr><td colspan=\"7\">Aucun calcul de production.</td></tr>";
    }
    if (monthlyList) {
      monthlyList.textContent = "-";
    }
    if (totalPanels) totalPanels.textContent = "0";
    if (totalPower) totalPower.textContent = "0.00 kWc";
    if (totalAnnual) totalAnnual.textContent = "0 kWh/an";
    if (summaryPanels) summaryPanels.textContent = "0";
    if (summaryPower) summaryPower.textContent = "0.00 kWc";
    if (summaryAnnual) summaryAnnual.textContent = "0 kWh/an";
    if (summarySavings) summarySavings.textContent = "0 € / an";
    if (summaryRoi) summaryRoi.textContent = "-";
    if (chart) chart.innerHTML = "";
    renderProductionLayoutImage();
    return;
  }

  let renderedRows = "<tr><td colspan=\"7\">Aucun calcul de production.</td></tr>";
  if (tableBody) {
    const rows = production.roofs.map((result) => {
      const orientation = Number.isFinite(result.azimuthDeg)
        ? `${Math.round(result.azimuthDeg)}° — ${azimuthToCardinalLabel(result.azimuthDeg)}`
        : "-";
      const annual = Number.isFinite(result.annualProductionKwh)
        ? `${Math.round(result.annualProductionKwh).toLocaleString("fr-FR")} kWh/an`
        : "-";
      const specificYield = Number.isFinite(result.specificYieldKwhPerKwp)
        ? `${Math.round(result.specificYieldKwhPerKwp).toLocaleString("fr-FR")} kWh/kWc/an`
        : "-";
      const warning = result.warning ? ` (${result.warning})` : "";

      return `<tr>
        <td>${result.roofId}</td>
        <td>${result.panelCount || 0}</td>
        <td>${(result.installedPowerKwp || 0).toFixed(2)} kWc</td>
        <td>${orientation}</td>
        <td>${Number.isFinite(result.tiltDeg) ? `${Math.round(result.tiltDeg)}°` : "-"}</td>
        <td>${specificYield}</td>
        <td>${annual}${warning}</td>
      </tr>`;
    });
    renderedRows = rows.join("");
    tableBody.innerHTML = renderedRows;
  }

  if (pageTableBody) {
    pageTableBody.innerHTML = renderedRows;
  }

  if (monthlyList) {
    const monthlyLabels = ["Jan", "Fev", "Mar", "Avr", "Mai", "Jun", "Jul", "Aou", "Sep", "Oct", "Nov", "Dec"];
    monthlyList.textContent = production.totals.monthlyProductionKwh
      .map((value, index) => `${monthlyLabels[index]} ${Math.round(value).toLocaleString("fr-FR")}`)
      .join(" | ");
  }

  if (totalPanels) {
    totalPanels.textContent = String(production.totals.panelCount || 0);
  }
  if (totalPower) {
    totalPower.textContent = `${(production.totals.installedPowerKwp || 0).toFixed(2)} kWc`;
  }
  if (totalAnnual) {
    totalAnnual.textContent = `${Math.round(production.totals.annualProductionKwh || 0).toLocaleString("fr-FR")} kWh/an`;
  }

  if (summaryPanels) {
    summaryPanels.textContent = String(production.totals.panelCount || 0);
  }
  if (summaryPower) {
    summaryPower.textContent = `${(production.totals.installedPowerKwp || 0).toFixed(2)} kWc`;
  }
  if (summaryAnnual) {
    summaryAnnual.textContent = `${Math.round(production.totals.annualProductionKwh || 0).toLocaleString("fr-FR")} kWh/an`;
  }

  const annualKwh = Number(production.totals.annualProductionKwh) || 0;
  const estimatedSavings = annualKwh * 0.22;
  if (summarySavings) {
    summarySavings.textContent = `${Math.round(estimatedSavings).toLocaleString("fr-FR")} € / an`;
  }
  if (summaryRoi) {
    const investment = (Number(production.totals.installedPowerKwp) || 0) * 1400;
    const roiYears = estimatedSavings > 0 ? investment / estimatedSavings : null;
    summaryRoi.textContent = Number.isFinite(roiYears)
      ? `${roiYears.toFixed(1)} ans`
      : "-";
  }

  if (chart) {
    const monthlyValues = production.totals.monthlyProductionKwh || Array(12).fill(0);
    const maxValue = Math.max(...monthlyValues, 1);
    const labels = ["Jan", "Fev", "Mar", "Avr", "Mai", "Jun", "Jul", "Aou", "Sep", "Oct", "Nov", "Dec"];
    chart.innerHTML = monthlyValues.map((value, index) => {
      const ratio = Math.max(8, Math.round((Number(value) || 0) / maxValue * 100));
      return `<div class="monthly-bar-item"><span>${labels[index]}</span><div class="monthly-bar"><i style="height:${ratio}%"></i></div><strong>${Math.round(value).toLocaleString("fr-FR")}</strong></div>`;
    }).join("");
  }

  renderProductionLayoutImage();

  if (status) {
    status.textContent = applicationState.productionStale
      ? "Le calepinage a changé. Recalculez la production."
      : "Production calculée par toiture et total du projet mis à jour.";
    status.dataset.statusType = applicationState.productionStale ? "warning" : "success";
  }

  if (pageStatus) {
    pageStatus.textContent = applicationState.productionStale
      ? "Le calepinage a changé. Recalculez la production."
      : "Production calculée par toiture et total du projet mis à jour.";
    pageStatus.dataset.statusType = applicationState.productionStale ? "warning" : "success";
  }
}

function markLayoutCaptureAsStale(reason = "Le calepinage a changé.") {
  const state = ensureRendererLayoutStateV1();
  state.studyImageStale = true;
  applicationState.layoutCapture = {
    ...applicationState.layoutCapture,
    stale: true,
    warning: reason
  };
  applicationState.productionLayoutImage = applicationState.layoutCapture;
}

function getLayoutCaptureTarget() {
  const validatedRoofs = getValidatedRoofs();
  const roofsWithPanels = validatedRoofs.filter((roof) => getRoofPanelsForProduction(roof).length > 0);
  const selectedRoofId = String(
    workspaceProvider?.state?.drawing?.selectedRoofPolygonId
    ?? layoutV41State?.state?.activeRoofId
    ?? applicationState?.activeRoofId
    ?? ""
  );
  const explicitlySelectedRoof = roofsWithPanels.find((roof) => String(roof.id) === selectedRoofId) || null;
  const roofs = explicitlySelectedRoof ? [explicitlySelectedRoof] : roofsWithPanels;

  const panelCount = roofs.reduce((total, roof) => {
    const roofPanels = getRoofPanelsForProduction(roof);
    return total + roofPanels.length;
  }, 0);

  const installedPowerKwp = roofs.reduce((total, roof) => {
    return total + calculatePanelsInstalledPowerKwp(getRoofPanelsForProduction(roof));
  }, 0);

  return {
    roofs,
    roofIds: roofs.map((roof) => String(roof.id)),
    roofCount: roofs.length,
    panelCount,
    installedPowerKwp
  };
}

function getLayoutCaptureLatLngBounds(target) {
  if (!target || !Array.isArray(target.roofs) || !window.L?.latLngBounds) {
    return null;
  }

  const map = workspaceProvider?.map || null;
  const allLatLngs = [];
  target.roofs.forEach((roof) => {
    normalizeRoofPoints(roof.points).forEach((point) => {
      allLatLngs.push(point);
    });

    const roofPanels = getRoofPanelsForProduction(roof);
    roofPanels.forEach((panel) => {
      const panelRing = getLayoutCapturePanelRingLatLng(panel, map);
      panelRing.forEach((point) => {
        allLatLngs.push(point);
      });
    });
  });

  if (allLatLngs.length < 3) {
    return null;
  }

  return window.L.latLngBounds(allLatLngs);
}

function getLayoutCapturePanelRingLatLng(panel, map) {
  const panelLatLngs = normalizeRoofPoints(panel?.latLngs ?? panel?.geometry ?? panel?.polygon ?? []);
  if (panelLatLngs.length >= 3) {
    return panelLatLngs.map((point) => ({ lat: point.lat, lng: point.lng }));
  }

  if (Array.isArray(panel?.latLngCorners) && panel.latLngCorners.length >= 3) {
    return panel.latLngCorners.map((point) => ({ lat: point.lat, lng: point.lng }));
  }

  if (!map) {
    return [];
  }

  const localCorners = getPanelLocalCorners(panel);
  if (Array.isArray(localCorners) && localCorners.length >= 3) {
    try {
      const converted = localPolygonToLatLngPolygon(map, localCorners);
      if (Array.isArray(converted) && converted.length >= 3) {
        return converted.map((point) => ({ lat: point.lat, lng: point.lng }));
      }
    } catch {
      return [];
    }
  }

  return [];
}

function getLayoutCaptureGeometry(target) {
  const map = workspaceProvider?.map;
  if (!map) {
    return null;
  }

  const roofRings = [];
  const panelRings = [];

  target.roofs.forEach((roof) => {
    const roofPoints = normalizeRoofPoints(roof.points);
    if (roofPoints.length >= 3) {
      const ring = roofPoints.map((point) => map.latLngToContainerPoint(point));
      roofRings.push(ring);
    }

    const roofPanels = getRoofPanelsForProduction(roof);
    roofPanels.forEach((panel) => {
      const panelRing = getLayoutCapturePanelRingLatLng(panel, map);
      if (panelRing.length >= 3) {
        panelRings.push(panelRing.map((point) => map.latLngToContainerPoint(point)));
      }
    });
  });

  const allPoints = [...roofRings.flat(), ...panelRings.flat()];
  if (allPoints.length === 0) {
    return null;
  }

  const bounds = allPoints.reduce((accumulator, point) => {
    return {
      minX: Math.min(accumulator.minX, point.x),
      minY: Math.min(accumulator.minY, point.y),
      maxX: Math.max(accumulator.maxX, point.x),
      maxY: Math.max(accumulator.maxY, point.y)
    };
  }, {
    minX: Number.POSITIVE_INFINITY,
    minY: Number.POSITIVE_INFINITY,
    maxX: Number.NEGATIVE_INFINITY,
    maxY: Number.NEGATIVE_INFINITY
  });

  return {
    roofRings,
    panelRings,
    bounds
  };
}

function drawRing(context, ring, fillStyle, strokeStyle, lineWidth = 1) {
  if (!Array.isArray(ring) || ring.length < 3) {
    return;
  }

  context.beginPath();
  context.moveTo(ring[0].x, ring[0].y);
  for (let index = 1; index < ring.length; index += 1) {
    context.lineTo(ring[index].x, ring[index].y);
  }
  context.closePath();
  if (fillStyle) {
    context.fillStyle = fillStyle;
    context.fill();
  }
  if (strokeStyle) {
    context.lineWidth = lineWidth;
    context.strokeStyle = strokeStyle;
    context.stroke();
  }
}

async function waitForLayoutMapTiles(mapContainer, timeoutMs = 5000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const images = Array.from(mapContainer.querySelectorAll(".leaflet-tile-pane img"));
    const ready = images.length > 0 && images.every((image) => image.complete && image.naturalWidth > 0);
    if (ready) {
      return true;
    }
    await new Promise((resolve) => window.setTimeout(resolve, 120));
  }
  return false;
}

async function waitForStableLeafletFrameV41(map) {
  if (!map?.getContainer) {
    return false;
  }

  await new Promise((resolve) => window.requestAnimationFrame(() => window.requestAnimationFrame(resolve)));

  const container = map.getContainer();
  const images = Array.from(container.querySelectorAll(".leaflet-tile"));
  const pendingImages = images.filter((image) => !image.complete || image.naturalWidth === 0);

  if (pendingImages.length > 0) {
    await Promise.race([
      Promise.all(pendingImages.map((image) => new Promise((resolve) => {
        image.addEventListener("load", resolve, { once: true });
        image.addEventListener("error", resolve, { once: true });
      }))),
      new Promise((resolve) => window.setTimeout(resolve, 3000))
    ]);
  }

  await new Promise((resolve) => window.requestAnimationFrame(resolve));
  return true;
}

function projectLatLngToStudyCanvasV41({
  map,
  latLng,
  sourceWidth,
  sourceHeight,
  canvasWidth,
  canvasHeight
}) {
  if (!map?.latLngToContainerPoint || !latLng) {
    return null;
  }

  const point = map.latLngToContainerPoint(latLng);
  const scaleX = canvasWidth / Math.max(1, sourceWidth);
  const scaleY = canvasHeight / Math.max(1, sourceHeight);

  return {
    x: point.x * scaleX,
    y: point.y * scaleY
  };
}

function runStudyCaptureProjectionChecksV41({ map, target, sourceWidth, sourceHeight, canvasWidth, canvasHeight }) {
  const checks = [];
  const firstRoofPoint = normalizeRoofPoints(target?.roofs?.[0]?.points || [])[0] || null;
  if (firstRoofPoint) {
    checks.push({ label: "roof", latLng: firstRoofPoint });
  }

  const firstRoofWithPanel = Array.isArray(target?.roofs)
    ? target.roofs.find((roof) => getRoofPanelsForProduction(roof).length > 0)
    : null;
  const firstPanel = firstRoofWithPanel ? getRoofPanelsForProduction(firstRoofWithPanel)[0] : null;
  const firstPanelPoint = firstPanel
    ? (getLayoutCapturePanelRingLatLng(firstPanel, map)[0] || null)
    : null;
  if (firstPanelPoint) {
    checks.push({ label: "panel", latLng: firstPanelPoint, panelId: firstPanel?.id || null });
  }

  let pass = 0;
  let fail = 0;
  const details = [];

  checks.forEach((entry) => {
    const sourcePoint = map.latLngToContainerPoint(entry.latLng);
    const destinationPoint = projectLatLngToStudyCanvasV41({
      map,
      latLng: entry.latLng,
      sourceWidth,
      sourceHeight,
      canvasWidth,
      canvasHeight
    });

    if (!destinationPoint) {
      fail += 1;
      details.push({
        label: entry.label,
        panelId: entry.panelId || null,
        error: "projection-null"
      });
      return;
    }

    const expectedX = sourcePoint.x * (canvasWidth / Math.max(1, sourceWidth));
    const expectedY = sourcePoint.y * (canvasHeight / Math.max(1, sourceHeight));
    const deltaX = Math.abs(destinationPoint.x - expectedX);
    const deltaY = Math.abs(destinationPoint.y - expectedY);
    const ok = deltaX <= 1 && deltaY <= 1;

    if (ok) {
      pass += 1;
    } else {
      fail += 1;
    }

    details.push({
      label: entry.label,
      panelId: entry.panelId || null,
      sourcePoint: { x: sourcePoint.x, y: sourcePoint.y },
      destinationPoint,
      deltaX,
      deltaY,
      ok
    });
  });

  return { pass, fail, details };
}

async function waitForVisibleTilesV41(container) {
  const tiles = Array.from(container.querySelectorAll(".leaflet-tile"));
  const pending = tiles.filter((tile) => !tile.complete || tile.naturalWidth === 0);

  if (pending.length > 0) {
    await Promise.race([
      Promise.all(pending.map((tile) => new Promise((resolve) => {
        tile.addEventListener("load", resolve, { once: true });
        tile.addEventListener("error", resolve, { once: true });
      }))),
      new Promise((resolve) => setTimeout(resolve, 3000))
    ]);
  }

  await new Promise((resolve) => requestAnimationFrame(resolve));
}

async function waitForLeafletPaneStabilityV41(map, timeoutMs = 1800) {
  const container = map?.getContainer?.();
  if (!container) {
    return false;
  }

  const mapPane = container.querySelector(".leaflet-map-pane");
  const tilePane = container.querySelector(".leaflet-tile-pane");
  const overlayPane = container.querySelector(".leaflet-overlay-pane");
  const overlaySvg = overlayPane?.querySelector("svg");

  const snapshot = () => {
    const mapTransform = getComputedStyle(mapPane || container).transform || "none";
    const tileTransform = getComputedStyle(tilePane || container).transform || "none";
    const overlayTransform = getComputedStyle(overlayPane || container).transform || "none";
    const svgTransform = overlaySvg ? (getComputedStyle(overlaySvg).transform || "none") : "none";
    const zoomAnimating = container.classList.contains("leaflet-zoom-anim") || Boolean(map?._animatingZoom);
    return `${mapTransform}|${tileTransform}|${overlayTransform}|${svgTransform}|${zoomAnimating ? 1 : 0}`;
  };

  const startedAt = Date.now();
  let previous = "";
  let stableCount = 0;

  while (Date.now() - startedAt < timeoutMs) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const current = snapshot();
    if (current === previous) {
      stableCount += 1;
      if (stableCount >= 2) {
        return true;
      }
    } else {
      previous = current;
      stableCount = 0;
    }
  }

  return false;
}

function getVisibleOverlayBoundsV41(container) {
  if (!container) {
    return null;
  }

  const containerRect = container.getBoundingClientRect();
  const targets = Array.from(container.querySelectorAll(".leaflet-overlay-pane .leaflet-interactive"));
  if (!targets.length) {
    return null;
  }

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  targets.forEach((element) => {
    const rect = element.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) {
      return;
    }

    minX = Math.min(minX, rect.left - containerRect.left);
    minY = Math.min(minY, rect.top - containerRect.top);
    maxX = Math.max(maxX, rect.right - containerRect.left);
    maxY = Math.max(maxY, rect.bottom - containerRect.top);
  });

  if (!Number.isFinite(minX) || !Number.isFinite(minY) || !Number.isFinite(maxX) || !Number.isFinite(maxY)) {
    return null;
  }

  return {
    minX: Math.max(0, minX),
    minY: Math.max(0, minY),
    maxX: Math.max(0, maxX),
    maxY: Math.max(0, maxY)
  };
}

function getCanvasAlphaBoundsV41(canvas, alphaThreshold = 8) {
  if (!canvas) {
    return null;
  }

  const context = canvas.getContext("2d");
  if (!context) {
    return null;
  }

  const width = canvas.width;
  const height = canvas.height;
  if (!(width > 0 && height > 0)) {
    return null;
  }

  const imageData = context.getImageData(0, 0, width, height).data;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * width * 4;
    for (let x = 0; x < width; x += 1) {
      const alpha = imageData[rowOffset + (x * 4) + 3];
      if (alpha <= alphaThreshold) {
        continue;
      }

      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }

  if (maxX < minX || maxY < minY) {
    return null;
  }

  return { minX, minY, maxX, maxY };
}

function ensureLayoutPreviewStylesV41() {
  if (document.getElementById("layout-preview-v41-style")) {
    return;
  }

  const style = document.createElement("style");
  style.id = "layout-preview-v41-style";
  style.textContent = ".layout-preview-v41{display:block;width:100%;height:auto;max-width:100%;transform:none !important;margin:0;padding:0;}";
  document.head.appendChild(style);
}

async function captureVisibleLayoutMapV41() {
  return await generateStudyImageV1({ force: false });
}

async function captureVisibleLayoutMapBeforeProductionV41() {
  try {
    await generateStudyImageV1({ force: false });
    return true;
  } catch (error) {
    console.warn("[STUDY_RENDERER_V1_FAILED]", error);
    return false;
  }
}

async function captureLayoutForStudyV41() {
  return await generateStudyImageV1({ force: false });
}

async function captureLiveLayoutMapForReport() {
  return await captureVisibleLayoutMapV41();
}

function captureCleanLayoutForReport() {
  return getCurrentStudyImageV1();
}

function renderProductionLayoutImage() {
  const image = document.getElementById("production-layout-image");
  const container = document.getElementById("production-layout-image-container");
  const placeholder = document.getElementById("production-layout-image-placeholder");
  const capture = getCurrentStudyImageV1();

  if (!image || !placeholder || !container) {
    return;
  }

  ensureLayoutPreviewStylesV41();
  image.classList.add("layout-preview-v41");

  image.onerror = () => {
    image.hidden = true;
    placeholder.hidden = false;
    placeholder.textContent = "Impossible de charger l’image de calepinage.";
  };

  if (!capture?.dataUrl) {
    image.hidden = true;
    placeholder.hidden = false;
    container.style.removeProperty("aspect-ratio");
    placeholder.textContent = "Calculez la production pour générer la vue du calepinage.";
    return;
  }

  if (Number(capture?.width) > 0 && Number(capture?.height) > 0) {
    container.style.aspectRatio = `${capture.width} / ${capture.height}`;
  } else {
    container.style.removeProperty("aspect-ratio");
  }

  image.src = capture.dataUrl;
  image.hidden = false;
  placeholder.hidden = true;
}

async function ensureProductionLayoutCapture(force = false) {
  if (productionLayoutCaptureInProgress) {
    return Boolean(getCurrentStudyImageV1()?.dataUrl);
  }

  const target = getLayoutCaptureTarget();
  const capture = getCurrentStudyImageV1();
  const captureVersion = "study-renderer-v1";
  const mismatch = Number(capture?.panelCount) !== Number(target.panelCount)
    || Number(capture?.roofCount) !== Number(target.roofCount)
    || capture?.projectId !== getCurrentProjectId()
    || capture?.captureVersion !== captureVersion
    || ensureRendererLayoutStateV1().studyImageStale === true;

  const mustRegenerate = force
    || !capture?.dataUrl
    || capture?.stale === true
    || mismatch;

  if (!mustRegenerate) {
    if (capture?.dataUrl) {
      window.layoutPreviewCaptureV41 = capture;
    }
    renderProductionLayoutImage();
    return true;
  }

  productionLayoutCaptureInProgress = true;
  try {
    let generatedCapture = null;
    try {
      generatedCapture = await generateStudyImageV1({ force: true });
    } catch (error) {
      applicationState.layoutCapture = {
        ...applicationState.layoutCapture,
        stale: true,
        warning: error?.message || "Aucune implantation disponible pour générer la capture."
      };
      renderProductionLayoutImage();
      return Boolean(getCurrentStudyImageV1()?.dataUrl);
    }

    if (!generatedCapture) {
      applicationState.layoutCapture = {
        ...applicationState.layoutCapture,
        stale: true,
        warning: applicationState.layoutCapture?.dataUrl
          ? "La capture sera actualisée à la sortie du calepinage."
          : "Aucune implantation disponible pour générer la capture."
      };
      renderProductionLayoutImage();
      return Boolean(getCurrentStudyImageV1()?.dataUrl);
    }

    syncStudyImageToLegacyCaptureV1(generatedCapture);
    renderProductionLayoutImage();
    return true;
  } finally {
    productionLayoutCaptureInProgress = false;
  }
}

async function calculateProjectProduction() {
  const productionRoofsSnapshot = getProductionRoofsSnapshot();

  await ensureProductionLayoutCapture(true);

  if (usePanelV41Engine() && layoutV41State?.state) {
    try {
      const baseResult = refreshProductionV41();
      if (baseResult) {
        console.info("[PRODUCTION_V41] calculated", baseResult);
        setLayoutStatus(
          `${baseResult.panelCount} panneaux - ${baseResult.installedPowerKwp.toLocaleString("fr-FR", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
          })} kWc installés.`,
          "success"
        );
      }
    } catch (error) {
      console.error("[PRODUCTION_V41] error", error);
      setLayoutStatus(error?.message ?? "Erreur de calcul de production.", "error");
      return;
    }
  }

  const warnings = validateProductionReadiness();
  const status = document.getElementById("production-status");
  const pageStatus = document.getElementById("production-status-page");
  if (status && warnings.length > 0) {
    status.textContent = warnings.join(" ");
    status.dataset.statusType = "warning";
  }
  if (pageStatus && warnings.length > 0) {
    pageStatus.textContent = warnings.join(" ");
    pageStatus.dataset.statusType = "warning";
  }

  const blockingWarnings = warnings.filter((warning) => warning.includes("impossible de calculer"));
  if (blockingWarnings.length > 0) {
    return;
  }

  const roofs = await calculateProductionByRoof(productionRoofsSnapshot);
  const totals = aggregateRoofProduction(roofs);

  applicationState.production = {
    calculatedAt: new Date().toISOString(),
    roofs,
    totals,
    capture: applicationState.layoutCapture
  };
  applicationState.productionLayoutImage = {
    ...(window.layoutPreviewCaptureV41 || applicationState.layoutCapture),
    calculatedAt: applicationState.production.calculatedAt
  };
  applicationState.productionStale = false;
  markProfitabilityAsStale("La production a été recalculée. Recalculez la rentabilité.");
  persistProjectState();
  renderProductionResults();
  setLayoutStatus(`Production calculée: ${(totals.installedPowerKwp || 0).toFixed(2)} kWc - ${Math.round(totals.annualProductionKwh || 0).toLocaleString("fr-FR")} kWh/an.`, "success");
  renderFinancialResults?.();
  renderStudyReportPage?.();
  renderQuotePage?.();
  showApplicationPage("production-study-page");
}

function toNullableNumber(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function syncFinancialDataFromInputs() {
  const getValue = (id) => document.getElementById(id)?.value;
  const financialData = getFinancialData();
  const priceValue = toNullableNumber(getValue("electricity-price-euro-per-kwh"));

  financialData.clientConsumption.electricityPriceEuroPerKwh = Number.isFinite(priceValue)
    ? priceValue
    : DEFAULT_ELECTRICITY_PRICE_EURO_PER_KWH;
  financialData.clientConsumption.source = applicationState.client?.consumptionSource ?? "client-invoice";

  financialData.assumptions.projectionYears = Math.max(1, Math.round(toNullableNumber(getValue("financial-projection-years")) ?? 20));
  financialData.assumptions.annualElectricityIncreasePercent = toNullableNumber(getValue("financial-electricity-increase-percent")) ?? 4;
  financialData.assumptions.annualPanelDegradationPercent = toNullableNumber(getValue("financial-panel-degradation-percent")) ?? 0.5;

  handleBatteryCapacityChange();

  syncFinancialConsumptionFromClient();
  refreshAnnualElectricityCost();
  syncInstallationCostFromQuote();
  markProfitabilityAsStale();
  persistProjectState();
}

function handleBatteryCapacityChange() {
  const value = Number(document.getElementById("battery-capacity-kwh")?.value);
  const battery = getFinancialData().battery;

  if (value !== 5.12 && value !== 15.36) {
    battery.enabled = false;
    battery.capacityKwh = null;
    battery.maximumChargePowerKw = 5;
    battery.maximumDischargePowerKw = 5;
    battery.minimumSocPercent = 15;
    battery.maximumDepthOfDischargePercent = 85;
    markProfitabilityAsStale();
    persistProjectState();
    return;
  }

  battery.enabled = true;
  battery.capacityKwh = value;
  battery.maximumChargePowerKw = 5;
  battery.maximumDischargePowerKw = 5;
  battery.minimumSocPercent = 15;
  battery.maximumDepthOfDischargePercent = 85;
  battery.chargeEfficiencyPercent = 95;
  battery.dischargeEfficiencyPercent = 95;

  markProfitabilityAsStale();
  persistProjectState();
}

function calculateMaximumBatteryEnergyForInterval(powerKw, intervalMinutes) {
  return Number(powerKw) * (Number(intervalMinutes) / 60);
}

function chargeBattery({
  availableSolarEnergyKwh,
  batteryStoredEnergyKwh,
  batteryCapacityKwh,
  maximumChargePowerKw,
  intervalMinutes,
  chargeEfficiencyPercent
}) {
  const maximumIntervalChargeKwh = calculateMaximumBatteryEnergyForInterval(maximumChargePowerKw, intervalMinutes);
  const remainingCapacityKwh = Math.max(0, batteryCapacityKwh - batteryStoredEnergyKwh);
  const inputEnergyKwh = Math.min(availableSolarEnergyKwh, maximumIntervalChargeKwh, remainingCapacityKwh);
  const storedEnergyKwh = inputEnergyKwh * (chargeEfficiencyPercent / 100);

  return {
    inputEnergyKwh,
    storedEnergyKwh,
    newStoredEnergyKwh: Math.min(batteryCapacityKwh, batteryStoredEnergyKwh + storedEnergyKwh)
  };
}

function dischargeBattery({
  remainingClientNeedKwh,
  batteryStoredEnergyKwh,
  batteryCapacityKwh,
  maximumDischargePowerKw,
  intervalMinutes,
  dischargeEfficiencyPercent
}) {
  const minimumStoredEnergyKwh = batteryCapacityKwh * 0.15;
  const availableStoredEnergyKwh = Math.max(0, batteryStoredEnergyKwh - minimumStoredEnergyKwh);
  const maximumIntervalDischargeKwh = calculateMaximumBatteryEnergyForInterval(maximumDischargePowerKw, intervalMinutes);
  const extractedEnergyKwh = Math.min(availableStoredEnergyKwh, maximumIntervalDischargeKwh);
  const deliverableEnergyKwh = extractedEnergyKwh * (dischargeEfficiencyPercent / 100);
  const energyDeliveredToClientKwh = Math.min(remainingClientNeedKwh, deliverableEnergyKwh);
  const actualExtractedEnergyKwh = dischargeEfficiencyPercent > 0
    ? energyDeliveredToClientKwh / (dischargeEfficiencyPercent / 100)
    : 0;

  return {
    energyDeliveredToClientKwh,
    extractedEnergyKwh: actualExtractedEnergyKwh,
    newStoredEnergyKwh: Math.max(minimumStoredEnergyKwh, batteryStoredEnergyKwh - actualExtractedEnergyKwh)
  };
}

function simulateBatteryEnergyDeliveredKwh(availableExcessProductionKwh, remainingClientNeedKwh, battery) {
  if (!battery?.enabled) {
    return 0;
  }

  const capacityKwh = Math.max(0, Number(battery.capacityKwh) || 0);
  const maximumChargePowerKw = Math.max(0, Number(battery.maximumChargePowerKw) || 0);
  const maximumDischargePowerKw = Math.max(0, Number(battery.maximumDischargePowerKw) || 0);
  const chargeEfficiencyPercent = Math.max(0, Math.min(100, Number(battery.chargeEfficiencyPercent) || 0));
  const dischargeEfficiencyPercent = Math.max(0, Math.min(100, Number(battery.dischargeEfficiencyPercent) || 0));

  if (capacityKwh <= 0 || maximumChargePowerKw <= 0 || maximumDischargePowerKw <= 0) {
    return 0;
  }

  const intervals = 365 * 24 * 4;
  const intervalMinutes = 15;
  let batteryStoredEnergyKwh = capacityKwh * 0.5;
  let deliveredTotalKwh = 0;

  for (let index = 0; index < intervals; index += 1) {
    const availableSolarEnergyKwh = Math.max(0, availableExcessProductionKwh / intervals);
    const remainingNeedKwh = Math.max(0, remainingClientNeedKwh / intervals);

    const charged = chargeBattery({
      availableSolarEnergyKwh,
      batteryStoredEnergyKwh,
      batteryCapacityKwh: capacityKwh,
      maximumChargePowerKw,
      intervalMinutes,
      chargeEfficiencyPercent
    });

    const discharged = dischargeBattery({
      remainingClientNeedKwh: remainingNeedKwh,
      batteryStoredEnergyKwh: charged.newStoredEnergyKwh,
      batteryCapacityKwh: capacityKwh,
      maximumDischargePowerKw,
      intervalMinutes,
      dischargeEfficiencyPercent
    });

    batteryStoredEnergyKwh = discharged.newStoredEnergyKwh;
    deliveredTotalKwh += discharged.energyDeliveredToClientKwh;
  }

  return deliveredTotalKwh;
}

function getCurrentQuote() {
  return applicationState.quote || window.__CURRENT_QUOTE__ || null;
}

function getCurrentValidatedQuote() {
  const candidate = window.__VALIDATED_QUOTE__ || null;
  if (candidate) {
    return candidate;
  }
  const quote = getCurrentQuote();
  const status = String(quote?.status || quote?.statut || "").toLowerCase();
  if (["valide", "valid", "validated", "accepted", "accepte"].includes(status)) {
    return quote;
  }
  return null;
}

function resolveInstallationCostFromQuote() {
  const quote = getCurrentValidatedQuote() ?? getCurrentQuote();

  if (!quote) {
    return {
      value: null,
      source: "missing-quote"
    };
  }

  const netPayableTtc = Number(
    quote.totals?.netPayableTtc
    ?? quote.netPayableTtc
    ?? quote.netToPay
  );

  if (Number.isFinite(netPayableTtc) && netPayableTtc > 0) {
    return {
      value: netPayableTtc,
      source: "quote-net-payable"
    };
  }

  const totalTtc = Number(
    quote.totals?.totalTtc
    ?? quote.totalTtc
    ?? quote.ttc
  );

  if (Number.isFinite(totalTtc) && totalTtc > 0) {
    return {
      value: totalTtc,
      source: "quote-total-ttc"
    };
  }

  return {
    value: null,
    source: "invalid-quote"
  };
}

function renderQuoteCostInFinancialPage() {
  const reference = document.getElementById("financial-quote-reference");
  const amount = document.getElementById("financial-installation-cost-ttc");
  const source = document.getElementById("financial-installation-cost-source");
  const calculateButton = document.getElementById("calculate-profitability-button");
  const investment = getFinancialData().investment;
  const value = Number(investment.installationCostTtc);

  if (reference) {
    reference.textContent = investment.quoteReference || "Aucun devis";
  }
  if (amount) {
    amount.textContent = Number.isFinite(value) && value > 0
      ? `${Math.round(value).toLocaleString("fr-FR")} € TTC`
      : "Indisponible";
  }
  if (source) {
    source.textContent = Number.isFinite(value) && value > 0
      ? `Montant issu du devis ${investment.quoteReference || investment.quoteId || "SCTD"}`
      : "Créez ou validez le devis afin d’intégrer le coût réel de l’installation dans le calcul de rentabilité.";
  }
  if (calculateButton) {
    calculateButton.disabled = !(Number.isFinite(value) && value > 0);
  }
}

function syncInstallationCostFromQuote() {
  const resolved = resolveInstallationCostFromQuote();
  const investment = getFinancialData().investment;
  const quote = getCurrentValidatedQuote() ?? getCurrentQuote();

  investment.installationCostTtc = resolved.value;
  investment.source = resolved.source;
  investment.quoteId = quote?.id ?? null;
  investment.quoteReference = quote?.reference ?? null;

  renderQuoteCostInFinancialPage();
  markProfitabilityAsStale();
  persistProjectState();

  return resolved.value;
}

function showFinancialWarning(message) {
  const status = document.getElementById("profitability-status");
  if (!status) {
    return;
  }
  status.textContent = message;
  status.dataset.statusType = "warning";
}

function validateConsumptionBeforeProfitability() {
  const client = ensureClientState();
  const value = Number(client.annualConsumptionKwh);

  if (!Number.isFinite(value) || value <= 0) {
    showFinancialWarning("Renseignez la consommation annuelle du client dans la fiche Client avant de calculer la rentabilité.");
    return false;
  }

  return true;
}

function calculateProjectProfitability() {
  if (!validateConsumptionBeforeProfitability()) {
    return;
  }

  syncFinancialConsumptionFromClient();
  syncFinancialDataFromInputs();
  syncInstallationCostFromQuote();

  const productionAnnual = Number(applicationState.production?.totals?.annualProductionKwh) || 0;
  const { clientConsumption, investment, assumptions, battery } = applicationState.financialData;
  const status = document.getElementById("profitability-status");

  if (!Number.isFinite(clientConsumption.annualConsumptionKwh) || clientConsumption.annualConsumptionKwh <= 0) {
    if (status) {
      status.textContent = "Consommation annuelle réelle manquante (facture client).";
      status.dataset.statusType = "warning";
    }
    return;
  }

  if (!Number.isFinite(clientConsumption.electricityPriceEuroPerKwh) || clientConsumption.electricityPriceEuroPerKwh <= 0) {
    if (status) {
      status.textContent = "Prix moyen réel du kWh manquant.";
      status.dataset.statusType = "warning";
    }
    return;
  }

  if (!Number.isFinite(investment.installationCostTtc) || investment.installationCostTtc <= 0) {
    if (status) {
      status.textContent = "Créez ou validez le devis afin d’intégrer le coût réel de l’installation dans le calcul de rentabilité.";
      status.dataset.statusType = "warning";
    }
    renderQuoteCostInFinancialPage();
    return;
  }

  const annualConsumptionKwh = clientConsumption.annualConsumptionKwh;
  const initialPrice = clientConsumption.electricityPriceEuroPerKwh;
  const projectionYears = Math.max(1, Math.round(assumptions.projectionYears || 20));
  const electricityIncrease = (assumptions.annualElectricityIncreasePercent || 0) / 100;
  const panelDegradation = (assumptions.annualPanelDegradationPercent || 0) / 100;
  const installationCostTtc = Number(investment.installationCostTtc) || 0;

  const yearly = [];
  let cumulativeSavings = 0;
  let cumulativeBalance = -installationCostTtc;
  let dynamicPaybackYear = null;

  for (let year = 1; year <= projectionYears; year += 1) {
    const priceEuroPerKwh = initialPrice * Math.pow(1 + electricityIncrease, year - 1);
    const productionKwh = Math.max(0, productionAnnual * Math.pow(1 - panelDegradation, year - 1));
    const directSelfConsumptionKwh = Math.min(annualConsumptionKwh, productionKwh);
    const remainingNeedKwh = Math.max(0, annualConsumptionKwh - directSelfConsumptionKwh);
    const availableExcessProductionKwh = Math.max(0, productionKwh - directSelfConsumptionKwh);
    const batteryEnergyDeliveredKwh = simulateBatteryEnergyDeliveredKwh(
      availableExcessProductionKwh,
      remainingNeedKwh,
      battery
    );

    const solarEnergyUsedKwh = directSelfConsumptionKwh + batteryEnergyDeliveredKwh;
    const gridEnergyPurchasedKwh = Math.max(0, annualConsumptionKwh - solarEnergyUsedKwh);

    const annualCostBeforePv = annualConsumptionKwh * priceEuroPerKwh;
    const annualCostAfterPv = gridEnergyPurchasedKwh * priceEuroPerKwh;
    const annualSavingEuro = annualCostBeforePv - annualCostAfterPv;

    cumulativeSavings += annualSavingEuro;
    cumulativeBalance += annualSavingEuro;
    if (dynamicPaybackYear === null && cumulativeBalance > 0) {
      dynamicPaybackYear = year;
    }

    yearly.push({
      year,
      annualConsumptionKwh,
      productionKwh,
      directSelfConsumptionKwh,
      batteryEnergyDeliveredKwh,
      gridEnergyPurchasedKwh,
      priceEuroPerKwh,
      annualCostBeforePv,
      annualCostAfterPv,
      annualSavingEuro,
      cumulativeSavings,
      cumulativeBalance
    });
  }

  const firstYear = yearly[0] || null;
  const simplePaybackYears = firstYear && firstYear.annualSavingEuro > 0
    ? installationCostTtc / firstYear.annualSavingEuro
    : null;

  applicationState.profitability = {
    calculatedAt: new Date().toISOString(),
    summary: {
      annualConsumptionKwh,
      electricityPriceEuroPerKwh: initialPrice,
      annualElectricityCostEuro: firstYear?.annualCostBeforePv || null,
      annualProductionKwh: productionAnnual,
      directSelfConsumptionKwh: firstYear?.directSelfConsumptionKwh || 0,
      batteryEnergyDeliveredKwh: firstYear?.batteryEnergyDeliveredKwh || 0,
      gridEnergyPurchasedKwh: firstYear?.gridEnergyPurchasedKwh || 0,
      selfConsumptionRatePercent: productionAnnual > 0
        ? ((firstYear?.directSelfConsumptionKwh || 0) + (firstYear?.batteryEnergyDeliveredKwh || 0)) / productionAnnual * 100
        : 0,
      autonomyRatePercent: annualConsumptionKwh > 0
        ? ((firstYear?.directSelfConsumptionKwh || 0) + (firstYear?.batteryEnergyDeliveredKwh || 0)) / annualConsumptionKwh * 100
        : 0,
      annualCostAfterPv: firstYear?.annualCostAfterPv || 0,
      firstYearSavingEuro: firstYear?.annualSavingEuro || 0,
      installationCostTtc,
      simplePaybackYears,
      dynamicPaybackYears: dynamicPaybackYear,
      cumulativeSavings: yearly[yearly.length - 1]?.cumulativeSavings || 0,
      netGain: yearly[yearly.length - 1]?.cumulativeBalance || 0,
      projectionYears,
      quoteReference: investment.quoteReference || null,
      batteryEnabled: battery.enabled,
      batteryCapacityKwh: battery.capacityKwh,
      batteryMaximumChargePowerKw: battery.maximumChargePowerKw,
      batteryMaximumDischargePowerKw: battery.maximumDischargePowerKw,
      batteryMaximumDepthOfDischargePercent: battery.maximumDepthOfDischargePercent
    },
    yearly
  };

  applicationState.profitabilityStale = false;
  persistProjectState();
  renderFinancialResults();
  showApplicationPage("financial-data-page");
}

function renderFinancialResults() {
  syncReportOptionsInputsFromStateV1();
  const result = applicationState.profitability;
  const kpis = document.getElementById("financial-kpis");
  const tableBody = document.getElementById("financial-yearly-body");
  const reportSummary = document.getElementById("financial-report-summary");
  const status = document.getElementById("profitability-status");
  const toFiniteNumber = (value, fallback = 0) => {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : fallback;
  };

  if (!result || !result.summary || !Array.isArray(result.yearly)) {
    if (kpis) {
      kpis.innerHTML = "";
    }
    if (tableBody) {
      tableBody.innerHTML = '<tr><td colspan="12">Aucun calcul financier.</td></tr>';
    }
    if (reportSummary) {
      reportSummary.textContent = "Résultats financiers indisponibles.";
    }
    return;
  }

  const summary = result.summary;
  const electricityPriceEuroPerKwh = toFiniteNumber(summary.electricityPriceEuroPerKwh, 0);
  const selfConsumptionRatePercent = toFiniteNumber(summary.selfConsumptionRatePercent, 0);
  const autonomyRatePercent = toFiniteNumber(summary.autonomyRatePercent, 0);

  if (kpis) {
    kpis.innerHTML = [
      `Consommation réelle : <strong>${Math.round(summary.annualConsumptionKwh).toLocaleString("fr-FR")} kWh/an</strong>`,
      `Production : <strong>${Math.round(summary.annualProductionKwh).toLocaleString("fr-FR")} kWh/an</strong>`,
      `Tarif électricité : <strong>${electricityPriceEuroPerKwh.toFixed(3)} €/kWh</strong>`,
      `Autoconsommation : <strong>${selfConsumptionRatePercent.toFixed(1)} %</strong>`,
      `Autonomie : <strong>${autonomyRatePercent.toFixed(1)} %</strong>`,
      `Économie première année : <strong>${Math.round(summary.firstYearSavingEuro).toLocaleString("fr-FR")} €</strong>`,
      `Retour simple : <strong>${Number.isFinite(summary.simplePaybackYears) ? `${summary.simplePaybackYears.toFixed(1)} ans` : "-"}</strong>`,
      `Retour dynamique : <strong>${Number.isFinite(summary.dynamicPaybackYears) ? `${summary.dynamicPaybackYears} ans` : "-"}</strong>`,
      `Coût installation (devis) : <strong>${Math.round(summary.installationCostTtc).toLocaleString("fr-FR")} € TTC</strong>`
    ].map((line) => `<p>${line}</p>`).join("");
  }

  if (tableBody) {
    tableBody.innerHTML = result.yearly.map((row) => `
      <tr>
        <td>${row.year}</td>
        <td>${Math.round(row.annualConsumptionKwh).toLocaleString("fr-FR")}</td>
        <td>${Math.round(row.productionKwh).toLocaleString("fr-FR")}</td>
        <td>${Math.round(row.directSelfConsumptionKwh).toLocaleString("fr-FR")}</td>
        <td>${Math.round(row.batteryEnergyDeliveredKwh).toLocaleString("fr-FR")}</td>
        <td>${Math.round(row.gridEnergyPurchasedKwh).toLocaleString("fr-FR")}</td>
        <td>${toFiniteNumber(row.priceEuroPerKwh, 0).toFixed(4)}</td>
        <td>${Math.round(row.annualCostBeforePv).toLocaleString("fr-FR")}</td>
        <td>${Math.round(row.annualCostAfterPv).toLocaleString("fr-FR")}</td>
        <td>${Math.round(row.annualSavingEuro).toLocaleString("fr-FR")}</td>
        <td>${Math.round(row.cumulativeSavings).toLocaleString("fr-FR")}</td>
        <td>${Math.round(row.cumulativeBalance).toLocaleString("fr-FR")}</td>
      </tr>
    `).join("");
  }

  if (reportSummary) {
    const batteryLabel = summary.batteryEnabled
      ? `Batterie ${summary.batteryCapacityKwh?.toString().replace(".", ",")} kWh`
      : "Sans batterie";
    reportSummary.innerHTML = `
      <p>Consommation client : ${Math.round(summary.annualConsumptionKwh).toLocaleString("fr-FR")} kWh/an</p>
      <p>Tarif électrique : ${electricityPriceEuroPerKwh.toFixed(3)} €/kWh</p>
      <p>Coût annuel avant photovoltaïque : ${Math.round(summary.annualElectricityCostEuro || 0).toLocaleString("fr-FR")} € / an</p>
      <p>Production photovoltaïque : ${Math.round(summary.annualProductionKwh).toLocaleString("fr-FR")} kWh/an</p>
      <p>Énergie solaire utilisée : ${Math.round(summary.directSelfConsumptionKwh).toLocaleString("fr-FR")} kWh/an</p>
      <p>Énergie batterie utilisée : ${Math.round(summary.batteryEnergyDeliveredKwh).toLocaleString("fr-FR")} kWh/an</p>
      <p>Énergie achetée au réseau : ${Math.round(summary.gridEnergyPurchasedKwh).toLocaleString("fr-FR")} kWh/an</p>
      <p>Facture après installation : ${Math.round(summary.annualCostAfterPv).toLocaleString("fr-FR")} € / an</p>
      <p>Économie première année : ${Math.round(summary.firstYearSavingEuro).toLocaleString("fr-FR")} €</p>
      <p>Configuration batterie : ${batteryLabel}</p>
      <p>Puissance max charge/décharge : ${summary.batteryMaximumChargePowerKw} kW / ${summary.batteryMaximumDischargePowerKw} kW</p>
      <p>Profondeur maximale de décharge : ${summary.batteryMaximumDepthOfDischargePercent}%</p>
      <p>Coût réel de l’installation issu du devis : ${Math.round(summary.installationCostTtc).toLocaleString("fr-FR")} € TTC</p>
      <p>Référence devis : ${summary.quoteReference || "Aucune"}</p>
      <p>Projection : ${summary.projectionYears} ans | Hausse énergie: ${getFinancialData().assumptions.annualElectricityIncreasePercent}% | Dégradation panneaux: ${getFinancialData().assumptions.annualPanelDegradationPercent}%</p>
      <p>Gain cumulé : ${Math.round(summary.netGain).toLocaleString("fr-FR")} € sur ${summary.projectionYears} ans</p>
      <p>Retour simple : ${Number.isFinite(summary.simplePaybackYears) ? `${summary.simplePaybackYears.toFixed(1)} ans` : "-"}</p>
      <p>Retour dynamique : ${Number.isFinite(summary.dynamicPaybackYears) ? `${summary.dynamicPaybackYears} ans` : "-"}</p>
    `;
  }

  if (status) {
    status.textContent = applicationState.profitabilityStale
      ? "Les données ont changé. Recalculez les résultats."
      : "Rentabilité calculée (sans TRI).";
    status.dataset.statusType = applicationState.profitabilityStale ? "warning" : "success";
  }
}

function syncRequestedPanelCountFromActiveRoof() {
  const input = document.getElementById("desired-panel-count");
  const visibleInput = document.getElementById("requested-panel-count");
  const maximumInput = document.getElementById("maximum-panel-count");

  if (usePanelV41Engine()) {
    const roof = getActiveV41RoofRecord();

    if (!roof) {
      if (input) {
        input.value = "";
        input.disabled = true;
      }
      if (visibleInput) {
        visibleInput.value = "";
        visibleInput.disabled = true;
      }
      if (maximumInput) {
        maximumInput.value = "";
        maximumInput.readOnly = true;
      }
      return;
    }

    const requestedValue = Number.isInteger(roof.requestedPanelCount) && roof.requestedPanelCount > 0
      ? String(roof.requestedPanelCount)
      : String(visibleInput?.value ?? input?.value ?? "").trim();
    const editable = roof.validated === true;

    if (input) {
      input.disabled = !editable;
      input.value = requestedValue;
    }

    if (visibleInput) {
      visibleInput.disabled = !editable;
      visibleInput.value = requestedValue;
    }

    if (maximumInput) {
      maximumInput.readOnly = true;
      const maxValue = Number.isFinite(Number(maximumInput.value)) ? String(maximumInput.value) : "";
      maximumInput.value = maxValue;
    }
    return;
  }

  if (!input) {
    return;
  }

  const roof = getActiveRoofRecord();
  if (!roof) {
    input.value = "";
    input.disabled = true;
    if (visibleInput) {
      visibleInput.value = "";
      visibleInput.disabled = true;
    }
    return;
  }

  input.disabled = roof.validated !== true;
  const requestedValue = Number.isInteger(roof.requestedPanelCount)
    ? String(roof.requestedPanelCount)
    : "";
  input.value = requestedValue;
  if (visibleInput) {
    visibleInput.disabled = roof.validated !== true;
    visibleInput.value = requestedValue;
  }
}

function saveRequestedPanelCountToActiveRoof() {
  if (usePanelV41Engine()) {
    const roof = getActiveV41RoofRecord();
    if (!roof) {
      return;
    }

    roof.requestedPanelCount = getRequestedPanelCount();
    updateGenerateLayoutButtonState?.();
    return;
  }

  const roof = getActiveRoofRecord();
  if (!roof) {
    return;
  }

  roof.requestedPanelCount = getRequestedPanelCount();
  updateGenerateLayoutButtonState?.();
}

function loadActiveRoofPanels() {
  const roof = getActiveRoofRecord();

  clearPanelSelection?.();
  clearRenderedPanelLayers?.();

  if (!roof) {
    panels = [];
    renderCurrentPanels?.();
    updateLayoutStatistics?.();
    syncRequestedPanelCountFromActiveRoof?.();
    return;
  }

  panels = Array.isArray(roof.panels) ? roof.panels : [];

  renderCurrentPanels?.();
  reinstallPanelInteractions?.();
  updateLayoutStatistics?.();
  syncRequestedPanelCountFromActiveRoof?.();
}

function handleRoofClick(event, roof) {
  if (panelInteractionState.mode === "move") {
    return;
  }
  activateRoofForLayout(roof.id);
}

function activateRoofForLayout(roofId) {
  const roofFsm = ensureRoofStateMachine();
  const previousRoofId = applicationState.activeRoofId ?? activeRoofId ?? null;

  // Sauvegarder la toiture courante AVANT que le contrôleur V11 ne change la
  // sélection. L'ancien ordre remplaçait parfois les panneaux du premier toit
  // par ceux (souvent vides) du second toit.
  if (previousRoofId && String(previousRoofId) !== String(roofId)) {
    saveVisiblePanelsToRoof?.(previousRoofId);
  }

  if (USE_LAYOUT_ENGINE_V11) {
    ensureLayoutV11Controller()?.selectRoof?.(roofId);
  }

  cancelManualPanelPlacement?.();
  cancelActivePanelDrag?.();
  cancelBoxSelection?.();
  clearPanelSelection?.();

  roofFsm.setSelection(roofId);
  const nextRoof = getRoofById(roofId);
  if (nextRoof) {
    const storedPanels = roofPanelsPersistentStore.get(String(roofId));
    if (Array.isArray(storedPanels)) nextRoof.panels = storedPanels;
  }

  loadPanelsForRoof(roofId);
  restorePanelInteractionAfterRoofChange();
  syncRoofEnergyInputsFromActiveRoof?.();

  const roof = getActiveRoofRecord();
  if (roof?.validated === true) {
    setLayoutInteractionMode("panels");
  }

  updatePanelSelectionStyles?.();
  updateLocationAndLayoutActionsState?.();
  updateLayoutInteractionButtons?.();
  updateRoofLayerStyles?.();
  syncRequestedPanelCountFromActiveRoof?.();
  updateRoofValidationButtons?.();

  requestAnimationFrame(() => {
    reinstallPanelInteractions?.();
    workspaceProvider?.map?.invalidateSize?.();
  });
}

function getRequestedPanelCount() {
  const input = document.getElementById("requested-panel-count")
    ?? document.getElementById("desired-panel-count");
  const rawValue = String(input?.value ?? "").trim();

  if (!rawValue) {
    return null;
  }

  const value = Number(rawValue);
  if (
    !Number.isInteger(value)
    || value < 1
    || value > 500
  ) {
    return null;
  }

  return value;
}

function getSelectedPanelOrientation() {
  const selectValue = document.getElementById("panel-orientation")?.value;
  if (selectValue === "landscape") {
    return "landscape";
  }
  const landscape = document.getElementById("panel-orientation-landscape");
      const panelRing = getLayoutCapturePanelRingLatLng(panel, map);
}

function getRequestedLayoutAngle() {
  const input = document.getElementById("panel-layout-angle-value")
    ?? document.getElementById("panel-layout-angle");
  const value = Number(input?.value ?? 0);
  return Number.isFinite(value)
    ? Math.max(-180, Math.min(180, value))
    : 0;
}

function getLayoutObstacles() {
  const map = workspaceProvider?.map;
  if (!map) {
    return [];
  }
  const selectedRoof = workspaceProvider?.getSelectedRoofPolygon?.();
  const roofObstacles = Array.isArray(selectedRoof?.obstacles) ? selectedRoof.obstacles : [];
  const forbidden = Array.isArray(workspaceProvider?.state?.drawing?.forbiddenZones)
    ? workspaceProvider.state.drawing.forbiddenZones
    : [];
  const all = [...roofObstacles, ...forbidden]
    .filter((zone) => zone && Array.isArray(zone.points) && zone.points.length >= 3)
    .map((zone) => latLngPolygonToLocalPolygon(map, zone.points));
  return all;
}

function prepareLayoutEngine(options = {}) {
  const map = workspaceProvider?.map;
  if (!map) {
    setLayoutStatus("La carte n’est pas initialisée.", "error");
    return null;
  }

  const roofLatLngs = getActiveRoofPoints();
  if (roofLatLngs.length < 3) {
    setLayoutStatus("Aucune toiture valide n’est disponible.", "warning");
    return null;
  }

  const orientation = getSelectedPanelOrientation();
  const dimensions = getOrientedPanelDimensions(DEFAULT_PANEL_PROFILE, orientation);
  const alignToRoof = options.alignToRoof !== false;
  const angle = alignToRoof ? null : getRequestedLayoutAngle();
  const roofPolygon = latLngPolygonToLocalPolygon(map, roofLatLngs);

  if (!Array.isArray(roofPolygon) || roofPolygon.length < 3) {
    setLayoutStatus("La géométrie de la toiture est invalide.", "error");
    return null;
  }

  layoutEngine = new LayoutEngine({
    map,
    roofPolygon,
    roofLatLngs,
    obstacles: getLayoutObstacles(),
    panelProfile: DEFAULT_PANEL_PROFILE,
    panelWidth: dimensions.widthM,
    panelHeight: dimensions.heightM,
    horizontalGap: 0.03,
    verticalGap: 0.03,
    margin: 0.20,
    orientation,
    angle
  });

  return layoutEngine;
}

function latLngToLocalMeters(latLng, roof) {
  const map = workspaceProvider?.map;
  if (!map || !latLng || !roof) {
    return null;
  }
  return latLngPolygonToLocalPolygon(map, [latLng])?.[0] || null;
}

function localMetersToLatLng(point, roof) {
  const map = workspaceProvider?.map;
  if (!map || !point || !roof) {
    return null;
  }
  return localPolygonToLatLngPolygon(map, [point])?.[0] || null;
}

function getRoofPolygonLocalCoordinates(roof) {
  const map = workspaceProvider?.map;
  if (!map || !roof) {
    return [];
  }
  return latLngPolygonToLocalPolygon(map, normalizeRoofPoints(roof.points ?? roof.pointsLatLng ?? roof.latlngs));
}

function buildRoofLocalBasis(roof) {
  const localRoof = getRoofPolygonLocalCoordinates(roof);
  const edge = getRoofReferenceEdge(localRoof);

  if (!Array.isArray(edge) || edge.length < 2) {
    return null;
  }

  const start = { x: edge[0].x, y: edge[0].y };
  const end = { x: edge[1].x, y: edge[1].y };
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy);

  if (!Number.isFinite(length) || length <= 0) {
    return null;
  }

  const u = { x: dx / length, y: dy / length };
  const v = { x: -u.y, y: u.x };

  return {
    origin: start,
    u,
    v
  };
}

function worldToRoofLocal(point, basis) {
  const dx = point.x - basis.origin.x;
  const dy = point.y - basis.origin.y;

  return {
    u: dx * basis.u.x + dy * basis.u.y,
    v: dx * basis.v.x + dy * basis.v.y
  };
}

function roofLocalToWorld(point, basis) {
  return {
    x: basis.origin.x + point.u * basis.u.x + point.v * basis.v.x,
    y: basis.origin.y + point.u * basis.u.y + point.v * basis.v.y
  };
}

function mapLatLngToRoofLocal(latLng, roof) {
  const basis = buildRoofLocalBasis(roof);
  const worldPoint = latLngToLocalMeters(latLng, roof);
  if (!basis || !worldPoint) {
    return null;
  }
  return worldToRoofLocal(worldPoint, basis);
}

function getPanelWidthMeters(panel) {
  if (Number.isFinite(Number(panel?.widthMeters))) {
    return Number(panel.widthMeters);
  }
  if (Number.isFinite(Number(panel?.width))) {
    return Number(panel.width);
  }
  const dims = getOrientedPanelDimensions(DEFAULT_PANEL_PROFILE, panel?.orientation || "portrait");
  return dims.widthM;
}

function getPanelHeightMeters(panel) {
  if (Number.isFinite(Number(panel?.heightMeters))) {
    return Number(panel.heightMeters);
  }
  if (Number.isFinite(Number(panel?.height))) {
    return Number(panel.height);
  }
  const dims = getOrientedPanelDimensions(DEFAULT_PANEL_PROFILE, panel?.orientation || "portrait");
  return dims.heightM;
}

function getExistingPanelCenterLatLng(panel) {
  const map = workspaceProvider?.map;
  if (!panel || !map) {
    return null;
  }

  if (Array.isArray(panel.latLngCorners) && panel.latLngCorners.length >= 3 && window.L) {
    const ring = panel.latLngCorners.map((point) => window.L.latLng(point.lat, point.lng));
    return window.L.polygon(ring).getBounds().getCenter();
  }

  if (panel.center && Number.isFinite(panel.center.x) && Number.isFinite(panel.center.y)) {
    const centerLatLng = localPolygonToLatLngPolygon(map, [{ x: panel.center.x, y: panel.center.y }])?.[0] || null;
    if (centerLatLng) {
      return centerLatLng;
    }
  }

  return null;
}

function ensurePanelLocalGeometry(panel, roof) {
  if (!panel || !roof) {
    return panel;
  }

  if (panel.centerLocal && Number.isFinite(panel.centerLocal.u) && Number.isFinite(panel.centerLocal.v)) {
    panel.widthMeters = getPanelWidthMeters(panel);
    panel.heightMeters = getPanelHeightMeters(panel);
    panel.rotationDeg = Number.isFinite(Number(panel.rotationDeg)) ? Number(panel.rotationDeg) : 0;
    return panel;
  }

  const existingLatLng = getExistingPanelCenterLatLng(panel);
  if (!existingLatLng) {
    return panel;
  }

  const local = mapLatLngToRoofLocal(existingLatLng, roof);
  if (!local) {
    return panel;
  }

  panel.centerLocal = {
    u: local.u,
    v: local.v
  };
  panel.widthMeters = getPanelWidthMeters(panel);
  panel.heightMeters = getPanelHeightMeters(panel);
  panel.rotationDeg = Number.isFinite(Number(panel.rotationDeg))
    ? Number(panel.rotationDeg)
    : (Number.isFinite(Number(panel.rotation)) ? Number(panel.rotation) : 0);
  panel.roofId = panel.roofId || panel.roofPolygonId || roof.id;

  return panel;
}

function calculatePanelLocalCorners(panel) {
  const center = panel.centerLocal;
  const halfWidth = Number(panel.widthMeters) / 2;
  const halfHeight = Number(panel.heightMeters) / 2;
  const angle = Number(panel.rotationDeg || 0) * Math.PI / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const relativeCorners = [
    { u: -halfWidth, v: -halfHeight },
    { u: halfWidth, v: -halfHeight },
    { u: halfWidth, v: halfHeight },
    { u: -halfWidth, v: halfHeight }
  ];

  return relativeCorners.map((corner) => ({
    u: center.u + corner.u * cos - corner.v * sin,
    v: center.v + corner.u * sin + corner.v * cos
  }));
}

function renderPanelPolygon(panel, roof) {
  const basis = buildRoofLocalBasis(roof);
  if (!basis) {
    return [];
  }

  const cornersLocal = calculatePanelLocalCorners(panel);
  const cornersLatLng = cornersLocal
    .map((corner) => {
      const world = roofLocalToWorld(corner, basis);
      return localMetersToLatLng(world, roof);
    })
    .filter(Boolean);

  return cornersLatLng;
}

function applyPanelCanonicalGeometry(panel, roof) {
  ensurePanelLocalGeometry(panel, roof);
  if (!panel?.centerLocal) {
    return panel;
  }

  const basis = buildRoofLocalBasis(roof);
  if (!basis) {
    return panel;
  }

  const localCornersUv = calculatePanelLocalCorners(panel);
  const localCornersXy = localCornersUv.map((corner) => roofLocalToWorld(corner, basis));
  const latLngCorners = localCornersXy
    .map((corner) => localMetersToLatLng(corner, roof))
    .filter(Boolean);

  panel.corners = localCornersXy.map((corner) => ({ x: corner.x, y: corner.y }));
  panel.center = roofLocalToWorld(panel.centerLocal, basis);
  panel.x = panel.center.x;
  panel.y = panel.center.y;
  panel.width = panel.widthMeters;
  panel.height = panel.heightMeters;
  panel.angle = Number(panel.rotationDeg || 0);
  panel.rotation = Number(panel.rotationDeg || 0);
  panel.latLngCorners = latLngCorners;

  return panel;
}

function pointInsideOrOnPolygon(point, polygon, tolerance = 0.01) {
  if (!Array.isArray(polygon) || polygon.length < 3) {
    return false;
  }

  const onBoundary = polygon.some((start, index) => {
    const end = polygon[(index + 1) % polygon.length];
    return pointOnSegmentWithToleranceXY(point, start, end, tolerance);
  });

  return onBoundary || pointInPolygonXY(point, polygon);
}

function panelsIntersectLocal(panelA, panelB) {
  const polygonA = panelA.corners || [];
  const polygonB = panelB.corners || [];
  if (!polygonA.length || !polygonB.length) {
    return false;
  }
  return polygonsOverlapSAT(polygonA, polygonB);
}

function getPanelGapMeters() {
  return PANEL_GAP_METERS;
}

function getPanelOwnerRoof(panelId) {
  const normalizedPanelId = String(panelId);
  return getValidatedRoofs().find((roof) => Array.isArray(roof.panels) && roof.panels.some((panel) => String(panel.id) === normalizedPanelId)) ?? null;
}

function getAllInstalledPanels() {
  return getValidatedRoofs().flatMap((roof) => (Array.isArray(roof.panels) ? roof.panels : []));
}

function persistRoofPanels(roof) {
  if (!roof) {
    return;
  }
  ensureRoofLayoutState(roof);
  roof.panels = Array.isArray(roof.panels) ? roof.panels : [];
  roofPanelsPersistentStore.set(String(roof.id), roof.panels);
  if (String(roof.id) === String(getActiveRoofRecord()?.id)) {
    panels = roof.panels;
    savePanelsToActiveRoof();
  }
}

function renderPanelsForRoof(roofId) {
  const roof = getValidatedRoofs().find((item) => String(item.id) === String(roofId)) || getActiveRoofRecord();
  if (!roof) {
    return;
  }
  ensureRoofLayoutState(roof);
  roof.panels.forEach((panel) => applyPanelCanonicalGeometry(panel, roof));
  if (String(getActiveRoofRecord()?.id) === String(roof.id)) {
    panels = roof.panels;
  }
  renderCurrentPanels();
}

function getRoofById(roofId) {
  const roofs = workspaceProvider?.state?.drawing?.roofPolygons;
  if (!Array.isArray(roofs)) {
    return null;
  }
  return roofs.find((roof) => String(roof.id) === String(roofId)) || null;
}

function getPanelById(panelId) {
  const normalizedId = String(panelId);
  const roof = getPanelOwnerRoof(normalizedId);
  if (!roof || !Array.isArray(roof.panels)) {
    return null;
  }
  return roof.panels.find((panel) => String(panel.id) === normalizedId) || null;
}

function getSingleSelectedPanel() {
  const selectedIds = getSelectedPanelIds();
  if (selectedIds.length !== 1) {
    return null;
  }
  return getPanelById(selectedIds[0]);
}

function calculatePanelLatLngCorners(panel, roof) {
  const previewPanel = {
    ...panel,
    centerLocal: panel.centerLocal ? { ...panel.centerLocal } : null,
    widthMeters: getPanelWidthMeters(panel),
    heightMeters: getPanelHeightMeters(panel),
    rotationDeg: Number.isFinite(Number(panel.rotationDeg))
      ? Number(panel.rotationDeg)
      : (Number.isFinite(Number(panel.rotation)) ? Number(panel.rotation) : 0)
  };
  return renderPanelPolygon(previewPanel, roof);
}

function validatePanelCandidate(panel, roof, centerLocal) {
  if (!panel || !roof || !centerLocal) {
    return { valid: false, reason: "invalid-input" };
  }

  const roofPolygonLocal = getRoofPolygonLocalCoordinates(roof);
  if (!Array.isArray(roofPolygonLocal) || roofPolygonLocal.length < 3) {
    return { valid: false, reason: "invalid-roof" };
  }

  const candidate = {
    ...panel,
    centerLocal: { ...centerLocal },
    widthMeters: getPanelWidthMeters(panel),
    heightMeters: getPanelHeightMeters(panel),
    rotationDeg: Number.isFinite(Number(panel.rotationDeg))
      ? Number(panel.rotationDeg)
      : (Number.isFinite(Number(panel.rotation)) ? Number(panel.rotation) : 0)
  };
  applyPanelCanonicalGeometry(candidate, roof);

  const inside = (candidate.corners || []).every((corner) => pointInsideOrOnPolygon(corner, roofPolygonLocal));
  if (!inside) {
    return { valid: false, reason: "outside-roof" };
  }

  const overlaps = (roof.panels || [])
    .filter((other) => String(other.id) !== String(panel.id))
    .some((other) => {
      ensurePanelLocalGeometry(other, roof);
      applyPanelCanonicalGeometry(other, roof);
      return panelsIntersectLocal(candidate, other);
    });

  if (overlaps) {
    return { valid: false, reason: "overlap" };
  }

  return { valid: true, candidate };
}

function snapPanelCandidate(candidateCenter, panel, roof) {
  if (!candidateCenter || !panel || !roof) {
    return candidateCenter;
  }

  const neighbours = (roof.panels || []).filter((other) => String(other.id) !== String(panel.id));
  neighbours.forEach((other) => {
    ensurePanelLocalGeometry(other, roof);
    applyPanelCanonicalGeometry(other, roof);
  });

  return snapPanelToNeighbours(panel, candidateCenter, neighbours);
}

function renderPanelDragPreview(panel, roof, centerLocal, valid) {
  const map = workspaceProvider?.map;
  if (!map || !panel || !roof || !centerLocal || !window.L) {
    return;
  }

  clearPanelDragPreview();

  const previewPanel = {
    ...panel,
    centerLocal: { ...centerLocal }
  };
  const corners = calculatePanelLatLngCorners(previewPanel, roof);
  if (!Array.isArray(corners) || corners.length < 3) {
    return;
  }

  panelDragPreviewLayer = window.L.polygon(corners, {
    pane: "solarPanelsPane",
    className: valid
      ? "panel-drag-preview-valid"
      : "panel-drag-preview-invalid",
    color: valid ? "#1e6f43" : "#c9463b",
    fillColor: valid ? "#1e6f43" : "#c9463b",
    fillOpacity: 0.2,
    weight: 2,
    interactive: false
  }).addTo(map);
}

function commitPanelMove(panel, roof, targetLocal) {
  if (!panel || !roof || !targetLocal) {
    return false;
  }

  const snapped = snapPanelCandidate(targetLocal, panel, roof);
  const validation = validatePanelCandidate(panel, roof, snapped);
  if (!validation.valid) {
    setLayoutStatus("Déplacement refusé : position invalide.", "warning");
    return false;
  }

  panel.centerLocal = { ...snapped };
  applyPanelCanonicalGeometry(panel, roof);

  persistRoofPanels(roof);
  renderPanelsForRoof(roof.id);
  updateLayoutStatistics();
  markProductionAsStale();
  markProfitabilityAsStale();
  return true;
}

function cancelPanelMoveMode() {
  setPanelInteractionMode("selection");
  panelInteractionState.movingPanelId = null;
  panelInteractionState.movingRoofId = null;
  clearPanelDragPreview();
  setLayoutStatus("Mode sélection actif.", "info");
}

function handleMovePanelButtonClick(event) {
  event.preventDefault();
  event.stopPropagation();

  const selectedPanel = getSingleSelectedPanel();
  if (!selectedPanel) {
    setLayoutStatus("Sélectionnez un panneau à déplacer.", "warning");
    return;
  }

  const ownerRoof = getPanelOwnerRoof(selectedPanel.id);
  if (!ownerRoof) {
    setLayoutStatus("La toiture du panneau est introuvable.", "warning");
    return;
  }

  setPanelInteractionMode("move");
  panelInteractionState.movingPanelId = String(selectedPanel.id);
  panelInteractionState.movingRoofId = String(ownerRoof.id);

  setLayoutStatus("Cliquez dans la toiture pour déplacer le panneau.", "info");
}

function installMovePanelButton() {
  const button = document.getElementById("move-selected-panel-button");
  if (!button) {
    return;
  }

  button.removeEventListener("click", handleMovePanelButtonClick);
  button.addEventListener("click", handleMovePanelButtonClick);
}

function handleMapClickForPanelMove(event) {
  if (usePanelV41Engine()) {
    return;
  }

  if (panelInteractionState.mode !== "move") {
    return;
  }

  const panel = getPanelById(panelInteractionState.movingPanelId);
  const roof = getRoofById(panelInteractionState.movingRoofId);

  if (!panel || !roof) {
    cancelPanelMoveMode();
    return;
  }

  const targetLocal = mapLatLngToRoofLocal(event.latlng, roof);
  const moved = commitPanelMove(panel, roof, targetLocal);
  if (moved) {
    cancelPanelMoveMode();
    setLayoutStatus("Nouvelle position des panneaux enregistrée.", "success");
  }
}

function handleRenderedPanelClick(event, panel, roof) {
  if (panelInteractionState.mode === "move") {
    return;
  }

  event.originalEvent?.preventDefault?.();
  event.originalEvent?.stopPropagation?.();

  const additive = Boolean(event.originalEvent?.ctrlKey || event.originalEvent?.metaKey);
  if (String(getActiveRoofRecord()?.id) !== String(roof.id)) {
    activateRoofForLayout(roof.id);
  }
  selectPanel(panel.id, additive);
  updateSelectionStateFromManager();
  updatePanelSelectionStyles();
  updateMovePanelButtonState();
  updateDeletePanelButtonState();
}

function restoreMapDraggingAfterPanelMove() {
  const map = workspaceProvider?.map;
  if (!map) {
    return;
  }

  if (panelInteractionState.mode === "map-pan") {
    map.dragging.enable();
    return;
  }

  map.dragging.disable();
}

function handlePanelDragStart(event, panel, roof, layer) {
  const map = workspaceProvider?.map;
  if (!map || !panel || !roof) {
    return;
  }

  if (panelInteractionState.mode !== "selection" && panelInteractionState.mode !== "move") {
    return;
  }

  event.originalEvent?.preventDefault?.();
  event.originalEvent?.stopPropagation?.();

  if (String(getActiveRoofRecord()?.id) !== String(roof.id)) {
    activateRoofForLayout(roof.id);
  }
  if (!isPanelSelected(panel.id)) {
    clearPanelSelection();
    selectPanel(panel.id, false);
  }
  updateSelectionStateFromManager();
  updatePanelSelectionStyles();

  if (map.dragging?.enabled?.()) {
    map.dragging.disable();
  }

  ensurePanelLocalGeometry(panel, roof);
  applyPanelCanonicalGeometry(panel, roof);

  const pointerLocal = mapLatLngToRoofLocal(event.latlng, roof);
  if (!pointerLocal || !panel.centerLocal) {
    restoreMapDraggingAfterPanelMove();
    return;
  }

  panelInteractionState.dragState = {
    panelId: String(panel.id),
    roofId: String(roof.id),
    originalCenterLocal: {
      ...panel.centerLocal
    },
    pointerOffset: {
      u: panel.centerLocal.u - pointerLocal.u,
      v: panel.centerLocal.v - pointerLocal.v
    },
    layer,
    lastCandidateCenter: null,
    lastCandidateValid: false
  };

  clearPanelDragPreview();
  map.off("mousemove", handlePanelDragMove);
  map.off("mouseup", handlePanelDragEnd);
  map.on("mousemove", handlePanelDragMove);
  map.on("mouseup", handlePanelDragEnd);
}

function handlePanelDragMove(event) {
  const dragState = panelInteractionState.dragState;
  if (!dragState) {
    return;
  }

  const panel = getPanelById(dragState.panelId);
  const roof = getRoofById(dragState.roofId);

  if (!panel || !roof) {
    return;
  }

  const pointerLocal = mapLatLngToRoofLocal(event.latlng, roof);
  if (!pointerLocal) {
    return;
  }

  const candidateCenter = {
    u: pointerLocal.u + dragState.pointerOffset.u,
    v: pointerLocal.v + dragState.pointerOffset.v
  };

  const snappedCenter = snapPanelCandidate(candidateCenter, panel, roof);
  const validation = validatePanelCandidate(panel, roof, snappedCenter);

  renderPanelDragPreview(
    panel,
    roof,
    validation.valid ? snappedCenter : candidateCenter,
    validation.valid
  );

  dragState.lastCandidateCenter = validation.valid ? snappedCenter : candidateCenter;
  dragState.lastCandidateValid = validation.valid;
}

function handlePanelDragEnd() {
  const map = workspaceProvider?.map;
  if (!map) {
    return;
  }

  const dragState = panelInteractionState.dragState;

  map.off("mousemove", handlePanelDragMove);
  map.off("mouseup", handlePanelDragEnd);

  if (!dragState) {
    restoreMapDraggingAfterPanelMove();
    return;
  }

  const panel = getPanelById(dragState.panelId);
  const roof = getRoofById(dragState.roofId);

  if (panel && roof && dragState.lastCandidateValid && dragState.lastCandidateCenter) {
    commitPanelMove(panel, roof, dragState.lastCandidateCenter);
  } else if (panel && roof) {
    panel.centerLocal = {
      ...dragState.originalCenterLocal
    };
    applyPanelCanonicalGeometry(panel, roof);
    renderPanelsForRoof(roof.id);
    setLayoutStatus("Déplacement annulé : position invalide.", "warning");
  }

  panelInteractionState.dragState = null;
  clearPanelDragPreview();
  restoreMapDraggingAfterPanelMove();
}

function bindPanelLayerInteractions(layer, panel, roof) {
  if (!layer || !panel || !roof) {
    return;
  }

  ensureRoofLayoutState(roof);
  layer.off();
  layer.options.interactive = roof.panelsLocked !== true && String(roof.id) === String(getActiveRoofRecord()?.id);
  layer.options.pane = "solarPanelsPane";
  layer.options.bubblingMouseEvents = false;

  // Gestion principale avec PointerEvent sur le SVG, complétée par un repli
  // Leaflet `mousedown`. Le garde-fou `panelDragState` empêche tout double
  // démarrage, tandis que ce repli couvre Firefox lorsque l'élément SVG n'est
  // pas encore disponible au premier rendu.
  layer.on("mousedown", (event) => {
    if (roofDrawingInProgress || activeMapTool === "roof-draw") {
      return;
    }

    if (panelDragState) {
      return;
    }
    window.L?.DomEvent?.stopPropagation?.(event?.originalEvent ?? event);
    window.L?.DomEvent?.preventDefault?.(event?.originalEvent ?? event);
    setLayoutInteractionMode("panels");
    handlePanelPointerDown(event, panel.id, layer);
  });
  layer.on("click", (event) => {
    if (roofDrawingInProgress || activeMapTool === "roof-draw") {
      return;
    }

    if (!panelDragState) {
      handleRenderedPanelClick(event, panel, roof);
    }
  });
  layer.on("mouseover", () => layer.getElement?.()?.classList.add("panel-hover"));
  layer.on("mouseout", () => layer.getElement?.()?.classList.remove("panel-hover"));

  const element = layer.getElement?.();
  if (element) {
    element.classList.add("solar-panel");
    element.style.pointerEvents = "auto";
    element.style.touchAction = "none";
  }

  // Une seule chaîne d'interaction, fondée sur PointerEvent, fonctionne de
  // manière identique sous Firefox, Chrome et sur écran tactile.
  installPanelDomPointerHandler(layer, panel);
}

function updateMovePanelButtonState() {
  const button = document.getElementById("move-selected-panel-button");
  const activeRoof = getActiveRoofRecord();
  if (!button) {
    return;
  }
  button.disabled = !(activeRoof?.validated === true) || getSelectedPanelIds().length !== 1;
}

function updateDeletePanelButtonState() {
  const button = document.getElementById("delete-selected-panels-button");
  const activeRoof = getActiveRoofRecord();
  if (!button) {
    return;
  }
  button.disabled = !(activeRoof?.validated === true) || getSelectedPanelIds().length === 0;
}

function renderPanelsForActiveRoof() {
  const roof = getActiveRoofRecord();
  if (!roof) {
    panels = [];
    renderCurrentPanels();
    return;
  }
  renderPanelsForRoof(roof.id);
}

function restorePanelInteractionAfterRoofChange() {
  setPanelInteractionMode("selection");
  panelInteractionState.dragState = null;
  panelInteractionState.movingPanelId = null;
  panelInteractionState.movingRoofId = null;
  clearPanelDragPreview();

  renderPanelsForActiveRoof();
  updateDeletePanelButtonState();
  updateMovePanelButtonState();
  workspaceProvider?.map?.dragging?.disable?.();
}

function ensurePanelLayerGroup() {
  const map = workspaceProvider?.map;
  if (!map || !window.L) {
    return null;
  }

  if (!panelLayerGroup) {
    panelLayerGroup = workspaceProvider?.layoutLayerGroup || window.L.layerGroup();
  }

  if (!map.hasLayer(panelLayerGroup)) {
    panelLayerGroup.addTo(map);
  }

  return panelLayerGroup;
}

function handlePanelClick(panel, event) {
  if (!panel || activeMapTool !== "hand" || layoutInteractionMode !== "panels") {
    return;
  }
  if (!isRoofValidated()) {
    setLayoutStatus("Validez d’abord la toiture pour sélectionner des panneaux.", "warning");
    return;
  }
  const additive = Boolean(event?.originalEvent?.ctrlKey || event?.originalEvent?.metaKey || event?.ctrlKey || event?.metaKey);
  if (additive) {
    togglePanelSelection(panel.id);
  } else {
    clearPanelSelection();
    selectPanel(panel.id, false);
  }
  updateSelectionStateFromManager();
  updatePanelSelectionStyles();
  const count = getSelectedPanelIds().length;
  setLayoutStatus(`${count} panneau${count > 1 ? "x" : ""} sélectionné${count > 1 ? "s" : ""}`, "info");
  renderCurrentPanels();
  workspaceProvider?.updateLayoutPanel?.();
}

function renderCurrentPanels() {
  const map = workspaceProvider?.map;
  const group = ensurePanelLayerGroup();

  if (!map || !group) {
    setLayoutStatus("Impossible d’initialiser la couche des panneaux.", "error");
    return;
  }

  group.clearLayers();
  panelLayersById.clear();

  const activeRoof = getActiveRoofRecord();
  const activeRoofIdKey = activeRoof ? String(activeRoof.id) : null;
  const roofs = Array.isArray(workspaceProvider?.state?.drawing?.roofPolygons)
    ? workspaceProvider.state.drawing.roofPolygons.map((roof) => ensureRoofLayoutState(roof)).filter(Boolean)
    : [];

  // Afficher simultanément les panneaux de toutes les toitures, même pendant
  // un changement de sélection. La visibilité ne dépend plus du drapeau
  // validated, qui peut être resynchronisé après le clic sur une autre toiture.
  // le rendu utilisait uniquement la variable globale `panels` de la toiture
  // active : les panneaux de la première toiture semblaient donc disparaître
  // dès qu'une seconde toiture était sélectionnée ou recalculée.
  roofs.forEach((roof) => {
    ensureRoofLayoutState(roof);
    const storedPanels = roofPanelsPersistentStore.get(String(roof.id));
    const currentPanels = Array.isArray(roof.panels) ? roof.panels : [];
    // roof.panels reste la source canonique. Le store ne sert que de secours
    // lorsque la toiture ne possède pas encore de collection en mémoire.
    if (currentPanels.length === 0 && Array.isArray(storedPanels) && storedPanels.length > 0) {
      roof.panels = storedPanels;
    }
    const roofPanels = Array.isArray(roof.panels) ? roof.panels : [];
    roofPanelsPersistentStore.set(String(roof.id), roofPanels);

    roofPanels.forEach((panel) => {
      panel.roofPolygonId = roof.id;
      applyPanelCanonicalGeometry(panel, roof);
    });

    renderPanels(map, roofPanels, {
      layerGroup: group,
      pane: "solarPanelsPane",
      renderer: workspaceProvider?.panelRenderer ?? undefined,
      interactive: String(roof.id) === activeRoofIdKey && roof.panelsLocked !== true,
      getState: (panel) => ({
        selected: String(roof.id) === activeRoofIdKey
          && selectedPanelIds.has(normalizePanelId(panel.id)),
        invalid: panel.valid === false,
        visible: true
      })
    });

    roofPanels.forEach((panel) => {
      if (!panel?.layer) {
        return;
      }

      panelLayersById.set(String(panel.id), panel.layer);
      panel.layer.options.panel = panel;
      panel.layer.options.panelId = panel.id;
      panel.layer.options.roofPolygonId = roof.id;

      const element = panel.layer.getElement?.();
      if (element) {
        element.classList.add("solar-panel");
        element.dataset.panelId = String(panel.id);
        element.dataset.roofId = String(roof.id);
        element.style.pointerEvents = String(roof.id) === activeRoofIdKey && roof.panelsLocked !== true ? "auto" : "none";
        element.style.touchAction = "none";
        element.style.cursor = String(roof.id) === activeRoofIdKey && roof.panelsLocked !== true ? "move" : "default";
      }

      bindPanelLayerInteractions(panel.layer, panel, roof);
    });
  });

  // La variable historique `panels` reste limitée à la toiture active pour les
  // statistiques et les formulaires, sans piloter la visibilité des autres toits.
  panels = Array.isArray(activeRoof?.panels) ? activeRoof.panels : [];

  reinstallPanelInteractions();
  setActiveRoofPanelsInteractive(layoutInteractionMode === "panels");
  updatePanelLayersVisibility();
  workspaceProvider?.updateLayoutPanel?.();
  updatePanelLockButtons?.();
}

function reinstallPanelInteractions() {
  const roof = getActiveRoofRecord();
  if (!roof) {
    return;
  }

  const activeRoof = String(roof.id);
  panels.forEach((panel) => {
    if (String(panel.roofPolygonId) !== activeRoof) {
      return;
    }

    const layer = getPanelLayerById(panel.id);
    if (!layer) {
      return;
    }

    const ownerRoof = getPanelOwnerRoof(panel.id) || roof;
    if (ownerRoof) {
      bindPanelLayerInteractions(layer, panel, ownerRoof);
    }
  });
}

function setActiveRoofPanelsInteractive(interactive) {
  const activeRoof = getActiveRoofRecord();
  const activeId = activeRoof ? String(activeRoof.id) : null;

  panelLayersById.forEach((layer) => {
    if (!layer) {
      return;
    }

    const panel = layer.options?.panel;
    const panelRoofId = panel ? String(panel.roofPolygonId) : String(layer.options?.roofPolygonId ?? "");
    const isActive = Boolean(activeId) && panelRoofId === activeId;
    const layerInteractive = Boolean(interactive && isActive);

    layer.options.interactive = layerInteractive;
    layer.options.bubblingMouseEvents = false;
    const element = layer.getElement?.();
    if (element) {
      element.classList.add("solar-panel");
      element.style.pointerEvents = layerInteractive ? "all" : "none";
      element.style.cursor = layerInteractive ? "grab" : "default";
      if (panel) {
        element.dataset.panelId = String(panel.id);
        element.dataset.roofId = String(panel.roofPolygonId);
      }
    }
  });
}

function updateLayoutStatistics() {
  const activeRoof = getActiveRoofRecord();
  const activePanels = usePanelV41Engine()
    ? getOfficialPanelsV41()
    : (Array.isArray(activeRoof?.panels) ? activeRoof.panels : []);
  const autoCount = activePanels.filter((panel) => panel?.manual !== true).length;
  const manualCount = activePanels.filter((panel) => panel?.manual === true).length;
  const panelCount = usePanelV41Engine()
    ? getOfficialPanelCountV41()
    : activePanels.length;
  const totalPowerKwp = calculatePanelsInstalledPowerKwp(activePanels);
  const totalAreaM2 = panelCount * DEFAULT_PANEL_PROFILE.areaM2;

  updateText("installed-panel-count", panelCount);
  updateText("installed-power", `${totalPowerKwp.toFixed(2)} kWc`);
  updateText("installed-panel-area", `${totalAreaM2.toFixed(2)} m²`);
  updateText("layout-panel-count", panelCount);
  updateText("layout-installed-power", `${totalPowerKwp.toFixed(2)} kWc`);
  updateText("layout-used-area", `${totalAreaM2.toFixed(2)} m2`);

  const manualStatus = document.getElementById("manual-panel-placement-status");
  if (manualStatus && !manualPanelPlacementState?.active) {
    manualStatus.textContent = `Auto : ${autoCount} | Manuel : ${manualCount} | Total : ${panelCount}`;
  }
}

function createUniquePanelId() {
  const roof = getActiveRoofRecord();
  const timestamp = Date.now();
  const suffix = Math.random().toString(36).slice(2, 6);
  return `panel-${roof?.id ?? "roof"}-${timestamp}-${suffix}`;
}

function getRoofLocalAngle(roof) {
  const map = workspaceProvider?.map;
  if (!map || !roof || !Array.isArray(roof.points) || roof.points.length < 3) {
    return 0;
  }
  const localRoof = latLngPolygonToLocalPolygon(map, roof.points);
  return Math.round(getEdgeAngle(getRoofReferenceEdge(localRoof)));
}

function snapPanelToNeighbours(movingPanel, candidateCenter, neighbours) {
  if (!movingPanel || !candidateCenter || !Array.isArray(neighbours) || neighbours.length === 0) {
    return candidateCenter;
  }

  const movingWidth = Number(movingPanel.widthMeters || movingPanel.width || 0);
  const movingHeight = Number(movingPanel.heightMeters || movingPanel.height || 0);
  const halfWidth = movingWidth / 2;
  const halfHeight = movingHeight / 2;
  let bestCenter = { ...candidateCenter };
  let bestDistance = Number.POSITIVE_INFINITY;

  neighbours.forEach((neighbour) => {
    if (!neighbour || !neighbour.centerLocal || neighbour.id === movingPanel.id) {
      return;
    }

    const neighbourWidth = Number(neighbour.widthMeters || neighbour.width || 0);
    const neighbourHeight = Number(neighbour.heightMeters || neighbour.height || 0);

    const horizontalTargetCenters = [
      neighbour.centerLocal.u + (neighbourWidth / 2) + getPanelGapMeters() + halfWidth,
      neighbour.centerLocal.u - (neighbourWidth / 2) - getPanelGapMeters() - halfWidth,
      neighbour.centerLocal.u
    ];
    const verticalTargetCenters = [
      neighbour.centerLocal.v + (neighbourHeight / 2) + getPanelGapMeters() + halfHeight,
      neighbour.centerLocal.v - (neighbourHeight / 2) - getPanelGapMeters() - halfHeight,
      neighbour.centerLocal.v
    ];

    horizontalTargetCenters.forEach((targetX) => {
      const distance = Math.abs(candidateCenter.u - targetX);
      if (distance <= PANEL_SNAP_DISTANCE_METERS && distance < bestDistance) {
        bestDistance = distance;
        bestCenter = { ...bestCenter, u: targetX };
      }
    });

    verticalTargetCenters.forEach((targetY) => {
      const distance = Math.abs(candidateCenter.v - targetY);
      if (distance <= PANEL_SNAP_DISTANCE_METERS && distance < bestDistance) {
        bestDistance = distance;
        bestCenter = { ...bestCenter, v: targetY };
      }
    });
  });

  return bestCenter;
}

function setManualPlacementUiActive(active) {
  const addButton = document.getElementById("add-manual-panels-button");
  const cancelButton = document.getElementById("cancel-manual-panel-placement-button");
  const status = document.getElementById("manual-panel-placement-status");

  if (addButton) {
    addButton.disabled = active || addButton.disabled;
  }
  if (cancelButton) {
    cancelButton.classList.toggle("is-hidden", !active);
  }
  if (status && active && manualPanelPlacementState) {
    status.textContent = `${manualPanelPlacementState.remainingCount} panneau(x) à placer`;
  }
}

function updateManualPanelControlsState() {
  const roof = getActiveRoofRecord();
  const orientation = document.getElementById("panel-orientation")?.value || document.getElementById("manual-panel-orientation")?.value;
  const countRaw = document.getElementById("manual-panel-count")?.value ?? "";
  const count = Number.parseInt(String(countRaw), 10);
  const addButton = document.getElementById("add-manual-panels-button");

  const canAdd = Boolean(
    roof
    && roof.validated === true
    && layoutInteractionMode === "panels"
    && ["portrait", "landscape"].includes(orientation)
    && Number.isInteger(count)
    && count >= 1
    && count <= 50
    && !manualPanelPlacementState?.active
  );

  if (addButton) {
    addButton.disabled = !canAdd;
  }
}

function startManualPanelPlacement() {
  const roof = getActiveRoofRecord();
  if (!roof || roof.validated !== true) {
    setLayoutStatus("Sélectionnez une toiture validée.", "warning");
    return;
  }

  const orientation = document.getElementById("panel-orientation")?.value || document.getElementById("manual-panel-orientation")?.value;
  const count = Number.parseInt(document.getElementById("manual-panel-count")?.value ?? "", 10);

  if (!["portrait", "landscape"].includes(orientation) || !Number.isInteger(count) || count < 1) {
    setLayoutStatus("Indiquez une orientation et un nombre valides.", "warning");
    return;
  }

  setLayoutInteractionMode("panels");
  setPanelInteractionMode("manual-add");

  manualPanelPlacementState = {
    roofId: roof.id,
    orientation,
    remainingCount: count,
    previewLayer: null,
    currentCandidate: null,
    active: true
  };

  setManualPlacementUiActive(true);
  setLayoutStatus(`Cliquez dans la toiture pour placer ${count} panneau(x).`, "info");
}

function handleManualPanelPlacementClick(event) {
  if (!manualPanelPlacementState?.active) {
    return false;
  }

  const originalEvent = event?.originalEvent ?? event;

  originalEvent?.preventDefault?.();
  originalEvent?.stopPropagation?.();
  originalEvent?.stopImmediatePropagation?.();

  if (window.L?.DomEvent && originalEvent) {
    window.L.DomEvent.preventDefault(originalEvent);
    window.L.DomEvent.stopPropagation(originalEvent);
  }

  placeManualPanel(event);
  return true;
}

function clonePanelData(panel) {
  return {
    ...panel,
    center: panel?.center
      ? { ...panel.center }
      : null,
    corners: Array.isArray(panel?.corners)
      ? panel.corners.map((corner) => ({ ...corner }))
      : [],
    latLngCorners: Array.isArray(panel?.latLngCorners)
      ? panel.latLngCorners.map((corner) => window.L.latLng(corner.lat, corner.lng))
      : []
  };
}

function removeManualPanelPreview() {
  manualPanelPlacementState
    ?.previewLayer
    ?.remove?.();

  if (manualPanelPlacementState) {
    manualPanelPlacementState.previewLayer = null;
    manualPanelPlacementState.currentCandidate = null;
  }
}

function finishManualPanelPlacement() {
  removeManualPanelPreview();
  manualPanelPlacementState = null;
  setPanelInteractionMode("selection");
  setManualPlacementUiActive(false);
  updateManualPanelControlsState();
  setLayoutInteractionMode("panels");
  reinstallPanelInteractions();
  updateLocationAndLayoutActionsState();
}

function updateManualPanelPreview(event) {
  const state = manualPanelPlacementState;
  if (!state?.active || !workspaceProvider?.map || !window.L) {
    return;
  }

  const roof = getActiveRoofRecord();
  if (!roof || String(roof.id) !== String(state.roofId)) {
    cancelManualPanelPlacement();
    return;
  }

  const map = workspaceProvider.map;
  const latLng = event?.latlng || map.mouseEventToLatLng?.(event?.originalEvent ?? event);
  if (!latLng) {
    return;
  }

  const localCenter = latLngPolygonToLocalPolygon(map, [latLng])?.[0];
  if (!localCenter) {
    return;
  }

  const dimensions = getOrientedPanelDimensions(DEFAULT_PANEL_PROFILE, state.orientation);
  const roofAngle = getRoofLocalAngle(roof);
  const neighbours = (roof.panels || []).filter((panel) => String(panel.roofPolygonId) === String(roof.id));
  const snappedCenter = snapPanelToNeighbours({ width: dimensions.widthM, height: dimensions.heightM }, localCenter, neighbours);

  const candidatePanel = createPanelModel({
    id: "manual-preview",
    center: snappedCenter,
    width: dimensions.widthM,
    height: dimensions.heightM,
    angle: roofAngle,
    orientation: state.orientation,
    selected: false,
    valid: true
  });

  candidatePanel.latLngCorners = localPolygonToLatLngPolygon(map, getPanelCorners(candidatePanel));
  const valid = workspaceProvider?.isPanelPlacementValid?.({
    roofPolygonId: roof.id,
    panelWidth: dimensions.widthM,
    panelHeight: dimensions.heightM,
    edgeSetback: workspaceProvider?.state?.drawing?.panelConfig?.edgeSetback || 0,
    angle: roofAngle,
    orientation: state.orientation,
    panels: neighbours
  }, candidatePanel.id, candidatePanel.latLngCorners) === true;

  state.currentCandidate = {
    panel: candidatePanel,
    valid
  };

  if (!state.previewLayer) {
    state.previewLayer = window.L.polygon(candidatePanel.latLngCorners, {
      pane: "solarPanelsPane",
      interactive: false,
      className: "manual-panel-preview"
    }).addTo(ensurePanelLayerGroup());
  } else {
    state.previewLayer.setLatLngs(candidatePanel.latLngCorners);
  }

  state.previewLayer.setStyle({
    color: valid ? "#1e6f43" : "#c0392b",
    fillColor: "#080b0d",
    fillOpacity: 0.35,
    weight: 2,
    opacity: 0.9,
    className: `manual-panel-preview ${valid ? "is-valid" : "is-invalid"}`
  });
}

function placeManualPanel(event) {
  const state = manualPanelPlacementState;
  if (!state?.active) {
    return false;
  }

  const roof = getActiveRoofRecord();
  if (
    !roof
    || roof.validated !== true
    || String(roof.id) !== String(state.roofId)
  ) {
    finishManualPanelPlacement();
    setLayoutStatus(
      "La toiture active a changé. Ajout manuel annulé.",
      "warning"
    );
    return false;
  }

  const candidate = state.currentCandidate;
  if (!candidate?.valid || !candidate?.panel) {
    setLayoutStatus("Position impossible : hors toiture ou collision.", "warning");
    return false;
  }

  ensureRoofLayoutState(roof);

  const panelController = syncPanelDomainFromRuntimeState();
  const domainPanel = panelController.createPanel({
    id: createUniquePanelId(),
    roofId: String(roof.id),
    latlng: getPanelCenterLatLngForDomain(candidate.panel),
    rotation: Number(candidate?.panel?.angle ?? 0),
    orientation: toPanelDomainOrientation(state.orientation),
    locked: roof?.panelsLocked === true,
    selected: false
  });

  const panel = {
    ...clonePanelData(candidate.panel),
    id: domainPanel.id,
    roofPolygonId: roof.id,
    orientation: state.orientation,
    manual: true,
    placementMode: "manual"
  };

  roof.panels.push(panel);
  panels = roof.panels;
  savePanelsToActiveRoof();
  renderCurrentPanels();
  updateLayoutStatistics();
  markProductionAsStale();
  markProfitabilityAsStale();

  state.remainingCount -= 1;
  if (state.remainingCount <= 0) {
    finishManualPanelPlacement();
    setLayoutStatus("Panneau manuel ajouté.", "success");
    return true;
  }

  removeManualPanelPreview();
  const status = document.getElementById("manual-panel-placement-status");
  if (status) {
    status.textContent = `${state.remainingCount} panneau(x) restant(s) à placer.`;
  }
  setLayoutStatus(`${state.remainingCount} panneau(x) restant(s) à placer.`, "info");
  return true;
}

function cancelManualPanelPlacement() {
  if (!manualPanelPlacementState) {
    return;
  }

  finishManualPanelPlacement();
  setPanelInteractionMode("selection");
  setLayoutStatus("Mode ajout manuel terminé.", "info");
}

function updatePanelLayersVisibility() {
  const map = workspaceProvider?.map;
  if (!map || !panelLayerGroup) {
    return;
  }

  const isLayout = applicationState.currentStep === "layout";
  if (isLayout) {
    if (!map.hasLayer(panelLayerGroup)) {
      panelLayerGroup.addTo(map);
    }
  } else if (map.hasLayer(panelLayerGroup)) {
    map.removeLayer(panelLayerGroup);
  }
}

function normalizeGeneratedPanels(generatedPanels) {
  const map = workspaceProvider?.map;
  if (!map) {
    return [];
  }
  return generatedPanels.map((panel, index) => {
    const normalized = {
      ...panel,
      id: panel.id || `panel-${index + 1}`,
      x: panel.center?.x ?? panel.x,
      y: panel.center?.y ?? panel.y,
      rotation: panel.angle || panel.rotation || 0,
      selected: false,
      valid: panel.valid !== false
    };
    const corners = getPanelCorners(normalized);
    normalized.latLngCorners = localPolygonToLatLngPolygon(map, corners);
    return normalized;
  });
}

function syncGeneratedPanelsToState() {
  const roof = getActiveRoofRecord();
  if (!workspaceProvider || !roof) {
    return;
  }

  roof.panels = Array.isArray(panels) ? panels : [];
  workspaceProvider.state.drawing.selectedRoofPolygonId = roof.id;
  workspaceProvider.state.drawing.selectedPanelId = null;
  workspaceProvider.state.drawing.selectedPanelIds = [];
  workspaceProvider.selectionManager.clear();
  selectedPanelIds.clear();
}

function generateLayoutForRoof(roof, requestedCount) {
  if (!roof) {
    return [];
  }

  // Le bouton Générer travaille déjà sur la toiture active. Ne pas réactiver
  // la toiture ici : cela déclenchait une seconde sauvegarde/chargement et
  // pouvait vider les panneaux des autres toitures.
  if (String(getActiveRoofRecord()?.id ?? "") !== String(roof.id)) {
    activateRoofForLayout(roof.id);
  }
  const engine = prepareLayoutEngine({ alignToRoof: true });
  if (!engine) {
    return [];
  }

  const generatedPanels = engine.generateLayoutForTargetCount(requestedCount, {
    alignToRoof: true,
    replaceExisting: true
  });

  return normalizeGeneratedPanels(generatedPanels).slice(0, requestedCount);
}

function describeLeafletLayer(layer) {
  if (!layer) {
    return null;
  }

  const id = layer._leaflet_id ?? null;
  const type = layer.constructor?.name ?? typeof layer;
  const panelId = layer?.options?.panelId ?? layer?.options?.panel?.id ?? null;
  const roofId = layer?.options?.roofPolygonId ?? layer?.options?.roofId ?? null;
  const tags = [];

  if (typeof layer.getBounds === "function") tags.push("bounds");
  if (typeof layer.getLatLngs === "function") tags.push("latlngs");
  if (typeof layer.getLatLng === "function") tags.push("latlng");

  return {
    id,
    type,
    panelId,
    roofId,
    tags
  };
}

function collectGroupLayerDescriptors(group) {
  const layers = [];
  if (!group || typeof group.eachLayer !== "function") {
    return layers;
  }

  group.eachLayer((layer) => {
    layers.push(describeLeafletLayer(layer));
  });
  return layers;
}

function getActiveRoofLeafletLayer(roofId) {
  if (roofId == null) {
    return null;
  }

  const record = roofLayersById?.get?.(roofId)
    ?? roofLayers?.get?.(roofId)
    ?? roofLayers?.[roofId]
    ?? null;

  return record?.layer
    ?? record?.leafletLayer
    ?? record?.polygon
    ?? record
    ?? null;
}

function snapshotGenerateFlowState() {
  const controller = ensureLayoutV11Controller?.();
  const layoutState = controller?.getState?.() ?? null;
  const activeRoof = getActiveRoofRecord?.() ?? null;
  const activeRoofIdState = layoutState?.activeRoofId
    ?? applicationState?.activeRoofId
    ?? activeRoofId
    ?? null;

  const pointsLatLng = normalizeRoofPoints(activeRoof?.pointsLatLng ?? activeRoof?.points);
  const roofLayer = getActiveRoofLeafletLayer(activeRoof?.id ?? activeRoofIdState);
  const drawingGroup = workspaceProvider?.drawingLayerGroup ?? null;
  const layoutGroup = workspaceProvider?.layoutLayerGroup ?? null;

  return {
    activeRoofId: activeRoofIdState != null ? String(activeRoofIdState) : null,
    layoutState: {
      roofs: Array.isArray(layoutState?.roofs)
        ? layoutState.roofs.map((roof) => ({
          id: roof?.id != null ? String(roof.id) : null,
          validated: roof?.validated === true,
          pointsCount: normalizeRoofPoints(roof?.pointsLatLng ?? roof?.points).length
        }))
        : [],
      activeRoofId: layoutState?.activeRoofId != null ? String(layoutState.activeRoofId) : null
    },
    pointsLatLng,
    roofLayer: describeLeafletLayer(roofLayer),
    drawingLayerGroup: {
      exists: Boolean(drawingGroup),
      layerCount: collectGroupLayerDescriptors(drawingGroup).length,
      layers: collectGroupLayerDescriptors(drawingGroup)
    },
    layoutLayerGroup: {
      exists: Boolean(layoutGroup),
      layerCount: collectGroupLayerDescriptors(layoutGroup).length,
      layers: collectGroupLayerDescriptors(layoutGroup)
    }
  };
}

function runWithGenerateFlowTracing(runGenerate) {
  const trace = {
    methodCalls: [],
    removedLayers: [],
    createdLayers: []
  };
  const restoreFns = [];
  let firstRoofClearLayersPrevented = false;

  const installSpy = (obj, methodName, label, behavior = null) => {
    if (!obj || typeof obj[methodName] !== "function") {
      return;
    }

    const original = obj[methodName];
    obj[methodName] = function wrappedMethod(...args) {
      trace.methodCalls.push({
        label,
        argsCount: args.length,
        timestamp: Date.now()
      });

      if (typeof behavior === "function") {
        return behavior.call(this, original, args, trace, label);
      }

      return original.apply(this, args);
    };

    restoreFns.push(() => {
      obj[methodName] = original;
    });
  };

  const recordAddedLayer = (label, layer) => {
    trace.createdLayers.push({
      source: label,
      layer: describeLeafletLayer(layer),
      timestamp: Date.now()
    });
  };

  const recordRemovedLayer = (label, layer) => {
    trace.removedLayers.push({
      source: label,
      layer: describeLeafletLayer(layer),
      timestamp: Date.now()
    });
  };

  const drawingGroup = workspaceProvider?.drawingLayerGroup ?? null;
  const layoutGroup = workspaceProvider?.layoutLayerGroup ?? null;
  const map = workspaceProvider?.map ?? null;
  const controller = ensureLayoutV11Controller?.() ?? null;

  installSpy(drawingGroup, "clearLayers", "drawingLayerGroup.clearLayers", function behavior(original, args) {
    const layersBefore = collectGroupLayerDescriptors(this);
    layersBefore.forEach((layer) => {
      recordRemovedLayer("drawingLayerGroup.clearLayers", layer);
    });

    const activeRoof = getActiveRoofRecord?.() ?? null;
    const roofLayer = getActiveRoofLeafletLayer(activeRoof?.id);
    const shouldProtectRoofLayer = Boolean(
      roofLayer
      && typeof this.hasLayer === "function"
      && this.hasLayer(roofLayer)
      && !firstRoofClearLayersPrevented
    );

    if (shouldProtectRoofLayer) {
      firstRoofClearLayersPrevented = true;
      trace.methodCalls.push({
        label: "drawingLayerGroup.clearLayers.prevented",
        reason: "roof-layer-protection",
        roofLayer: describeLeafletLayer(roofLayer),
        timestamp: Date.now()
      });
      return this;
    }

    return original.apply(this, args);
  });

  installSpy(layoutGroup, "clearLayers", "layoutLayerGroup.clearLayers", function behavior(original, args) {
    const layersBefore = collectGroupLayerDescriptors(this);
    layersBefore.forEach((layer) => {
      recordRemovedLayer("layoutLayerGroup.clearLayers", layer);
    });
    return original.apply(this, args);
  });

  installSpy(drawingGroup, "removeLayer", "drawingLayerGroup.removeLayer", function behavior(original, args) {
    recordRemovedLayer("drawingLayerGroup.removeLayer", args?.[0]);
    return original.apply(this, args);
  });

  installSpy(layoutGroup, "removeLayer", "layoutLayerGroup.removeLayer", function behavior(original, args) {
    recordRemovedLayer("layoutLayerGroup.removeLayer", args?.[0]);
    return original.apply(this, args);
  });

  installSpy(map, "removeLayer", "map.removeLayer", function behavior(original, args) {
    recordRemovedLayer("map.removeLayer", args?.[0]);
    return original.apply(this, args);
  });

  installSpy(map, "addLayer", "map.addLayer", function behavior(original, args) {
    recordAddedLayer("map.addLayer", args?.[0]);
    return original.apply(this, args);
  });

  installSpy(drawingGroup, "addLayer", "drawingLayerGroup.addLayer", function behavior(original, args) {
    recordAddedLayer("drawingLayerGroup.addLayer", args?.[0]);
    return original.apply(this, args);
  });

  installSpy(layoutGroup, "addLayer", "layoutLayerGroup.addLayer", function behavior(original, args) {
    recordAddedLayer("layoutLayerGroup.addLayer", args?.[0]);
    return original.apply(this, args);
  });

  installSpy(controller, "replaceRoofs", "controller.replaceRoofs");
  installSpy(controller, "syncLegacyState", "controller.syncLegacyState");
  installSpy(controller, "syncToLegacyState", "controller.syncToLegacyState");
  installSpy(controller, "replaceDrawing", "controller.replaceDrawing");
  installSpy(controller, "redrawMap", "controller.redrawMap");
  installSpy(controller, "removeLayer", "controller.removeLayer");
  installSpy(workspaceProvider, "replaceRoofs", "workspaceProvider.replaceRoofs");
  installSpy(workspaceProvider, "syncLegacyState", "workspaceProvider.syncLegacyState");
  installSpy(workspaceProvider, "replaceDrawing", "workspaceProvider.replaceDrawing");
  installSpy(workspaceProvider, "redrawMap", "workspaceProvider.redrawMap");

  const beforeState = snapshotGenerateFlowState();
  console.log("[GENERATE TRACE][BEFORE]", beforeState);

  let result;
  let error;
  try {
    result = runGenerate();
  } catch (caught) {
    error = caught;
  } finally {
    restoreFns.reverse().forEach((restore) => {
      try {
        restore();
      } catch (restoreError) {
        console.warn("[GENERATE TRACE] Restore failed", restoreError);
      }
    });
  }

  const afterState = snapshotGenerateFlowState();
  const roofReplacedByEmptyLegacy = beforeState.pointsLatLng.length >= 3
    && afterState.pointsLatLng.length === 0;

  const report = {
    before: beforeState,
    after: afterState,
    removedLayers: trace.removedLayers,
    createdLayers: trace.createdLayers,
    methodCalls: trace.methodCalls,
    checks: {
      clearLayersCalled: trace.methodCalls.some((call) => String(call.label || "").includes("clearLayers")),
      replaceRoofsCalled: trace.methodCalls.some((call) => String(call.label || "").includes("replaceRoofs")),
      syncLegacyStateCalled: trace.methodCalls.some((call) => String(call.label || "").includes("syncLegacyState") || String(call.label || "").includes("syncToLegacyState")),
      replaceDrawingCalled: trace.methodCalls.some((call) => String(call.label || "").includes("replaceDrawing")),
      redrawMapCalled: trace.methodCalls.some((call) => String(call.label || "").includes("redrawMap")),
      removeLayerCalled: trace.methodCalls.some((call) => String(call.label || "").includes("removeLayer")),
      roofV40ReplacedByLegacyEmpty: roofReplacedByEmptyLegacy
    }
  };

  if (typeof window !== "undefined") {
    window.__generateFlowTraceLogs = window.__generateFlowTraceLogs || [];
    window.__generateFlowTraceLogs.push({
      ...report,
      timestamp: Date.now()
    });
  }

  console.log("[GENERATE TRACE][AFTER]", afterState);
  console.log("[GENERATE TRACE][REPORT]", report);

  if (error) {
    throw error;
  }

  return result;
}

function generatePanelsOnUserRequest() {
  if (usePanelV41Engine()) {
    const controller = ensurePanelV41Engine();
    if (!controller) {
      setLayoutStatus("Moteur panneaux V41 indisponible.", "error");
      return;
    }
    controller.generatePanelsForActiveRoof();
    return;
  }

  runWithGenerateFlowTracing(() => {
    const perfToken = startPerfMeasure("v40.panels.generate");
    const roof = getActiveRoofRecord();
    if (!roof || roof.validated !== true) {
      setLayoutStatus("Sélectionnez et validez une toiture.", "warning");
      endPerfMeasure("v40.panels.generate", perfToken, { ok: false, reason: "invalid-roof" });
      return;
    }

    const requestedCount = getRequestedPanelCount();

    if (!requestedCount) {
      setLayoutStatus("Indiquez le nombre de panneaux pour cette toiture.", "warning");
      endPerfMeasure("v40.panels.generate", perfToken, { ok: false, reason: "missing-requested-count" });
      return;
    }

    roof.requestedPanelCount = requestedCount;
    const existingManualPanels = (roof.panels || []).filter((panel) => panel.manual === true);

    let generatedPanels = [];
    try {
      generatedPanels = generateLayoutForRoof(roof, requestedCount);
    } catch (error) {
      console.error(error);
      setLayoutStatus("Erreur pendant le calcul du calepinage.", "error");
      endPerfMeasure("v40.panels.generate", perfToken, { ok: false, reason: "layout-error", error: error?.message || String(error) });
      return;
    }

    if (!Array.isArray(generatedPanels)) {
      setLayoutStatus("Aucun panneau ne peut être placé avec ces réglages.", "warning");
      endPerfMeasure("v40.panels.generate", perfToken, { ok: false, reason: "no-panels" });
      return;
    }

    generatedPanels.forEach((panel, index) => {
      // Un identifiant globalement unique évite qu'un panneau de la seconde
      // toiture remplace la couche ou la sélection d'un panneau de la première.
      panel.id = `panel-${roof.id}-${index + 1}`;
      panel.roofId = roof.id;
      panel.roofPolygonId = roof.id;
      panel.manual = false;
      panel.placementMode = "automatic";
    });

    roof.panels = [...generatedPanels, ...existingManualPanels];
    roof.panelsLocked = false;
    panels = roof.panels;
    syncGeneratedPanelsToState();
    savePanelsToActiveRoof();
    renderCurrentPanels();
    updateLayoutStatistics();
    markProductionAsStale();
    markProfitabilityAsStale();

    setLayoutStatus(`${generatedPanels.length} panneaux générés sur la toiture sélectionnée.`, "success");

    setLayoutInteractionMode("panels");
    endPerfMeasure("v40.panels.generate", perfToken, { ok: true, generatedCount: generatedPanels.length });
  });
}

function optimizeCurrentLayout() {
  const roof = getActiveRoofRecord();
  if (!roof || roof.validated !== true) {
    setLayoutStatus("Sélectionnez et validez une toiture.", "warning");
    return;
  }

  const targetPanelCount = getRequestedPanelCount();
  if (targetPanelCount === null) {
    setLayoutStatus("Indiquez un nombre de panneaux valide.", "warning");
    return;
  }

  roof.requestedPanelCount = targetPanelCount;

  const engine = prepareLayoutEngine({ alignToRoof: true });
  if (!engine) {
    return;
  }

  const result = optimizeLayout(engine, {
    targetPanelCount
  });

  const optimizedPanels = result?.panels ?? result ?? [];
  if (!Array.isArray(optimizedPanels) || optimizedPanels.length === 0) {
    setLayoutStatus("Aucune disposition optimisée valide n’a été trouvée.", "warning");
    return;
  }

  const manualPanels = (roof.panels || []).filter((panel) => panel.manual === true);
  const autoPanels = normalizeGeneratedPanels(optimizedPanels)
    .slice(0, targetPanelCount)
    .map((panel) => ({
      ...panel,
      roofPolygonId: roof.id,
      manual: false,
      placementMode: "automatic"
    }));

  roof.panels = [...autoPanels, ...manualPanels];
  panels = roof.panels;
  syncGeneratedPanelsToState();
  savePanelsToActiveRoof();
  renderCurrentPanels();
  updateLayoutStatistics();
  markProductionAsStale();
  markProfitabilityAsStale();
  setLayoutStatus(`${autoPanels.length} panneaux optimisés sur la toiture sélectionnée.`, autoPanels.length < targetPanelCount ? "warning" : "success");
}

function createProjectReference() {
  const date = new Date();
  const datePart = [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0")
  ].join("");
  const randomPart = Math.random().toString(16).slice(2, 6).toUpperCase();
  return `SCTD-${datePart}-${randomPart}`;
}

function readClientFormData() {
  return {
    firstName: document.getElementById("client-first-name-input")?.value.trim() ?? "",
    lastName: document.getElementById("client-last-name-input")?.value.trim() ?? "",
    phone: document.getElementById("client-phone-input")?.value.trim() ?? "",
    email: document.getElementById("client-email-input")?.value.trim() ?? "",
    street: document.getElementById("client-street-input")?.value.trim() ?? "",
    postcode: document.getElementById("client-postcode-input")?.value.trim() ?? "",
    city: document.getElementById("client-city-input")?.value.trim() ?? "",
    annualConsumptionKwh: applicationState.client?.annualConsumptionKwh ?? null,
    consumptionSource: applicationState.client?.consumptionSource ?? "client-invoice"
  };
}

function restoreClientFormFieldsFromState() {
  const client = ensureClientState();
  const fieldMapping = [
    ["client-first-name-input", client.firstName],
    ["client-last-name-input", client.lastName],
    ["client-phone-input", client.phone],
    ["client-email-input", client.email],
    ["client-street-input", client.street],
    ["client-postcode-input", client.postcode],
    ["client-city-input", client.city]
  ];

  fieldMapping.forEach(([fieldId, value]) => {
    const field = document.getElementById(fieldId);
    if (!field) {
      return;
    }

    const nextValue = value == null ? "" : String(value).trim();
    if (!nextValue && String(field.value || "").trim()) {
      return;
    }

    field.value = nextValue;
  });

  const annualConsumptionInput = document.getElementById("client-annual-consumption-kwh");
  if (annualConsumptionInput) {
    const value = Number(client.annualConsumptionKwh);
    annualConsumptionInput.value = Number.isFinite(value) && value > 0 ? String(value) : "";
  }

  updateClientIdentityFieldState(client);
}

function ensureClientConsumptionState() {
  return ensureClientState();
}

function ensureClientState() {
  if (!applicationState.client || typeof applicationState.client !== "object") {
    applicationState.client = {};
  }

  if (!Object.prototype.hasOwnProperty.call(applicationState.client, "annualConsumptionKwh")) {
    applicationState.client.annualConsumptionKwh = null;
  }

  if (!applicationState.client.consumptionSource) {
    applicationState.client.consumptionSource = "client-invoice";
  }

  return applicationState.client;
}

function buildLayoutPersistenceSnapshot() {
  const validatedRoofs = getValidatedRoofs();
  const roofIds = validatedRoofs.map((roof) => roof?.id).filter(Boolean);
  const panelCount = usePanelV41Engine()
    ? Math.max(0, Number(getOfficialPanelCountV41()) || 0)
    : Math.max(0, Number(getLayoutCaptureTarget().panelCount) || 0);
  const totalPowerKwp = Number((panelCount * 0.5).toFixed(3));
  const roofMeta = getStudyRepresentativeRoofMeta();

  return {
    layoutId: getCurrentProjectId(),
    layoutVersion: Number(applicationState.layoutVersion || 11),
    roofIds,
    panelCount,
    totalPowerKwp,
    panelOrientation: formatStudyOrientationLabel(roofMeta.azimuthDeg),
    panelTiltDeg: Number.isFinite(Number(roofMeta.tiltDeg)) ? Number(roofMeta.tiltDeg) : null,
    layoutValidatedAt: validatedRoofs.length > 0 ? new Date().toISOString() : null,
    isValidated: validatedRoofs.length > 0
  };
}

function buildQuotePersistenceRecord({ quote, validate = false, existingVersions = [] }) {
  const persistence = ensureCrmPersistenceState();
  const baseNumber = String(quote.reference || persistence.quoteNumber || `DEV-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`).trim();
  const versionHistory = Array.isArray(existingVersions) ? existingVersions : [];
  const activeVersion = Number(persistence.quoteVersion || 0);
  let nextVersion = activeVersion > 0 ? activeVersion : 1;

  if (validate) {
    if (String(persistence.quoteStatus || "").toLowerCase() === "validated") {
      nextVersion = Math.max(nextVersion + 1, 2);
    }
  } else if (nextVersion <= 0) {
    nextVersion = 1;
  }

  const quoteId = persistence.quoteId || `${baseNumber}`;
  const nowIso = new Date().toISOString();
  const status = validate ? "validated" : "draft";
  const layoutSnapshot = buildLayoutPersistenceSnapshot();

  const record = {
    quoteId,
    quoteNumber: baseNumber,
    quoteVersion: nextVersion,
    clientId: persistence.clientId || null,
    projectId: persistence.projectId || getCurrentProjectId(),
    status,
    createdAt: quote.createdAt || persistence.quoteSavedAt || nowIso,
    updatedAt: nowIso,
    validatedAt: validate ? nowIso : (persistence.quoteValidatedAt || null),
    validatedBy: validate ? "study-quote-ui" : (persistence.quoteValidatedBy || null),
    totals: {
      totalHt: Number(quote?.totals?.totalHt || 0),
      totalVat: Number(quote?.totals?.totalVat || 0),
      totalTtc: Number(quote?.totals?.totalTtc || 0)
    },
    payment: {
      deposit30: Number((Number(quote?.totals?.totalTtc || 0) * 0.30).toFixed(2)),
      deposit50: Number((Number(quote?.totals?.totalTtc || 0) * 0.50).toFixed(2)),
      deposit20: Number((Number(quote?.totals?.totalTtc || 0) * 0.20).toFixed(2)),
      remainingToPay: Number(quote?.totals?.totalTtc || 0)
    },
    summary: {
      panelCount: Number(quote?.panelCount || 0),
      powerKwc: Number(quote?.powerKwc || 0),
      panelLabel: String(quote?.items?.[0]?.designation || "Panneaux photovoltaïques"),
      withBattery: quote.items?.some?.((item) => String(item?.designation || "").toLowerCase().includes("batter")) === true,
      layoutId: layoutSnapshot.layoutId,
      layoutVersion: layoutSnapshot.layoutVersion
    },
    items: Array.isArray(quote.items)
      ? quote.items.map((item) => ({
          code: item.code,
          designation: String(item.designation || ""),
          description: String(item.description || ""),
          quantity: Number(item.quantity || 0),
          unit: String(item.unit || "u"),
          unitPriceHt: Number(item.unitPriceHt || 0),
          vatRate: Number(item.vatRate || 0),
          lineTotalHt: Number((Number(item.quantity || 0) * Number(item.unitPriceHt || 0)).toFixed(2)),
          notice: item.notice === true,
          autoQuantity: item.autoQuantity === true
        }))
      : [],
    technicalDocuments: []
  };

  const previousIndex = versionHistory.findIndex((row) => String(row?.quoteVersion) === String(record.quoteVersion));
  const nextHistory = previousIndex >= 0
    ? versionHistory.map((row, index) => (index === previousIndex ? record : row))
    : [...versionHistory, record];

  return { record, history: nextHistory };
}

async function saveClientDossierToBackend({ silent = false } = {}) {
  const client = ensureClientState();
  const project = ensureProjectState();
  const persistence = ensureCrmPersistenceState();
  const clientIdentity = [client.firstName, client.lastName].filter(Boolean).join(" ").trim();
  if (!clientIdentity) {
    throw new Error("Le nom et le prénom du client sont requis avant enregistrement.");
  }

  const payload = {
    type_client: mapClientTypeForApi(client),
    nom: String(client.lastName || client.company || "Client").trim(),
    prenom: String(client.firstName || "").trim() || null,
    raison_sociale: String(client.company || "").trim() || null,
    email_principal: String(client.email || "").trim() || null,
    telephone_principal: String(client.phone || "").trim() || null
  };

  const searchName = encodeURIComponent(`${client.firstName || ""} ${client.lastName || ""}`.trim());
  const crmRowsPayload = await apiRequestJson(`/api/crm/clients/v1?page=1&page_size=50&search_name=${searchName}`);
  const crmRows = Array.isArray(crmRowsPayload?.rows) ? crmRowsPayload.rows : [];
  const normalizedEmail = String(client.email || "").trim().toLowerCase();
  const normalizedPhone = String(client.phone || "").replace(/\D+/g, "");

  const matchingCrmRow = crmRows.find((row) => {
    const rowName = String(row?.fullName || "").trim().toLowerCase();
    const targetName = `${String(client.firstName || "").trim()} ${String(client.lastName || "").trim()}`.trim().toLowerCase();
    const rowEmail = String(row?.email || "").trim().toLowerCase();
    const rowPhone = String(row?.phone || "").replace(/\D+/g, "");
    const emailMatch = normalizedEmail && rowEmail && normalizedEmail === rowEmail;
    const phoneMatch = normalizedPhone && rowPhone && normalizedPhone === rowPhone;
    const nameMatch = targetName && rowName && targetName === rowName;
    return (nameMatch && (emailMatch || phoneMatch)) || (emailMatch && phoneMatch);
  });

  let clientRecord = null;
  if (matchingCrmRow?.clientId) {
    const folder = await apiRequestJson(`/api/crm/clients/v1/${encodeURIComponent(matchingCrmRow.clientId)}`);
    const fallbackRecord = {
      id: matchingCrmRow.clientId,
      reference: matchingCrmRow.clientReference || folder?.clientReference || null,
      etudes: [{ projet: { id: folder?.projectId || matchingCrmRow?.projectId || null, reference: folder?.projectReference || matchingCrmRow?.projectReference || null } }]
    };
    if (fallbackRecord?.etudes?.[0]?.projet?.id) {
      clientRecord = fallbackRecord;
    }
  } else {
    clientRecord = await apiRequestJson("/api/clients", {
      method: "POST",
      body: payload
    });
  }

  if (!clientRecord) {
    clientRecord = await apiRequestJson("/api/clients", {
      method: "POST",
      body: payload
    });
  }

  const savedProject = Array.isArray(clientRecord?.etudes) ? clientRecord.etudes?.[0]?.projet : null;
  persistence.clientId = clientRecord?.id || persistence.clientId;
  persistence.clientReference = clientRecord?.reference || persistence.clientReference;
  persistence.projectId = savedProject?.id || persistence.projectId || getCurrentProjectId();
  persistence.projectReference = savedProject?.reference || persistence.projectReference || applicationState.projectReference;
  persistence.clientSavedAt = new Date().toISOString();

  applicationState.projectReference = persistence.projectReference || applicationState.projectReference;
  project.id = persistence.projectId;

  if (project.siteAddress) {
    await apiRequestJson(`/api/projets/${encodeURIComponent(project.id)}/adresse`, {
      method: "PATCH",
      body: {
        ligne_principale: project.siteAddress.street || null,
        code_postal: project.siteAddress.postalCode || null,
        commune: project.siteAddress.city || null,
        pays: project.siteAddress.country || "France"
      }
    });
  }

  if (Number.isFinite(Number(client.latitude)) && Number.isFinite(Number(client.longitude))) {
    await apiRequestJson(`/api/projets/${encodeURIComponent(project.id)}/gps/correction`, {
      method: "PUT",
      body: {
        latitude: Number(client.latitude),
        longitude: Number(client.longitude)
      }
    });
  }

  if (!silent) {
    setClientFormStatus(
      `Dossier client enregistré · ${persistence.clientReference || "-"} · ${persistence.projectReference || "-"} · ${formatDateTimeFr(persistence.clientSavedAt)}`,
      "success"
    );
  }
  persistProjectState();
  return { clientRecord, projectId: project.id };
}

async function saveProjectToBackend({ silent = false } = {}) {
  const persistence = ensureCrmPersistenceState();
  if (!persistence.projectId) {
    await saveClientDossierToBackend({ silent: true });
  }

  const projectId = persistence.projectId || getCurrentProjectId();
  const project = ensureProjectState();
  const quote = ensureQuoteState();
  calculateQuoteTotals(quote);
  const layoutSnapshot = buildLayoutPersistenceSnapshot();

  const payload = {
    sourceModule: "study-quote",
    eventType: "project.manual.saved",
    actor: "study-quote-ui",
    changes: {
      crm: {
        clientId: persistence.clientId,
        clientReference: persistence.clientReference,
        projectId,
        projectReference: persistence.projectReference || applicationState.projectReference
      },
      layout: {
        ...layoutSnapshot,
        address: {
          line: project.siteAddress?.street || "",
          postalCode: project.siteAddress?.postalCode || "",
          city: project.siteAddress?.city || "",
          country: project.siteAddress?.country || "France"
        }
      },
      study: {
        annualConsumptionKwh: Number(applicationState.client?.annualConsumptionKwh || 0)
      },
      quotation: {
        summary: {
          panelCount: Number(quote.panelCount || 0),
          powerKwc: Number(quote.powerKwc || 0),
          totalTtc: Number(quote?.totals?.totalTtc || 0)
        }
      }
    },
    payload: {
      savedAt: new Date().toISOString(),
      layout: layoutSnapshot,
      linkedDp: Array.isArray(applicationState?.dpMairie?.links) ? applicationState.dpMairie.links : []
    }
  };

  await apiRequestJson(`/api/internal/projects/${encodeURIComponent(projectId)}/state`, {
    method: "PATCH",
    body: payload
  });

  persistence.projectSavedAt = new Date().toISOString();
  if (!silent) {
    setClientFormStatus(
      `Projet enregistré · ${persistence.projectReference || applicationState.projectReference || "-"} · ${formatDateTimeFr(persistence.projectSavedAt)}`,
      "success"
    );
  }
  persistProjectState();
  return { projectId };
}

async function saveQuoteToBackend({ validate = false } = {}) {
  const persistence = ensureCrmPersistenceState();
  if (!persistence.projectId || !persistence.clientId) {
    await saveClientDossierToBackend({ silent: true });
  }
  if (!persistence.projectId) {
    throw new Error("Projet non enregistré. Enregistrez d'abord le dossier client et le projet.");
  }

  const statePayload = await apiRequestJson(`/api/internal/projects/${encodeURIComponent(persistence.projectId)}/state`);
  const existingQuotation = statePayload?.state?.quotation && typeof statePayload.state.quotation === "object"
    ? statePayload.state.quotation
    : {};
  const existingVersions = Array.isArray(existingQuotation.savedQuotes) ? existingQuotation.savedQuotes : [];

  const quote = ensureQuoteState();
  calculateQuoteTotals(quote);
  const { record, history } = buildQuotePersistenceRecord({ quote, validate, existingVersions });

  await apiRequestJson(`/api/internal/projects/${encodeURIComponent(persistence.projectId)}/state`, {
    method: "PATCH",
    body: {
      sourceModule: "quotation",
      eventType: validate ? "quotation.validated" : "quotation.saved",
      actor: "study-quote-ui",
      changes: {
        quotation: {
          ...record,
          savedQuotes: history,
          activeQuoteId: record.quoteId,
          activeQuoteVersion: record.quoteVersion,
          activeQuoteStatus: record.status,
          lastSyncAt: new Date().toISOString()
        }
      },
      payload: {
        quoteId: record.quoteId,
        quoteVersion: record.quoteVersion,
        validated: validate
      }
    }
  });

  if (validate) {
    await apiRequestJson(`/api/internal/projects/${encodeURIComponent(persistence.projectId)}/workflow/sign-quote?actor=study-quote-ui`, {
      method: "POST"
    });
  }

  persistence.quoteId = record.quoteId;
  persistence.quoteNumber = record.quoteNumber;
  persistence.quoteVersion = record.quoteVersion;
  persistence.quoteStatus = record.status;
  persistence.quoteSavedAt = record.updatedAt;
  persistence.quoteValidatedAt = record.validatedAt;
  persistence.quoteValidatedBy = record.validatedBy;
  persistence.quoteLastSyncedAt = record.updatedAt;
  persistence.quoteDirty = false;

  quote.id = record.quoteId;
  quote.reference = record.quoteNumber;
  quote.version = record.quoteVersion;
  quote.status = record.status;
  quote.validatedAt = record.validatedAt;

  applicationState.financialData.investment.quoteId = record.quoteId;
  applicationState.financialData.investment.quoteReference = record.quoteNumber;
  applicationState.financialData.investment.installationCostTtc = Number(record.totals.totalTtc || 0);

  persistProjectState();
  return { quote: record, versions: history };
}

function restoreClientAnnualConsumption() {
  const client = ensureClientState();
  const input = document.getElementById("client-annual-consumption-kwh");
  if (!input) {
    return;
  }

  const value = Number(client.annualConsumptionKwh);
  input.value = Number.isFinite(value) && value > 0 ? String(value) : "";
}

function getFinancialData() {
  return ensureFinancialDataState();
}

function ensureFinancialDataState() {
  if (!applicationState.financialData || typeof applicationState.financialData !== "object") {
    applicationState.financialData = {};
  }

  if (!applicationState.financialData.clientConsumption || typeof applicationState.financialData.clientConsumption !== "object") {
    applicationState.financialData.clientConsumption = {};
  }
  if (!Object.prototype.hasOwnProperty.call(applicationState.financialData.clientConsumption, "annualConsumptionKwh")) {
    applicationState.financialData.clientConsumption.annualConsumptionKwh = null;
  }
  if (!Number.isFinite(Number(applicationState.financialData.clientConsumption.electricityPriceEuroPerKwh))) {
    applicationState.financialData.clientConsumption.electricityPriceEuroPerKwh = DEFAULT_ELECTRICITY_PRICE_EURO_PER_KWH;
  }
  if (!Object.prototype.hasOwnProperty.call(applicationState.financialData.clientConsumption, "annualElectricityCostEuro")) {
    applicationState.financialData.clientConsumption.annualElectricityCostEuro = null;
  }
  applicationState.financialData.clientConsumption.source = "client-invoice";

  if (!applicationState.financialData.battery || typeof applicationState.financialData.battery !== "object") {
    applicationState.financialData.battery = {};
  }
  Object.assign(applicationState.financialData.battery, {
    enabled: Boolean(applicationState.financialData.battery.enabled),
    capacityKwh: applicationState.financialData.battery.capacityKwh ?? null,
    maximumChargePowerKw: 5,
    maximumDischargePowerKw: 5,
    minimumSocPercent: 15,
    maximumDepthOfDischargePercent: 85,
    chargeEfficiencyPercent: 95,
    dischargeEfficiencyPercent: 95
  });

  if (!applicationState.financialData.investment || typeof applicationState.financialData.investment !== "object") {
    applicationState.financialData.investment = {};
  }
  Object.assign(applicationState.financialData.investment, {
    quoteId: applicationState.financialData.investment.quoteId ?? null,
    quoteReference: applicationState.financialData.investment.quoteReference ?? null,
    installationCostTtc: applicationState.financialData.investment.installationCostTtc ?? null,
    source: applicationState.financialData.investment.source ?? "quote"
  });

  if (!applicationState.financialData.assumptions || typeof applicationState.financialData.assumptions !== "object") {
    applicationState.financialData.assumptions = {};
  }
  Object.assign(applicationState.financialData.assumptions, {
    projectionYears: Number(applicationState.financialData.assumptions.projectionYears) || 20,
    annualElectricityIncreasePercent: Number(applicationState.financialData.assumptions.annualElectricityIncreasePercent) || 4,
    annualPanelDegradationPercent: Number(applicationState.financialData.assumptions.annualPanelDegradationPercent) || 0.5
  });

  return applicationState.financialData;
}

function showClientValidationMessage(message) {
  setClientFormStatus(message || "", message ? "error" : "info");
}

function setClientRawParseStatus(message, type = "info") {
  const status = document.getElementById("client-raw-parse-status");
  if (!status) {
    return;
  }

  status.textContent = message || "";
  status.dataset.statusType = type;
  status.classList.remove("is-info", "is-success", "is-warning", "is-error", "is-loading");
  status.classList.add(`is-${type}`);
}

function normalizeRawClientLine(line) {
  return String(line || "")
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function stripEmailAndPhoneFromText(text) {
  return String(text || "")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/ig, " ")
    .replace(/(?:\+33\s?[1-9]|0[1-9])(?:[ .-]?\d{2}){4}/g, " ")
    .replace(/\b\d{8,}\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function sanitizeStreetForGeocoding(rawStreet) {
  const normalized = stripEmailAndPhoneFromText(rawStreet)
    .replace(/[|;]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();

  if (!normalized) {
    return "";
  }

  const streetKeywords = /(rue|avenue|av\.?|bd|boulevard|chemin|impasse|allee|allée|route|place|quai|lotissement|residence|résidence)/i;
  const keywordIndex = normalized.search(streetKeywords);
  const firstDigitIndex = normalized.search(/\d/);

  let startIndex = 0;
  if (firstDigitIndex >= 0 && keywordIndex >= 0) {
    startIndex = Math.min(firstDigitIndex, keywordIndex);
  } else if (firstDigitIndex >= 0) {
    startIndex = firstDigitIndex;
  } else if (keywordIndex >= 0) {
    startIndex = keywordIndex;
  }

  let candidate = normalized.slice(startIndex).trim();

  candidate = candidate
    .replace(/\b(france|email|mail|telephone|téléphone|tel)\b.*$/i, "")
    .replace(/[,:-]+$/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();

  return candidate;
}

function sanitizeCityForGeocoding(rawCity) {
  return String(rawCity || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z\-\s']/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function pickLabeledValue(lines, labels) {
  const loweredLabels = labels.map((label) => String(label).toLowerCase().trim());
  for (const line of lines) {
    const lowered = line.toLowerCase();
    for (const label of loweredLabels) {
      const prefix = `${label}:`;
      if (lowered.startsWith(prefix)) {
        return line.slice(prefix.length).trim();
      }

      const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const separatorRegex = new RegExp(`^${escaped}(?:\\s*[:\-–—]\s*|\\s+)`, "i");
      if (separatorRegex.test(line)) {
        return line.replace(separatorRegex, "").trim();
      }
    }
  }
  return "";
}

function inferNameParts(rawLine) {
  const clean = normalizeRawClientLine(rawLine).replace(/[,;|]+/g, " ");
  if (!clean || /[@\d]/.test(clean)) {
    return { firstName: "", lastName: "" };
  }

  const sanitized = clean
    .replace(/^(mr|mme|mlle|madame|monsieur)\.?\s+/i, "")
    .trim();
  const parts = sanitized.split(/\s+/).filter(Boolean);
  if (parts.length < 2) {
    return { firstName: "", lastName: "" };
  }

  const firstToken = parts[0];
  const secondToken = parts[1];
  const firstLooksLikeLastName = /^[A-ZÀ-Ý\-']+$/.test(firstToken) && !/^[A-ZÀ-Ý\-']+$/.test(secondToken);

  const firstName = firstLooksLikeLastName ? secondToken : firstToken;
  const lastName = firstLooksLikeLastName
    ? [firstToken, ...parts.slice(2)].filter(Boolean).join(" ")
    : parts.slice(1).join(" ");

  return {
    firstName: normalizeRawClientLine(firstName),
    lastName: normalizeRawClientLine(lastName)
  };
}

function parseRawClientText(rawText) {
  const lines = String(rawText || "")
    .split(/\r?\n/)
    .map(normalizeRawClientLine)
    .filter(Boolean);

  const segments = lines
    .flatMap((line) => line.split(/[|/;]+/g).map(normalizeRawClientLine))
    .filter(Boolean);

  const parsed = {
    firstName: "",
    lastName: "",
    phone: "",
    email: "",
    street: "",
    postcode: "",
    city: ""
  };

  if (!lines.length) {
    return parsed;
  }

  const fullText = lines.join(" \n ");
  const emailMatch = fullText.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  if (emailMatch) {
    parsed.email = emailMatch[0].trim();
  }

  const phoneMatch = fullText.match(/(?:\+33\s?[1-9]|0[1-9])(?:[ .-]?\d{2}){4}/);
  if (phoneMatch) {
    parsed.phone = phoneMatch[0].trim();
  }

  parsed.firstName = pickLabeledValue(lines, ["prenom", "prénom", "firstname", "first name"]);
  parsed.lastName = pickLabeledValue(lines, ["nom", "lastname", "last name", "surname"]);
  const fullNameLine = pickLabeledValue(lines, ["nom prenom", "nom prénom", "prenom nom", "prénom nom", "client"]);
  if (fullNameLine && (!parsed.firstName || !parsed.lastName)) {
    const inferredFromLabeled = inferNameParts(fullNameLine);
    if (!parsed.firstName) {
      parsed.firstName = inferredFromLabeled.firstName;
    }
    if (!parsed.lastName) {
      parsed.lastName = inferredFromLabeled.lastName;
    }
  }
  parsed.street = pickLabeledValue(lines, ["adresse", "address", "rue", "voie"]);
  parsed.postcode = pickLabeledValue(lines, ["code postal", "cp", "postcode", "zip"]);
  parsed.city = pickLabeledValue(lines, ["ville", "city", "commune"]);

  if (!parsed.postcode || !parsed.city) {
    for (const line of lines) {
      const postcodeCityMatch = line.match(/\b(\d{5})\b\s+(.+)/);
      if (!postcodeCityMatch) {
        continue;
      }
      if (!parsed.postcode) {
        parsed.postcode = postcodeCityMatch[1].trim();
      }
      if (!parsed.city) {
        parsed.city = postcodeCityMatch[2].trim();
      }
      break;
    }
  }

  if (!parsed.street) {
    const streetKeywords = /(rue|avenue|av\.?|bd|boulevard|chemin|impasse|allee|allée|route|place|quai|lotissement|residence|résidence)/i;
    const streetCandidate = segments.find((line) => /\d/.test(line) && streetKeywords.test(line) && !/@/.test(line));
    if (streetCandidate) {
      parsed.street = streetCandidate;
    }
  }

  parsed.street = sanitizeStreetForGeocoding(parsed.street);

  const trailingPostcodeCity = parsed.street.match(/^(.*?)(?:\s+|,)(\d{5})\s+([A-Za-zÀ-ÿ'\-\s]+)$/);
  if (trailingPostcodeCity) {
    parsed.street = normalizeRawClientLine(trailingPostcodeCity[1]);
    if (!parsed.postcode) {
      parsed.postcode = String(trailingPostcodeCity[2] || "").trim();
    }
    if (!parsed.city) {
      parsed.city = normalizeRawClientLine(trailingPostcodeCity[3]);
    }
  }

  parsed.city = normalizeRawClientLine(parsed.city);

  if (!parsed.firstName || !parsed.lastName) {
    const reserved = new Set([
      parsed.email.toLowerCase(),
      parsed.phone.toLowerCase(),
      parsed.street.toLowerCase(),
      `${parsed.postcode} ${parsed.city}`.trim().toLowerCase(),
      parsed.postcode.toLowerCase(),
      parsed.city.toLowerCase()
    ]);
    const nameLine = lines.find((line) => {
      const lowered = line.toLowerCase();
      if (!line || reserved.has(lowered)) {
        return false;
      }
      if (/[@\d]/.test(line)) {
        return false;
      }
      if (/(adresse|address|rue|avenue|boulevard|chemin|impasse|ville|city|code postal|postcode|mail|email|tel|telephone|t\u00e9l\u00e9phone)/i.test(line)) {
        return false;
      }
      return true;
    }) || "";

    if (nameLine) {
      const inferred = inferNameParts(nameLine);
      if (!parsed.firstName) {
        parsed.firstName = inferred.firstName;
      }
      if (!parsed.lastName) {
        parsed.lastName = inferred.lastName;
      }

      if (!parsed.lastName) {
        const singlePart = normalizeRawClientLine(nameLine).split(/\s+/).filter(Boolean);
        if (singlePart.length === 1) {
          parsed.lastName = singlePart[0];
        }
      }
    }
  }

  return parsed;
}

function applyParsedClientData(parsed) {
  const mapping = [
    ["client-first-name-input", parsed.firstName],
    ["client-last-name-input", parsed.lastName],
    ["client-phone-input", parsed.phone],
    ["client-email-input", parsed.email],
    ["client-street-input", parsed.street],
    ["client-postcode-input", parsed.postcode],
    ["client-city-input", parsed.city]
  ];

  let updatedCount = 0;

  mapping.forEach(([fieldId, value]) => {
    const field = document.getElementById(fieldId);
    const cleanValue = String(value || "").trim();
    if (!field || !cleanValue) {
      return;
    }
    if (String(field.value || "").trim() === cleanValue) {
      return;
    }

    field.value = cleanValue;
    field.dispatchEvent(new Event("input", { bubbles: true }));
    field.dispatchEvent(new Event("change", { bubbles: true }));
    updatedCount += 1;
  });

  return updatedCount;
}

function extractAddressPartsFromResult(result) {
  const properties = result?.raw?.properties || result?.properties || {};
  const houseNumber = String(properties.housenumber || properties.house_number || "").trim();
  const streetName = String(properties.street || properties.name || "").trim();
  const city = String(properties.city || properties.municipality || properties.context || "").trim();
  const postcode = String(properties.postcode || "").trim();

  const street = `${houseNumber} ${streetName}`.trim() || streetName;

  return {
    street,
    city,
    postcode
  };
}

function getClientAddressVerificationCandidates(current) {
  const postcode = String(current.postcode || "").replace(/\D/g, "").slice(0, 5);
  const city = sanitizeCityForGeocoding(current.city || "");
  const street = sanitizeStreetForGeocoding(current.street || "");

  return [
    [street, postcode, city].filter(Boolean).join(" ").trim(),
    [street, city].filter(Boolean).join(" ").trim(),
    [postcode, city].filter(Boolean).join(" ").trim()
  ].filter(Boolean);
}

function isPreciseEnoughAddressResult(result) {
  const kind = String(result?.kind || result?.raw?.properties?.type || "").toLowerCase();
  return kind.includes("house")
    || kind.includes("housenumber")
    || kind.includes("address")
    || kind.includes("street");
}

function updateFieldValueIfChanged(field, value) {
  if (!field) {
    return false;
  }

  const nextValue = String(value || "").trim();
  const currentValue = String(field.value || "").trim();
  if (!nextValue || currentValue === nextValue) {
    return false;
  }

  field.value = nextValue;
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}

async function verifyAndCorrectClientAddress({ silent = false } = {}) {
  const current = readClientFormData();
  const queryCandidates = getClientAddressVerificationCandidates(current);
  const query = queryCandidates[0] || "";

  if (!query || !current.street || !current.postcode || !current.city) {
    if (!silent) {
      setClientRawParseStatus("Adresse incomplete: renseignez adresse, code postal et ville.", "warning");
      setClientFormStatus("Adresse incomplete: renseignez adresse, code postal et ville.", "warning");
    }
    return false;
  }

  try {
    if (!silent) {
      setClientRawParseStatus("Verification de l'adresse en cours...", "loading");
    }

    let best = null;
    for (const candidateQuery of queryCandidates) {
      let results = [];
      try {
        results = normalizeAddressResults(await geocodeClientAddress({
          query: candidateQuery,
          postcode: String(current.postcode || "").replace(/\D/g, "").slice(0, 5),
          city: sanitizeCityForGeocoding(current.city || "")
        }));
      } catch {
        results = [];
      }

      const candidateBest = selectBestAutomaticAddressResult(results);
      if (candidateBest && isPreciseEnoughAddressResult(candidateBest)) {
        best = candidateBest;
        break;
      }
    }

    if (!best || !isPreciseEnoughAddressResult(best)) {
      if (!silent) {
        setClientRawParseStatus("Adresse non verifiee: merci de corriger la saisie.", "error");
        setClientFormStatus("Adresse non verifiee: verifiez numero, rue, code postal et ville.", "error");
      }
      return false;
    }

    const corrected = extractAddressPartsFromResult(best);
    const fieldsToPatch = {
      street: corrected.street || current.street,
      postcode: corrected.postcode || current.postcode,
      city: corrected.city || current.city
    };

    const streetField = document.getElementById("client-street-input");
    const postcodeField = document.getElementById("client-postcode-input");
    const cityField = document.getElementById("client-city-input");

    updateFieldValueIfChanged(streetField, fieldsToPatch.street);
    updateFieldValueIfChanged(postcodeField, fieldsToPatch.postcode);
    updateFieldValueIfChanged(cityField, fieldsToPatch.city);

    applyAutomaticClientLocation(best);

    const confirmation = `Adresse verifiee: ${best.label}`;
    if (!silent) {
      setClientRawParseStatus(confirmation, "success");
      setClientFormStatus("Adresse verifiee et corrigee automatiquement.", "success");
    }

    return true;
  } catch (error) {
    if (!silent) {
      setClientRawParseStatus("Impossible de verifier l'adresse pour le moment.", "error");
      setClientFormStatus("Impossible de verifier l'adresse (service indisponible).", "error");
    }
    return false;
  }
}

async function handleClientRawParse() {
  const rawInput = document.getElementById("client-raw-input");
  if (!rawInput) {
    return;
  }

  const rawText = String(rawInput.value || "").trim();
  if (!rawText) {
    setClientRawParseStatus("Collez d'abord les informations client brutes.", "warning");
    return;
  }

  const parsed = parseRawClientText(rawText);
  const updatedCount = applyParsedClientData(parsed);

  if (updatedCount <= 0) {
    setClientRawParseStatus("Aucune donnée reconnue à importer.", "warning");
    return;
  }

  setClientRawParseStatus(`${updatedCount} champ(s) renseigné(s) automatiquement.`, "success");
  await verifyAndCorrectClientAddress({ silent: false });
}

function clearClientValidationMessage() {
  setClientFormStatus("", "info");
}

function validateClientAnnualConsumption({ required = false } = {}) {
  const input = document.getElementById("client-annual-consumption-kwh");

  if (!input) {
    return {
      valid: true,
      value: null
    };
  }

  const rawValue = String(input.value ?? "").trim();

  if (rawValue === "") {
    return {
      valid: !required,
      value: null,
      message: required ? "Renseignez la consommation annuelle du client." : null
    };
  }

  const value = Number(rawValue);

  if (!Number.isFinite(value) || value <= 0) {
    return {
      valid: false,
      value: null,
      message: "La consommation annuelle doit être supérieure à zéro."
    };
  }

  return {
    valid: true,
    value
  };
}

function renderAnnualElectricityCost() {
  const output = document.getElementById("financial-annual-electricity-cost-euro");
  const warning = document.getElementById("financial-coherence-warning");
  const annualCost = Number(getFinancialData().clientConsumption.annualElectricityCostEuro);

  if (output) {
    output.value = Number.isFinite(annualCost)
      ? `${Math.round(annualCost).toLocaleString("fr-FR")} € / an`
      : "-";
  }

  if (warning) {
    warning.textContent = Number.isFinite(annualCost)
      ? `Coût annuel calculé automatiquement: ${Math.round(annualCost).toLocaleString("fr-FR")} € / an`
      : "Renseignez la consommation client et le tarif du kWh.";
    warning.dataset.statusType = Number.isFinite(annualCost) ? "success" : "warning";
  }
}

function calculateAnnualElectricityCost(annualConsumptionKwh, electricityPriceEuroPerKwh) {
  const consumption = Number(annualConsumptionKwh);
  const price = Number(electricityPriceEuroPerKwh);

  if (!Number.isFinite(consumption) || consumption < 0 || !Number.isFinite(price) || price < 0) {
    return null;
  }

  return consumption * price;
}

function refreshAnnualElectricityCost() {
  const financialData = getFinancialData();
  const annualConsumptionKwh = Number(applicationState.client?.annualConsumptionKwh);
  const electricityPriceEuroPerKwh = Number(financialData.clientConsumption.electricityPriceEuroPerKwh);
  const annualCost = calculateAnnualElectricityCost(annualConsumptionKwh, electricityPriceEuroPerKwh);

  financialData.clientConsumption.annualConsumptionKwh = Number.isFinite(annualConsumptionKwh)
    ? annualConsumptionKwh
    : null;

  financialData.clientConsumption.annualElectricityCostEuro = annualCost;
  renderAnnualElectricityCost();
  markProfitabilityAsStale();
}

function syncFinancialConsumptionFromClient() {
  const client = ensureClientState();

  if (typeof ensureFinancialDataState !== "function") {
    return false;
  }

  const financialData = ensureFinancialDataState();
  const clientConsumptionKwh = Number(client.annualConsumptionKwh);

  financialData.clientConsumption.annualConsumptionKwh = Number.isFinite(clientConsumptionKwh)
    ? clientConsumptionKwh
    : null;

  financialData.clientConsumption.source = client.consumptionSource ?? "client-invoice";

  const readonlyInput = document.getElementById("financial-client-consumption-kwh");
  if (readonlyInput) {
    readonlyInput.value = Number.isFinite(clientConsumptionKwh) ? String(clientConsumptionKwh) : "";
  }

  const electricityPriceInput = document.getElementById("electricity-price-euro-per-kwh");
  if (electricityPriceInput && electricityPriceInput.value === "") {
    electricityPriceInput.value = String(DEFAULT_ELECTRICITY_PRICE_EURO_PER_KWH);
  }

  if (typeof refreshAnnualElectricityCost === "function") {
    refreshAnnualElectricityCost();
  }

  return true;
}

function saveClientAnnualConsumption() {
  const client = ensureClientState();
  const validation = validateClientAnnualConsumption({ required: false });

  if (!validation.valid) {
    showClientValidationMessage(validation.message);
    return false;
  }

  client.annualConsumptionKwh = validation.value;
  client.consumptionSource = "client-invoice";

  if (typeof persistProjectState === "function") {
    persistProjectState();
  }

  if (typeof markProfitabilityAsStale === "function") {
    markProfitabilityAsStale();
  }

  return true;
}

function buildClientDisplayAddress(client) {
  return [
    client.street,
    [client.postcode, client.city].filter(Boolean).join(" ")
  ]
    .filter(Boolean)
    .join(", ");
}

function getClientFullName() {
  const firstName = applicationState.client?.firstName?.trim() ?? "";
  const lastName = applicationState.client?.lastName?.trim() ?? "";
  return [firstName, lastName].filter(Boolean).join(" ") || "Client non renseigné";
}

function getClientProjectAddress() {
  const siteAddress = getProjectSiteAddress();
  const preferred = String(siteAddress?.formattedAddress ?? "").trim();
  if (preferred) {
    return preferred;
  }

  const fallback = buildSiteAddressQuery();
  return fallback || "Adresse non renseignée";
}

function updateProjectSummary() {
  syncProjectSiteAddressFromClientIfNeeded();
  applicationState.projectReference = applicationState.projectReference || createProjectReference();

  const client = applicationState.client ?? {};
  const referenceElement = document.getElementById("project-reference-display");
  const nameElement = document.getElementById("project-client-name-display");
  const addressElement = document.getElementById("project-address-display");
  const phoneElement = document.getElementById("project-phone-display");
  const emailElement = document.getElementById("project-email-display");
  const locationElement = document.getElementById("project-location-status-display");
  const heroProjectName = document.getElementById("hero-project-name");
  const heroClientName = document.getElementById("hero-client-name");
  const heroProjectAddress = document.getElementById("hero-project-address");
  const heroProjectReference = document.getElementById("hero-project-reference");
  const productionProjectName = document.getElementById("production-project-name");
  const productionClientName = document.getElementById("production-client-name");
  const productionProjectAddress = document.getElementById("production-project-address");
  const productionProjectReference = document.getElementById("production-project-reference");
  const footerReference = document.getElementById("app-footer-reference");

  if (referenceElement) {
    referenceElement.textContent = applicationState.projectReference;
  }
  if (nameElement) {
    nameElement.textContent = getClientFullName();
  }
  if (addressElement) {
    addressElement.textContent = getClientProjectAddress();
  }
  if (phoneElement) {
    phoneElement.textContent = client.phone || "Non renseigné";
  }
  if (emailElement) {
    emailElement.textContent = client.email || "Non renseigné";
  }
  if (locationElement) {
    const valid = isLocationValidated();
    locationElement.textContent = valid ? "VALIDÉE" : "NON VALIDÉE";
    locationElement.classList.toggle("is-valid", valid);
    locationElement.classList.toggle("is-missing", !valid);
  }

  if (heroProjectName) {
    heroProjectName.textContent = "Étude photovoltaïque";
  }
  if (heroClientName) {
    heroClientName.textContent = getClientFullName();
  }
  if (heroProjectAddress) {
    heroProjectAddress.textContent = getClientProjectAddress();
  }
  if (heroProjectReference) {
    heroProjectReference.textContent = applicationState.projectReference;
  }

  if (productionProjectName) {
    productionProjectName.textContent = "Étude photovoltaïque";
  }
  if (productionClientName) {
    productionClientName.textContent = getClientFullName();
  }
  if (productionProjectAddress) {
    productionProjectAddress.textContent = getClientProjectAddress();
  }
  if (productionProjectReference) {
    productionProjectReference.textContent = applicationState.projectReference;
  }

  if (footerReference) {
    footerReference.textContent = `Référence : ${applicationState.projectReference}`;
  }
}

function saveCurrentClientAndLocationData() {
  const formData = readClientFormData();
  const selectedClientAddress = selectedClientAddressResult;
  const markerLatLng = clientLocationMarker?.getLatLng?.() ?? null;

  applicationState.client = {
    ...applicationState.client,
    ...formData,
    confirmedAddress: selectedClientAddress?.label ?? buildClientDisplayAddress(formData),
    latitude: markerLatLng?.lat ?? null,
    longitude: markerLatLng?.lng ?? null,
    annualConsumptionKwh: applicationState.client?.annualConsumptionKwh ?? null,
    consumptionSource: applicationState.client?.consumptionSource ?? "client-invoice"
  };

  const project = ensureProjectState();
  if (useClientAddressForSite()) {
    project.siteAddress = normalizeProjectSiteAddress({
      ...project.siteAddress,
      ...getSiteAddressFromClient(),
      formattedAddress: selectedClientAddress?.label ?? project.siteAddress.formattedAddress
    });
  }

  persistProjectState();
  updateProjectSummary();
}

function isLocationValidated() {
  return hasValidActiveRoof();
}

function getClientAddressSignature() {
  return getAddressSignature(getSiteAddressFromClient());
}

function updateClientIdentityFieldState({ firstName = "", lastName = "" } = {}) {
  const firstNameInput = document.getElementById("client-first-name-input");
  const lastNameInput = document.getElementById("client-last-name-input");
  const firstNameMissing = !String(firstName || "").trim();
  const lastNameMissing = !String(lastName || "").trim();

  if (firstNameInput) {
    firstNameInput.setAttribute("aria-invalid", firstNameMissing ? "true" : "false");
  }

  if (lastNameInput) {
    lastNameInput.setAttribute("aria-invalid", lastNameMissing ? "true" : "false");
  }

  return {
    firstNameMissing,
    lastNameMissing
  };
}

function getClientGeocodingAddress() {
  return buildSiteAddressQuery();
}

function hasReusableClientLocation() {
  const address = getProjectSiteAddress();
  return Number.isFinite(Number(address?.latitude)) && Number.isFinite(Number(address?.longitude));
}

function validateClientContactData() {
  const client = readClientFormData();

  applicationState.client = {
    ...applicationState.client,
    ...client
  };

  let result = {
    valid: true,
    message: ""
  };

  const identity = updateClientIdentityFieldState(client);
  if (identity.firstNameMissing && identity.lastNameMissing) {
    result = {
      valid: false,
      message: "Renseignez le prénom et le nom du client."
    };
  } else if (identity.firstNameMissing) {
    result = {
      valid: false,
      message: "Renseignez le prénom du client."
    };
  } else if (identity.lastNameMissing) {
    result = {
      valid: false,
      message: "Renseignez le nom du client."
    };
  } else if (!String(client.street || "").trim()) {
    result = {
      valid: false,
      message: "Renseignez l’adresse du site."
    };
  } else if (!String(client.postcode || "").trim()) {
    result = {
      valid: false,
      message: "Renseignez le code postal du site."
    };
  } else if (!String(client.city || "").trim()) {
    result = {
      valid: false,
      message: "Renseignez la commune du site."
    };
  }

  console.log("[CLIENT VALIDATION]", {
    result: result.valid,
    clientData: applicationState.client,
    project: applicationState.project
  });

  return result;
}

function canOpenLocationAndLayoutStep() {
  // Stabilization rule: client form incompleteness must not block page navigation.
  // Missing fields are reported as warnings and required only for dependent calculations.
  return true;
}

function handleValidRoofCreated(roofId) {
  ensureRoofStateMachine().setSelection(roofId);
  saveCurrentClientAndLocationData();
  updateProjectSummary();
  updateLocationAndLayoutActionsState();
  setClientLocationStatus("Toiture prête. Indiquez le nombre de panneaux puis cliquez sur Générer.", "success");
}

function saveClientAndContinue() {
  const validation = validateClientContactData();

  // Mode stabilisation V11 : les coordonnées incomplètes ne doivent plus
  // bloquer l'accès aux autres pages. Elles restent signalées à l'utilisateur
  // et seront exigées uniquement au moment des calculs qui en dépendent.
  if (!validation.valid) {
    setClientFormStatus(
      validation.message || "Certaines coordonnées client sont incomplètes. Vous pouvez néanmoins continuer.",
      "warning"
    );
  }

  applicationState.client = {
    ...applicationState.client,
    ...readClientFormData()
  };

  syncProjectSiteAddressFromClientIfNeeded();

  const consumptionSaved = saveClientAnnualConsumption();
  if (!consumptionSaved) {
    setClientFormStatus(
      "Consommation annuelle absente ou invalide : vous pouvez continuer et la compléter plus tard.",
      "warning"
    );
  }

  const nextSignature = getClientAddressSignature();
  if (applicationState.clientAddressSignature && applicationState.clientAddressSignature !== nextSignature) {
    applicationState.client.confirmedAddress = "";
    invalidateSiteCoordinatesAfterAddressChange();
  }
  applicationState.clientAddressSignature = nextSignature;

  applicationState.projectReference = applicationState.projectReference || createProjectReference();
  ensureProjectIdentity();
  updateProjectSummary();
  setClientFormStatus("Coordonnées enregistrées.", "success");
  persistProjectState();
  return true;
}

async function saveClientForm() {
  return saveClientAndContinue();
}

async function initializeLayoutPageV11Once() {
  if (layoutPageInitializedV11) {
    workspaceProvider?.map?.invalidateSize?.();
    return true;
  }

  layoutPageInitializedV11 = true;
  const opened = await openLayoutPageV11();
  if (!opened) {
    layoutPageInitializedV11 = false;
    return false;
  }

  requestAnimationFrame(() => {
    workspaceProvider?.map?.invalidateSize?.();
  });

  return true;
}

async function handleClientNextButtonClick(event) {
  event?.preventDefault?.();
  event?.stopPropagation?.();

  console.info("[PAGE2_NAV] click entered");

  try {
    const clientData = readClientFormData();
    applicationState.client = {
      ...applicationState.client,
      ...clientData
    };

    const validation = validateClientContactData();
    const errors = validation?.valid ? [] : [validation?.message].filter(Boolean);

    console.info("[PAGE2_NAV] validation", {
      valid: validation?.valid === true,
      errors
    });

    if (!validation?.valid) {
      showClientValidationMessage(validation?.message || "Coordonnees client invalides.");
      setClientFormStatus(validation?.message || "Coordonnees client invalides.", "error");
      return;
    }

    clearClientValidationMessage();
    await saveClientForm(clientData);
    persistProjectState?.();
    console.info("[PAGE2_NAV] client saved");

    const switched = showApplicationPage("layout-page-v11");
    if (!switched) {
      console.error("[PAGE2_NAV] failed", {
        message: "layout-page-v11 missing"
      });
      return;
    }

    console.info("[PAGE2_NAV] page switched");

    const clientPage = document.getElementById("client-page");
    const layoutPage = document.getElementById("layout-page-v11");
    console.info("[PAGE2_NAV] page state", {
      clientHidden: clientPage?.hidden,
      clientDisplay: clientPage ? getComputedStyle(clientPage).display : null,
      layoutHidden: layoutPage?.hidden,
      layoutDisplay: layoutPage ? getComputedStyle(layoutPage).display : null
    });

    await initializeLayoutPageV11Once();
    console.info("[PAGE2_NAV] layout initialized");
  } catch (error) {
    console.error("[PAGE2_NAV] failed", {
      message: error?.message,
      stack: error?.stack
    });
  }
}

function bindClientNextButtonV41() {
  const clientNextButton = document.getElementById("client-next-button");

  console.info("[PAGE2_NAV] button bound", {
    id: clientNextButton?.id,
    found: Boolean(clientNextButton),
    disabled: clientNextButton?.disabled
  });

  if (!clientNextButton) {
    console.error("[PAGE2_NAV] button missing");
    return false;
  }

  if (clientNextButton.dataset.page2Bound === "1") {
    return true;
  }

  clientNextButton.dataset.page2Bound = "1";
  clientNextButton.addEventListener("click", handleClientNextButtonClick);
  return true;
}

function installClientNavigation() {
  return bindClientNextButtonV41();
}

function installClientFormNavigation() {
  return false;
}

function buildClientAddressQuery() {
  const address = getClientGeocodingAddress();
  return {
    street: applicationState.client?.street ?? "",
    postcode: applicationState.client?.postcode ?? "",
    city: applicationState.client?.city ?? "",
    query: address
  };
}

function getAddressResultPrecision(result) {
  const kind = `${result.kind || result.type || ""}`.toLowerCase();
  if (kind.includes("house") || kind.includes("housenumber") || kind.includes("address")) {
    return "exacte";
  }
  if (kind.includes("street")) {
    return "rue";
  }
  if (kind.includes("locality") || kind.includes("lieu")) {
    return "lieu-dit";
  }
  return "commune";
}

function scoreAddressResult(result, requestedAddress) {
  let score = Number(result.score || result.properties?.score || 0);
  const label = `${result.label || result.display_name || ""}`.toLowerCase();
  const type = `${result.kind || result.type || result.properties?.type || ""}`.toLowerCase();
  if (type.includes("house") || type.includes("address") || type.includes("housenumber")) {
    score += 100;
  }
  if (requestedAddress.street && label.includes(requestedAddress.street.toLowerCase())) {
    score += 40;
  }
  if (requestedAddress.postcode && label.includes(requestedAddress.postcode.toLowerCase())) {
    score += 30;
  }
  if (requestedAddress.city && label.includes(requestedAddress.city.toLowerCase())) {
    score += 25;
  }
  return score;
}

async function geocodeClientAddress(address) {
  const normalizedAddress = typeof address === "string"
    ? {
        query: address,
        postcode: applicationState.client?.postcode ?? "",
        city: applicationState.client?.city ?? ""
      }
    : address;

  const params = new URLSearchParams({
    q: normalizedAddress.query,
    limit: "8",
    autocomplete: "0",
    country: "France"
  });
  if (normalizedAddress.postcode) {
    params.set("postcode", normalizedAddress.postcode);
  }
  if (normalizedAddress.city) {
    params.set("city", normalizedAddress.city);
  }
  let response = await fetch(`${GEOCODING_ENDPOINT}?${params.toString()}`, {
    headers: { Accept: "application/json" }
  });

  // Some geocoders reject requests with fuzzy city/postcode constraints.
  // Retry with a relaxed query before failing.
  if (!response.ok && (normalizedAddress.postcode || normalizedAddress.city)) {
    const relaxedParams = new URLSearchParams({
      q: normalizedAddress.query,
      limit: "8",
      autocomplete: "0",
      country: "France"
    });
    response = await fetch(`${GEOCODING_ENDPOINT}?${relaxedParams.toString()}`, {
      headers: { Accept: "application/json" }
    });
  }

  if (!response.ok) {
    throw new Error("Service de recherche indisponible");
  }
  const payload = await response.json();
  return Array.isArray(payload.features) ? payload.features : (Array.isArray(payload) ? payload : []);
}

function normalizeAddressResults(results) {
  return results.map((result, index) => {
    const properties = result.properties || {};
    const coordinates = Array.isArray(result.geometry?.coordinates)
      ? { lng: result.geometry.coordinates[0], lat: result.geometry.coordinates[1] }
      : { lng: Number(result.lon), lat: Number(result.lat) };
    return {
      id: result.id || `address-result-${index}`,
      label: properties.label || result.display_name || "Adresse inconnue",
      city: properties.city || properties.name || "",
      postcode: properties.postcode || "",
      kind: properties.type || result.type || "",
      score: Number(properties.score || result.score || 0),
      lat: coordinates.lat,
      lng: coordinates.lng,
      raw: result
    };
  });
}

function scoreAutomaticAddressResult(result, requestedPostcode, requestedCity) {
  let score = Number(result?.score ?? 0);
  const resultPostcode = String(result?.postcode ?? result?.properties?.postcode ?? "").trim();
  const resultCity = String(result?.city ?? result?.properties?.city ?? "").trim().toLowerCase();
  const type = String(result?.type ?? result?.properties?.type ?? result?.kind ?? "").toLowerCase();

  if (requestedPostcode && resultPostcode === requestedPostcode) {
    score += 10;
  }
  if (requestedCity && resultCity === requestedCity) {
    score += 5;
  }
  if (type === "house" || type === "housenumber" || type === "address") {
    score += 20;
  }
  if (type === "municipality" || type === "city") {
    score -= 20;
  }

  return score;
}

function selectBestAutomaticAddressResult(results) {
  if (!Array.isArray(results) || results.length === 0) {
    return null;
  }

  const client = applicationState.client ?? {};
  const postcode = String(client.postcode ?? "").trim();
  const city = String(client.city ?? "").trim().toLowerCase();
  const sortedResults = [...results].sort(
    (a, b) => scoreAutomaticAddressResult(b, postcode, city) - scoreAutomaticAddressResult(a, postcode, city)
  );

  return sortedResults[0] ?? null;
}

async function geocodeCurrentClientAddress() {
  const address = getClientGeocodingAddress();
  if (!address) {
    throw new Error("L’adresse client est incomplète.");
  }
  return geocodeClientAddress(address);
}

function showOrthophotoIgnLayer() {
  workspaceProvider?.setBaseLayer?.("ignOrthophoto");
}

function handleAutomaticMarkerDragEnd() {
  const latLng = clientLocationMarker?.getLatLng?.();
  if (!latLng) {
    return;
  }
  applicationState.client = {
    ...applicationState.client,
    latitude: latLng.lat,
    longitude: latLng.lng
  };
  updateProjectSummary();
  setAutomaticLocationStatus("Position ajustée. Dessinez la toiture sur le bâtiment.", "info");
}

function applyAutomaticClientLocation(result) {
  const latitude = Number(result?.latitude ?? result?.lat ?? result?.geometry?.coordinates?.[1]);
  const longitude = Number(result?.longitude ?? result?.lng ?? result?.geometry?.coordinates?.[0]);

  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    throw new Error("Coordonnées de géocodage invalides.");
  }

  applicationState.client = {
    ...applicationState.client,
    latitude,
    longitude,
    confirmedAddress: result?.label ?? result?.properties?.label ?? getClientGeocodingAddress()
  };

  const siteAddress = getProjectSiteAddress();
  if (siteAddress) {
    siteAddress.latitude = latitude;
    siteAddress.longitude = longitude;
    siteAddress.formattedAddress = result?.label ?? result?.properties?.label ?? buildSiteAddressQuery();
    siteAddress.geocodedAt = new Date().toISOString();
  }

  applicationState.clientLatitude = latitude;
  applicationState.clientLongitude = longitude;

  const map = workspaceProvider?.map;
  if (!map || !window.L) {
    return;
  }

  showOrthophotoIgnLayer();

  const targetZoom = Math.min(map.getMaxZoom?.() ?? 20, 20);
  map.setView([latitude, longitude], targetZoom);

  if (!clientLocationMarker) {
    clientLocationMarker = window.L.marker([latitude, longitude], { draggable: true }).addTo(map);
  } else {
    clientLocationMarker.setLatLng([latitude, longitude]);
  }

  clientLocationMarker.bindPopup(applicationState.client.confirmedAddress || "Adresse client");
  if (!automaticMarkerDragListenerBound) {
    clientLocationMarker.on("dragend", handleAutomaticMarkerDragEnd);
    automaticMarkerDragListenerBound = true;
  }

  updateProjectSummary();
  updateProjectSiteAddressDisplay();
  updateLocationAndLayoutActionsState();
}

async function openLocationAndLayoutForClient() {
  const canNavigate = showApplicationPage("layout-page-v11");
  if (!canNavigate) {
    return false;
  }

  setAutomaticLocationStatus("Localisation automatique de l’adresse du site…", "info");
  syncProjectSiteAddressFromClientIfNeeded();
  ensureProjectIdentity();

  try {
    const opened = await initializeActiveLayoutEngine();
    if (!opened) {
      setAutomaticLocationStatus("Adresse introuvable. Vérifiez l’adresse dans la fiche client.", "error");
      return false;
    }

    const siteAddress = getProjectSiteAddress();
    selectedClientAddressResult = {
      label: siteAddress?.formattedAddress || buildSiteAddressQuery(),
      lat: Number(siteAddress?.latitude),
      lng: Number(siteAddress?.longitude),
      manuallyAdjusted: false
    };
    applicationState.clientAddressSignature = getClientAddressSignature();
    setAutomaticLocationStatus("Adresse du site localisée. Dessinez maintenant le contour de la toiture.", "success");
    return true;
  } catch (error) {
    console.error(error);
    setAutomaticLocationStatus("L’adresse n’a pas pu être localisée. Vérifiez le numéro, la rue, le code postal et la commune.", "error");
    return false;
  }
}

function getDesiredPanelCount() {
  return getRequestedPanelCount();
}

function updateDesiredPanelCountStatus(requested, generated, maximum) {
  const status = document.getElementById("desired-panel-count-status");
  const maximumInput = document.getElementById("maximum-panel-count");

  if (maximumInput) {
    maximumInput.readOnly = true;
    maximumInput.value = Number.isFinite(maximum) ? String(maximum) : "";
  }

  if (!status) {
    return;
  }
  status.classList.remove("is-loading", "is-success", "is-warning", "is-error");
  if (!Number.isFinite(requested)) {
    status.textContent = Number.isFinite(maximum)
      ? `Maximum possible : ${maximum}`
      : "Maximum possible";
    status.classList.add("is-success");
    return;
  }
  if (generated < requested) {
    status.textContent = `Nombre demandé : ${requested} — maximum possible : ${maximum}`;
    status.classList.add("is-warning");
    return;
  }
  status.textContent = `Nombre demandé : ${requested} — nombre installé : ${generated} — maximum possible : ${maximum}`;
  status.classList.add("is-success");
}

function selectPanel(panelId, additive = false) {
  if (!isRoofValidated()) {
    return;
  }

  if (!workspaceProvider) {
    return;
  }

  const panelController = syncPanelDomainFromRuntimeState();
  panelController.selectPanel(normalizePanelId(panelId), { additive });

  workspaceProvider.selectionManager.select(normalizePanelId(panelId), additive);
  updateSelectionStateFromManager();
}

function togglePanelSelection(panelId) {
  if (!isRoofValidated()) {
    return;
  }

  if (!workspaceProvider) {
    return;
  }

  const normalizedId = normalizePanelId(panelId);
  const panelController = syncPanelDomainFromRuntimeState();
  const alreadySelected = selectedPanelIds.has(normalizedId);
  if (alreadySelected) {
    panelController.deselectPanel(normalizedId);
  } else {
    panelController.selectPanel(normalizedId, { additive: true });
  }

  workspaceProvider.selectionManager.toggle(normalizePanelId(panelId));
  updateSelectionStateFromManager();
}

function clearPanelSelection() {
  if (!workspaceProvider) {
    return;
  }

  const panelController = syncPanelDomainFromRuntimeState();
  Array.from(selectedPanelIds).forEach((panelId) => {
    panelController.deselectPanel(panelId);
  });

  workspaceProvider.selectionManager.clear();
  selectedPanelIds.clear();
  syncPanelInteractionSelectedIds();
  workspaceProvider.state.drawing.selectedPanelIds = [];
  workspaceProvider.state.drawing.selectedPanelId = null;
}

function deleteSelectedPanels() {
  const activeRoof = getActiveRoofRecord();

  if (!activeRoof || selectedPanelIds.size === 0) {
    return false;
  }

  ensureRoofLayoutState(activeRoof);
  const panelController = syncPanelDomainFromRuntimeState();
  Array.from(selectedPanelIds).forEach((panelId) => {
    panelController.deletePanel(panelId);
  });

  const activeRoofIdKey = String(activeRoof.id);
  const beforeCount = Array.isArray(activeRoof.panels) ? activeRoof.panels.length : 0;

  activeRoof.panels = (activeRoof.panels || []).filter((panel) => {
    const panelId = String(panel?.id);
    const panelRoofId = String(panel?.roofPolygonId);
    const belongsToActiveRoof = panelRoofId === activeRoofIdKey;
    if (!belongsToActiveRoof) {
      return true;
    }
    return !selectedPanelIds.has(panelId);
  });

  const deletedCount = beforeCount - activeRoof.panels.length;
  clearPanelSelection();
  panels = activeRoof.panels;
  savePanelsToActiveRoof();
  renderCurrentPanels();
  updateLayoutStatistics();

  if (deletedCount > 0) {
    markProductionAsStale();
    markProfitabilityAsStale();
    setLayoutStatus(`${deletedCount} panneaux supprimés de la toiture ${activeRoof.id}.`, "success");
  }

  return deletedCount > 0;
}

function handlePanelDeletionKey(event) {
  const target = event.target;
  const isEditingField = target instanceof HTMLInputElement
    || target instanceof HTMLTextAreaElement
    || target instanceof HTMLSelectElement
    || target?.isContentEditable;

  if (isEditingField) {
    return;
  }

  if (event.key !== "Delete" && event.key !== "Del") {
    return;
  }

  if (selectedPanelIds.size === 0) {
    return;
  }

  event.preventDefault();
  deleteSelectedPanels();
}

function bindPanelDeletionKeyboardListener() {
  if (panelDeletionKeyListenerBound) {
    return;
  }

  document.addEventListener("keydown", handlePanelDeletionKey);
  panelDeletionKeyListenerBound = true;
}

function bindPanelMoveEscapeListener() {
  if (panelMoveEscapeListenerBound) {
    return;
  }

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && panelInteractionState.mode === "move") {
      cancelPanelMoveMode();
    }
  });

  panelMoveEscapeListenerBound = true;
}

function isPanelSelected(panelId) {
  return selectedPanelIds.has(normalizePanelId(panelId));
}

function getSelectedPanelIds() {
  return Array.from(selectedPanelIds);
}

function normalizePanelId(panelId) {
  return String(panelId);
}

function updateSelectionStateFromManager() {
  if (!workspaceProvider) {
    return;
  }
  selectedPanelIds.clear();
  workspaceProvider.selectionManager.getSelectedIds()
    .map((panelId) => normalizePanelId(panelId))
    .forEach((panelId) => selectedPanelIds.add(panelId));
  const selectedIds = getSelectedPanelIds();
  syncPanelInteractionSelectedIds();
  workspaceProvider.state.drawing.selectedPanelIds = selectedIds;
  workspaceProvider.state.drawing.selectedPanelId = selectedIds[0] || null;
  updateMovePanelButtonState();
  updateDeletePanelButtonState();
}

function updatePanelSelectionStyles() {
  const map = workspaceProvider?.map;
  if (!map) {
    return;
  }
  panels.forEach((panel) => {
    if (!panel?.layer) {
      return;
    }
    const activeRoof = getActiveRoofRecord();
    const selected = isPanelSelected(panel.id);
    const isActiveRoofPanel = String(panel.roofPolygonId) === String(activeRoof?.id ?? "");
    const panelElement = panel.layer.getElement?.();
    panel.layer.setStyle({
      color: selected ? "#f47c20" : "#d7dde3",
      weight: selected ? 3 : 1,
      fillColor: "#080b0d",
      fillOpacity: 0.96
    });
    panelElement?.classList.toggle("is-selected", selected);
    if (panelElement) {
      panelElement.style.pointerEvents = isActiveRoofPanel && layoutInteractionMode === "panels"
        ? "all"
        : "none";
    }
  });
}

function getDocumentPointerContainerPoint(event) {
  const map = workspaceProvider?.map;
  if (!map || !event) {
    return null;
  }

  const source = event.touches?.[0]
    ?? event.changedTouches?.[0]
    ?? event;

  if (!Number.isFinite(source.clientX) || !Number.isFinite(source.clientY)) {
    return null;
  }

  const container = map.getContainer?.();
  const rect = container?.getBoundingClientRect?.();
  if (!rect || !window.L) {
    return null;
  }

  return window.L.point(
    source.clientX - rect.left,
    source.clientY - rect.top
  );
}

function createBoxSelectionElement() {
  const map = workspaceProvider?.map;
  const container = map?.getContainer?.();
  if (!container) {
    return null;
  }

  const element = document.createElement("div");
  element.className = "panel-box-selection";
  container.appendChild(element);

  return element;
}

function updateBoxSelectionElement(element, startPoint, currentPoint) {
  if (!element || !startPoint || !currentPoint) {
    return;
  }

  const left = Math.min(startPoint.x, currentPoint.x);
  const top = Math.min(startPoint.y, currentPoint.y);
  const width = Math.abs(currentPoint.x - startPoint.x);
  const height = Math.abs(currentPoint.y - startPoint.y);

  element.style.left = `${left}px`;
  element.style.top = `${top}px`;
  element.style.width = `${width}px`;
  element.style.height = `${height}px`;
}

function selectPanelsIntersectingBox(startPoint, endPoint) {
  const mapContainer = workspaceProvider?.map?.getContainer?.();
  if (!mapContainer) {
    return;
  }

  const minX = Math.min(startPoint.x, endPoint.x);
  const maxX = Math.max(startPoint.x, endPoint.x);
  const minY = Math.min(startPoint.y, endPoint.y);
  const maxY = Math.max(startPoint.y, endPoint.y);

  clearPanelSelection();

  const activeRoof = getActiveRoofRecord();
  const activeRoofKey = String(activeRoof?.id ?? "");

  const containerRect = mapContainer.getBoundingClientRect();

  panels.forEach((panel) => {
    if (String(panel.roofPolygonId) !== activeRoofKey) {
      return;
    }

    const element = panel.layer?.getElement?.();

    if (!element) {
      return;
    }

    const panelRect = element.getBoundingClientRect();
    const panelMinX = panelRect.left - containerRect.left;
    const panelMaxX = panelRect.right - containerRect.left;
    const panelMinY = panelRect.top - containerRect.top;
    const panelMaxY = panelRect.bottom - containerRect.top;

    const intersects = panelMaxX >= minX
      && panelMinX <= maxX
      && panelMaxY >= minY
      && panelMinY <= maxY;

    if (intersects) {
      workspaceProvider?.selectionManager?.select?.(normalizePanelId(panel.id), true);
    }
  });

  updateSelectionStateFromManager();
  updatePanelSelectionStyles();

  const count = getSelectedPanelIds().length;
  setLayoutStatus(
    count > 0
      ? `${count} panneaux sélectionnés. Faites glisser l’un d’eux pour déplacer le groupe.`
      : "Aucun panneau sélectionné.",
    count > 0 ? "success" : "info"
  );
}

function detachBoxSelectionDocumentListeners() {
  if (!boxSelectionDocumentListenersAttached) {
    return;
  }

  document.removeEventListener("pointermove", handleBoxSelectionPointerMove, true);
  document.removeEventListener("pointerup", handleBoxSelectionPointerUp, true);
  boxSelectionDocumentListenersAttached = false;
}

function finishBoxSelection() {
  boxSelectionState?.rectangleElement?.remove?.();

  boxSelectionState = null;
  detachBoxSelectionDocumentListeners();
  restoreMapNavigationAfterPanelDrag();
}

function handleBoxSelectionPointerMove(event) {
  if (!boxSelectionState) {
    return;
  }

  event.preventDefault?.();
  event.stopPropagation?.();

  const currentPoint = getDocumentPointerContainerPoint(event);

  if (!currentPoint) {
    return;
  }

  boxSelectionState.currentContainerPoint = currentPoint;

  const delta = currentPoint.subtract(boxSelectionState.startContainerPoint);
  const distance = Math.sqrt((delta.x * delta.x) + (delta.y * delta.y));

  if (!boxSelectionState.hasMoved && distance < PANEL_DRAG_THRESHOLD_PX) {
    return;
  }

  boxSelectionState.hasMoved = true;

  if (!boxSelectionState.rectangleElement) {
    boxSelectionState.rectangleElement = createBoxSelectionElement();
  }

  updateBoxSelectionElement(
    boxSelectionState.rectangleElement,
    boxSelectionState.startContainerPoint,
    currentPoint
  );
}

function handleBoxSelectionPointerUp(event) {
  if (!boxSelectionState) {
    return;
  }

  event.preventDefault?.();
  event.stopPropagation?.();

  try {
    if (!boxSelectionState.hasMoved) {
      clearPanelSelection();
      updatePanelSelectionStyles();
      setLayoutStatus("Sélection annulée.", "info");
      return;
    }

    selectPanelsIntersectingBox(
      boxSelectionState.startContainerPoint,
      boxSelectionState.currentContainerPoint
    );
    suppressNextMapClick = true;
  } finally {
    finishBoxSelection();
  }
}

function attachBoxSelectionDocumentListeners() {
  if (boxSelectionDocumentListenersAttached) {
    return;
  }

  document.addEventListener("pointermove", handleBoxSelectionPointerMove, true);
  document.addEventListener("pointerup", handleBoxSelectionPointerUp, true);
  boxSelectionDocumentListenersAttached = true;
}

function handleMapPointerDownForBoxSelection(event) {
  if (usePanelV41Engine()) {
    return;
  }

  const v11DrawingState = layoutV11Controller?.getState?.()?.drawing;
  const roofDrawActive = Boolean(
    v11DrawingState?.active
    && v11DrawingState?.type === "roof"
    && v11DrawingState?.drawer
    && typeof v11DrawingState.drawer.enabled === "function"
    && v11DrawingState.drawer.enabled()
  );

  // Pendant un dessin de toiture, ne jamais capter le pointerdown pour la
  // sélection rectangle des panneaux: cela peut consommer le 1er sommet.
  if (roofDrawActive) {
    return;
  }

  if (
    manualPanelPlacementState?.active
    || roofDrawingInProgress
    ||
    layoutInteractionMode !== "panels"
    || !isRoofValidated()
    || panelDragState
    || boxSelectionState
  ) {
    return;
  }

  const originalEvent = event?.originalEvent ?? event;
  if (!originalEvent) {
    return;
  }

  if (originalEvent.button !== undefined && originalEvent.button !== 0) {
    return;
  }

  const target = originalEvent.target;
  const panelElement = target?.closest?.(".solar-panel");
  if (panelElement) {
    // Panel drag is handled directly by bound panel layer interactions.
    return;
  }

  const startPoint = getDocumentPointerContainerPoint(originalEvent);

  if (!startPoint) {
    return;
  }

  originalEvent.preventDefault?.();
  originalEvent.stopPropagation?.();
  originalEvent.stopImmediatePropagation?.();

  disableMapPanningForLayout();

  boxSelectionState = {
    startContainerPoint: startPoint,
    currentContainerPoint: startPoint,
    rectangleLayer: null,
    rectangleElement: null,
    hasMoved: false
  };

  attachBoxSelectionDocumentListeners();
}

function getPanelLocalCorners(panel) {
  if (Array.isArray(panel?.corners) && panel.corners.length >= 4) {
    return panel.corners.map((corner) => ({ x: corner.x, y: corner.y }));
  }
  return getPanelCorners(panel);
}

function clonePanelForDragState(panel) {
  const ownerRoof = getPanelOwnerRoof(panel?.id) || getActiveRoofRecord();
  ensurePanelLocalGeometry(panel, ownerRoof);

  return {
    id: panel.id,
    roofId: panel.roofId || panel.roofPolygonId || ownerRoof?.id,
    centerLocal: panel.centerLocal ? { ...panel.centerLocal } : null,
    widthMeters: getPanelWidthMeters(panel),
    heightMeters: getPanelHeightMeters(panel),
    rotationDeg: Number.isFinite(Number(panel.rotationDeg))
      ? Number(panel.rotationDeg)
      : (Number.isFinite(Number(panel.rotation)) ? Number(panel.rotation) : 0),
    orientation: panel.orientation || "portrait"
  };
}

function captureSelectedPanelStates() {
  const activeRoof = getActiveRoofRecord();
  const roofPanels = Array.isArray(activeRoof?.panels)
    ? activeRoof.panels
    : [];
  if (!activeRoof || roofPanels.length === 0) {
    return new Map();
  }

  const selectedIds = new Set(getSelectedPanelIds().map(String));
  const snapshots = new Map();

  roofPanels
    .filter((panel) => selectedIds.has(String(panel.id)))
    .forEach((panel) => {
      snapshots.set(String(panel.id), clonePanelForDragState(panel));
    });

  return snapshots;
}

function restoreSelectedPanelStates(originalPanelStates) {
  if (!(originalPanelStates instanceof Map)) {
    return;
  }

  originalPanelStates.forEach((snapshot, panelId) => {
    const roof = getPanelOwnerRoof(panelId) || getActiveRoofRecord();
    if (!roof || !Array.isArray(roof.panels)) {
      return;
    }

    const panel = roof.panels.find((item) => String(item.id) === String(panelId));
    if (!panel || !snapshot?.centerLocal) {
      return;
    }

    panel.centerLocal = { ...snapshot.centerLocal };
    panel.widthMeters = Number(snapshot.widthMeters);
    panel.heightMeters = Number(snapshot.heightMeters);
    panel.rotationDeg = Number(snapshot.rotationDeg || 0);
    panel.orientation = snapshot.orientation || panel.orientation || "portrait";

    applyPanelCanonicalGeometry(panel, roof);
    updatePanelLayerGeometry(panel);
  });

  updatePanelSelectionStyles();
}

function getPanelLayerById(panelId) {
  return panelLayersById.get(String(panelId)) ?? null;
}

function getLayerLatLngRing(layer) {
  const latLngs = layer?.getLatLngs?.();
  if (!latLngs) {
    return null;
  }

  const ring = Array.isArray(latLngs?.[0]) ? latLngs[0] : latLngs;
  return Array.isArray(ring) && ring.length >= 3 ? ring : null;
}

function updatePanelLayerGeometry(panel) {
  const layer = getPanelLayerById(panel.id) || panel.layer;
  if (!layer || !Array.isArray(panel.latLngCorners)) {
    return;
  }

  layer.setLatLngs(panel.latLngCorners.map((corner) => window.L.latLng(corner.lat, corner.lng)));
}

function updateSelectedPanelLayers() {
  if (!workspaceProvider) {
    return;
  }

  const selectedRoof = workspaceProvider.getSelectedRoofPolygon?.();
  const layout = selectedRoof ? workspaceProvider.getPanelLayoutByRoofId?.(selectedRoof.id) : null;
  if (!layout) {
    return;
  }

  const selectedIds = new Set(getSelectedPanelIds());
  layout.panels
    .filter((panel) => selectedIds.has(panel.id))
    .forEach((panel) => {
      updatePanelLayerGeometry(panel);
    });

  updatePanelSelectionStyles();
}

function validateSelectedPanelsMove(movedPanels, allPanels, roofPolygon) {
  if (!workspaceProvider?.map || !Array.isArray(movedPanels) || !movedPanels.length || !roofPolygon) {
    return false;
  }

  const map = workspaceProvider.map;
  const roofLocalPolygon = latLngPolygonToLocalPolygon(map, roofPolygon.points || []);
  if (!Array.isArray(roofLocalPolygon) || roofLocalPolygon.length < 3) {
    return false;
  }

  const selectedIds = new Set(movedPanels.map((panel) => panel.id));
  const insetRoofPolygon = getInsetRoofPolygon(
    roofLocalPolygon,
    workspaceProvider.state?.drawing?.panelConfig?.edgeSetback || 0
  );
  const exclusionPolygons = workspaceProvider.getExclusionPolygonsXY?.(roofPolygon) || [];
  const movedPolygons = movedPanels.map((panel) => ({
    id: panel.id,
    polygon: getPanelCorners(panel)
  }));

  for (const moved of movedPanels) {
    const movedPolygon = getPanelCorners(moved);
    if (!movedPolygon.every((point) => pointInPolygon(point, insetRoofPolygon))) {
      return false;
    }
    if (doesPolygonIntersectRoofBoundary(movedPolygon, insetRoofPolygon)) {
      return false;
    }
    if ((exclusionPolygons || []).some((zone) => polygonsOverlapSAT(movedPolygon, zone))) {
      return false;
    }
    for (const other of allPanels) {
      if (!other || other.id === moved.id || selectedIds.has(other.id)) {
        continue;
      }
      if (doPanelsOverlap(moved, other, 0)) {
        return false;
      }
    }
  }

  for (let index = 0; index < movedPolygons.length; index += 1) {
    const current = movedPolygons[index];
    for (let nested = index + 1; nested < movedPolygons.length; nested += 1) {
      if (polygonsOverlapSAT(current.polygon, movedPolygons[nested].polygon)) {
        return false;
      }
    }
  }

  return true;
}

function moveSelectedPanelsFromOriginalState(originalPanelStates, totalDelta) {
  if (!(originalPanelStates instanceof Map) || !panelDragState?.activeRoofId) {
    return;
  }

  const activeRoof = getValidatedRoofs().find((roof) => String(roof.id) === String(panelDragState.activeRoofId)) || getActiveRoofRecord();
  if (!activeRoof || !Array.isArray(activeRoof.panels)) {
    return;
  }

  const panelController = panelDragState.panelController || syncPanelDomainFromRuntimeState();

  const targetCenterLocal = totalDelta;
  if (!targetCenterLocal || !Number.isFinite(targetCenterLocal.u) || !Number.isFinite(targetCenterLocal.v)) {
    return;
  }

  const movingPanel = activeRoof.panels.find((item) => String(item.id) === String(panelDragState.panelId));
  if (!movingPanel) {
    return;
  }

  const sourceOffset = panelDragState.dragOffsetLocal || { u: 0, v: 0 };
  const snappedCandidate = snapPanelToNeighbours(
    movingPanel,
    {
      u: targetCenterLocal.u + sourceOffset.u,
      v: targetCenterLocal.v + sourceOffset.v
    },
    activeRoof.panels.filter((item) => String(item.id) !== String(movingPanel.id))
  );

  const deltaU = snappedCandidate.u - Number(panelDragState.dragOriginPanelCenterLocal?.u || 0);
  const deltaV = snappedCandidate.v - Number(panelDragState.dragOriginPanelCenterLocal?.v || 0);

  panelDragState.currentCandidatePanels = (panelDragState.selectedPanelIds || [])
    .map((panelId) => {
      const snapshot = originalPanelStates.get(panelId);
      const panel = activeRoof.panels.find((item) => String(item.id) === String(panelId));
      if (!snapshot || !panel?.centerLocal) {
        return null;
      }

      return {
        panel,
        candidateCenterLocal: {
          u: Number(snapshot.centerLocal.u) + deltaU,
          v: Number(snapshot.centerLocal.v) + deltaV
        }
      };
    })
    .filter(Boolean);

  panelDragState.currentCandidatePanels.forEach(({ panel, candidateCenterLocal }) => {
    const moved = movePanelPositionThroughDomain(
      panelController,
      panel,
      activeRoof,
      candidateCenterLocal
    );
    if (!moved) {
      return;
    }
    applyPanelCanonicalGeometry(panel, activeRoof);
    updatePanelLayerGeometry(panel);
    getPanelLayerById(panel.id)?.getElement?.()?.classList.add("is-dragging");
  });
}

function commitPanelLayerPositions(panelIds) {
  if (!workspaceProvider || !window.L) {
    return;
  }

  const map = workspaceProvider.map;
  const selectedRoof = workspaceProvider.getSelectedRoofPolygon?.();
  const layout = selectedRoof ? workspaceProvider.getPanelLayoutByRoofId?.(selectedRoof.id) : null;
  if (!map || !layout) {
    return;
  }

  (panelIds || []).forEach((panelId) => {
    const panelLayer = getPanelLayerById(panelId);
    const panel = layout.panels.find((item) => String(item.id) === String(panelId));
    if (!panelLayer || !panel) {
      return;
    }

    const ring = getLayerLatLngRing(panelLayer);
    if (!ring) {
      return;
    }

    panel.latLngCorners = ring.map((latLng) => window.L.latLng(latLng.lat, latLng.lng));

    const localCorners = latLngPolygonToLocalPolygon(map, panel.latLngCorners);
    if (Array.isArray(localCorners) && localCorners.length >= 4) {
      panel.corners = localCorners.map((corner) => ({ x: corner.x, y: corner.y }));
    }

    const centerLatLng = panelLayer.getBounds?.()?.getCenter?.();
    if (centerLatLng) {
      const movedCenterLocal = latLngPolygonToLocalPolygon(map, [centerLatLng])?.[0] || null;
      if (movedCenterLocal) {
        panel.center = { x: movedCenterLocal.x, y: movedCenterLocal.y };
        panel.x = movedCenterLocal.x;
        panel.y = movedCenterLocal.y;
      }
    }
  });
}

function validateCurrentSelectedPanelPositions() {
  // Pendant le glisser-déposer, les panneaux sont déjà déplacés dans la source
  // canonique roof.panels. L'ancien contrôle exigeait que les quatre coins soient
  // strictement dans le polygone et rejetait presque tous les déplacements à
  // cause des imprécisions de conversion pixels/mètres. Au relâchement, le code
  // restaurait alors systématiquement la position initiale.
  if (!panelDragState?.activeRoofId) {
    return false;
  }

  const roof = getValidatedRoofs().find((item) => String(item.id) === String(panelDragState.activeRoofId)) || getActiveRoofRecord();
  if (!roof || !Array.isArray(roof.panels)) {
    return false;
  }

  const selectedIds = new Set((panelDragState.selectedPanelIds || []).map(String));
  const movedPanels = roof.panels.filter((panel) => selectedIds.has(String(panel.id)));
  if (movedPanels.length === 0) {
    return false;
  }

  // On accepte la position dès lors que la géométrie calculée est exploitable.
  // Les contrôles de bord et de collision restent disponibles lors de la
  // génération automatique, mais ne doivent pas annuler un placement manuel.
  return movedPanels.every((panel) => {
    const center = panel?.centerLocal;
    return center
      && Number.isFinite(Number(center.u))
      && Number.isFinite(Number(center.v))
      && Array.isArray(panel.latLngCorners)
      && panel.latLngCorners.length >= 4
      && panel.latLngCorners.every((point) => Number.isFinite(Number(point?.lat)) && Number.isFinite(Number(point?.lng)));
  });
}

function commitSelectedPanelsThroughDomainAtDrop() {
  if (!panelDragState?.activeRoofId) {
    return false;
  }

  const roof = getValidatedRoofs().find((item) => String(item.id) === String(panelDragState.activeRoofId)) || getActiveRoofRecord();
  if (!roof || !Array.isArray(roof.panels)) {
    return false;
  }

  const selectedIds = new Set((panelDragState.selectedPanelIds || []).map(String));
  if (selectedIds.size === 0) {
    return false;
  }

  const panelController = panelDragState.panelController || syncPanelDomainFromRuntimeState();
  let hasCommitted = false;

  roof.panels.forEach((panel) => {
    if (!selectedIds.has(String(panel.id)) || !panel?.centerLocal) {
      return;
    }

    const moved = movePanelPositionThroughDomain(
      panelController,
      panel,
      roof,
      panel.centerLocal
    );
    if (moved) {
      hasCommitted = true;
    }
  });

  return hasCommitted;
}

function commitSelectedPanelPositions() {
  if (!workspaceProvider || !panelDragState?.activeRoofId) {
    return;
  }

  const roof = getValidatedRoofs().find((item) => String(item.id) === String(panelDragState.activeRoofId)) || getActiveRoofRecord();
  if (!roof || !Array.isArray(roof.panels)) {
    return;
  }

  persistRoofPanels(roof);
  renderPanelsForRoof(roof.id);

  const selectedRoof = workspaceProvider.getSelectedRoofPolygon?.();
  const layout = selectedRoof ? workspaceProvider.getPanelLayoutByRoofId?.(selectedRoof.id) : null;
  if (layout) {
    workspaceProvider.recalculatePanelLayoutMetrics?.(layout);
  }
  workspaceProvider.updateLayoutPanel?.();
  updateLayoutStatistics();
  updateSelectedPanelLayers();
  markProductionAsStale();
  markProfitabilityAsStale();
}

function handlePanelClickSelection(panelId, event) {
  if (!panelId) {
    return;
  }

  clearPanelSelection();
  selectPanel(panelId, false);

  updateSelectionStateFromManager();
  updatePanelSelectionStyles();
  workspaceProvider?.updateLayoutPanel?.();

  const count = getSelectedPanelIds().length;
  setLayoutStatus(`${count} panneau${count > 1 ? "x" : ""} sélectionné${count > 1 ? "s" : ""}`, "info");
}

function beginPanelDrag(originalEvent, startLatLng, panelId, panelLayer) {
  if (panelDragState) {
    return;
  }

  if (!workspaceProvider || !window.L) {
    return;
  }

  const activeRoof = getActiveRoofRecord();
  const normalizedPanelId = normalizePanelId(panelId);
  const panel = getPanelById(normalizedPanelId)
    || panels.find((item) => normalizePanelId(item.id) === normalizedPanelId)
    || null;

  if (
    !activeRoof
    || activeRoof.validated !== true
    || activeRoof.panelsLocked === true
    || manualPanelPlacementState?.active
    || !panel
    || String(panel.roofPolygonId) !== String(activeRoof.id)
  ) {
    return;
  }

  if (!isPanelSelected(normalizedPanelId)) {
    clearPanelSelection();
    selectPanel(normalizedPanelId, false);
    updatePanelSelectionStyles();
  }

  updateSelectionStateFromManager();
  const map = workspaceProvider.map;
  if (!map || !startLatLng) {
    return;
  }

  const selectedIds = getSelectedPanelIds();
  const originalPanelStates = captureSelectedPanelStates();
  const dragOriginPanel = getPanelById(normalizedPanelId) || panel;
  const dragOriginRoof = getPanelOwnerRoof(normalizedPanelId) || activeRoof;
  ensurePanelLocalGeometry(dragOriginPanel, dragOriginRoof);

  const startPointerLocal = mapLatLngToRoofLocal(startLatLng, dragOriginRoof);
  if (!startPointerLocal || !dragOriginPanel?.centerLocal) {
    return;
  }

  const startContainerPoint = map.latLngToContainerPoint(startLatLng);

  panelDragState = {
    pointerId: originalEvent.pointerId ?? null,
    panelId: normalizedPanelId,
    panelLayer,
    startLatLng,
    startContainerPoint,
    startX: startContainerPoint.x,
    startY: startContainerPoint.y,
    lastContainerPoint: startContainerPoint,
    activeRoofId: dragOriginRoof.id,
    dragOriginPanelCenterLocal: {
      u: Number(dragOriginPanel.centerLocal.u),
      v: Number(dragOriginPanel.centerLocal.v)
    },
    dragOffsetLocal: {
      u: Number(dragOriginPanel.centerLocal.u) - Number(startPointerLocal.u),
      v: Number(dragOriginPanel.centerLocal.v) - Number(startPointerLocal.v)
    },
    selectedPanelIds: [...selectedIds],
    panelController: syncPanelDomainFromRuntimeState(),
    originalPanelStates,
    currentCandidatePanels: [],
    hasMoved: false
  };

  document.body.classList.add("is-dragging-panels");
  panelLayer?.getElement?.()?.classList.add("is-dragging");
  attachDocumentPanelDragListeners();
}

function handlePanelPointerDown(leafletEvent, panelId, panelLayer) {
  if (!workspaceProvider?.map || !window.L || !panelId) {
    return;
  }

  const ownerRoof = getPanelOwnerRoof(panelId);
  if (!ownerRoof || ownerRoof.validated !== true || ownerRoof.panelsLocked === true) {
    return;
  }

  if (String(getActiveRoofRecord()?.id) !== String(ownerRoof.id)) {
    activateRoofForLayout(ownerRoof.id);
  }

  setLayoutInteractionMode("panels");
  const originalEvent = leafletEvent?.originalEvent ?? leafletEvent;
  if (!originalEvent) {
    return;
  }

  window.L.DomEvent.stopPropagation(originalEvent);
  window.L.DomEvent.preventDefault(originalEvent);
  originalEvent.stopPropagation?.();
  originalEvent.preventDefault?.();

  disableMapPanningForLayout();
  const map = workspaceProvider.map;
  const pointerContainerPoint = getDocumentPointerContainerPoint(originalEvent);
  const pointerLatLng = leafletEvent?.latlng
    || (pointerContainerPoint ? map.containerPointToLatLng(pointerContainerPoint) : null);
  if (!pointerLatLng) {
    restoreMapNavigationAfterPanelDrag();
    return;
  }

  beginPanelDrag(originalEvent, pointerLatLng, panelId, panelLayer);
}

function installPanelDomPointerHandler(panelLayer, panel) {
  const element = panelLayer?.getElement?.();
  const map = workspaceProvider?.map;

  if (!panel || !map) {
    return;
  }

  if (!element) {
    if (!panelLayer._panelPointerInstallScheduled) {
      panelLayer._panelPointerInstallScheduled = true;
      window.requestAnimationFrame(() => {
        panelLayer._panelPointerInstallScheduled = false;
        installPanelDomPointerHandler(panelLayer, panel);
      });
    }
    return;
  }

  if (element.dataset.panelPointerInstalled === "true") {
    return;
  }

  element.dataset.panelPointerInstalled = "true";
  element.dataset.panelId = String(panel.id);
  element.dataset.roofId = String(panel.roofPolygonId);
  element.style.pointerEvents = "all";
  element.style.touchAction = "none";

  element.addEventListener("pointerdown", (event) => {
    const ownerRoof = getPanelOwnerRoof(panel.id);
    if (
      !ownerRoof
      || ownerRoof.validated !== true
      || ownerRoof.panelsLocked === true
      || manualPanelPlacementState?.active
    ) {
      return;
    }
    if (String(getActiveRoofRecord()?.id) !== String(ownerRoof.id)) {
      activateRoofForLayout(ownerRoof.id);
    }

    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();

    setLayoutInteractionMode("panels");
    disableMapPanningForLayout();
    try {
      element.setPointerCapture?.(event.pointerId);
    } catch (_) {
      // Firefox peut refuser la capture si le pointeur n'est plus actif.
    }

    const latLng = map.mouseEventToLatLng(event);
    beginPanelDrag(event, latLng, panel.id, panelLayer);
  }, {
    capture: true,
    passive: false
  });
}

function attachDocumentPanelDragListeners() {
  if (documentPanelDragListenersAttached) {
    return;
  }

  document.addEventListener("mousemove", handleDocumentPanelPointerMove, true);
  document.addEventListener("mouseup", handleDocumentPanelPointerUp, true);
  document.addEventListener("touchmove", handleDocumentPanelPointerMove, {
    capture: true,
    passive: false
  });
  document.addEventListener("touchend", handleDocumentPanelPointerUp, true);
  document.addEventListener("pointermove", handleDocumentPanelPointerMove, true);
  document.addEventListener("pointerup", handleDocumentPanelPointerUp, true);
  window.addEventListener("blur", cancelActivePanelDrag, {
    once: true
  });

  documentPanelDragListenersAttached = true;
}

function detachDocumentPanelDragListeners() {
  if (!documentPanelDragListenersAttached) {
    return;
  }

  document.removeEventListener("mousemove", handleDocumentPanelPointerMove, true);
  document.removeEventListener("mouseup", handleDocumentPanelPointerUp, true);
  document.removeEventListener("touchmove", handleDocumentPanelPointerMove, true);
  document.removeEventListener("touchend", handleDocumentPanelPointerUp, true);
  document.removeEventListener("pointermove", handleDocumentPanelPointerMove, true);
  document.removeEventListener("pointerup", handleDocumentPanelPointerUp, true);
  window.removeEventListener("blur", cancelActivePanelDrag);

  documentPanelDragListenersAttached = false;
}

function handleDocumentPanelPointerMove(event) {
  if (!panelDragState || layoutInteractionMode !== "panels") {
    return;
  }

  event.preventDefault?.();
  event.stopPropagation?.();

  disableMapPanningForLayout();

  const map = workspaceProvider?.map;
  const rect = map?.getContainer?.()?.getBoundingClientRect?.();
  if (!rect) {
    return;
  }

  const source = event.touches?.[0]
    ?? event.changedTouches?.[0]
    ?? event;

  if (!Number.isFinite(source.clientX) || !Number.isFinite(source.clientY)) {
    return;
  }

  const currentX = source.clientX - rect.left;
  const currentY = source.clientY - rect.top;
  const currentPoint = window.L.point(currentX, currentY);
  const pointerLatLng = map.containerPointToLatLng(currentPoint);
  const activeRoof = getValidatedRoofs().find((roof) => String(roof.id) === String(panelDragState.activeRoofId)) || getActiveRoofRecord();
  const pointerLocal = mapLatLngToRoofLocal(pointerLatLng, activeRoof);

  if (!pointerLocal) {
    return;
  }

  const totalDelta = currentPoint.subtract(panelDragState.startContainerPoint);

  const distance = Math.sqrt((totalDelta.x * totalDelta.x) + (totalDelta.y * totalDelta.y));

  if (!panelDragState.hasMoved && distance < PANEL_DRAG_THRESHOLD_PX) {
    return;
  }

  panelDragState.hasMoved = true;
  panelDragState.lastContainerPoint = currentPoint;

  moveSelectedPanelsFromOriginalState(panelDragState.originalPanelStates, pointerLocal);
  updatePanelSelectionStyles();
  setLayoutStatus("Déplacement des panneaux…", "info");
}

function finishPanelDragCleanup() {
  const draggedLayer = panelDragState?.panelLayer;
  draggedLayer?.getElement?.()?.classList.remove("is-dragging");

  panelDragState = null;
  detachDocumentPanelDragListeners();
  document.body.classList.remove("is-dragging-panels");
  restoreMapNavigationAfterPanelDrag();
}

function handleDocumentPanelPointerUp(event) {
  if (!panelDragState) {
    return;
  }

  event?.preventDefault?.();
  event?.stopPropagation?.();

  try {
    if (!panelDragState.hasMoved) {
      handlePanelClickSelection(panelDragState.panelId, event);
      return;
    }

    const valid = validateCurrentSelectedPanelPositions();
    const committedToDomain = commitSelectedPanelsThroughDomainAtDrop();

    commitSelectedPanelPositions();
    if (!valid) {
      setLayoutStatus("Position conservée au relâchement (géométrie à vérifier).", "warning");
    } else if (!committedToDomain) {
      setLayoutStatus("Position conservée, mais synchronisation domaine incomplète.", "warning");
    } else {
      setLayoutStatus("Nouvelle position des panneaux enregistrée.", "success");
    }
    if (panelDragState.hasMoved === true && layoutInteractionMode === "panels") {
      suppressNextMapClick = true;
    }
  } finally {
    finishPanelDragCleanup();
  }
}

function cancelActivePanelDrag() {
  if (!panelDragState) {
    return;
  }

  restoreSelectedPanelStates(panelDragState.originalPanelStates);
  finishPanelDragCleanup();
}

function startPanelDrag(event, panelId) {
  handlePanelPointerDown(event, panelId, event?.target || null);
}

function moveSelectedPanelsDuringDrag(event) {
  handleDocumentPanelPointerMove(event);
}

function finishPanelDrag() {
  if (!panelDragState) {
    return;
  }

  handleDocumentPanelPointerUp({
    preventDefault() {},
    stopPropagation() {}
  });
}

function setPanelOrientation(orientation) {
  const normalized = orientation === PANEL_ORIENTATION.LANDSCAPE
    ? PANEL_ORIENTATION.LANDSCAPE
    : PANEL_ORIENTATION.PORTRAIT;
  workspaceProvider?.applyPanelProfileOrientation(normalized);
  if (workspaceProvider) {
    workspaceProvider.state.drawing.panelConfig.orientation = normalized;
  }
  const manualOrientation = document.getElementById("manual-panel-orientation");
  if (manualOrientation) {
    manualOrientation.value = normalized;
  }
  markProductionAsStale();
  markProfitabilityAsStale();
}

function syncLayoutAngleFromRange() {
  const range = document.getElementById("panel-layout-angle");
  const input = document.getElementById("panel-layout-angle-value");
  const display = document.getElementById("selection-angle-display");
  if (!range || !input || !display) {
    return;
  }
  input.value = range.value;
  display.textContent = `${range.value}°`;
}

function syncLayoutAngleFromNumber() {
  const range = document.getElementById("panel-layout-angle");
  const input = document.getElementById("panel-layout-angle-value");
  const display = document.getElementById("selection-angle-display");
  if (!range || !input || !display) {
    return;
  }
  range.value = input.value;
  display.textContent = `${input.value}°`;
}

function rotateLayoutAngleBy(deltaAngle) {
  const input = document.getElementById("panel-layout-angle-value");
  if (!input) {
    return;
  }
  const current = Number.parseInt(input.value || "0", 10);
  input.value = String(Math.max(-180, Math.min(180, current + deltaAngle)));
  syncLayoutAngleFromNumber();
}

function alignLayoutToRoof() {
  if (!workspaceProvider) {
    return;
  }
  const selectedRoof = workspaceProvider.getSelectedRoofPolygon();
  if (!selectedRoof) {
    return;
  }
  const localRoof = latLngPolygonToLocalPolygon(workspaceProvider.map, selectedRoof.points);
  const angle = Math.round(getEdgeAngle(getRoofReferenceEdge(localRoof)));
  const range = document.getElementById("panel-layout-angle");
  const input = document.getElementById("panel-layout-angle-value");
  if (range) {
    range.value = String(angle);
  }
  if (input) {
    input.value = String(angle);
  }
  syncLayoutAngleFromNumber();
}

function rotateSelectionBy(deltaAngle) {
  if (!workspaceProvider || selectedPanelIds.size === 0) {
    return;
  }
  const selectedRoof = workspaceProvider.getSelectedRoofPolygon();
  const layout = selectedRoof ? workspaceProvider.getPanelLayoutByRoofId(selectedRoof.id) : null;
  if (!layout) {
    return;
  }
  const selectedPanels = layout.panels.filter((panel) => selectedPanelIds.has(normalizePanelId(panel.id)));
  const rotatedPanels = selectedPanels.length === 1
    ? [rotateSinglePanel(selectedPanels[0], (selectedPanels[0].angle || selectedPanels[0].rotation || 0) + deltaAngle)]
    : rotatePanelGroup(selectedPanels, (selectedPanels[0].angle || selectedPanels[0].rotation || 0) + deltaAngle);
  if (!validateRotatedPanels(rotatedPanels, workspaceProvider.rotationController.getContext(selectedPanels))) {
    return;
  }
  workspaceProvider.rotationController.onChange(rotatedPanels, deltaAngle);
  savePanelsToActiveRoof();
  markProductionAsStale();
  markProfitabilityAsStale();
}

function renderGenericModule(moduleName) {
  if (cartographyModule) {
    cartographyModule.hidden = true;
  }
  if (!modulePlaceholder) {
    return;
  }
  modulePlaceholder.classList.remove("is-cartography", "is-hidden");
  modulePlaceholder.innerHTML = `
    <div class="placeholder-symbol" aria-hidden="true">+</div>
    <h2 id="placeholder-title">Module ${moduleName}</h2>
    <p id="placeholder-message">Module en cours de développement.</p>
    <span class="development-label">Module en cours de développement</span>
  `;
}

function renderCartographyModule() {
  updateEngineModeBadge();

  if (modulePlaceholder) {
    modulePlaceholder.classList.add("is-hidden");
  }
  if (cartographyModule) {
    cartographyModule.hidden = false;
  }

  const latitudeInput = document.querySelector("#gps-latitude");
  const longitudeInput = document.querySelector("#gps-longitude");
  ensureProjectIdentity();
  syncProjectSiteAddressFromClientIfNeeded();
  if (!workspaceState) {
    workspaceState = getCartographyState(latitudeInput, longitudeInput);
  }

  if (!workspaceProvider) {
    const providerDom = {
      map: document.querySelector("#layout-map-v11"),
      googleMap: document.querySelector("#google-map"),
      error: document.querySelector("#leaflet-error"),
      clientFirstNameInput: document.querySelector("#client-first-name-input"),
      clientLastNameInput: document.querySelector("#client-last-name-input"),
      clientPhoneInput: document.querySelector("#client-phone-input"),
      clientEmailInput: document.querySelector("#client-email-input"),
      clientStreetInput: document.querySelector("#client-street-input"),
      clientPostcodeInput: document.querySelector("#client-postcode-input"),
      clientCityInput: document.querySelector("#client-city-input"),
      clientLocationStatus: document.querySelector("#automatic-location-status"),
      continueToLayoutButton: document.querySelector("#continue-to-layout-button"),
      backToClientButton: document.querySelector("#return-client-button"),
      confirmedAddressDisplay: document.querySelector("#confirmed-address-display"),
      confirmedAddressPrecision: document.querySelector("#confirmed-address-precision"),
      cursor: document.querySelector("#cursor-coordinates"),
      recenter: document.querySelector("#recenter-layout-map-button"),
      roofZoomButton: document.querySelector("#roof-zoom-button"),
      correct: document.querySelector("#correct-gps"),
      validate: document.querySelector("#validate-gps"),
      cancel: document.querySelector("#cancel-gps"),
      statusValue: document.querySelector("#gps-status"),
      providerChip: document.querySelector(".map-provider-chip"),
      layerAvailability: document.querySelector("#layer-availability"),
      layerInputs: document.querySelectorAll('input[name="cartography-layer"]'),
      drawModeButtons: document.querySelectorAll(".draw-mode-button"),
      drawModeStatus: document.querySelector("#draw-mode-status"),
      drawPendingPoints: document.querySelector("#draw-pending-points"),
      drawCurrentVertex: document.querySelector("#draw-current-vertex"),
      drawLivePerimeter: document.querySelector("#draw-live-perimeter"),
      drawLiveArea: document.querySelector("#draw-live-area"),
      drawTotalLength: document.querySelector("#draw-total-length"),
      drawTotalArea: document.querySelector("#draw-total-area"),
      drawDeletePolygon: document.querySelector("#draw-delete-polygon"),
      drawObjects: document.querySelector("#draw-objects-list"),
      layoutPanel: document.querySelector("#layout-panel"),
      layoutPanelBody: document.querySelector("#layout-panel-body"),
      layoutTogglePanel: document.querySelector("#layout-toggle-panel"),
      layoutRoofSelect: document.querySelector("#layout-roof-select"),
      layoutOrientationInputs: document.querySelectorAll('input[name="layout-orientation"]'),
      panelWidth: document.querySelector("#layout-panel-width"),
      panelHeight: document.querySelector("#layout-panel-height"),
      panelGapHorizontal: document.querySelector("#layout-gap-horizontal"),
      panelGapVertical: document.querySelector("#layout-gap-vertical"),
      panelEdgeSetback: document.querySelector("#layout-edge-setback"),
      panelPowerKw: document.querySelector("#layout-panel-power"),
      layoutGenerate: document.querySelector("#generate-layout-button"),
      layoutOptimize: document.querySelector("#optimize-layout-button"),
      layoutRealign: null,
      desiredPanelCount: document.querySelector("#desired-panel-count"),
      desiredPanelCountStatus: document.querySelector("#desired-panel-count-status"),
      layoutRequestedPanelCount: document.querySelector("#layout-requested-panel-count"),
      panelLayoutAngle: document.querySelector("#panel-layout-angle"),
      panelLayoutAngleValue: document.querySelector("#panel-layout-angle-value"),
      alignToRoofButton: document.querySelector("#align-to-roof-button"),
      rotateLayoutLeftButton: document.querySelector("#rotate-layout-left-button"),
      rotateLayoutRightButton: document.querySelector("#rotate-layout-right-button"),
      selectionToolbar: document.querySelector("#selection-toolbar"),
      selectionRotateLeftButton: document.querySelector("#selection-rotate-left-button"),
      selectionRotateRightButton: document.querySelector("#selection-rotate-right-button"),
      layoutRoofId: document.querySelector("#layout-roof-id"),
      activeRoofStatus: document.querySelector("#active-roof-status"),
      panelSelectionStatus: document.querySelector("#panel-selection-status"),
      panelRotationAngle: document.querySelector("#panel-rotation-angle"),
      layoutOptimizedOrientation: document.querySelector("#layout-optimized-orientation"),
      layoutPanelCount: document.querySelector("#layout-panel-count"),
      layoutInstalledPower: document.querySelector("#layout-installed-power"),
      layoutUsedArea: document.querySelector("#layout-used-area"),
      layoutRemainingArea: document.querySelector("#layout-remaining-area"),
      layoutOccupancyRate: document.querySelector("#layout-occupancy-rate"),
      layoutExcludedObstacles: document.querySelector("#layout-excluded-obstacles"),
      layoutExclusionSummary: document.querySelector("#layout-exclusion-summary")
    };
    if (providerDom.map) {
      providerDom.map.dataset.provider = workspaceState.activeProvider;
    }
    workspaceProvider = createMapProvider(workspaceState.activeProvider, workspaceState, providerDom);
    if (!USE_LAYOUT_ENGINE_V11 || workspaceMode === "layout") {
      workspaceProvider.init();
    }
  } else {
    if (!USE_LAYOUT_ENGINE_V11 || workspaceMode === "layout") {
      workspaceProvider.refreshWorkspaceMode();
    }
  }

  layoutMapV11 = workspaceProvider?.map || layoutMapV11;

  if (USE_LAYOUT_ENGINE_V11) {
    ensureLayoutV11Controller();
    syncLayoutV11ProjectContext();
    layoutV11Controller?.syncToLegacyState?.();
  }

  if (useRoofV41Engine()) {
    ensureRoofV41Engine();
    if (!roofV41ToolbarBound) {
      bindRoofV41Toolbar();
    }
    if (usePanelV41Engine()) {
      ensurePanelV41Engine();
      if (!panelV41ToolbarBound) {
        bindPanelV41Toolbar();
      }
    }
  }

  applicationState.client = {
    ...applicationState.client,
    ...readClientFormData()
  };
  activateHandTool();
  updateProjectSiteAddressDisplay();
  updateProjectSummary();
  updateLocationAndLayoutActionsState();
}

function getActiveRoof() {
  const activeRoofRecord = getActiveRoofRecord();
  const points = getActiveRoofPoints();
  if (!activeRoofRecord || points.length < 3) {
    return null;
  }
  return {
    ...activeRoofRecord,
    points
  };
}

function hasValidActiveRoof() {
  return getActiveRoofPoints().length >= 3;
}

function canContinueToLayout() {
  return canOpenLocationAndLayoutStep();
}

function getLayoutBlockingReason() {
  if (!hasValidActiveRoof()) {
    return "Aucune toiture valide n’est dessinée.";
  }
  return "";
}

function updateContinueToLayoutButton() {
  updateLocationAndLayoutActionsState();
  const button = document.getElementById("continue-to-layout-button");
  const status = document.getElementById("continue-to-layout-status");
  if (!button) {
    return;
  }

  const activeRoofRecord = getActiveRoofRecord();
  const roofPoints = getActiveRoofPoints();
  const debugMessage = `Toiture active : ${activeRoofRecord?.id ?? "aucune"} — ${roofPoints.length} sommets détectés`;
  const enabled = canContinueToLayout();
  button.disabled = !enabled;
  button.setAttribute("aria-disabled", enabled ? "false" : "true");
  button.title = enabled
    ? "Ouvrir le calepinage photovoltaïque"
    : "Confirmez la maison puis dessinez une toiture";

  if (status) {
    if (enabled) {
      status.textContent = "";
    } else if (roofPoints.length < 3) {
      status.textContent = `${getLayoutBlockingReason()} ${debugMessage}`;
    } else {
      status.textContent = getLayoutBlockingReason();
    }
  }
}

function updateContinueToLayoutState() {
  updateContinueToLayoutButton();
}

function updateGenerateLayoutButtonState() {
  const button = document.getElementById("generate-layout-button");

  if (!button) {
    return;
  }

  if (usePanelV41Engine()) {
    const roof = getActiveV41RoofRecord();
    const hasRoof = Array.isArray(roof?.pointsLatLng) && roof.pointsLatLng.length >= 3;
    const requestedCount = Number.isInteger(roof?.requestedPanelCount) && roof.requestedPanelCount > 0
      ? roof.requestedPanelCount
      : getRequestedPanelCount();

    button.disabled = !(roof?.validated === true) || !hasRoof || requestedCount === null;

    button.title = !hasRoof
      ? "Dessinez d’abord une toiture."
      : !(roof?.validated === true)
        ? "Validez d’abord la toiture."
        : requestedCount === null
        ? "Indiquez le nombre de panneaux souhaité."
        : "Générer les panneaux sur la toiture.";
    return;
  }

  const roof = getActiveRoofRecord();
  const hasRoof = normalizeRoofPoints(roof?.points).length >= 3;
  const requestedCount = roof?.requestedPanelCount ?? getRequestedPanelCount();

  button.disabled = !(roof?.validated === true) || !hasRoof || requestedCount === null;

  button.title = !hasRoof
    ? "Dessinez d’abord une toiture."
    : !(roof?.validated === true)
      ? "Validez d’abord la toiture."
      : requestedCount === null
      ? "Indiquez le nombre de panneaux souhaité."
      : "Générer les panneaux sur la toiture.";
}

function updateDrawRoofButtonLabel() {
  const button = document.getElementById("draw-roof-button");

  if (!button) {
    return;
  }

  button.textContent = "➕ Nouvelle toiture";
}

function updateLocationAndLayoutActionsState() {
  const activeRoof = getActiveRoofRecord();
  const activeLayout = workspaceProvider?.getPanelLayoutByRoofId?.(activeRoof?.id);
  const hasPanels = Array.isArray(activeLayout?.panels) && activeLayout.panels.length > 0;
  const selectedCount = getSelectedPanelIds().length;
  const hasValidatedRoofPanels = getValidatedRoofs().some((roof) => getPanelsForRoof(roof.id).length > 0);
  const siteAddress = getProjectSiteAddress();
  const hasAddressContext = Boolean(
    String(siteAddress?.formattedAddress ?? "").trim()
    || buildSiteAddressQuery()
    || (Number.isFinite(Number(siteAddress?.latitude)) && Number.isFinite(Number(siteAddress?.longitude)))
  );
  const roofReady = normalizeRoofPoints(activeRoof?.points).length >= 3;
  const roofLocked = activeRoof?.validated === true;
  const requestedCount = getRequestedPanelCount();

  const drawRoofButton = document.getElementById("draw-roof-button");
  if (drawRoofButton) {
    drawRoofButton.disabled = !hasAddressContext;
  }

  const recenterButton = document.getElementById("recenter-layout-map-button");
  if (recenterButton) {
    recenterButton.disabled = !hasAddressContext;
  }

  const editRoofButton = document.getElementById("edit-roof-button");
  if (editRoofButton) {
    editRoofButton.disabled = !roofReady || roofLocked;
  }

  const eraseRoofButton = document.getElementById("draw-delete-polygon");
  if (eraseRoofButton) {
    eraseRoofButton.disabled = !roofReady || roofLocked;
  }

  const panelActionIds = [
    "rotate-layout-left-button",
    "rotate-layout-right-button"
  ];
  panelActionIds.forEach((id) => {
    const button = document.getElementById(id);
    if (button) {
      button.disabled = !roofLocked || !roofReady || !hasPanels;
    }
  });

  const optimizeButton = document.getElementById("optimize-layout-button");
  if (optimizeButton) {
    optimizeButton.disabled = !roofLocked || !roofReady || requestedCount === null;
  }

  const selectionRotateLeftButton = document.getElementById("selection-rotate-left-button");
  if (selectionRotateLeftButton) {
    selectionRotateLeftButton.disabled = !roofLocked || !roofReady || !hasPanels || selectedCount === 0;
  }

  const selectionRotateRightButton = document.getElementById("selection-rotate-right-button");
  if (selectionRotateRightButton) {
    selectionRotateRightButton.disabled = !roofLocked || !roofReady || !hasPanels || selectedCount === 0;
  }

  const zoomButton = document.getElementById("zoom-to-roof-button")
    || document.getElementById("roof-zoom-button");
  if (zoomButton) {
    zoomButton.disabled = !roofReady;
  }

  const desiredCount = document.getElementById("desired-panel-count");
  if (desiredCount) {
    desiredCount.disabled = !roofReady;
  }

  const moveMapModeButton = document.getElementById("move-map-mode-button");
  if (moveMapModeButton) {
    moveMapModeButton.disabled = !roofLocked;
  }

  const deletePanelsButton = document.getElementById("delete-selected-panels-button");
  if (deletePanelsButton) {
    deletePanelsButton.disabled = !roofLocked || selectedCount === 0;
  }

  updateDeletePanelButtonState();
  updateMovePanelButtonState();

  const calculateProductionButton = document.getElementById("calculate-project-production-button");
  if (calculateProductionButton) {
    calculateProductionButton.disabled = !hasValidatedRoofPanels;
  }

  const generateStudyImageButton = document.getElementById("generate-study-image-button");
  if (generateStudyImageButton) {
    generateStudyImageButton.disabled = !hasValidatedRoofPanels;
  }

  applicationState.roofValidated = roofLocked;
  updateDrawRoofButtonLabel();
  syncRequestedPanelCountFromActiveRoof();
  updateGenerateLayoutButtonState();
  updateRoofValidationButtons();
  updateRoofEditingControls();
  updateRoofLayoutProgress();
  updateManualPanelControlsState();
  updateFloatingRoofSurfaceValue();
  updateLayoutInteractionButtons();
  applyLayoutInteractionMode();
  reinstallPanelInteractions();
}

function setApplicationStep(step) {
  const clientStepButtonEl = document.querySelector("#client-step-button");
  const layoutStepButtonEl = document.querySelector("#layout-step-button");
  const productionStepButtonEl = document.querySelector("#production-step-button");
  const financialStepButtonEl = document.querySelector("#financial-step-button");

  const normalizedStep = step === "layout" || step === "production" || step === "financial" || step === "dp-mairie"
    ? step
    : "client";
  if ((normalizedStep === "layout" || normalizedStep === "production" || normalizedStep === "financial") && !canOpenLocationAndLayoutStep()) {
    const validation = validateClientContactData();
    setClientFormStatus(validation.message || "Complétez les coordonnées client.", "error");
    console.warn("[NAVIGATION] Validation incomplète, navigation maintenue en mode maintenance.", {
      requestedStep: normalizedStep,
      message: validation.message
    });
  }

  applicationState.currentStep = normalizedStep;
  workspaceMode = normalizedStep;
  document.body.classList.toggle("workspace-mode-cartography", workspaceMode === "client");
  document.body.classList.toggle("workspace-mode-layout", workspaceMode === "layout");
  document.body.classList.toggle("workspace-mode-production", workspaceMode === "production");
  document.body.classList.toggle("workspace-mode-financial", workspaceMode === "financial");
  document.body.classList.toggle("workspace-mode-dp-mairie", workspaceMode === "dp-mairie");
  clientStepButtonEl?.classList.toggle("is-active", workspaceMode === "client");
  layoutStepButtonEl?.classList.toggle("is-active", workspaceMode === "layout");
  productionStepButtonEl?.classList.toggle("is-active", workspaceMode === "production");
  financialStepButtonEl?.classList.toggle("is-active", workspaceMode === "financial");
  clientStepButtonEl?.setAttribute("aria-selected", workspaceMode === "client" ? "true" : "false");
  layoutStepButtonEl?.setAttribute("aria-selected", workspaceMode === "layout" ? "true" : "false");
  productionStepButtonEl?.setAttribute("aria-selected", workspaceMode === "production" ? "true" : "false");
  financialStepButtonEl?.setAttribute("aria-selected", workspaceMode === "financial" ? "true" : "false");
  clientStepView?.classList.toggle("is-hidden", workspaceMode !== "client");
  layoutStepView?.classList.toggle("is-hidden", workspaceMode !== "layout");
  productionStepView?.classList.toggle("is-hidden", workspaceMode !== "production");
  financialStepView?.classList.toggle("is-hidden", workspaceMode !== "financial");
  layoutTools?.classList.toggle("is-hidden", workspaceMode !== "layout");
  const dpMairiePage = document.getElementById("dp-mairie-page");
  if (dpMairiePage) {
    dpMairiePage.hidden = workspaceMode !== "dp-mairie";
    dpMairiePage.classList.toggle("is-hidden", workspaceMode !== "dp-mairie");
    dpMairiePage.classList.toggle("is-active", workspaceMode === "dp-mairie");
    dpMairiePage.setAttribute("aria-hidden", workspaceMode === "dp-mairie" ? "false" : "true");
  }

  if (normalizedStep === "client") {
    title.textContent = "Coordonnées client";
    breadcrumb.textContent = "Coordonnées client";
    description.textContent = "Saisissez les informations client puis continuez vers la localisation et le calepinage.";
  } else if (normalizedStep === "layout") {
    title.textContent = "Localisation & calepinage";
    breadcrumb.textContent = "Localisation & calepinage";
    description.textContent = "L’adresse est localisée automatiquement, puis dessinez la toiture et générez le calepinage.";
  } else if (normalizedStep === "production") {
    title.textContent = "Étude de production";
    breadcrumb.textContent = "Étude de production";
    description.textContent = "Consultez la synthèse énergétique par toiture, les courbes mensuelles et la préparation de rapport PDF.";
  } else if (normalizedStep === "dp-mairie") {
    title.textContent = "DP Mairie";
    breadcrumb.textContent = "DP Mairie";
    description.textContent = "Préparez, synchronisez, générez et visualisez le dossier DP mairie complet à partir du client et du devis sélectionnés.";
  } else {
    title.textContent = "Données financières";
    breadcrumb.textContent = "Données financières";
    description.textContent = "Renseignez la facture client, les coûts projet, la batterie et calculez la rentabilité sans TRI.";
  }

  updateProjectSummary();
  updateLocationAndLayoutActionsState();

  if (normalizedStep === "layout") {
    syncLayoutV11ProjectContext();
    if (isRoofValidated()) {
      setLayoutInteractionMode("panels");
    }
    activateHandTool();
  } else if (normalizedStep === "production") {
    renderProductionResults();
  } else if (normalizedStep === "financial") {
    syncInstallationCostFromQuote();
    syncFinancialConsumptionFromClient();
    renderQuoteCostInFinancialPage();
    renderAnnualElectricityCost();
    renderFinancialResults();
  }

  updatePanelLayersVisibility();
  window.setTimeout(async () => {
    workspaceProvider?.map?.invalidateSize?.();
    if (normalizedStep === "layout" && hasValidActiveRoof()) {
      prepareLayoutEngine();
      updatePanelLayersVisibility();
      setLayoutStatus(
        hasUsableRoofForLayout()
          ? "Choisissez le nombre, le format et l’orientation puis cliquez sur Générer."
          : "Aucune toiture valide n’est disponible.",
        hasUsableRoofForLayout() ? "info" : "warning"
      );
      workspaceProvider?.zoomToRoof?.();
    } else if (normalizedStep === "layout") {
      const centered = layoutMapV11
        ? await centerMapOnCurrentProjectSite()
        : false;
      setLayoutStatus(
        centered
          ? "Adresse localisée. Dessinez maintenant le contour de la toiture."
          : "Aucune toiture valide n’est disponible.",
        centered ? "info" : "warning"
      );
    }
  }, 150);

  return true;
}

function bindClientFormListeners() {
  if (clientFormListenersBound) {
    return;
  }

  const clientFields = [
    "client-first-name-input",
    "client-last-name-input",
    "client-phone-input",
    "client-email-input",
    "client-street-input",
    "client-postcode-input",
    "client-city-input",
    "client-annual-consumption-kwh"
  ];

  restoreClientFormFieldsFromState();

  const syncSummary = () => {
    ensureClientState();
    applicationState.client = {
      ...applicationState.client,
      ...readClientFormData()
    };
    updateClientIdentityFieldState(applicationState.client);
    const previousSignature = applicationState.clientAddressSignature;
    const nextSignature = getClientAddressSignature();
    syncProjectSiteAddressFromClientIfNeeded();
    if (previousSignature && previousSignature !== nextSignature) {
      invalidateSiteCoordinatesAfterAddressChange();
      if (workspaceMode === "layout") {
        centerMapOnCurrentProjectSite();
      }
    }
    applicationState.clientAddressSignature = nextSignature;
    saveClientAnnualConsumption();
    updateProjectSummary();
    updateProjectSiteAddressDisplay();
    ensureCrmPersistenceState().quoteDirty = true;
    persistProjectState();
  };

  clientFields.forEach((fieldId) => {
    const field = document.getElementById(fieldId);
    field?.addEventListener("input", syncSummary);
    field?.addEventListener("change", syncSummary);
  });

  let addressVerificationTimer = null;
  const scheduleAddressVerification = () => {
    if (addressVerificationTimer) {
      clearTimeout(addressVerificationTimer);
    }
    addressVerificationTimer = window.setTimeout(() => {
      verifyAndCorrectClientAddress({ silent: true });
    }, 600);
  };

  ["client-street-input", "client-postcode-input", "client-city-input"].forEach((fieldId) => {
    const field = document.getElementById(fieldId);
    field?.addEventListener("change", scheduleAddressVerification);
  });

  try {
    installClientNavigation();
  } catch (error) {
    console.warn("[CLIENT NAVIGATION WARNING]", error);
  }

  ensureClientPersistenceButtons();

  const recenterButton = document.getElementById("recenter-layout-map-button");
  recenterButton?.addEventListener("click", async () => {
    await centerMapOnCurrentProjectSite();
  });

  const editClientConsumptionButton = document.getElementById("financial-edit-client-consumption-button");
  editClientConsumptionButton?.addEventListener("click", () => {
    showApplicationPage("client-page");
    document.getElementById("client-annual-consumption-kwh")?.focus();
  });

  const rawParseButton = document.getElementById("client-raw-parse-button");
  rawParseButton?.addEventListener("click", async (event) => {
    event.preventDefault();
    await handleClientRawParse();
  });

  const verifyAddressButton = document.getElementById("client-verify-address-button");
  verifyAddressButton?.addEventListener("click", async (event) => {
    event.preventDefault();
    await verifyAndCorrectClientAddress({ silent: false });
  });

  restoreClientAnnualConsumption();

  clientFormListenersBound = true;
}

function ensureClientPersistenceButtons() {
  const gpsActions = document.querySelector("#client-page .gps-actions");
  if (!gpsActions) {
    return;
  }

  let saveClientButton = document.getElementById("client-save-dossier-button");
  let saveProjectButton = document.getElementById("project-save-button");

  if (!saveClientButton) {
    saveClientButton = document.createElement("button");
    saveClientButton.id = "client-save-dossier-button";
    saveClientButton.type = "button";
    saveClientButton.className = "primary-action";
    saveClientButton.textContent = "Enregistrer le dossier client";
    gpsActions.appendChild(saveClientButton);
  }

  if (!saveProjectButton) {
    saveProjectButton = document.createElement("button");
    saveProjectButton.id = "project-save-button";
    saveProjectButton.type = "button";
    saveProjectButton.className = "secondary-action";
    saveProjectButton.textContent = "Enregistrer le projet";
    gpsActions.appendChild(saveProjectButton);
  }

  if (saveClientButton.dataset.bound !== "1") {
    saveClientButton.addEventListener("click", async () => {
      const persistence = ensureCrmPersistenceState();
      const previousClientId = persistence.clientId;
      saveClientButton.disabled = true;
      saveClientButton.textContent = "Enregistrement...";
      try {
        await saveClientDossierToBackend();
        saveClientButton.textContent = previousClientId ? "Enregistrer les modifications" : "Enregistrer les modifications";
      } catch (error) {
        setClientFormStatus(`Erreur enregistrement client: ${error instanceof Error ? error.message : "inconnue"}`, "error");
      } finally {
        saveClientButton.disabled = false;
      }
    });
    saveClientButton.dataset.bound = "1";
  }

  if (saveProjectButton.dataset.bound !== "1") {
    saveProjectButton.addEventListener("click", async () => {
      saveProjectButton.disabled = true;
      saveProjectButton.textContent = "Enregistrement...";
      try {
        await saveProjectToBackend();
        saveProjectButton.textContent = "Enregistrer le projet";
      } catch (error) {
        setClientFormStatus(`Erreur enregistrement projet: ${error instanceof Error ? error.message : "inconnue"}`, "error");
      } finally {
        saveProjectButton.disabled = false;
      }
    });
    saveProjectButton.dataset.bound = "1";
  }
}

async function handleApplicationStepButtonClick(event) {
  const trigger = event?.currentTarget?.dataset?.pageTarget
    ? event.currentTarget
    : event?.target?.closest?.("[data-page-target]");
  const pageId = trigger?.dataset?.pageTarget;
  if (!pageId) {
    return;
  }

  console.log("MENU CLICK", pageId);

  if (trigger.disabled) {
    return;
  }

  event?.preventDefault?.();

  const targetPageId = normalizeSavedPageId(pageId);
  const currentPageId = normalizeSavedPageId(applicationState.currentPage || "client-page");
  if (currentPageId === "layout-page-v11" && targetPageId !== "layout-page-v11") {
    try {
      await ensureProductionLayoutCapture(false);
    } catch (error) {
      console.error("ERREUR", error);
    }
  }

  const navigated = showApplicationPage(pageId);
  if (!navigated) {
    return;
  }

  if (normalizeSavedPageId(pageId) === "layout-page-v11") {
    try {
      await openLayoutPageV11();
    } catch (error) {
      console.error("ERREUR", error);
      setLayoutStatus("La page 2 est ouverte, mais l'initialisation cartographique a rencontré une erreur.", "warning");
      return;
    }
  }
}

function installApplicationStepNavigation() {
  if (stepNavigationListenersBound) {
    return;
  }

  // Event delegation keeps navigation working even if page content is re-rendered.
  document.addEventListener("click", handleApplicationStepButtonClick, true);

  clientStepButton?.addEventListener("click", () => {
    showApplicationPage("client-page");
  });

  layoutStepButton?.addEventListener("click", () => {
    showApplicationPage("layout-page-v11");
  });

  productionStepButton?.addEventListener("click", () => {
    setApplicationStep("production");
    showApplicationPage("production-study-page");
  });

  financialStepButton?.addEventListener("click", () => {
    setApplicationStep("financial");
    showApplicationPage("financial-data-page");
  });

  const backToClientButton = document.getElementById("return-client-button") || document.getElementById("back-to-client-button");
  backToClientButton?.addEventListener("click", () => {
    showApplicationPage("client-page");
  });

  stepNavigationListenersBound = true;
}

function bindFinancialInputListeners() {
  if (financialListenersBound) {
    return;
  }

  const financialFieldIds = [
    "electricity-price-euro-per-kwh",
    "battery-capacity-kwh",
    "financial-projection-years",
    "financial-electricity-increase-percent",
    "financial-panel-degradation-percent"
  ];

  financialFieldIds.forEach((fieldId) => {
    const field = document.getElementById(fieldId);
    field?.addEventListener("input", () => {
      syncFinancialDataFromInputs();
    });
    field?.addEventListener("change", () => {
      syncFinancialDataFromInputs();
    });
  });

  financialListenersBound = true;
}

function bindQuoteSynchronizationListeners() {
  if (quoteSyncListenersBound) {
    return;
  }

  const refreshQuoteDependentViews = () => {
    savedQuotesWorkspace?.refresh?.();
    dpMairieWorkspace?.refresh?.();
    crmWorkspace?.refresh?.();
    restoreClientFormFieldsFromState?.();
    restoreClientAnnualConsumption?.();
  };

  [
    "quote:created",
    "quote:updated",
    "quote:validated",
    "quotes:data-changed"
  ].forEach((eventName) => {
    window.addEventListener(eventName, () => {
      syncInstallationCostFromQuote();
      refreshQuoteDependentViews();
    });
  });

  quoteSyncListenersBound = true;
}



// === SCTD V11 : devis commercial + étude inspirée du modèle Réonic ===
function formatEuro(value) {
  return `${Number(value || 0).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
}

function getQuoteDefaultItems(panelCount = null) {
  const target = getLayoutCaptureTarget();
  const panels = Math.max(0, Number(panelCount ?? target.panelCount) || 0);
  const powerKwc = panels * 0.5;
  return [
    { code: 1, autoQuantity: true, designation: `Générateur photovoltaïque ${powerKwc.toLocaleString("fr-FR", {minimumFractionDigits:2, maximumFractionDigits:2})} kWc — Panneaux JINKO Solar Tiger Neo 500 Wc`, description: "Panneaux photovoltaïques JINKO Solar Tiger Neo 500 Wc N-Type TOPCon bifacial double verre, rendement jusqu'à 22,55 %, raccords MC4, diodes de dérivation intégrées, dimensions 1961 × 1134 × 30 mm, garantie produit 25 ans et performance linéaire 30 ans.", quantity: panels, unit: "u", unitPriceHt: 149.64, vatRate: 5.5 },
    { code: 2, designation: "Onduleur hybride DEYE + gestion intelligente SMART LOAD", description: "Onduleur hybride DEYE 6 kVA monophasé 48 V, double MPPT, compatible batteries lithium, fonction secours Backup/EPS, supervision Wi-Fi/Ethernet, coffret de protection DC et câblages, garantie constructeur 10 ans.", quantity: 1, unit: "u", unitPriceHt: 2123.00, vatRate: 5.5 },
    { code: 3, autoQuantity: true, designation: "Structure de pose toiture", description: "Structure aluminium haute résistance adaptée à la couverture : rails, crochets, brides, éclisses, visserie inox, mise à la terre et accessoires de finition.", quantity: panels, unit: "u", unitPriceHt: 92.23, vatRate: 5.5 },
    { code: 4, designation: "Ensemble de protection AC complet", description: "Coffret AC IP65 pré-câblé, sectionneur, différentiel, disjoncteur onduleur, parafoudre Type 2, borniers, câblage et accessoires, conforme NF C 15-100.", quantity: 1, unit: "u", unitPriceHt: 896.00, vatRate: 5.5 },
    { code: 5, designation: "Ensemble de protection DC complet", description: "Coffret DC IP65, sectionneur, parafoudre Type 2, fusibles si nécessaires, connecteurs MC4, câble solaire, terre, gaines et accessoires.", quantity: 1, unit: "u", unitPriceHt: 807.75, vatRate: 5.5 },
    { code: 6, designation: "Prestation complète de pose, raccordement et mise en service", description: "Pose des panneaux et équipements, raccordements AC/DC/terre, paramétrage, supervision, essais, contrôles de sécurité, mise en service et formation du client.", quantity: 1, unit: "u", unitPriceHt: 2315.00, vatRate: 5.5 },
    { code: 7, designation: "Forfait consommables", description: "Fournitures nécessaires au montage, raccordement, fixation, protection mécanique, étanchéité, cheminement des câbles et finitions.", quantity: 1, unit: "u", unitPriceHt: 435.00, vatRate: 5.5 },
    { code: 8, designation: "Gestion administrative", description: "Constitution et dépôt des dossiers administratifs, plans d'implantation, documents techniques et suivi des démarches.", quantity: 1, unit: "u", unitPriceHt: 285.00, vatRate: 5.5 },
    { code: 9, designation: "Forfait livraison", description: "Préparation, contrôle, palettisation, conditionnement, transport et livraison à l'adresse du client.", quantity: 1, unit: "u", unitPriceHt: 295.00, vatRate: 5.5 },
    { code: 10, designation: "ATTENTION — augmentation matières premières", description: "Augmentation des matières premières aluminium, inox et cuivre prévue prochainement.", quantity: 0, unit: "u", unitPriceHt: 0, vatRate: 5.5, notice: true },
    { code: 11, designation: "IMPORTANT — installation évolutive vers le stockage", description: "L'onduleur DEYE est compatible avec l'ajout ultérieur d'une batterie de stockage, notamment Delong ou Leapton, sous réserve des compatibilités techniques du fabricant.", quantity: 0, unit: "u", unitPriceHt: 0, vatRate: 5.5, notice: true }
  ];
}

const SCTD_CGV_2026_TEXT = "CONDITIONS GÉNÉRALES DE VENTESCTD INDUSTRIES\n\nVente et installation de systèmes photovoltaïques, solutions de\nstockage d'énergie et équipements associés\n\nVersion 2026\n\nArticle 1 – Objet\nLes présentes Conditions Générales de Vente (CGV) définissent les droits et obligations de la société\nSCTD INDUSTRIES et de ses clients dans le cadre de la vente, de la fourniture, de la livraison, de\nl'installation, de la mise en service et, le cas échéant, de la maintenance des équipements proposés\npar la société.\nLes prestations concernent notamment :\n•installations photovoltaïques raccordées ou non au réseau ;\n•panneaux photovoltaïques ;\n•onduleurs hybrides ou réseau ;\n•batteries de stockage ;\n•systèmes de gestion énergétique ;\n•coffrets électriques AC/DC ;\n•structures de fixation ;\n•équipements électriques associés ;\n•prestations d'installation ;\n•prestations administratives liées aux projets photovoltaïques.\nLes présentes CGV s'appliquent à toute commande acceptée par le client.\nToute commande implique l'acceptation pleine et entière des présentes conditions générales.\n\nArticle 2 – Identification du vendeur\nSCTD INDUSTRIES\nSARL au capital de 1 000 €\nSiège social :\n699 Route des 4 Marronniers\n74800 Saint-Pierre-en-Faucigny\nSIREN : 453 864 829\nTVA intracommunautaire : FR67453864829\nTéléphone : 04 84 80 01 28\nCourriel : sctd.pro@gmail.com\nSite internet :\nwww.installationpanneausolaire.fr\nAssurance Responsabilité Civile Professionnelle et Décennale conformément à la réglementation\napplicable.\n\nArticle 3 – Champ d'application\nLes présentes conditions générales s'appliquent :\n•aux particuliers ;\n•aux professionnels ;\n•aux associations ;\n•aux collectivités.\nElles régissent l'ensemble des ventes de matériels, prestations de pose, prestations techniques et\nprestations administratives réalisées par SCTD INDUSTRIES.\nEn cas de contradiction entre les présentes CGV et des conditions particulières figurant au devis, les\nconditions particulières prévalent.\n\nArticle 4 – Formation du contrat\nToute étude technique, simulation de production ou devis est établi sur la base des informations\ncommuniquées par le client.\nLe contrat est réputé conclu lorsque :\n•le devis est signé par le client ;\n•la mention « Bon pour accord » est portée lorsque nécessaire ;\n•l'acompte prévu au devis est encaissé.\nAucune commande ne sera considérée comme définitive avant réunion de ces conditions, sauf\naccord écrit de SCTD INDUSTRIES.\nToute modification demandée par le client après signature pourra donner lieu :\n•à un devis complémentaire ;\n•à une révision des délais ;\n•à une révision du prix.\n\nArticle 5 – Étude technique\nLes études de faisabilité, simulations de production, calculs de rentabilité, estimations\nd'autoconsommation et économies d'énergie sont établis à partir :\n•des informations communiquées par le client ;\n•des données météorologiques disponibles ;\n•des logiciels de dimensionnement utilisés ;\n•des caractéristiques techniques des fabricants.\nCes estimations constituent une aide à la décision.\nElles ne constituent en aucun cas une garantie contractuelle de production, d'économie financière ou\nde rentabilité.\nLa production réelle dépend notamment :\n•des conditions météorologiques ;\n•de l'orientation ;\n•de l'inclinaison ;\n•des ombrages ;\n•de l'encrassement ;\n•des évolutions réglementaires ;\n•des habitudes de consommation du client.\n\nArticle 6 – Caractéristiques des matériels\nLes caractéristiques techniques présentées sur les devis, documentations commerciales ou\ncatalogues sont fournies à titre indicatif à partir des données communiquées par les fabricants.\nSCTD INDUSTRIES se réserve la possibilité de remplacer un équipement par un modèle équivalent ou\nsupérieur en cas :\n•d'arrêt de fabrication ;\n•d'évolution de gamme ;\n•de rupture d'approvisionnement ;\n•d'amélioration technique,\nà condition que les performances globales de l'installation ne soient pas diminuées et que cette\nsubstitution ne modifie pas de manière substantielle les caractéristiques essentielles du projet.\n\nArticle 7 – Prix\nLes prix figurant sur les devis sont exprimés en euros.\nIls comprennent uniquement les prestations et fournitures explicitement mentionnées au devis.\nSauf indication contraire, les prix comprennent :\n•la fourniture du matériel indiqué ;\n•les prestations de pose prévues ;\n•les consommables mentionnés ;\n•les essais et la mise en service ;\n•les prestations administratives expressément prévues.\nNe sont pas compris, sauf mention contraire :\n•travaux de maçonnerie ;\n•reprise de toiture ;\n•renforcement de charpente ;\n•remise aux normes de l'installation électrique existante ;\n•création de tranchées ;\n•location d'engins de levage spécifiques ;\n•prestations demandées après signature du devis.\n\nArticle 8 – Conditions de paiement\nLes modalités de paiement sont celles indiquées sur le devis accepté par le client.\nSauf stipulation contraire, les paiements sont répartis comme suit :\n•30 % d'acompte à la signature du devis afin de valider définitivement la commande et permettre\nl'approvisionnement du matériel.\n•50 % avant ou lors de la livraison du matériel sur le site du client.\n•20 % à l'achèvement des travaux, après mise en service de l'installation.\nPour les ventes de matériel sans prestation de pose, sauf mention contraire, le règlement est effectué\nà hauteur de :\n•50 % à la commande ;\n•50 % avant l'expédition du matériel.\nLes règlements peuvent être effectués par :\n•virement bancaire ;\n•chèque ;\n•tout autre moyen accepté par SCTD INDUSTRIES.\n\nArticle 9 – Retard de paiement\nToute somme non réglée à son échéance produira, de plein droit et sans mise en demeure préalable :\n•les intérêts de retard au taux légal majoré conformément aux dispositions du Code de commerce ;\n•le remboursement des frais engagés pour le recouvrement de la créance lorsque ceux-ci sont\njustifiés.\nEn cas de retard de paiement, SCTD INDUSTRIES pourra notamment :\n•suspendre l'exécution des travaux ;\n•suspendre les livraisons ;\n•différer la mise en service ;\n•conserver le matériel jusqu'au règlement complet des sommes dues lorsque celui-ci n'a pas encore\nété livré. Les garanties sont déclarées a la mise\n\nArticle 10 – Réserve de propriété\nConformément aux articles 2367 et suivants du Code civil, les matériels vendus demeurent la\npropriété exclusive de SCTD INDUSTRIES jusqu'au paiement intégral du prix, accessoires compris.\nLe transfert des risques intervient toutefois dès la livraison.\nLe client est responsable de la conservation du matériel dès sa réception.\nEn cas de non-paiement, SCTD INDUSTRIES pourra revendiquer la restitution des matériels dans les\nconditions prévues par la loi.\n\nArticle 11 – Livraison du matériel\nLorsque la livraison est prévue au devis, SCTD INDUSTRIES assure :\n•la préparation de commande ;\n•le contrôle du matériel ;\n•la palettisation ;\n•le conditionnement sécurisé ;\n•l'organisation du transport ;\n•la remise au transporteur.\nLa livraison est effectuée à l'adresse indiquée par le client.\nLe client ou son représentant s'engage à être présent lors de la livraison.\nÀ réception, le client doit vérifier :\n•le nombre de colis ;\n•l'état apparent des palettes ;\n•l'absence de détérioration visible.\nToute anomalie devra être portée immédiatement sur le bon de livraison du transporteur et confirmée\npar écrit conformément aux dispositions légales applicables.\nÀ défaut de réserves formulées dans les conditions requises, les marchandises seront réputées\nconformes.\n\nArticle 12 – Délais\nLes délais indiqués sur les devis sont donnés à titre indicatif.\nIls peuvent être modifiés notamment en cas :\n•d'intempéries ;\n•de rupture d'approvisionnement fabricant ;\n•de retard de livraison du transporteur ;\n•de difficultés techniques imprévues ;\n•de demandes complémentaires du client ;\n•de retard administratif indépendant de SCTD INDUSTRIES ;\n•de force majeure.\nCes événements ne pourront donner lieu à une demande d'annulation ou à une indemnisation, sauf\ndispositions légales contraires.\n\nArticle 13 – Réalisation des travaux\nLes travaux sont réalisés conformément :\n•au devis accepté ;\n•aux règles de l'art ;\n•aux prescriptions des fabricants ;\n•aux normes françaises applicables.\nLa prestation comprend uniquement les travaux prévus au devis.\nToute prestation supplémentaire fera l'objet :\n•d'un accord préalable du client ;\n•d'un devis complémentaire.\nSCTD INDUSTRIES se réserve la possibilité d'adapter certaines méthodes de pose lorsqu'elles\napparaissent nécessaires pour garantir la sécurité, la conformité ou la qualité de l'installation.\n\nArticle 14 – Conditions météorologiques\nLa sécurité des intervenants constitue une priorité.\nLes travaux pourront être reportés en cas de conditions météorologiques incompatibles avec une\nintervention en toiture, notamment :\n•pluie ;\n•neige ;\n•verglas ;\n•vent fort ;\n•orages ;\n•fortes chaleurs ;\n•toute autre situation présentant un risque pour les personnes ou les biens.\nCes reports n'ouvrent droit à aucune indemnisation.\n\nArticle 15 – Obligations du client\nLe client s'engage à :\n•permettre un accès libre et sécurisé au chantier ;\n•garantir l'accès aux installations électriques existantes ;\n•signaler toute difficulté particulière connue ;\n•informer SCTD INDUSTRIES de toute modification susceptible d'avoir une incidence sur les travaux.\nLe client garantit que :\n•la toiture est en état de recevoir l'installation ;\n•les ouvrages existants sont conformes aux règles de construction, sauf diagnostic contraire réalisé\ndans le cadre du devis.\nLorsque des défauts importants sont constatés au cours du chantier (charpente dégradée, couverture\ninstable, installation électrique dangereuse, infiltrations, etc.), SCTD INDUSTRIES pourra suspendre\nles travaux jusqu'à la réalisation des travaux correctifs nécessaires.\n\nArticle 16 – Travaux supplémentaires\nLes prestations non prévues au devis initial feront systématiquement l'objet :\n•d'une information préalable du client ;\n•d'un devis complémentaire ou d'un avenant.\nAucun travail supplémentaire ne sera réalisé sans l'accord du client, sauf en cas d'urgence pour\ngarantir la sécurité des personnes ou la préservation des biens.\n\nArticle 17 – Installation électrique existante\nLes installations photovoltaïques sont raccordées sur l'installation électrique existante du client.\nSauf mention contraire, le devis ne comprend pas :\n•la remise aux normes du tableau électrique ;\n•le remplacement d'appareillages existants ;\n•les travaux de mise en conformité imposés par l'état de l'installation.\nSi une non-conformité est constatée et empêche la réalisation de l'installation dans des conditions\nde sécurité satisfaisantes, SCTD INDUSTRIES pourra proposer un devis complémentaire de mise en\nconformité avant toute poursuite des travaux.\nArticle 18 – Démarches administratives\nLorsque cette prestation est prévue au devis, SCTD INDUSTRIES prend en charge les formalités\nadministratives nécessaires à la réalisation du projet, notamment :\n•constitution du dossier de Déclaration Préalable de Travaux ;\n•préparation des documents graphiques ;\n•dépôt du dossier en mairie ;\n•assistance administrative auprès des organismes compétents ;\n•constitution du dossier de raccordement lorsque cette prestation est prévue au devis.\nSCTD INDUSTRIES est tenue à une obligation de moyens.\nElle ne saurait être tenue responsable :\n•d'un refus de la mairie ;\n•d'un refus d'urbanisme ;\n•d'un refus du gestionnaire de réseau ;\n•des délais d'instruction administratifs ;\n•des modifications réglementaires indépendantes de sa volonté.\nLes délais d'obtention des autorisations administratives ne dépendent pas de SCTD INDUSTRIES.\n\nArticle 19 – TVA à taux réduit\nLorsque le client bénéficie d'un taux réduit de TVA, celui-ci déclare remplir les conditions prévues par\nla réglementation fiscale en vigueur.\nLe client remet à SCTD INDUSTRIES tous les documents justificatifs nécessaires avant la facturation\ndéfinitive.\nEn cas de remise en cause du taux réduit par l'administration fiscale en raison d'informations\ninexactes ou incomplètes fournies par le client, celui-ci supportera seul les conséquences\nfinancières de cette remise en cause.\n\nArticle 20 – Garanties constructeur\nLes matériels fournis bénéficient exclusivement des garanties commerciales proposées par leurs\nfabricants.\nLa durée de ces garanties varie selon les équipements.\nÀ titre indicatif :\n•panneaux photovoltaïques : selon les conditions du fabricant ;\n•onduleurs : selon les conditions du fabricant ;\n•batteries : selon les conditions du fabricant ;\n•structures de fixation : selon les conditions du fabricant.\nLes garanties constructeur couvrent exclusivement les défauts entrant dans le champ d'application\ndéfini par chaque fabricant.\nLes exclusions prévues par les fabricants demeurent applicables.\n\nArticle 21 – Enregistrement des garanties constructeur\nLorsque cette prestation est prévue au devis, SCTD INDUSTRIES procède à l'enregistrement des\néquipements auprès des fabricants.\nCet enregistrement est réalisé :\n•après mise en service de l'installation ;\n•après encaissement intégral du prix de l'installation.\nCertains fabricants exigent une facture totalement acquittée pour activer leurs garanties\ncommerciales.\nEn conséquence, l'enregistrement des garanties constructeur n'est réalisé qu'après paiement\nintégral.\nEn cas de non-paiement, SCTD INDUSTRIES suspendra les démarches d'enregistrement jusqu'au\nrèglement complet.\nSi le fabricant refuse ensuite l'enregistrement ou limite sa garantie du fait de cette absence de\nrèglement, SCTD INDUSTRIES ne pourra être tenue responsable.\nLes présentes dispositions ne font pas obstacle aux garanties légales applicables.\n\nArticle 22 – Garanties légales\nLes matériels vendus bénéficient des garanties légales prévues par le Code de la consommation et le\nCode civil lorsqu'elles sont applicables.\nCes garanties s'appliquent indépendamment des garanties commerciales proposées par les\nfabricants.\n\nArticle 23 – Estimation de production\nLes études de production photovoltaïque constituent une estimation réalisée à partir :\n•des données météorologiques disponibles ;\n•des logiciels de simulation ;\n•des caractéristiques du site.\nAucune garantie de rendement, de production annuelle, d'économie financière ou de rentabilité ne\npeut être accordée.\nLa production dépend notamment :\n•des conditions météorologiques ;\n•de l'entretien de l'installation ;\n•des ombrages ;\n•des évolutions réglementaires ;\n•des habitudes de consommation.\n\nArticle 24 – Batteries de stockage\nLorsque le devis ne comprend pas de batterie, l'installation peut néanmoins être conçue pour\npermettre une évolution future.\nLa compatibilité avec certaines batteries dépend :\n•des évolutions techniques des fabricants ;\n•des versions logicielles disponibles ;\n•des protocoles de communication ;\n•des conditions définies par les fabricants.\nSCTD INDUSTRIES ne garantit pas la compatibilité avec un équipement commercialisé\npostérieurement à l'installation.\n\nArticle 25 – Assistance technique\nPendant la durée des garanties commerciales, SCTD INDUSTRIES peut accompagner le client dans\nses démarches auprès des fabricants.\nToute intervention hors garantie pourra faire l'objet d'une facturation.\nLes frais de déplacement, de recherche de panne ou de remise en état non couverts par les garanties\npourront être facturés.\n\nArticle 26 – Limitation de responsabilité\nSCTD INDUSTRIES ne pourra être tenue responsable :\n•des coupures du réseau public ;\n•des défauts du réseau électrique existant ;\n•des dommages résultant d'une mauvaise utilisation des équipements ;\n•des interventions réalisées par un tiers ;\n•des modifications apportées à l'installation sans son accord ;\n•des pertes de production liées aux conditions météorologiques ;\n•des évolutions réglementaires impactant la rentabilité de l'installation ;\n•des défauts relevant exclusivement des fabricants.\n\nArticle 27 – Force majeure\nL'exécution du contrat pourra être suspendue en cas de force majeure au sens de l'article 1218 du\nCode civil.\nSont notamment considérés comme cas de force majeure :\n•catastrophes naturelles ;\n•incendies ;\n•pandémies ;\n•conflits sociaux ;\n•pénuries de matières premières ;\n•ruptures d'approvisionnement des fabricants ;\n•indisponibilité des transporteurs ;\n•décisions administratives empêchant temporairement l'exécution du contrat.\n\nArticle 28 – Réception des travaux\nÀ l'issue des travaux, SCTD INDUSTRIES procède avec le client à la réception de l'installation.\nCette réception permet notamment de vérifier :\n•le bon fonctionnement de l'installation ;\n•la conformité apparente des travaux réalisés ;\n•le paramétrage des équipements ;\n•le fonctionnement de l'application de supervision.\nLa remise en service de l'installation, l'explication de son fonctionnement et l'absence de réserves\nformulées par le client valent réception des travaux.\nToute réserve éventuelle devra être formulée par écrit lors de cette réception.\nLes réserves seront levées dans un délai compatible avec leur nature et les contraintes techniques.\n\nArticle 29 – Service après-vente\nPendant la durée des garanties, SCTD INDUSTRIES accompagne le client dans la gestion des\néventuels dysfonctionnements.\nToute demande d'intervention devra être adressée :\n•par courrier électronique ;\n•ou par téléphone.\nAvant toute intervention sur site, SCTD INDUSTRIES pourra demander :\n•des photographies ;\n•des captures d'écran de l'application ;\n•les éventuels codes défaut affichés par l'onduleur.\nLorsque le dysfonctionnement relève d'un mauvais usage ou d'une intervention extérieure, les frais\npourront être facturés au client.\n\nArticle 30 – Droit de rétractation\nConformément aux dispositions du Code de la consommation, le client consommateur dispose d'un\ndélai de quatorze (14) jours calendaires pour exercer son droit de rétractation lorsque celui-ci est\napplicable.\nLe délai court à compter de la signature du devis.\nLe droit de rétractation s'exerce au moyen d'une déclaration dénuée d'ambiguïté ou du formulaire\nremis avec le devis.\nLorsque le client demande expressément l'exécution des prestations avant l'expiration du délai de\nrétractation, il reconnaît que les prestations déjà exécutées pourront lui être facturées conformément\naux dispositions légales.\nLe droit de rétractation ne s'applique pas dans les cas prévus par le Code de la consommation,\nnotamment lorsque les équipements ont été spécialement commandés ou configurés pour répondre\naux besoins du client, dans les limites prévues par la loi.\n\nArticle 31 – Protection des données personnelles (RGPD)\nLes informations recueillies auprès du client sont nécessaires :\n•à l'établissement du devis ;\n•à l'exécution du contrat ;\n•aux démarches administratives prévues ;\n•au service après-vente.\nCes données sont traitées conformément au Règlement Général sur la Protection des Données\n(RGPD) et à la législation française applicable.\nLe client dispose des droits suivants :\n•droit d'accès ;\n•droit de rectification ;\n•droit d'effacement ;\n•droit à la limitation du traitement ;\n•droit d'opposition lorsque celui-ci est applicable.\nToute demande peut être adressée à :\nSCTD INDUSTRIES\n699 Route des 4 Marronniers\n74800 Saint-Pierre-en-Faucigny\nou par courriel :\nsctd.pro@gmail.com\n\nArticle 32 – Propriété intellectuelle\nLes études techniques, plans, schémas électriques, implantations, simulations de production,\ncalculs de dimensionnement et tous documents réalisés par SCTD INDUSTRIES demeurent sa\npropriété intellectuelle.\nIls ne peuvent être :\n•reproduits ;\n•communiqués ;\n•transmis à un tiers ;\n•utilisés pour faire réaliser les travaux par une autre entreprise,\nsans l'accord écrit préalable de SCTD INDUSTRIES.\nEn cas de refus du devis, l'étude demeure la propriété exclusive de SCTD INDUSTRIES.\n\nArticle 33 – Assurance\nSCTD INDUSTRIES déclare être titulaire des assurances professionnelles nécessaires à l'exercice de\nson activité, notamment :\n•Responsabilité Civile Professionnelle ;\n•Assurance Décennale lorsque celle-ci est applicable.\nLes attestations pourront être communiquées au client sur simple demande.\n\nArticle 34 – Résiliation du contrat\nEn cas de manquement grave de l'une des parties à ses obligations contractuelles, l'autre partie\npourra résilier le contrat après mise en demeure restée sans effet pendant un délai raisonnable.\nLorsque la résiliation intervient à la demande du client après commande du matériel ou début\nd'exécution des prestations, SCTD INDUSTRIES pourra demander le remboursement des frais\nengagés et des prestations déjà réalisées, dans les conditions prévues par la loi et le contrat.\n\nArticle 35 – Médiation de la consommation\nEn cas de litige, le client consommateur est invité à contacter en priorité SCTD INDUSTRIES afin de\nrechercher une solution amiable.\nÀ défaut d'accord, il pourra recourir gratuitement à un médiateur de la consommation conformément\naux articles L.611-1 et suivants du Code de la consommation.\nLes coordonnées du médiateur compétent seront communiquées sur simple demande ou\nmentionnées sur les documents commerciaux lorsque la réglementation l'impose.\n\nArticle 36 – Droit applicable\nLes présentes Conditions Générales de Vente sont régies par le droit français.\nElles sont rédigées en langue française.\nEn cas de traduction, seule la version française fera foi.\n\nArticle 37 – Attribution de compétence\nEn cas de différend relatif à l'interprétation ou à l'exécution du contrat, les parties rechercheront en\npriorité une solution amiable.\nÀ défaut d'accord :\n•le consommateur pourra saisir la juridiction territorialement compétente conformément aux règles\nprévues par le Code de la consommation et le Code de procédure civile ;\n•pour les litiges entre professionnels, compétence expresse est attribuée au Tribunal de commerce\nd'Annecy, sauf disposition légale impérative contraire.\n\nBORDEREAU DE RÉTRACTATION\n(À compléter uniquement si vous souhaitez exercer votre droit de rétractation.)\nÀ retourner à :\nSCTD INDUSTRIES\n699 Route des 4 Marronniers\n74800 Saint-Pierre-en-Faucigny\nsctd.pro@gmail.com\n\nJe soussigné(e) :\nNom : .................................................................................\nPrénom : ............................................................................\nAdresse : ............................................................................\n.................................................................................................\nvous notifie par la présente ma rétractation concernant le devis suivant :\nN° du devis : .................................................................\nDate de signature : ......... / ......... / .........\nAdresse des travaux :\n.................................................................................................\n.................................................................................................\nJe souhaite exercer mon droit de rétractation conformément aux dispositions du Code de la\nconsommation.\nFait à : ......................................................\nLe : ......... / ......... / .........\nSignature du client\n(Précédée de la mention « Bon pour rétractation »)\nSignature :";

function syncQuoteItemsWithLayout(quote) {
  const panels = usePanelV41Engine()
    ? getOfficialPanelCountV41()
    : Math.max(0, Number(getLayoutCaptureTarget().panelCount) || 0);
  const defaults = getQuoteDefaultItems(panels);
  if (!Array.isArray(quote.items) || quote.templateVersion !== "SCTD-5125-2026") {
    quote.items = defaults;
    quote.templateVersion = "SCTD-5125-2026";
  } else {
    const extraItems = quote.items.slice(defaults.length).map((item, extraIndex) => {
      const normalized = item && typeof item === "object" ? { ...item } : {};
      normalized.code = Number.isFinite(Number(normalized.code))
        ? Number(normalized.code)
        : defaults.length + extraIndex + 1;
      normalized.designation = String(normalized.designation || "Ligne supplementaire");
      normalized.description = String(normalized.description || "");
      normalized.unit = String(normalized.unit || "u");
      normalized.quantity = Number.isFinite(Number(normalized.quantity)) ? Number(normalized.quantity) : 1;
      normalized.unitPriceHt = Number.isFinite(Number(normalized.unitPriceHt)) ? Number(normalized.unitPriceHt) : 0;
      normalized.vatRate = Number.isFinite(Number(normalized.vatRate)) ? Number(normalized.vatRate) : Number(quote.defaultVatRate ?? 5.5);
      normalized.notice = normalized.notice === true;
      normalized.autoQuantity = normalized.autoQuantity === true;
      return normalized;
    });

    defaults.forEach((defaultItem, index) => {
      const item = quote.items[index] || defaultItem;
      item.code = defaultItem.code;
      item.designation = defaultItem.designation;
      item.description = defaultItem.description;
      item.unit = defaultItem.unit;
      item.notice = defaultItem.notice === true;
      item.autoQuantity = defaultItem.autoQuantity === true;
      if (defaultItem.autoQuantity) item.quantity = panels;
      if (!Number.isFinite(Number(item.unitPriceHt))) item.unitPriceHt = defaultItem.unitPriceHt;
      if (!Number.isFinite(Number(item.vatRate))) item.vatRate = defaultItem.vatRate;
      quote.items[index] = item;
    });
    quote.items = quote.items.slice(0, defaults.length).concat(extraItems);
  }
  quote.panelCount = panels;
  quote.powerKwc = panels * 0.5;
  return quote;
}

function ensureQuoteState() {
  applicationState.quote = applicationState.quote || window.__CURRENT_QUOTE__ || null;
  if (!applicationState.quote) {
    applicationState.quote = {
      id: `quote-${Date.now()}`,
      reference: `SCTD-${String(Date.now()).slice(-4)}`,
      status: "draft",
      date: new Date().toISOString().slice(0,10),
      validityDays: 30,
      items: [],
      totals: {}
    };
  }
  syncQuoteItemsWithLayout(applicationState.quote);
  window.__CURRENT_QUOTE__ = applicationState.quote;
  return applicationState.quote;
}

function calculateQuoteTotals(quote) {
  let totalHt = 0, totalVat = 0;
  quote.items.forEach(item => {
    const ht = Math.max(0, Number(item.quantity)||0) * Math.max(0, Number(item.unitPriceHt)||0);
    totalHt += ht;
    totalVat += ht * (Math.max(0, Number(item.vatRate)||0)/100);
  });
  quote.totals = { totalHt, totalVat, totalTtc: totalHt + totalVat, netPayableTtc: totalHt + totalVat };
  return quote.totals;
}

function formatDateFr(dateValue) {
  const date = new Date(`${dateValue}T12:00:00`);
  return Number.isNaN(date.getTime()) ? dateValue : date.toLocaleDateString("fr-FR");
}

function getQuoteValidityDate(quote) {
  const date = new Date(`${quote.date}T12:00:00`);
  date.setDate(date.getDate() + (Number(quote.validityDays) || 30));
  return date.toLocaleDateString("fr-FR");
}

function renderCgvHtml() {
  return SCTD_CGV_2026_TEXT.split(/\n\n+/).map(block => {
    const safe = block.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
    const isTitle = /^Article \d+|^BORDEREAU DE RÉTRACTATION|^CONDITIONS GÉNÉRALES/.test(block);
    return isTitle ? `<h4>${safe.replace(/\n/g,"<br>")}</h4>` : `<p>${safe.replace(/\n/g,"<br>")}</p>`;
  }).join("");
}

function renderQuotePage() {
  const root = document.getElementById("quote-page");
  if (!root) return;
  const quote = ensureQuoteState();
  const client = ensureClientState();
  const persistence = ensureCrmPersistenceState();
  calculateQuoteTotals(quote);
  const clientName = [client.firstName,client.lastName].filter(Boolean).join(' ') || 'Client non renseigné';
  const clientAddress = buildClientDisplayAddress(client)
    || getClientProjectAddress()
    || "Adresse non renseignée";
  const deposit30 = quote.totals.totalTtc * 0.30;
  const deposit50 = quote.totals.totalTtc * 0.50;
  const deposit20 = quote.totals.totalTtc * 0.20;
  const officialLogoUrl = getOfficialLogoUrl();
  const quoteStateLabel = persistence.quoteStatus === "validated"
    ? "Validé"
    : (persistence.quoteId ? (persistence.quoteDirty ? "Modifié depuis la dernière sauvegarde" : "Brouillon enregistré") : "Non enregistré");
  root.innerHTML = `
    <section class="quote-builder quote-document">
      <header class="quote-document-header">
        <div class="quote-company"><strong>SCTD INDUSTRIES</strong><br>699 Route des 4 Marronniers<br>74800 Saint-Pierre-en-Faucigny<br>TVA N° FR67453864829<br>SIREN : 453864829<br>BIC : CCBPFRPPGRE<br>IBAN : FR7616807000413816542321882</div>
        <div class="quote-logo-wrap">
          <img class="official-logo official-logo--quote" src="${officialLogoUrl}" alt="Logo officiel SCTD" onerror="this.hidden=true;this.nextElementSibling.hidden=false;">
          <div class="quote-logo-word" hidden>sctd<small>INDUSTRIES</small></div>
        </div>
      </header>
      <section class="quote-document-meta">
        <div class="quote-client-box"><strong>${clientName}</strong><br>${clientAddress}<br>${client.phone || ''}<br>${client.email || ''}</div>
        <div class="quote-title-box"><h2>Devis</h2><label>N° <input id="quote-reference" value="${quote.reference}"></label><label>En date du : <input id="quote-date" type="date" value="${quote.date}"></label><p>Valable jusqu'au : ${getQuoteValidityDate(quote)}</p></div>
      </section>
      <section class="quote-panel-summary"><strong>${quote.panelCount} panneaux JINKO 500 Wc</strong><span>Puissance totale : ${quote.powerKwc.toLocaleString('fr-FR',{minimumFractionDigits:2,maximumFractionDigits:2})} kWc</span><span>Mise à jour automatique depuis le calepinage</span></section>
      <section class="quote-vat-toolbar"><label>Taux de TVA par défaut <select id="quote-default-vat"><option value="5.5" ${Number(quote.defaultVatRate ?? 5.5)===5.5?'selected':''}>5,5 %</option><option value="10" ${Number(quote.defaultVatRate)===10?'selected':''}>10 %</option><option value="20" ${Number(quote.defaultVatRate)===20?'selected':''}>20 %</option></select></label><button id="quote-apply-vat" type="button" class="secondary-action">Appliquer à toutes les lignes</button><button id="quote-add-line" class="secondary-action" type="button">Ajouter une ligne</button><small>Le taux reste modifiable ligne par ligne dans le tableau.</small></section>
      <section class="quote-card quote-lines-card">
        <table class="quote-table quote-official-table"><thead><tr><th>N°</th><th>DÉSIGNATION</th><th>QTÉ</th><th>U.</th><th>PRIX U.</th><th>TVA</th><th>TOTAL HT</th></tr></thead>
        <tbody id="quote-items-body">${quote.items.map((item,i)=>`<tr data-i="${i}" class="${item.notice?'quote-notice-row':''}"><td>${item.code}</td><td><strong>${item.designation}</strong><textarea rows="4" data-field="description">${item.description}</textarea></td><td><input type="number" min="0" step="1" data-field="quantity" value="${item.quantity}" ${item.autoQuantity?'readonly title="Quantité synchronisée avec le calepinage"':''}></td><td>${item.unit}</td><td><input type="number" min="0" step="0.01" data-field="unitPriceHt" value="${item.unitPriceHt}"></td><td><input type="number" min="0" step="0.1" data-field="vatRate" value="${item.vatRate}"></td><td>${formatEuro(item.quantity*item.unitPriceHt)}</td></tr>`).join('')}</tbody></table>
      </section>
      <section class="quote-payment-and-total">
        <div class="quote-payment"><h3>Conditions de paiement</h3><p>30 % à la signature : <strong>${formatEuro(deposit30)} TTC</strong></p><p>50 % à la livraison du matériel : <strong>${formatEuro(deposit50)} TTC</strong></p><p>20 % en fin de pose : <strong>${formatEuro(deposit20)} TTC</strong></p><p>Moyens acceptés : chèque ou virement bancaire.</p></div>
        <div class="quote-final-totals"><p>Total net HT <strong>${formatEuro(quote.totals.totalHt)}</strong></p><p>TVA <strong>${formatEuro(quote.totals.totalVat)}</strong></p><p>Total TTC <strong>${formatEuro(quote.totals.totalTtc)}</strong></p><div>NET À PAYER <strong>${formatEuro(quote.totals.totalTtc)}</strong></div></div>
      </section>
      <section class="quote-signatures"><div><strong>Pour l'entreprise</strong><div class="signature-box signature-box-company"><div class="signature-company-name">SCTD INDUSTRIES</div><div class="signature-company-mark">Signature generique</div><div class="signature-company-stamp">TAMPON SCTD</div></div></div><div><strong>Pour le client</strong><div class="signature-box">Acceptation du devis sans réserve, bon pour accord<br><br>...... / ...... / ............</div></div></section>
      <section class="quote-notes"><strong>Notes</strong><p>1 - Pour les TVA à 5,5 % ou 10 %, justificatif fiscal obligatoire.</p><p>2 - Délai entre commande et installation : moyenne 2 à 4 mois.</p></section>
      <section class="quote-warranty-box" aria-label="Garanties et assistance">
        <h3>Garanties et assistance</h3>
        <ul>
          <li>Garantie panneaux : 25 ans</li>
          <li>Garantie performance : 25 ans a 89.4% et 30 ans a 87.4%</li>
          <li>Garantie onduleur : 10 ans</li>
          <li>Garantie batterie : 10 ans</li>
          <li>Garantie pose : 10 ans</li>
          <li>Assistance : 04 84 80 01 28 du lundi au samedi de 7h a 20h</li>
        </ul>
      </section>
      <section class="quote-save-status" aria-live="polite">
        <strong>État du devis :</strong> <span id="quote-save-state-label">${quoteStateLabel}</span>
        <small id="quote-save-state-meta">${persistence.quoteSavedAt ? `Dernière sauvegarde: ${formatDateTimeFr(persistence.quoteSavedAt)}` : "Aucune sauvegarde backend"}</small>
      </section>
      <div class="study-actions">
        <button id="quote-save" class="secondary-action" type="button">Enregistrer le devis</button>
        <button id="quote-validate" class="primary-action" type="button">Enregistrer et valider le devis</button>
        <button id="quote-duplicate" class="secondary-action" type="button">Dupliquer</button>
        <button id="quote-history" class="secondary-action" type="button">Historique</button>
        <button id="quote-print" class="secondary-action" type="button">Télécharger PDF</button>
      </div>
      <p id="quote-save-error" class="client-address-status" aria-live="polite"></p>
    </section>`;

  const refresh = () => { calculateQuoteTotals(quote); renderQuotePage(); };
  root.querySelectorAll('#quote-items-body tr').forEach(row => {
    const i=Number(row.dataset.i);
    row.querySelectorAll('[data-field]').forEach(input=>input.addEventListener('change',()=>{
      const field=input.dataset.field;
      quote.items[i][field] = field==='description' ? input.value : Number(input.value);
      markQuoteDirty();
      calculateQuoteTotals(quote); renderQuotePage();
    }));
  });
  root.querySelector('#quote-reference')?.addEventListener('change',e=>{ quote.reference=e.target.value; markQuoteDirty(); persistProjectState(); });
  root.querySelector('#quote-date')?.addEventListener('change',e=>{quote.date=e.target.value; markQuoteDirty(); renderQuotePage();});
  root.querySelector('#quote-default-vat')?.addEventListener('change',e=>{quote.defaultVatRate=Number(e.target.value)||5.5; markQuoteDirty(); persistProjectState();});
  root.querySelector('#quote-apply-vat')?.addEventListener('click',()=>{ const rate=Number(root.querySelector('#quote-default-vat')?.value)||5.5; quote.defaultVatRate=rate; quote.items.forEach(item=>item.vatRate=rate); markQuoteDirty(); calculateQuoteTotals(quote); persistProjectState(); renderQuotePage(); });
  root.querySelector('#quote-add-line')?.addEventListener('click',()=>{
    const nextCode = quote.items.reduce((maxCode, item) => {
      const code = Number(item?.code);
      return Number.isFinite(code) ? Math.max(maxCode, code) : maxCode;
    }, 0) + 1;
    quote.items.push({
      code: nextCode,
      designation: "Nouvelle ligne",
      description: "",
      quantity: 1,
      unit: "u",
      unitPriceHt: 0,
      vatRate: Number(quote.defaultVatRate ?? 5.5),
      notice: false,
      autoQuantity: false
    });
    markQuoteDirty();
    calculateQuoteTotals(quote);
    persistProjectState();
    renderQuotePage();
  });

  const setQuoteError = (message = "") => {
    const errorNode = root.querySelector("#quote-save-error");
    if (errorNode) {
      errorNode.textContent = message;
      errorNode.dataset.statusType = message ? "error" : "info";
    }
  };

  const runQuoteAction = async (buttonId, action) => {
    const target = root.querySelector(buttonId);
    if (!target) {
      return;
    }
    const buttons = root.querySelectorAll("#quote-save, #quote-validate, #quote-duplicate, #quote-history, #quote-print");
    buttons.forEach((button) => { button.disabled = true; });
    setQuoteError("");
    try {
      await action();
    } catch (error) {
      setQuoteError(error instanceof Error ? error.message : "Erreur de sauvegarde du devis.");
    } finally {
      buttons.forEach((button) => { button.disabled = false; });
    }
  };

  root.querySelector('#quote-save')?.addEventListener('click',()=>runQuoteAction('#quote-save', async () => {
    quote.status='draft';
    calculateQuoteTotals(quote);
    await saveQuoteToBackend({ validate: false });
    persistProjectState();
    window.dispatchEvent(new CustomEvent('quotes:data-changed', {
      detail: { source: 'quote-page', action: 'saved' }
    }));
    window.dispatchEvent(new CustomEvent('quote:updated'));
    renderQuotePage();
  }));

  root.querySelector('#quote-validate')?.addEventListener('click',()=>runQuoteAction('#quote-validate', async () => {
    quote.status='validated';
    calculateQuoteTotals(quote);
    const result = await saveQuoteToBackend({ validate: true });
    window.__VALIDATED_QUOTE__=quote;
    syncInstallationCostFromQuote();
    persistProjectState();
    window.dispatchEvent(new CustomEvent('quotes:data-changed', {
      detail: { source: 'quote-page', action: 'validated' }
    }));
    window.dispatchEvent(new CustomEvent('quote:validated'));
    setQuoteError(`Devis ${result.quote.quoteNumber} V${result.quote.quoteVersion} validé.`);
    renderQuotePage();
    showApplicationPage('financial-data-page');
  }));

  root.querySelector('#quote-duplicate')?.addEventListener('click',()=>runQuoteAction('#quote-duplicate', async () => {
    const next = JSON.parse(JSON.stringify(quote));
    next.reference = `${quote.reference || "DEV"}-COPIE`;
    next.status = "draft";
    next.id = null;
    next.version = Number(ensureCrmPersistenceState().quoteVersion || 0) + 1;
    applicationState.quote = next;
    markQuoteDirty();
    persistProjectState();
    renderQuotePage();
  }));

  root.querySelector('#quote-history')?.addEventListener('click',()=>runQuoteAction('#quote-history', async () => {
    const persistence = ensureCrmPersistenceState();
    if (!persistence.projectId) {
      throw new Error("Projet non enregistré.");
    }
    const statePayload = await apiRequestJson(`/api/internal/projects/${encodeURIComponent(persistence.projectId)}/state`);
    const history = Array.isArray(statePayload?.state?.quotation?.savedQuotes) ? statePayload.state.quotation.savedQuotes : [];
    const lines = history
      .sort((a, b) => Number(b.quoteVersion || 0) - Number(a.quoteVersion || 0))
      .map((row) => `${row.quoteNumber || "DEV"} - V${row.quoteVersion || 1} - ${row.status || "draft"} - ${formatEuro(row?.totals?.totalTtc || 0)} - ${formatDateTimeFr(row.updatedAt)}`);
    window.alert(lines.length ? lines.join("\n") : "Aucun historique devis enregistré.");
  }));

  root.querySelector('#quote-print')?.addEventListener('click',()=>runQuoteAction('#quote-print', async () => {
    renderQuotePage();
    window.print();
  }));
}

function buildQuoteFromSavedRecord(savedQuote) {
  const items = Array.isArray(savedQuote?.rawQuote?.items)
    ? savedQuote.rawQuote.items
    : (Array.isArray(savedQuote?.items) ? savedQuote.items : []);

  return {
    id: savedQuote.quoteId,
    reference: savedQuote.quoteNumber,
    status: String(savedQuote.statusRaw || "draft").toLowerCase(),
    date: savedQuote.rawQuote?.date || new Date().toISOString().slice(0, 10),
    validityDays: Number(savedQuote.rawQuote?.validityDays || 30),
    items: items.map((item, index) => ({
      code: Number(item.code || index + 1),
      designation: String(item.designation || "Ligne devis"),
      description: String(item.description || ""),
      quantity: Number(item.quantity || 0),
      unit: String(item.unit || "u"),
      unitPriceHt: Number(item.unitPriceHt || 0),
      vatRate: Number(item.vatRate || 0),
      notice: item.notice === true,
      autoQuantity: item.autoQuantity === true
    })),
    totals: {
      totalHt: Number(savedQuote.totalHt || 0),
      totalVat: Number(savedQuote.totalVat || 0),
      totalTtc: Number(savedQuote.totalTtc || 0)
    },
    panelCount: Number(savedQuote.panelCount || 0),
    powerKwc: Number(savedQuote.powerKwc || 0),
    version: Number(savedQuote.quoteVersion || 1),
    validatedAt: savedQuote.rawQuote?.validatedAt || null,
    createdAt: savedQuote.rawQuote?.createdAt || null,
    updatedAt: savedQuote.rawQuote?.updatedAt || null,
    defaultVatRate: Number(savedQuote.rawQuote?.defaultVatRate || 5.5)
  };
}

function applySavedQuoteToState(savedQuote, { duplicate = false } = {}) {
  const persistence = ensureCrmPersistenceState();
  const quote = buildQuoteFromSavedRecord(savedQuote);

  persistence.clientId = savedQuote.clientId || persistence.clientId;
  persistence.projectId = savedQuote.projectId || persistence.projectId;
  persistence.quoteId = duplicate ? null : savedQuote.quoteId;
  persistence.quoteNumber = duplicate ? `${savedQuote.quoteNumber}-COPIE` : savedQuote.quoteNumber;
  persistence.quoteVersion = duplicate ? Number(savedQuote.quoteVersion || 1) + 1 : Number(savedQuote.quoteVersion || 1);
  persistence.quoteStatus = duplicate ? "draft" : String(savedQuote.statusRaw || "draft").toLowerCase();
  persistence.quoteDirty = duplicate;

  if (duplicate) {
    quote.id = null;
    quote.reference = `${savedQuote.quoteNumber}-COPIE`;
    quote.version = Number(savedQuote.quoteVersion || 1) + 1;
    quote.status = "draft";
    quote.validatedAt = null;
  }

  applicationState.quote = quote;
  if (!applicationState.project || typeof applicationState.project !== "object") {
    applicationState.project = {};
  }
  applicationState.project.id = persistence.projectId || applicationState.project.id || getCurrentProjectId();
  calculateQuoteTotals(applicationState.quote);
  persistProjectState();
}

async function openSavedQuoteInEditor(savedQuote, { duplicate = false } = {}) {
  applySavedQuoteToState(savedQuote, { duplicate });
  renderQuotePage();
  showApplicationPage("quote-page");
}

async function useSavedQuoteForDp(savedQuote) {
  if (!savedQuote?.quoteId) {
    throw new Error("Devis non enregistre: quoteId manquant.");
  }
  if (!savedQuote?.clientId || !savedQuote?.projectId) {
    throw new Error("Liaison client/projet manquante pour ce devis.");
  }
  if (!Number(savedQuote?.quoteVersion)) {
    throw new Error("Version devis absente.");
  }

  mountDpMairieWorkspaceV1();
  showApplicationPage("dp-mairie-page");

  const result = await dpMairieWorkspace?.preselectQuoteSelection?.({
    clientId: savedQuote.clientId,
    projectId: savedQuote.projectId,
    quoteId: savedQuote.quoteId,
    quoteVersion: savedQuote.quoteVersion
  });

  if (!result?.ok) {
    throw new Error(result?.message || "Impossible de preselectionner le devis dans DP Mairie.");
  }
}

function buildStudyMonthlyChart(monthlyValues = []) {
  const values = Array.from({ length: 12 }, (_, index) => Math.max(0, Number(monthlyValues[index]) || 0));
  const labels = ["Jan", "Fév", "Mar", "Avr", "Mai", "Juin", "Juil", "Août", "Sep", "Oct", "Nov", "Déc"];
  const max = Math.max(...values, 1);
  return `<div class="study-monthly-chart">${values.map((value, index) => `
    <div class="study-month-column">
      <span class="study-month-value">${Math.round(value).toLocaleString("fr-FR")}</span>
      <div class="study-month-bar" style="height:${Math.max(4, (value / max) * 150)}px"></div>
      <span>${labels[index]}</span>
    </div>`).join("")}</div>`;
}

function getProjectProductionSummary() {
  const totals = applicationState.production?.totals || {};
  return {
    panelCount: Number(totals.panelCount) || getLayoutCaptureTarget().panelCount || 0,
    installedPowerKwp: Number(totals.installedPowerKwp) || 0,
    annualProductionKwh: Number(totals.annualProductionKwh) || 0,
    monthlyProductionKwh: Array.isArray(totals.monthlyProductionKwh)
      ? totals.monthlyProductionKwh
      : Array(12).fill(0),
    roofCount: Number(totals.roofCount) || getLayoutCaptureTarget().roofCount || 0
  };
}

function getStudyRepresentativeRoofMeta() {
  const productionRoofs = Array.isArray(applicationState.production?.roofs)
    ? applicationState.production.roofs
    : [];

  const productionCandidate = productionRoofs.find((roof) =>
    Number.isFinite(Number(roof?.azimuthDeg)) || Number.isFinite(Number(roof?.tiltDeg))
  );

  if (productionCandidate) {
    return {
      azimuthDeg: Number.isFinite(Number(productionCandidate.azimuthDeg))
        ? Number(productionCandidate.azimuthDeg)
        : null,
      tiltDeg: Number.isFinite(Number(productionCandidate.tiltDeg))
        ? Number(productionCandidate.tiltDeg)
        : null
    };
  }

  const validatedRoofCandidate = getValidatedRoofs().find((roof) =>
    Number.isFinite(Number(roof?.azimuthDeg)) || Number.isFinite(Number(roof?.tiltDeg))
  );

  return {
    azimuthDeg: Number.isFinite(Number(validatedRoofCandidate?.azimuthDeg))
      ? Number(validatedRoofCandidate.azimuthDeg)
      : null,
    tiltDeg: Number.isFinite(Number(validatedRoofCandidate?.tiltDeg))
      ? Number(validatedRoofCandidate.tiltDeg)
      : null
  };
}

function formatStudyOrientationLabel(azimuthDeg) {
  if (!Number.isFinite(Number(azimuthDeg))) {
    return "-";
  }

  const normalized = normalizeAzimuthDeg(azimuthDeg);
  if (!Number.isFinite(Number(normalized))) {
    return "-";
  }

  return `${Math.round(normalized)}° — ${azimuthToCardinalLabel(normalized)}`;
}

function formatStudyTiltLabel(tiltDeg) {
  if (!Number.isFinite(Number(tiltDeg))) {
    return "-";
  }

  return `${Math.round(Number(tiltDeg))}°`;
}

function buildEnergyFlowDiagram(prod = {}, fin = {}) {
  const annual = Math.round(Number(prod.annualProductionKwh || prod.totalAnnualProductionKwh || 0));
  const selfRate = Math.max(0, Math.min(100, Number(fin.selfConsumptionRatePercent || 0)));
  const used = Math.round(annual * selfRate / 100);
  const exported = Math.max(0, annual - used);
  return `<div class="study-energy-flow">
    <div class="flow-node flow-source"><strong>Photovoltaïque</strong><span>${annual.toLocaleString("fr-FR")} kWh/an</span></div>
    <div class="flow-arrow">→</div>
    <div class="flow-stack"><div class="flow-node"><strong>Foyer</strong><span>${used.toLocaleString("fr-FR")} kWh/an</span></div><div class="flow-node"><strong>Énergie non consommée sur place</strong><span>${exported.toLocaleString("fr-FR")} kWh/an</span></div></div>
  </div>`;
}

function renderStudyReportPage() {
  const root = document.getElementById("report-page");
  if (!root) return;
  ensureRendererLayoutStateV1();
  syncSingleLineDiagramDirtyStateV1();
  const diagramState = ensureSingleLineDiagramStateV1(applicationState.layoutState);
  const client = ensureClientState();
  const quote = ensureQuoteState();
  calculateQuoteTotals(quote);
  const prod = getProjectProductionSummary();
  const fin = applicationState.profitability?.summary || {};
  const target = getLayoutCaptureTarget();
  const capture = getCurrentStudyImageV1();
  const image = capture?.dataUrl || "";
  const panelCount = Number(target.panelCount || quote.panelCount || 0);
  const powerKwc = panelCount * 0.5;
  const annual = Math.round(Number(prod.annualProductionKwh || 0));
  const monthly = prod.monthlyProductionKwh || [];
  const specificYield = powerKwc > 0 ? Math.round(annual / powerKwc) : 0;
  const clientName = [client.firstName, client.lastName].filter(Boolean).join(" ") || "Client";
  const address = client.address || applicationState.project?.address || "Adresse non renseignée";
  const co2Tonnes = annual * 0.000055;
  const trees = Math.round(co2Tonnes * 40);
  const roofMeta = getStudyRepresentativeRoofMeta();
  const orientationLabel = formatStudyOrientationLabel(roofMeta.azimuthDeg);
  const tiltLabel = formatStudyTiltLabel(roofMeta.tiltDeg);
  const officialLogoUrl = getOfficialLogoUrl();
  const singleLineCardHtml = renderSingleLineDiagramCardHtmlV1();
  const includeElectricalDiagramInReport = applicationState.layoutState?.reportOptions?.electricalDiagram === true;
  const electricalDiagramSectionHtml = includeElectricalDiagramInReport
    ? `<section class="study-page"><h3>10. Schéma unifilaire électrique</h3>${diagramState.pngDataUrl ? `<figure class="study-layout-figure"><img class="layout-preview-v41" src="${diagramState.pngDataUrl}" alt="Schéma unifilaire électrique"><figcaption>Schéma unifilaire généré automatiquement depuis les données projet</figcaption></figure>` : '<div class="study-image-missing">Le schéma unifilaire sera généré automatiquement lors de l’export PDF global.</div>'}</section>`
    : "";
  const components = quote.items.filter(item => !item.notice).map((item, i) => `<tr><td>${i + 1}</td><td><strong>${item.designation}</strong><br><small>${item.description || ""}</small></td><td>${item.quantity}</td></tr>`).join("");
  root.innerHTML = `<section class="study-report complete-study-report">
    <header class="study-cover"><img class="official-logo official-logo--study-cover" src="${officialLogoUrl}" alt="Logo officiel SCTD" onerror="this.hidden=true;"><small>SCTD INDUSTRIES — 23 ans d’expérience</small><h2>Étude photovoltaïque personnalisée</h2><p><strong>${clientName}</strong><br>${address}</p><p>Référence ${quote.reference} — ${formatDateFr(quote.date)}</p><div class="study-cover-badge">Dimensionnement • Production • Rentabilité • Offre commerciale</div></header>
    ${singleLineCardHtml}
    <section class="study-page"><h3>1. Synthèse du projet</h3><div class="study-kpi-grid"><div class="study-kpi">Puissance installée<strong>${powerKwc.toFixed(2).replace(".", ",")} kWc</strong></div><div class="study-kpi">Panneaux Jinko 500 Wc<strong>${panelCount}</strong></div><div class="study-kpi">Production annuelle<strong>${annual.toLocaleString("fr-FR")} kWh</strong></div><div class="study-kpi">Productible spécifique<strong>${specificYield.toLocaleString("fr-FR")} kWh/kWc</strong></div></div><p class="study-disclaimer">Estimation indicative et non contractuelle, établie à partir du calepinage, de l’orientation, de la pente et des hypothèses de pertes du projet.</p></section>
    <section class="study-page study-layout-page"><h3>2. Vue de l’implantation photovoltaïque</h3>${image ? `<figure class="study-layout-figure"><img class="layout-preview-v41" src="${image}" alt="Capture du calepinage photovoltaïque"><figcaption>Capture du calepinage enregistrée dans le projet</figcaption></figure>` : '<div class="study-image-missing">Calculez la production pour générer la vue du calepinage.</div>'}<div class="study-kpi-grid compact"><div class="study-kpi">Orientation<strong>${orientationLabel}</strong></div><div class="study-kpi">Pente<strong>${tiltLabel}</strong></div><div class="study-kpi">Modules posés<strong>${panelCount}</strong></div></div></section>
    <section class="study-page"><h3>3. Production mensuelle estimée</h3>${buildStudyMonthlyChart(monthly)}<p>Production annuelle totale estimée : <strong>${annual.toLocaleString("fr-FR")} kWh/an</strong>.</p></section>
    <section class="study-page"><h3>4. Flux énergétiques et autoconsommation</h3>${buildEnergyFlowDiagram(prod, fin)}<div class="study-kpi-grid compact"><div class="study-kpi">Autoconsommation<strong>${Number(fin.selfConsumptionRatePercent || 0).toFixed(1)} %</strong></div><div class="study-kpi">Autonomie<strong>${Number(fin.autonomyRatePercent || 0).toFixed(1)} %</strong></div><div class="study-kpi">Économie première année<strong>${formatEuro(fin.firstYearSavingEuro || 0)}</strong></div></div></section>
    <section class="study-page"><h3>5. Analyse financière</h3><div class="study-kpi-grid"><div class="study-kpi">Investissement TTC<strong>${formatEuro(quote.totals.totalTtc)}</strong></div><div class="study-kpi">Retour simple estimé<strong>${Number.isFinite(fin.simplePaybackYears) ? fin.simplePaybackYears.toFixed(1) + " ans" : "-"}</strong></div><div class="study-kpi">Économies sur 20 ans<strong>${formatEuro(fin.twentyYearSavingEuro || fin.totalSavingEuro || 0)}</strong></div><div class="study-kpi">TVA du devis<strong>${formatEuro(quote.totals.totalVat)}</strong></div></div></section>
    <section class="study-page"><h3>6. Équipements et prestations prévus</h3><table class="study-components-table"><thead><tr><th>N°</th><th>Désignation et contenu</th><th>Qté</th></tr></thead><tbody>${components}</tbody></table></section>
    <section class="study-page"><h3>7. Schéma de principe de l’installation</h3><div class="study-principle-diagram"><div>Panneaux photovoltaïques</div><span>DC →</span><div>Protections DC</div><span>→</span><div>Onduleur hybride DEYE</div><span>AC →</span><div>Protections AC</div><span>→</span><div>Tableau / foyer</div></div><p>La supervision permet de suivre la production, la consommation et les flux énergétiques. L’onduleur hybride permet une évolution ultérieure vers une solution de stockage compatible.</p></section>
    <section class="study-page"><h3>8. Contribution environnementale</h3><div class="study-kpi-grid compact"><div class="study-kpi">CO₂ évité estimé<strong>${co2Tonnes.toFixed(2).replace(".", ",")} t/an</strong></div><div class="study-kpi">Équivalent arbres<strong>${trees} arbres/an</strong></div></div></section>
    <section class="study-page"><h3>9. Synthèse de l’offre</h3><p>Total HT : <strong>${formatEuro(quote.totals.totalHt)}</strong></p><p>TVA : <strong>${formatEuro(quote.totals.totalVat)}</strong></p><p class="study-net-payable">NET À PAYER TTC : ${formatEuro(quote.totals.totalTtc)}</p><p>Les Conditions Générales de Vente ne sont pas intégrées à ce PDF ; elles sont remises séparément en pièce jointe.</p></section>
    ${electricalDiagramSectionHtml}
  </section>`;
  bindSingleLineDiagramActionsV1();
}

async function printGlobalClientDossier() {
  await downloadProfessionalPdfReportV1();
}

function installSctdQuoteAndReportPages() {
  document.getElementById('quote-step-button')?.addEventListener('click',()=>setTimeout(renderQuotePage,0));
  document.querySelector('[data-page-target="report-page"]')?.addEventListener('click',()=>setTimeout(renderStudyReportPage,0));
}

function updateMainWorkspaceNavigationState() {
  const currentPage = normalizeSavedPageId(applicationState.currentPage || "client-page");
  const studyActive = STUDY_QUOTE_NAV_PAGE_IDS.includes(currentPage);
  const crmActive = currentPage === "crm-page";
  const dpMairieActive = currentPage === "dp-mairie-page";

  if (studyActive) {
    applicationState.currentMainWorkspace = "studyQuote";
  } else if (crmActive) {
    applicationState.currentMainWorkspace = "crm";
  } else if (dpMairieActive) {
    applicationState.currentMainWorkspace = "dpMairie";
  }

  studyQuoteMainButton?.classList.toggle("is-active", studyActive);
  crmMainButton?.classList.toggle("is-active", crmActive);
  dpMairieMainButton?.classList.toggle("is-active", dpMairieActive);
  studyQuoteMainButton?.setAttribute("aria-selected", studyActive ? "true" : "false");
  crmMainButton?.setAttribute("aria-selected", crmActive ? "true" : "false");
  dpMairieMainButton?.setAttribute("aria-selected", dpMairieActive ? "true" : "false");

  const showStudyProxy = studyActive && applicationState.currentMainWorkspace === "studyQuote";
  if (studyQuoteStepProxy) {
    studyQuoteStepProxy.hidden = !showStudyProxy;
    studyQuoteStepProxy.classList.toggle("is-hidden", !showStudyProxy);
    studyQuoteStepProxy.setAttribute("aria-hidden", showStudyProxy ? "false" : "true");
  }
}

function applyParsedProjectStatePayloadV1(parsed) {
  if (!parsed || typeof parsed !== "object") {
    return false;
  }

  if (parsed.applicationState && typeof parsed.applicationState === "object") {
    Object.assign(applicationState, parsed.applicationState);
    applicationState.currentPage = normalizeSavedPageId(applicationState.currentPage || "client-page");
  }

  ensureProjectIdentity();
  restoreClientFormFieldsFromState?.();
  restoreClientAnnualConsumption?.();
  syncFinancialConsumptionFromClient?.();
  renderAnnualElectricityCost?.();
  updateProjectSummary?.();

  renderQuotePage?.();
  renderStudyReportPage?.();
  renderProductionResults?.();
  renderFinancialResults?.();

  persistProjectState?.();
  return true;
}

function openProjectFromStorageKeyV1(storageKey) {
  try {
    if (!window?.localStorage || !storageKey) {
      return false;
    }
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) {
      return false;
    }
    const parsed = JSON.parse(raw);
    const applied = applyParsedProjectStatePayloadV1(parsed);
    if (!applied) {
      return false;
    }

    window.localStorage.setItem(PROJECT_STATE_LAST_KEY, storageKey);
    showApplicationPage(applicationState.studyQuoteLastPageId || "client-page");
    updateMainWorkspaceNavigationState();
    return true;
  } catch (error) {
    console.warn("[CRM] Impossible de charger le projet", error);
    return false;
  }
}

function mountStudyQuoteWorkspaceV1() {
  const root = document.getElementById("study-quote-page");
  if (!root) {
    return;
  }

  if (!studyQuoteWorkspace) {
    studyQuoteWorkspace = createStudyQuoteWorkspace({
      pageRoot: root,
      getState: () => applicationState,
      getCurrentPageId: () => applicationState.currentPage,
      onSave: () => {
        persistProjectState?.();
      },
      onDownloadPdf: async () => {
        applyReportProfileV1("complete");
        await downloadProfessionalPdfReportV1();
      },
      onOpenPage: async (pageId) => {
        const nextPage = normalizeSavedPageId(pageId);
        if (nextPage === "quote-page") {
          renderQuotePage();
        }
        if (nextPage === "report-page") {
          renderStudyReportPage();
        }
        showApplicationPage(nextPage);
        if (nextPage === "layout-page-v11") {
          await openLayoutPageV11();
        }
        studyQuoteWorkspace?.refresh?.();
        updateMainWorkspaceNavigationState();
      }
    });
  }

  studyQuoteWorkspace.mount();
}

function mountSavedQuotesWorkspaceV1() {
  const root = document.getElementById("saved-quotes-page");
  if (!root) {
    return;
  }

  if (!savedQuotesWorkspace) {
    savedQuotesWorkspace = createSavedQuotesWorkspace({
      pageRoot: root,
      apiRequestJson,
      onOpenQuote: async (row) => {
        await openSavedQuoteInEditor(row, { duplicate: false });
      },
      onEditQuote: async (row) => {
        await openSavedQuoteInEditor(row, { duplicate: false });
      },
      onDuplicateQuote: async (row) => {
        await openSavedQuoteInEditor(row, { duplicate: true });
      },
      onUseQuoteForDp: async (row) => {
        await useSavedQuoteForDp(row);
      },
      onDownloadQuote: async (row) => {
        await openSavedQuoteInEditor(row, { duplicate: false });
        window.print();
      }
    });
  }

  savedQuotesWorkspace.mount();
}

function mountCrmWorkspaceV1() {
  const root = document.getElementById("crm-page");
  if (!root) {
    return;
  }

  if (!crmWorkspace) {
    crmWorkspace = createCrmWorkspace({
      pageRoot: root,
      storagePrefix: PROJECT_STATE_STORAGE_PREFIX,
      storageLastKey: PROJECT_STATE_LAST_KEY,
      openStudyQuote: () => {
        showApplicationPage("study-quote-page");
        mountStudyQuoteWorkspaceV1();
        studyQuoteWorkspace?.refresh?.();
        updateMainWorkspaceNavigationState();
      },
      openProjectByStorageKey: (storageKey) => {
        openProjectFromStorageKeyV1(storageKey);
      }
    });
  }

  crmWorkspace.mount();
}

function mountDpMairieWorkspaceV1() {
  const root = document.getElementById("dp-mairie-page");
  if (!root) {
    return;
  }

  if (!dpMairieWorkspace) {
    dpMairieWorkspace = createDpMairieWorkspace({
      pageRoot: root,
      getState: () => applicationState,
      openStudyQuote: () => {
        showApplicationPage("study-quote-page");
        mountStudyQuoteWorkspaceV1();
        studyQuoteWorkspace?.refresh?.();
        updateMainWorkspaceNavigationState();
      },
      openLayout: () => {
        showApplicationPage("layout-page-v11");
        openLayoutPageV11?.();
      },
      openClient: () => {
        showApplicationPage("client-page");
      },
      onOpenPage: (pageId) => {
        showApplicationPage(pageId);
      }
    });
  }

  dpMairieWorkspace.mount();
}

function installMainWorkspaceNavigationV1() {
  if (workspaceMainNavigationBound) {
    return;
  }

  studyQuoteMainButton?.addEventListener("click", () => {
    applicationState.currentMainWorkspace = "studyQuote";
    const currentPage = normalizeSavedPageId(applicationState.currentPage || "client-page");
    const inStudyFlow = STUDY_QUOTE_NAV_PAGE_IDS.includes(currentPage);
    mountStudyQuoteWorkspaceV1();
    if (!inStudyFlow) {
      showApplicationPage("study-quote-page");
    }
    studyQuoteWorkspace?.refresh?.();
    updateMainWorkspaceNavigationState();
  });

  crmMainButton?.addEventListener("click", () => {
    applicationState.currentMainWorkspace = "crm";
    mountCrmWorkspaceV1();
    showApplicationPage("crm-page");
    crmWorkspace?.refresh?.();
    updateMainWorkspaceNavigationState();
  });

  dpMairieMainButton?.addEventListener("click", () => {
    applicationState.currentMainWorkspace = "dpMairie";
    mountDpMairieWorkspaceV1();
    showApplicationPage("dp-mairie-page");
    dpMairieWorkspace?.refresh?.();
    updateMainWorkspaceNavigationState();
  });

  workspaceMainNavigationBound = true;
}

function installRoofDoubleClickValidationFix() {
  // Désactivé volontairement. La finalisation est gérée exclusivement par
  // installV11RoofDrawingDomDoubleClickFallback + draw:created.
  return false;
}

function initializeApplicationNavigation() {
  const perfToken = startPerfMeasure("v40.initial.load");
  updateEngineModeBadge();
  window.__SCTD_ENGINE_BOOT_INFO__ = {
    roof: useRoofV41Engine() ? "V41" : "V40",
    panel: usePanelV41Engine() ? "V41" : "V40",
    appJsUrl: import.meta.url
  };
  if (window.__SCTD_ENGINE_BOOT_LOGGED__ !== true) {
    console.log(`[SCTD ENGINE] ROOF=${window.__SCTD_ENGINE_BOOT_INFO__.roof} PANEL=${window.__SCTD_ENGINE_BOOT_INFO__.panel}`);
    window.__SCTD_ENGINE_BOOT_LOGGED__ = true;
  }
  // Installer la navigation avant tout module optionnel. Une erreur de
  // cartographie ne doit jamais empêcher le bouton Client de fonctionner.
  try {
    if (RESET_APPLICATION_STATE_ON_START) {
      clearPersistedProjectStateStorage();
    } else {
      loadPersistedProjectState();
    }
  } catch (error) {
    console.warn("[STATE LOAD WARNING]", error);
  }

  installClientNavigation();
  installApplicationStepNavigation();
  installMainWorkspaceNavigationV1();
  installSctdQuoteAndReportPages();
  bindStudyImageGenerationButtonV1();
  ensureLayoutPreviewStylesV41();
  // Correctif legacy désactivé : il réactivait le moteur workspaceProvider
  // en parallèle de Leaflet.Draw et recréait la ligne pointillée.


  try {
    bindClientFormListeners();
    bindFinancialInputListeners();
    bindQuoteSynchronizationListeners();
    bindPanelDeletionKeyboardListener();
    bindProfessionalPdfControlsV1();
    bindPdfPreviewBridgeV1();
  } catch (error) {
    console.warn("[LISTENERS INIT WARNING]", error);
  }

  try {
    ensureClientPersistenceButtons();
  } catch (error) {
    console.warn("[CLIENT PERSISTENCE BUTTONS WARNING]", error);
  }

  const pathname = window.location?.pathname || "";
  const initialPageFromPath = pathname.startsWith("/dp-mairie")
    ? "dp-mairie-page"
    : (pathname.startsWith("/devis/enregistres") ? "saved-quotes-page" : null);
  const initialPage = initialPageFromPath
    || (applicationState.currentPage && document.getElementById(normalizeSavedPageId(applicationState.currentPage))
      ? normalizeSavedPageId(applicationState.currentPage)
      : getPageIdFromCurrentStep());

  console.log("[NAVIGATION INIT]", {
    clientButton: Boolean(document.getElementById("client-next-button")),
    clientPage: Boolean(document.getElementById("client-page")),
    layoutPage: Boolean(document.getElementById("layout-page-v11")),
    dpMairiePage: Boolean(document.getElementById("dp-mairie-page")),
    currentPage: applicationState.currentPage
  });

  showApplicationPage(initialPage || "client-page");
  mountStudyQuoteWorkspaceV1();
  mountCrmWorkspaceV1();
  mountDpMairieWorkspaceV1();
  updateMainWorkspaceNavigationState();
  updateContinueToLayoutButton();
  updateProjectSummary();

  // Initialiser l'architecture V11 et le module historique en dernier, dans
  // des blocs isolés. Ils restent disponibles mais ne peuvent plus casser la
  // navigation globale.
  try {
    ensureLayoutV11Controller();
    ensureProfessionalLayoutArchitecture();
  } catch (error) {
    console.warn("[V11 ARCHITECTURE WARNING]", error);
  }

  try {
    renderCartographyModule();
  } catch (error) {
    console.warn("[CARTOGRAPHY INIT WARNING] Navigation conservée.", error);
  }

  endPerfMeasure("v40.initial.load", perfToken, { ok: true, initialPage: initialPage || "client-page" });
}



function getCanonicalV11Roof(roofId = null, options = {}) {
  const fallbackToFirst = options.fallbackToFirst !== false;
  const syncLegacyState = options.syncLegacyState !== false;
  const roofFsm = ensureRoofStateMachine();
  const controller = ensureLayoutV11Controller?.();
  const state = controller?.getState?.();

  if (!controller || !state) {
    return null;
  }

  if (roofId != null) {
    const requestedId = String(roofId);
    const requestedRoof = (state.roofs || []).find((item) => String(item?.id) === requestedId) || null;
    if (!requestedRoof) {
      console.error("[V11 ROOF CANONICAL] Toiture introuvable pour l'identifiant demandé.", {
        requestedRoofId: requestedId,
        availableRoofIds: (state.roofs || []).map((item) => item?.id)
      });
      return null;
    }

    roofFsm.setSelection(requestedRoof.id);
    if (syncLegacyState) {
      controller.syncToLegacyState?.();
    }
    return requestedRoof;
  }

  let roof = controller?.roofManager?.getActiveRoof?.() || null;
  if (!roof && fallbackToFirst) {
    roof = state?.roofs?.[0] || null;
  }

  if (roof && state) {
    roofFsm.setSelection(roof.id);
    if (syncLegacyState) {
      controller.syncToLegacyState?.();
    }
  }
  return roof;
}

function refreshRoofUiAfterCanonicalChange() {
  layoutV11Controller?.syncToLegacyState?.();
  syncRoofsToApplicationState?.();
  workspaceProvider?.renderDrawnObjects?.();
  workspaceProvider?.renderEditableHandles?.();
  workspaceProvider?.updateDrawingPanel?.();
  workspaceProvider?.updateLayoutPanel?.();
  updateRoofValidationButtons?.();
  updateRoofEditingControls?.();
  updateLocationAndLayoutActionsState?.();
  updateContinueToLayoutButton?.();
  updateRoofDuplicationButtons?.();
  persistProjectState?.();
}

function installCanonicalRoofButtons() {
  const bindings = {
    "draw-delete-polygon": () => {
      const roofFsm = ensureRoofStateMachine();
      const controller = ensureLayoutV11Controller?.();
      const state = controller?.getState?.();
      const roof = getCanonicalV11Roof();
      if (!state || !roof) return;
      const layerRecord = roofLayersById?.get?.(roof.id) || roofLayers?.[roof.id];
      const layer = layerRecord?.layer;
      if (layer && getLayoutMap()?.hasLayer?.(layer)) getLayoutMap().removeLayer(layer);
      state.roofs = state.roofs.filter(item => String(item.id) !== String(roof.id));
      const nextRoofId = state.roofs[0]?.id || null;
      roofFsm.deleteRoof(nextRoofId);
      if (state) {
        state.activeRoofId = nextRoofId;
      }
      refreshRoofUiAfterCanonicalChange();
      setLayoutStatus?.("Toiture effacée.", "info");
    },
    "roof-zoom-button": () => {
      const roof = getCanonicalV11Roof();
      const legacy = getActiveRoofRecord?.();
      const layerRecord = roofLayersById?.get?.(roof?.id) || roofLayers?.[roof?.id];
      const layer = layerRecord?.layer;
      if (layer?.getBounds) getLayoutMap()?.fitBounds?.(layer.getBounds(), { padding: [30, 30] });
      else if (legacy?.points?.length >= 3) getLayoutMap()?.fitBounds?.(window.L.latLngBounds(legacy.points), { padding: [30, 30] });
    },
    "edit-roof-button": () => {
      const roofFsm = ensureRoofStateMachine();
      const roof = getCanonicalV11Roof();
      if (!roof) return;
      if (!roofFsm.editRoof()) {
        setLayoutStatus?.("Cette toiture doit être validée avant modification.", "warning");
        return;
      }
      roof.validated = false;
      roof.locked = false;
      layoutV11Controller?.syncToLegacyState?.();
      const layerRecord = roofLayersById?.get?.(roof.id) || roofLayers?.[roof.id];
      layerRecord?.layer?.editing?.enable?.();
      setActiveMapTool?.("roof-edit");
      refreshRoofUiAfterCanonicalChange();
      setLayoutStatus?.("Mode modification actif. Déplacez les sommets puis validez de nouveau.", "info");
    }
  };
  Object.entries(bindings).forEach(([id, handler]) => {
    const old = document.getElementById(id);
    if (!old || old.dataset.canonicalRoofButton === "1") return;
    const fresh = old.cloneNode(true);
    fresh.dataset.canonicalRoofButton = "1";
    old.replaceWith(fresh);
    fresh.addEventListener("click", event => { event.preventDefault(); event.stopImmediatePropagation(); handler(); });
  });
}

function offsetRoofPointsForCopy(pointsLatLng, copyIndex) {
  const map = getLayoutMap?.() || workspaceProvider?.map;
  const points = normalizeRoofPoints(pointsLatLng);
  if (!map || points.length < 3 || !window.L) {
    return points.map((point) => ({
      lat: point.lat,
      lng: point.lng + (0.00008 * copyIndex)
    }));
  }

  const zoom = map.getZoom?.() ?? 19;
  const pixelOffset = 90 * copyIndex;
  return points.map((point) => {
    const projected = map.project(window.L.latLng(point.lat, point.lng), zoom);
    const shifted = window.L.point(projected.x + pixelOffset, projected.y);
    const result = map.unproject(shifted, zoom);
    return { lat: result.lat, lng: result.lng };
  });
}

function clonePanelForRoofCopy(panel, targetRoofId, copyIndex) {
  const { layer: _discardedLayer, ...serializablePanel } = panel || {};
  const clone = JSON.parse(JSON.stringify(serializablePanel));
  clone.id = `panel-${targetRoofId}-${copyIndex}-${Math.random().toString(36).slice(2, 8)}`;
  clone.roofId = targetRoofId;
  clone.roofPolygonId = targetRoofId;
  clone.layer = null;
  return clone;
}

function duplicateActiveRoofCopies(additionalCopies) {
  const controller = ensureLayoutV11Controller?.();
  const state = controller?.getState?.();
  const sourceRoof = controller?.roofManager?.getActiveRoof?.() || getCanonicalV11Roof?.();
  const copies = Math.max(0, Number(additionalCopies) || 0);

  if (!controller || !state || !sourceRoof || normalizeRoofPoints(sourceRoof.pointsLatLng).length < 3 || copies < 1) {
    setLayoutStatus?.("Dessinez d’abord une toiture valide à copier.", "warning");
    return false;
  }

  const createdRoofs = [];
  for (let index = 1; index <= copies; index += 1) {
    const shiftedPoints = offsetRoofPointsForCopy(sourceRoof.pointsLatLng, index);
    const created = controller.roofManager?.createRoofFromPoints?.(shiftedPoints);
    if (!created) {
      continue;
    }

    created.slopePercent = Number(sourceRoof.slopePercent ?? 30);
    created.tiltDeg = Number(sourceRoof.tiltDeg ?? created.tiltDeg ?? 0);
    created.azimuthDeg = Number.isFinite(Number(sourceRoof.azimuthDeg))
      ? Number(sourceRoof.azimuthDeg)
      : created.azimuthDeg;
    created.azimuthSource = sourceRoof.azimuthSource || "automatic";
    created.azimuthConfirmed = sourceRoof.azimuthConfirmed === true;
    created.referenceEdgeIndex = Number(sourceRoof.referenceEdgeIndex ?? created.referenceEdgeIndex ?? 0);
    created.defaultPanelOrientation = sourceRoof.defaultPanelOrientation || "portrait";
    created.requestedPanelCount = Number.isInteger(sourceRoof.requestedPanelCount)
      ? sourceRoof.requestedPanelCount
      : null;

    if (sourceRoof.validated === true) {
      controller.selectRoof?.(created.id);
      controller.validateActiveRoof?.();
      created.validated = true;
      created.locked = true;
      created.slopePercent = Number(sourceRoof.slopePercent ?? created.slopePercent);
      created.tiltDeg = Number(sourceRoof.tiltDeg ?? created.tiltDeg);
      created.azimuthDeg = Number(sourceRoof.azimuthDeg ?? created.azimuthDeg);
      created.azimuthSource = sourceRoof.azimuthSource || created.azimuthSource;
      created.azimuthConfirmed = sourceRoof.azimuthConfirmed === true;
    }

    created.panels = Array.isArray(sourceRoof.panels)
      ? sourceRoof.panels.map((panel, panelIndex) => clonePanelForRoofCopy(panel, created.id, panelIndex))
      : [];
    createdRoofs.push(created);
  }

  if (!createdRoofs.length) {
    setLayoutStatus?.("La copie de toiture n’a pas pu être créée.", "warning");
    return false;
  }

  const lastRoof = createdRoofs[createdRoofs.length - 1];
  controller.selectRoof?.(lastRoof.id);
  ensureRoofStateMachine().setSelection(lastRoof.id);
  state.activeRoofId = lastRoof.id;
  controller.syncToLegacyState?.();
  syncRoofsToApplicationState?.();
  refreshRoofUiAfterCanonicalChange?.();
  renderPanelsForActiveRoof?.();
  updateLayoutStatistics?.();
  persistProjectState?.();

  setLayoutStatus?.(
    `${createdRoofs.length + 1} toitures configurées avec les mêmes options. Déplacez ou modifiez les copies si nécessaire.`,
    "success"
  );
  return true;
}

function updateRoofDuplicationButtons() {
  const roof = getCanonicalV11Roof?.();
  const enabled = normalizeRoofPoints(roof?.pointsLatLng).length >= 3;
  ["duplicate-roof-double-button", "duplicate-roof-triple-button"].forEach((id) => {
    const button = document.getElementById(id);
    if (button) {
      button.disabled = !enabled;
    }
  });
}

function installRoofDuplicationButtons() {
  const bindings = {
    "duplicate-roof-double-button": 1,
    "duplicate-roof-triple-button": 2
  };

  Object.entries(bindings).forEach(([id, count]) => {
    const button = document.getElementById(id);
    if (!button || button.dataset.roofDuplicateInstalled === "1") {
      return;
    }
    button.dataset.roofDuplicateInstalled = "1";
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      duplicateActiveRoofCopies(count);
      updateRoofDuplicationButtons();
    });
  });

  updateRoofDuplicationButtons();
}


function updatePanelLockButtons() {
  const roof = getActiveRoofRecord();
  const lockButton = document.getElementById("lock-roof-panels-button");
  const unlockButton = document.getElementById("unlock-roof-panels-button");
  const status = document.getElementById("roof-panels-lock-status");
  if (!lockButton || !unlockButton) return;

  const hasPanels = Boolean(roof && Array.isArray(roof.panels) && roof.panels.length > 0);
  const locked = roof?.panelsLocked === true;
  lockButton.hidden = locked;
  unlockButton.hidden = !locked;
  lockButton.disabled = !hasPanels;
  unlockButton.disabled = !hasPanels;
  lockButton.style.display = locked ? "none" : "block";
  unlockButton.style.display = locked ? "block" : "none";
  if (status) {
    status.textContent = !hasPanels ? "Aucun panneau à fixer" : locked ? "Panneaux fixés" : "Panneaux modifiables";
    status.dataset.statusType = locked ? "success" : "info";
  }
}

function handleLockRoofPanels() {
  const roof = getActiveRoofRecord();
  if (!roof || !Array.isArray(roof.panels) || roof.panels.length === 0) {
    setLayoutStatus("Générez d’abord les panneaux de cette toiture.", "warning");
    updatePanelLockButtons();
    return;
  }
  persistRoofPanels(roof);
  roof.panelsLocked = true;
  clearPanelSelection();
  renderCurrentPanels();
  updatePanelLockButtons();
  persistProjectState?.();
  setLayoutStatus("Panneaux validés et fixés sur cette toiture.", "success");
}

function handleUnlockRoofPanels() {
  const roof = getActiveRoofRecord();
  if (!roof) return;
  roof.panelsLocked = false;
  setLayoutInteractionMode("panels");
  renderCurrentPanels();
  updatePanelLockButtons();
  persistProjectState?.();
  setLayoutStatus("Panneaux déverrouillés : vous pouvez les déplacer.", "info");
}

function installPanelLockButtons() {
  const lockButton = document.getElementById("lock-roof-panels-button");
  const unlockButton = document.getElementById("unlock-roof-panels-button");
  if (lockButton && lockButton.dataset.installed !== "1") {
    lockButton.dataset.installed = "1";
    lockButton.addEventListener("click", (event) => { event.preventDefault(); event.stopPropagation(); handleLockRoofPanels(); });
  }
  if (unlockButton && unlockButton.dataset.installed !== "1") {
    unlockButton.dataset.installed = "1";
    unlockButton.addEventListener("click", (event) => { event.preventDefault(); event.stopPropagation(); handleUnlockRoofPanels(); });
  }
  updatePanelLockButtons();
}


// V27 - déplacement délégué robuste des panneaux.
// Le gestionnaire est installé sur le conteneur de carte en phase capture :
// il fonctionne même si Leaflet recrée les éléments SVG lors d'un rendu.
let delegatedPanelDrag = null;
let delegatedPanelDragInstalled = false;

function getAllRoofRecords() {
  return Array.isArray(workspaceProvider?.state?.drawing?.roofPolygons)
    ? workspaceProvider.state.drawing.roofPolygons
    : [];
}

function getRoofRecordByIdStable(roofId) {
  return getAllRoofRecords().find((roof) => String(roof.id) === String(roofId)) || null;
}

function clonePanelMoveState(panel) {
  return {
    centerLocal: panel?.centerLocal ? { ...panel.centerLocal } : null,
    center: panel?.center ? { ...panel.center } : null,
    x: panel?.x,
    y: panel?.y,
    corners: Array.isArray(panel?.corners) ? panel.corners.map((p) => ({ ...p })) : [],
    latLngCorners: Array.isArray(panel?.latLngCorners)
      ? panel.latLngCorners.map((p) => window.L.latLng(p.lat, p.lng))
      : []
  };
}

function restorePanelMoveState(panel, snapshot) {
  if (!panel || !snapshot) return;
  panel.centerLocal = snapshot.centerLocal ? { ...snapshot.centerLocal } : panel.centerLocal;
  panel.center = snapshot.center ? { ...snapshot.center } : panel.center;
  panel.x = snapshot.x;
  panel.y = snapshot.y;
  panel.corners = snapshot.corners.map((p) => ({ ...p }));
  panel.latLngCorners = snapshot.latLngCorners.map((p) => window.L.latLng(p.lat, p.lng));
}

function panelCornersInsideRoof(panel, roof) {
  const roofLocal = getRoofPolygonLocalCoordinates(roof);
  if (!Array.isArray(roofLocal) || roofLocal.length < 3 || !Array.isArray(panel?.corners)) return false;
  // Tolérance de 15 cm pour éviter qu'un panneau revienne à sa position initiale
  // à cause des imprécisions de conversion pixels/coordonnées de Leaflet.
  return panel.corners.every((corner) => pointInsideOrOnPolygon(corner, roofLocal, 0.15));
}

function installDelegatedPanelDrag() {
  if (delegatedPanelDragInstalled) return;
  const map = workspaceProvider?.map;
  const container = map?.getContainer?.();
  if (!map || !container) {
    window.setTimeout(installDelegatedPanelDrag, 500);
    return;
  }
  delegatedPanelDragInstalled = true;

  container.addEventListener("pointerdown", (event) => {
    const element = event.target?.closest?.(".solar-panel");
    if (!element) return;

    const panelId = element.dataset.panelId;
    const roofId = element.dataset.roofId;
    const roof = getRoofRecordByIdStable(roofId);
    const panel = roof?.panels?.find((item) => String(item.id) === String(panelId));
    if (!roof || !panel || roof.panelsLocked === true || roof.validated !== true) return;

    // La toiture propriétaire devient active sans recharger les collections.
    activeRoofId = roof.id;
    applicationState.activeRoofId = roof.id;
    if (workspaceProvider?.state?.drawing) {
      workspaceProvider.state.drawing.selectedRoofPolygonId = roof.id;
    }
    panels = roof.panels;
    setLayoutInteractionMode("panels");

    if (!selectedPanelIds.has(normalizePanelId(panel.id))) {
      clearPanelSelection();
      selectPanel(panel.id, false);
    }
    const movingIds = getSelectedPanelIds().filter((id) => roof.panels.some((p) => String(p.id) === String(id)));
    if (!movingIds.length) movingIds.push(String(panel.id));

    const rect = container.getBoundingClientRect();
    const startPoint = window.L.point(event.clientX - rect.left, event.clientY - rect.top);
    const states = new Map();
    movingIds.forEach((id) => {
      const movingPanel = roof.panels.find((item) => String(item.id) === String(id));
      const layer = getPanelLayerById(id);
      if (!movingPanel || !layer) return;
      const latLngs = getLayerLatLngRing(layer) || movingPanel.latLngCorners || [];
      states.set(String(id), {
        panel: movingPanel,
        layer,
        snapshot: clonePanelMoveState(movingPanel),
        startLatLngs: latLngs.map((latLng) => window.L.latLng(latLng.lat, latLng.lng))
      });
    });
    if (!states.size) return;

    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    try { element.setPointerCapture(event.pointerId); } catch (_) {}
    map.dragging?.disable?.();
    map.doubleClickZoom?.disable?.();
    document.body.classList.add("is-dragging-panels");

    delegatedPanelDrag = {
      pointerId: event.pointerId,
      roof,
      panelController: syncPanelDomainFromRuntimeState(),
      startPoint,
      states,
      moved: false,
      element
    };
  }, { capture: true, passive: false });

  window.addEventListener("pointermove", (event) => {
    const drag = delegatedPanelDrag;
    if (!drag || event.pointerId !== drag.pointerId) return;
    const rect = container.getBoundingClientRect();
    const current = window.L.point(event.clientX - rect.left, event.clientY - rect.top);
    const delta = current.subtract(drag.startPoint);
    if (!drag.moved && Math.hypot(delta.x, delta.y) < 2) return;
    drag.moved = true;
    event.preventDefault();
    event.stopPropagation();

    drag.states.forEach((state) => {
      const nextLatLngs = state.startLatLngs.map((latLng) => {
        const point = map.latLngToContainerPoint(latLng);
        return map.containerPointToLatLng(window.L.point(point.x + delta.x, point.y + delta.y));
      });
      state.layer.setLatLngs([nextLatLngs]);
      state.panel.latLngCorners = nextLatLngs;
    });
  }, { capture: true, passive: false });

  window.addEventListener("pointerup", (event) => {
    const drag = delegatedPanelDrag;
    if (!drag || event.pointerId !== drag.pointerId) return;
    event.preventDefault();
    event.stopPropagation();

    let commitErrors = 0;
    if (drag.moved) {
      drag.states.forEach((state) => {
        const ring = getLayerLatLngRing(state.layer);
        if (!ring || ring.length < 4) {
          commitErrors += 1;
          return;
        }
        const localCorners = latLngPolygonToLocalPolygon(map, ring);
        const center = state.layer.getBounds?.().getCenter?.();
        const centerLocal = center ? mapLatLngToRoofLocal(center, drag.roof) : null;
        if (!centerLocal || !Array.isArray(localCorners) || localCorners.length < 4) {
          commitErrors += 1;
          return;
        }

        const moved = movePanelPositionThroughDomain(
          drag.panelController || syncPanelDomainFromRuntimeState(),
          state.panel,
          drag.roof,
          centerLocal
        );
        if (!moved) {
          commitErrors += 1;
        }

        // Enregistrer exactement la géométrie déposée par l'utilisateur.
        // Ne pas rappeler applyPanelCanonicalGeometry ici : cette fonction
        // reconstruisait la couche depuis l'ancien centre et provoquait le retour
        // visuel à la position initiale au relâchement de la souris.
        const basis = buildRoofLocalBasis(drag.roof);
        const worldCenter = basis ? roofLocalToWorld(state.panel.centerLocal, basis) : null;
        if (worldCenter) {
          state.panel.center = { x: worldCenter.x, y: worldCenter.y };
          state.panel.x = worldCenter.x;
          state.panel.y = worldCenter.y;
        }
        state.panel.latLngCorners = ring.map((latLng) => window.L.latLng(latLng.lat, latLng.lng));
        state.panel.corners = localCorners.map((corner) => ({ x: corner.x, y: corner.y }));
        // Conserver exactement la position déposée. Un panneau hors toiture est
        // signalé comme invalide mais n'est plus remis automatiquement à son
        // ancienne position, ce qui rend le déplacement manuel prévisible.
        state.panel.valid = panelCornersInsideRoof(state.panel, drag.roof);
      });

      // La position est acceptée dès lors que les panneaux restent dans leur toiture.
      // L'ancien contrôle de chevauchement produisait des faux positifs (notamment
      // lorsque deux panneaux se touchaient), ce qui les ramenait systématiquement
      // à leur position initiale au relâchement de la souris.
    }

    if (drag.moved) {
      // La collection de la toiture est la source canonique. Enregistrer avant
      // tout rerendu pour que les couches Leaflet soient reconstruites depuis
      // les nouvelles coordonnées, jamais depuis l'ancien calepinage.
      drag.roof.panels = Array.from(drag.roof.panels || []);
      roofPanelsPersistentStore.set(String(drag.roof.id), drag.roof.panels);
      panels = drag.roof.panels;
      persistProjectState?.();
      markProductionAsStale();
      markProfitabilityAsStale();
      if (commitErrors > 0) {
        setLayoutStatus("Position conservée, mais synchronisation domaine partielle.", "warning");
      } else {
        setLayoutStatus("Nouvelle position enregistrée.", "success");
      }
    }

    try { drag.element.releasePointerCapture(event.pointerId); } catch (_) {}
    delegatedPanelDrag = null;
    suppressNextMapClick = true;
    document.body.classList.remove("is-dragging-panels");
    map.dragging?.enable?.();
    map.doubleClickZoom?.enable?.();
    renderCurrentPanels();
  }, { capture: true, passive: false });

  window.addEventListener("pointercancel", () => {
    if (!delegatedPanelDrag) return;
    delegatedPanelDrag.states.forEach((state) => restorePanelMoveState(state.panel, state.snapshot));
    delegatedPanelDrag = null;
    document.body.classList.remove("is-dragging-panels");
    map.dragging?.enable?.();
    renderCurrentPanels();
  }, true);
}

function installFinalSctdV17Fixes() {
  installPanelLockButtons();
  installDelegatedPanelDrag();
}

document.addEventListener("DOMContentLoaded", () => { initializeApplicationNavigation(); window.setTimeout(installFinalSctdV17Fixes, 1000); }, {
  once: true
});
