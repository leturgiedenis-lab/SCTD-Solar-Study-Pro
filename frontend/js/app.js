import { pointInPolygon, polygonsOverlapSAT } from "./layout/geometry.js";
import {
  latLngPolygonToLocalPolygon,
  localPolygonToLatLngPolygon,
  getRoofReferenceEdge,
  getEdgeAngle,
  getInsetRoofPolygon,
  isPointInsideRoof,
  isPolygonFullyInsideRoof,
  doesPolygonIntersectRoofBoundary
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
import { createPanelLayer, updatePanelLayer, removePanelLayer, renderPanels, clearRenderedPanels, setPanelsVisibility } from "./layout/render.js";

let layoutEngine = null;
let roofLayers = [];
const roofLayersById = new Map();
let obstacleLayers = [];
let panels = [];
let activeRoofId = null;
let panelLayerGroup = null;
let selectedPanelIds = [];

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
const clientStepView = document.querySelector("#client-step-view");
const clientStepSidebar = document.querySelector("#client-step-sidebar");
const layoutStepView = document.querySelector("#layout-step-view");
const cartographyTools = document.querySelector("#cartography-tools");
const layoutTools = document.querySelector("#layout-step-view");
const navigation = document.querySelectorAll(".nav-item");
const GOOGLE_MAPS_SCRIPT_ID = "google-maps-js-api";
const GEOCODING_ENDPOINT = window.__APP_CONFIG__?.geocodingEndpoint || "https://data.geopf.fr/geocodage/search";
let workspaceMode = "client";
let workspaceState = null;
let workspaceProvider = null;
let clientLocationMarker = null;
let selectedClientAddressResult = null;
let confirmedClientLocation = null;
let stepNavigationListenersBound = false;

const applicationState = {
  clientLocationConfirmed: false,
  activeRoofId: null,
  currentStep: "client",
  clientLatitude: null,
  clientLongitude: null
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

const DEFAULT_FRANCE_VIEW = {
  latitude: 46.603354,
  longitude: 1.888334,
  zoom: 6
};

const DEFAULT_PROJECT_POSITION = {
  latitude: 47.218371,
  longitude: -1.553621,
  zoom: 17
};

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
    engine: "apple-mapkit-js",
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
    createTileLayer(leaflet) {
      return leaflet.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxNativeZoom: 19,
        maxZoom: 22,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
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

function getCartographyState(latitudeInput, longitudeInput) {
  return {
    activeLayer: "osm",
    activeProvider: MAP_LAYERS.osm.providerKey,
    zoom: DEFAULT_PROJECT_POSITION.zoom,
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
        horizontalGap: 0.03,
        verticalGap: 0.03,
        edgeSetback: 0.2,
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
    this.editLayerGroup = null;
    this.layoutLayerGroup = null;
    this.previewLayer = null;
    this._boundKeydownHandler = null;
    this._activePanelDrag = null;
    this._panelRotationHandle = null;
    this.roofMeasurementsControl = null;
    this.roofMeasurementsContentVisible = true;
    this.roofMeasurementsElements = null;
  }

  init() {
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

    this.map = window.L.map(this.dom.map, {
      zoomControl: true,
      preferCanvas: true,
      doubleClickZoom: false,
      maxZoom: 22
    });
    if (!this.map.getPane("solarPanelsPane")) {
      this.map.createPane("solarPanelsPane");
      this.map.getPane("solarPanelsPane").style.zIndex = "460";
    }
    if (!this.map.getPane("panelHandlesPane")) {
      this.map.createPane("panelHandlesPane");
      this.map.getPane("panelHandlesPane").style.zIndex = "650";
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
    this.editLayerGroup = window.L.layerGroup().addTo(this.map);
    this.layoutLayerGroup = window.L.layerGroup().addTo(this.map);
    panelLayerGroup = this.layoutLayerGroup;
    this.initRoofMeasurementsControl();

    this.bindLayerSelector();
    this.bindDrawingControls();
    this.bindDrawingKeyboardShortcuts();
    this.bindLayoutControls();
    this.setBaseLayer(this.state.activeLayer);

    this.map.setView(
      [DEFAULT_PROJECT_POSITION.latitude, DEFAULT_PROJECT_POSITION.longitude],
      DEFAULT_PROJECT_POSITION.zoom
    );
    this.setMarker(DEFAULT_PROJECT_POSITION.latitude, DEFAULT_PROJECT_POSITION.longitude, true);

    this.map.on("zoomend", () => {
      this.state.zoom = this.map.getZoom();
    });

    this.map.on("mousemove", (event) => {
      this.dom.cursor.textContent = `Curseur : ${event.latlng.lat.toFixed(6)}, ${event.latlng.lng.toFixed(6)}`;
      this.handlePanelDragMove(event.latlng);
      this.renderDrawingPreview(event.latlng);
    });

    this.map.on("mouseout", () => {
      this.dom.cursor.textContent = "Curseur : --.--, --.--";
    });

    this.map.on("click", (event) => {
      this.handleLeafletMapClick(event.latlng);
      this.state.zoom = this.map.getZoom();
    });

    this.map.on("dblclick", () => {
      this.finalizeCurrentDrawing();
    });

    this.map.on("mouseup", () => {
      this.finishPanelDrag();
    });

    if (this.dom.correct) {
      this.dom.correct.addEventListener("click", () => {
        const hasKnownGps = Number.isFinite(this.state.latitude) && Number.isFinite(this.state.longitude);
        if (!hasKnownGps) {
          this.setMarker(DEFAULT_PROJECT_POSITION.latitude, DEFAULT_PROJECT_POSITION.longitude);
        }
        this.setStatus(GPS_STATUS.PENDING);
      });
    }

    if (this.dom.validate) {
      this.dom.validate.addEventListener("click", () => {
        const hasKnownGps = Number.isFinite(this.state.latitude) && Number.isFinite(this.state.longitude);
        if (!hasKnownGps) {
          this.setMarker(DEFAULT_PROJECT_POSITION.latitude, DEFAULT_PROJECT_POSITION.longitude);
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

    this.dom.findClientHomeButton?.addEventListener("click", () => {
      searchClientAddresses();
    });
    this.dom.confirmClientLocationButton?.addEventListener("click", () => {
      confirmClientLocation();
    });
    this.dom.centerMarkerOnMapButton?.addEventListener("click", () => {
      centerMarkerOnMap();
    });
    [this.dom.clientStreetInput, this.dom.clientPostcodeInput, this.dom.clientCityInput].forEach((field) => {
      field?.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          searchClientAddresses();
        }
      });
    });

    const apiKey = getGoogleMapsApiKey();
    if (apiKey) {
      loadGoogleMapsApi().catch(() => {
        // The dedicated error message is displayed only when Google layer is selected.
      });
    }

    requestAnimationFrame(() => {
      this.map.invalidateSize();
    });

    this.renderDrawnObjects();
    this.renderPanelLayouts();
    this.updateDrawingPanel();
    this.updateLayoutPanel();
    this.updateRoofMeasurementsControl();
    this.updateRoofZoomButtonState();
    this.refreshWorkspaceMode();
    updateContinueToLayoutButton();

    if (this.state.drawing.roofPolygons.length) {
      this.zoomToRoof({ animate: false });
    }
  }

  refreshWorkspaceMode() {
    this.updatePanelLayersVisibility();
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
        this.setBaseLayer(input.value);
      });
    });
  }

  bindDrawingControls() {
    if (this.dom.drawModeButtons) {
      this.dom.drawModeButtons.forEach((button) => {
        button.addEventListener("click", () => {
          this.setDrawingMode(button.dataset.drawMode);
        });
      });
    }

    if (this.dom.drawDeletePolygon) {
      this.dom.drawDeletePolygon.addEventListener("click", () => {
        this.deleteSelectedRoofPolygon();
      });
    }

    this.refreshDrawingModeButtons();
  }

  bindLayoutControls() {
    if (this.dom.layoutOrientationInputs) {
      this.dom.layoutOrientationInputs.forEach((input) => {
        input.addEventListener("change", () => {
          if (!input.checked) {
            return;
          }
          setPanelOrientation(input.value);
          this.updateLayoutPanel();
        });
      });
    }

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
        this.recalculateSelectedPanelLayout();
      });
      field.addEventListener("change", () => {
        this.syncPanelConfigFromDom();
        this.recalculateSelectedPanelLayout();
      });
    });

    if (this.dom.layoutGenerate) {
      this.dom.layoutGenerate.addEventListener("click", (event) => {
        event.preventDefault();
        generateRequestedLayout();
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
    });
    this.dom.panelLayoutAngleValue?.addEventListener("input", () => {
      syncLayoutAngleFromNumber();
    });

    if (this.dom.layoutDeletePanel) {
      this.dom.layoutDeletePanel.addEventListener("click", () => {
        this.deleteSelectedPanel();
      });
    }

    if (this.dom.layoutClearGrid) {
      this.dom.layoutClearGrid.addEventListener("click", () => {
        this.clearSelectedRoofGrid();
      });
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
        this.deleteSelectedRoofPolygon();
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
    this.dom.drawModeButtons.forEach((button) => {
      const isActive = button.dataset.drawMode === this.state.drawing.mode;
      button.classList.toggle("is-active", isActive);
      button.setAttribute("aria-pressed", isActive ? "true" : "false");
    });
  }

  snapshotDrawingState() {
    const snapshot = {
      mode: this.state.drawing.mode,
      currentPoints: this.state.drawing.currentPoints.map((point) => ({ lat: point.lat, lng: point.lng })),
      roofPolygons: this.state.drawing.roofPolygons.map((polygon) => ({
        id: polygon.id,
        points: polygon.points.map((point) => ({ lat: point.lat, lng: point.lng })),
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
    this.renderDrawnObjects();
    this.renderEditableHandles();
    this.renderPanelLayouts();
    this.updateDrawingPanel();
    this.updateLayoutPanel();
    updateContinueToLayoutButton();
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
    this.renderDrawnObjects();
    this.renderEditableHandles();
    this.renderPanelLayouts();
    this.updateDrawingPanel();
    this.updateLayoutPanel();
    this.updateRoofMeasurementsControl();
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
      this.renderDrawnObjects();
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
    const mode = this.state.drawing.mode;
    if (mode === DRAW_MODES.SELECTION) {
      this.setMarker(rawLatLng.lat, rawLatLng.lng);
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
      this.pushRoofPolygon(points);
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
    return {
      id: `roof-${this.state.drawing.nextId}`,
      points: roofPoints,
      area: computePolygonAreaSquareMeters(roofPoints),
      perimeter: computePerimeterMeters(roofPoints, this.map),
      orientation: computePolygonOrientation(roofPoints),
      obstacles: []
    };
  }

  updateRoofPolygonMetrics(roofPolygon) {
    roofPolygon.area = computePolygonAreaSquareMeters(roofPolygon.points);
    roofPolygon.perimeter = computePerimeterMeters(roofPolygon.points, this.map);
    roofPolygon.orientation = computePolygonOrientation(roofPolygon.points);
  }

  getSelectedRoofPolygon() {
    return this.state.drawing.roofPolygons.find(
      (polygon) => polygon.id === this.state.drawing.selectedRoofPolygonId
    ) || null;
  }

  getPanelLayoutByRoofId(roofPolygonId) {
    return this.state.drawing.panelLayouts.find((layout) => layout.roofPolygonId === roofPolygonId) || null;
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
      this.state.drawing.panelLayouts = this.state.drawing.panelLayouts.filter((layout) => layout.roofPolygonId !== roofPolygonId);
      this.state.drawing.selectedPanelId = null;
      this.renderPanelLayouts();
      this.updateLayoutPanel();
      return;
    }

    const config = {
      ...this.state.drawing.panelConfig,
      forbiddenZones: this.state.drawing.forbiddenZones
    };

    const layout = this.panelLayoutEngine.generateLayout(roofPolygon, config);
    const existingIndex = this.state.drawing.panelLayouts.findIndex((item) => item.roofPolygonId === roofPolygonId);
    if (existingIndex >= 0) {
      this.state.drawing.panelLayouts[existingIndex] = layout;
    } else {
      this.state.drawing.panelLayouts.push(layout);
    }

    this.state.drawing.selectedPanelId = null;
    this.selectionManager.clear();
    selectedPanelIds = [];
    this.state.drawing.selectedPanelIds = [];
    activeRoofId = roofPolygon.id;
    applicationState.activeRoofId = roofPolygon.id;
    layoutEngine = this.panelLayoutEngine.createEngine(roofPolygon, config);
    panels = layout.panels;
    this.state.drawing.optimizationResult = this.panelLayoutEngine.createLayoutOptimizationResult({
      orientation: layout.orientation,
      panels: layout.panels,
      panelCount: layout.panelCount,
      installedPower: layout.installedPower,
      usedArea: layout.usedArea,
      occupancyRate: layout.occupancyRate,
      excludedByObstacles: layout.excludedByObstacles,
      startOffsetX: layout.startOffsetX,
      startOffsetY: layout.startOffsetY,
      angle: layout.angle
    });
    this.renderPanelLayouts();
    this.updateLayoutPanel();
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
    selectedPanelIds = [];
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

  beginPanelDrag(layout, panel, latlng) {
    if (this.state.drawing.mode !== DRAW_MODES.SELECTION) {
      return;
    }
    this.snapshotDrawingState();
    if (!this.selectionManager.isSelected(panel.id)) {
      this.selectionManager.select(panel.id, false);
      selectedPanelIds = this.selectionManager.getSelectedIds();
      this.state.drawing.selectedPanelIds = [...selectedPanelIds];
      this.state.drawing.selectedPanelId = selectedPanelIds[0] || null;
    }
    const selectedIds = new Set(this.selectionManager.getSelectedIds());
    const selectedPanels = layout.panels.filter((item) => selectedIds.has(item.id));
    this._activePanelDrag = {
      layoutRoofPolygonId: layout.roofPolygonId,
      panelId: panel.id,
      lastLatLng: latlng,
      selectedIds: [...selectedIds],
      snapshot: clonePanels(selectedPanels.length ? selectedPanels : [panel])
    };
    this.map.dragging.disable();
  }

  handlePanelDragMove(latlng) {
    if (!this._activePanelDrag || !latlng) {
      return;
    }

    const layout = this.state.drawing.panelLayouts.find(
      (item) => item.roofPolygonId === this._activePanelDrag.layoutRoofPolygonId
    );
    if (!layout) {
      this.finishPanelDrag();
      return;
    }

    const selectedIds = new Set(this._activePanelDrag.selectedIds || [this._activePanelDrag.panelId]);
    const movingPanels = layout.panels.filter((item) => selectedIds.has(item.id));
    if (!movingPanels.length) {
      this.finishPanelDrag();
      return;
    }

    const deltaLat = latlng.lat - this._activePanelDrag.lastLatLng.lat;
    const deltaLng = latlng.lng - this._activePanelDrag.lastLatLng.lng;
    const candidatePanels = movingPanels.map((panel) => ({
      ...panel,
      latLngCorners: panel.latLngCorners.map((corner) => window.L.latLng(corner.lat + deltaLat, corner.lng + deltaLng))
    }));
    const allValid = candidatePanels.every((candidatePanel) => this.isPanelPlacementValid(layout, candidatePanel.id, candidatePanel.latLngCorners));

    if (!allValid) {
      restoreSelectedPanelsState(layout, this._activePanelDrag.snapshot);
      return;
    }
    const roofPolygon = this.state.drawing.roofPolygons.find((polygon) => polygon.id === layout.roofPolygonId);
    candidatePanels.forEach((candidatePanel) => {
      const targetPanel = layout.panels.find((item) => item.id === candidatePanel.id);
      if (!targetPanel) {
        return;
      }
      targetPanel.latLngCorners = candidatePanel.latLngCorners;
      if (roofPolygon) {
        const originLat = roofPolygon.points[0].lat;
        const center = candidatePanel.latLngCorners.reduce(
          (accumulator, corner) => ({ lat: accumulator.lat + corner.lat, lng: accumulator.lng + corner.lng }),
          { lat: 0, lng: 0 }
        );
        const centerLatLng = window.L.latLng(center.lat / candidatePanel.latLngCorners.length, center.lng / candidatePanel.latLngCorners.length);
        const planarCenter = latLngToPlanarMeters(centerLatLng, originLat);
        targetPanel.x = planarCenter.x;
        targetPanel.y = planarCenter.y;
        targetPanel.center = { x: planarCenter.x, y: planarCenter.y };
      }
    });

    this._activePanelDrag.lastLatLng = latlng;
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
  }

  finishPanelDrag() {
    if (!this._activePanelDrag) {
      return;
    }
    this._activePanelDrag = null;
    this.map.dragging.enable();
  }

  recalculateAllPanelLayouts() {
    const roofIds = this.state.drawing.roofPolygons.map((polygon) => polygon.id);
    roofIds.forEach((roofId) => {
      const roofPolygon = this.state.drawing.roofPolygons.find((polygon) => polygon.id === roofId);
      if (!roofPolygon) {
        return;
      }
      const config = {
        ...this.state.drawing.panelConfig,
        forbiddenZones: this.state.drawing.forbiddenZones
      };
      const layout = this.panelLayoutEngine.generateLayout(roofPolygon, config);
      const existingIndex = this.state.drawing.panelLayouts.findIndex((item) => item.roofPolygonId === roofId);
      if (existingIndex >= 0) {
        this.state.drawing.panelLayouts[existingIndex] = layout;
      } else {
        this.state.drawing.panelLayouts.push(layout);
      }
    });
    this.state.drawing.panelLayouts = this.state.drawing.panelLayouts.filter((layout) => roofIds.includes(layout.roofPolygonId));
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

    this.renderPanelLayouts();
    this.updateLayoutPanel();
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
    layout.installedPower = layout.panelCount * DEFAULT_PANEL_PROFILE.powerKwp;
    layout.remainingArea = selectedRoof ? Math.max(selectedRoof.area - usedArea, 0) : 0;
    layout.occupancyRate = selectedRoof && selectedRoof.area > 0 ? Math.min((usedArea / selectedRoof.area) * 100, 100) : 0;
  }

  deleteSelectedPanel() {
    const selectedRoof = this.getSelectedRoofPolygon();
    const selectedPanelId = this.state.drawing.selectedPanelId;
    if (!selectedRoof || !selectedPanelId) {
      return;
    }

    const layout = this.getPanelLayoutByRoofId(selectedRoof.id);
    if (!layout) {
      return;
    }

    const panelIndex = layout.panels.findIndex((panel) => panel.id === selectedPanelId);
    if (panelIndex < 0) {
      return;
    }

    this.snapshotDrawingState();
    layout.panels.splice(panelIndex, 1);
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
  }

  clearSelectedRoofGrid() {
    const selectedRoof = this.getSelectedRoofPolygon();
    if (!selectedRoof) {
      return;
    }

    const layoutIndex = this.state.drawing.panelLayouts.findIndex((layout) => layout.roofPolygonId === selectedRoof.id);
    if (layoutIndex < 0) {
      return;
    }

    this.snapshotDrawingState();
    this.state.drawing.panelLayouts.splice(layoutIndex, 1);
    this.state.drawing.optimizationResult = null;
    this.state.drawing.selectedPanelId = null;
    this.renderPanelLayouts();
    this.updateLayoutPanel();
  }

  pushRoofPolygon(points) {
    this.snapshotDrawingState();
    const roofPolygon = this.createRoofPolygon(points);
    this.state.drawing.nextId += 1;
    this.state.drawing.roofPolygons.push(roofPolygon);
    this.state.drawing.selectedRoofPolygonId = roofPolygon.id;
    applicationState.activeRoofId = roofPolygon.id;
    activeRoofId = roofPolygon.id;
    roofLayersById.set(roofPolygon.id, {
      id: roofPolygon.id,
      layer: null
    });
    roofLayers[roofPolygon.id] = roofLayersById.get(roofPolygon.id);
    this.renderDrawnObjects();
    this.renderEditableHandles();
    this.recalculatePanelLayoutForRoof(roofPolygon.id);
    this.updateLayoutPanel();
    this.updateRoofMeasurementsControl();
    this.updateRoofZoomButtonState();
    this.zoomToRoof();
    prepareLayoutEngine();
    updateContinueToLayoutButton();
  }

  deleteSelectedRoofPolygon() {
    const selectedId = this.state.drawing.selectedRoofPolygonId;
    if (!selectedId) {
      return;
    }

    const index = this.state.drawing.roofPolygons.findIndex((polygon) => polygon.id === selectedId);
    if (index < 0) {
      return;
    }

    this.snapshotDrawingState();
    this.state.drawing.roofPolygons.splice(index, 1);
    this.state.drawing.panelLayouts = this.state.drawing.panelLayouts.filter((layout) => layout.roofPolygonId !== selectedId);
    roofLayersById.delete(selectedId);
    delete roofLayers[selectedId];
    this.state.drawing.selectedRoofPolygonId = null;
    if (applicationState.activeRoofId === selectedId) {
      applicationState.activeRoofId = null;
    }
    if (activeRoofId === selectedId) {
      activeRoofId = null;
    }
    this.state.drawing.selectedPanelId = null;
    this.state.drawing.optimizationResult = null;
    this.renderDrawnObjects();
    this.renderEditableHandles();
    this.renderPanelLayouts();
    this.updateDrawingPanel();
    this.updateLayoutPanel();
    this.updateRoofMeasurementsControl();
    this.updateRoofZoomButtonState();
    updateContinueToLayoutButton();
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
  }

  renderDrawnObjects() {
    if (!this.drawingLayerGroup) {
      return;
    }

    this.drawingLayerGroup.clearLayers();
    this.state.drawing.roofPolygons.forEach((roofPolygon) => {
      const isSelected = roofPolygon.id === this.state.drawing.selectedRoofPolygonId;
      const polygonLayer = window.L.polygon(roofPolygon.points, {
        color: isSelected ? "#e17b3f" : "#1e4b3b",
        weight: isSelected ? 3 : 2,
        fillOpacity: isSelected ? 0.28 : 0.2
      });

      polygonLayer.addTo(this.drawingLayerGroup);
      roofLayersById.set(roofPolygon.id, {
        id: roofPolygon.id,
        layer: polygonLayer
      });
      roofLayers[roofPolygon.id] = roofLayersById.get(roofPolygon.id);
      polygonLayer.bindTooltip(
        `Perimetre: ${formatDistance(roofPolygon.perimeter)} | Surface: ${formatArea(roofPolygon.area)}`,
        { permanent: false, direction: "top", className: "draw-metrics-tooltip" }
      );

      polygonLayer.on("click", (event) => {
        if (this.state.drawing.mode === DRAW_MODES.ERASE) {
          this.state.drawing.selectedRoofPolygonId = roofPolygon.id;
          this.deleteSelectedRoofPolygon();
          if (event.originalEvent) {
            window.L.DomEvent.stopPropagation(event);
          }
          return;
        }

        this.state.drawing.selectedRoofPolygonId = roofPolygon.id;
        applicationState.activeRoofId = roofPolygon.id;
        activeRoofId = roofPolygon.id;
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
        this.renderDrawnObjects();
        this.renderEditableHandles();
        this.renderPanelLayouts();
        this.updateDrawingPanel();
        this.updateLayoutPanel();
        this.updateRoofMeasurementsControl();
        this.updateRoofZoomButtonState();
        this.zoomToRoof();
        prepareLayoutEngine();
        updateContinueToLayoutButton();
        if (event.originalEvent) {
          window.L.DomEvent.stopPropagation(event);
        }
      });

      let dragStart = null;
      let dragSnapshotDone = false;
      polygonLayer.on("mousedown", (event) => {
        if (this.state.drawing.mode !== DRAW_MODES.SELECTION || !isSelected) {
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
        if (!dragStart || this.state.drawing.mode !== DRAW_MODES.SELECTION || !isSelected) {
          return;
        }
        const deltaLat = event.latlng.lat - dragStart.lat;
        const deltaLng = event.latlng.lng - dragStart.lng;
        roofPolygon.points = roofPolygon.points.map((point) => window.L.latLng(point.lat + deltaLat, point.lng + deltaLng));
        dragStart = event.latlng;
        this.updateRoofPolygonMetrics(roofPolygon);
        this.recalculatePanelLayoutForRoof(roofPolygon.id);
        this.renderDrawnObjects();
        this.renderEditableHandles();
        this.updateDrawingPanel();
        this.updateRoofMeasurementsControl();
        prepareLayoutEngine();
        updateContinueToLayoutButton();
      });

      polygonLayer.on("mouseup", () => {
        dragStart = null;
        dragSnapshotDone = false;
        this.map.dragging.enable();
      });
    });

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
    if (!selected) {
      return;
    }

    selected.points.forEach((point, index) => {
      const handle = window.L.marker(point, {
        draggable: true,
        icon: window.L.divIcon({ className: "roof-vertex-handle", iconSize: [12, 12] })
      }).addTo(this.editLayerGroup);

      handle.on("drag", (event) => {
        selected.points[index] = event.latlng;
        this.state.drawing.currentVertex = event.latlng;
        this.updateRoofPolygonMetrics(selected);
        this.recalculatePanelLayoutForRoof(selected.id);
        this.renderDrawnObjects();
        this.renderEditableHandles();
        this.updateDrawingPanel();
        this.updateRoofMeasurementsControl();
        prepareLayoutEngine();
        updateContinueToLayoutButton();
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

    this.dom.drawObjects.innerHTML = rows.length ? rows.join("") : "<li>Aucun objet dessine.</li>";
    this.dom.drawObjects.querySelectorAll("[data-roof-id]").forEach((roofButton) => {
      roofButton.addEventListener("click", () => {
        const selectedRoofId = roofButton.getAttribute("data-roof-id");
        if (!selectedRoofId) {
          return;
        }
        this.state.drawing.selectedRoofPolygonId = selectedRoofId;
        activeRoofId = selectedRoofId;
        if (applicationState) {
          applicationState.activeRoofId = selectedRoofId;
        }
        this.renderDrawnObjects();
        this.renderEditableHandles();
        this.updateLayoutPanel();
        updateContinueToLayoutButton();
        prepareLayoutEngine();
      });
    });
    this.dom.drawTotalLength.textContent = formatDistance(totalLength);
    this.dom.drawTotalArea.textContent = formatArea(totalArea);
    this.dom.drawModeStatus.textContent = DRAW_MODE_LABELS[this.state.drawing.mode];
    this.dom.drawPendingPoints.textContent = String(this.state.drawing.currentPoints.length);
    this.dom.drawLivePerimeter.textContent = formatDistance(this.state.drawing.livePerimeterMeters);
    this.dom.drawLiveArea.textContent = formatArea(this.state.drawing.liveAreaSquareMeters);
    this.dom.drawCurrentVertex.textContent = this.state.drawing.currentVertex
      ? `${this.state.drawing.currentVertex.lat.toFixed(6)}, ${this.state.drawing.currentVertex.lng.toFixed(6)}`
      : "--.--, --.--";

    this.updateRoofMeasurementsControl();
    this.updateRoofZoomButtonState();
  }

  renderPanelLayouts() {
    if (!this.layoutLayerGroup) {
      return;
    }
    this.layoutLayerGroup.clearLayers();
    clearRenderedPanels(panels);

    if (workspaceMode !== "layout") {
      return;
    }

    this.state.drawing.panelLayouts.forEach((layout) => {
      const isSelectedLayout = layout.roofPolygonId === this.state.drawing.selectedRoofPolygonId;
      layout.panels.forEach((panel) => {
        panel.selected = isSelectedLayout && this.selectionManager.isSelected(panel.id);
        if (!Array.isArray(panel.latLngCorners) || panel.latLngCorners.length < 4) {
          return;
        }
        const isSelectedPanel = panel.selected;
        panel.layer = createPanelLayer(this.layoutLayerGroup, panel, {
          interactive: isSelectedLayout,
          state: {
            selected: isSelectedPanel,
            invalid: panel.valid === false,
            visible: true
          }
        });
        const layer = panel.layer;

        layer.bindTooltip(
          `Panneau ${panel.id} | ${panel.width.toFixed(2)}x${panel.height.toFixed(2)} m | rot ${panel.rotation}deg`,
          { direction: "center", className: "draw-metrics-tooltip" }
        );

        if (isSelectedLayout) {
          layer.on("mousedown", (event) => {
            this.beginPanelDrag(layout, panel, event.latlng);
            if (event.originalEvent) {
              window.L.DomEvent.stopPropagation(event);
            }
          });

          layer.on("click", (event) => {
            const additive = Boolean(event.originalEvent && (event.originalEvent.ctrlKey || event.originalEvent.shiftKey));
            if (additive) {
              this.selectionManager.toggle(panel.id);
            } else {
              this.selectionManager.select(panel.id, false);
            }
            selectedPanelIds = this.selectionManager.getSelectedIds();
            this.state.drawing.selectedPanelIds = [...selectedPanelIds];
            this.state.drawing.selectedPanelId = selectedPanelIds[0] || null;
            this.renderPanelLayouts();
            this.updateLayoutPanel();
            if (event.originalEvent) {
              window.L.DomEvent.stopPropagation(event);
            }
          });
        }
      });
    });
    panels = this.state.drawing.panelLayouts.flatMap((layout) => layout.panels);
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
    if (this.dom.panelWidth) this.dom.panelWidth.value = this.state.drawing.panelConfig.panelWidth.toFixed(3);
    if (this.dom.panelHeight) this.dom.panelHeight.value = this.state.drawing.panelConfig.panelHeight.toFixed(3);
    if (this.dom.panelGapHorizontal) this.dom.panelGapHorizontal.value = this.state.drawing.panelConfig.horizontalGap.toFixed(2);
    if (this.dom.panelGapVertical) this.dom.panelGapVertical.value = this.state.drawing.panelConfig.verticalGap.toFixed(2);
    if (this.dom.panelEdgeSetback) this.dom.panelEdgeSetback.value = this.state.drawing.panelConfig.edgeSetback.toFixed(2);
    if (this.dom.panelPowerKw) this.dom.panelPowerKw.value = this.state.drawing.panelConfig.powerPerPanelKw.toFixed(3);

    this.dom.layoutRoofId.textContent = selectedRoof ? selectedRoof.id : "Aucune toiture sélectionnée";
    if (this.dom.layoutRequestedPanelCount) {
      const requested = getDesiredPanelCount();
      this.dom.layoutRequestedPanelCount.textContent = Number.isFinite(requested) ? String(requested) : "-";
    }
    if (this.dom.panelSelectionStatus) {
      this.dom.panelSelectionStatus.textContent = selectedPanelIds.length > 1
        ? `${selectedPanelIds.length} panneaux sélectionnés`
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
    this.dom.selectionToolbar?.classList.toggle("is-hidden", selectedPanelIds.length === 0);
    this.dom.layoutOptimizedOrientation.textContent = layout
      ? (layout.orientation === PANEL_ORIENTATION.LANDSCAPE ? "Paysage" : "Portrait")
      : "-";
    this.dom.layoutPanelCount.textContent = layout ? String(layout.panelCount) : "0";
    this.dom.layoutInstalledPower.textContent = layout ? `${layout.installedPower.toFixed(2)} kWc` : "0.00 kWc";
    this.dom.layoutUsedArea.textContent = layout ? `${layout.usedArea.toFixed(2)} m2` : "0.00 m2";
    this.dom.layoutRemainingArea.textContent = layout ? `${layout.remainingArea.toFixed(2)} m2` : "0.00 m2";
    this.dom.layoutOccupancyRate.textContent = layout ? `${(layout.occupancyRate || 0).toFixed(1)} %` : "0.0 %";
    this.dom.layoutExcludedObstacles.textContent = layout ? String(layout.excludedByObstacles || 0) : "0";

    if (optimization && layout && optimization.orientation) {
      this.dom.layoutOptimizedOrientation.textContent = optimization.orientation === PANEL_ORIENTATION.LANDSCAPE
        ? "Paysage"
        : "Portrait";
      this.dom.layoutOccupancyRate.textContent = `${(optimization.occupancyRate || 0).toFixed(1)} %`;
      this.dom.layoutExcludedObstacles.textContent = String(optimization.excludedByObstacles || 0);
    }

    const obstacleCount = selectedRoof && Array.isArray(selectedRoof.obstacles) ? selectedRoof.obstacles.length : 0;
    const forbiddenCount = this.state.drawing.forbiddenZones.length;
    this.dom.layoutExclusionSummary.textContent = `Obstacles exclus : ${obstacleCount} | Zones interdites : ${forbiddenCount}`;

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
          this.googleMap = new window.google.maps.Map(this.dom.googleMap, {
            center: { lat: DEFAULT_PROJECT_POSITION.latitude, lng: DEFAULT_PROJECT_POSITION.longitude },
            zoom: this.state.zoom,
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
          this.googleMap.setCenter({ lat: DEFAULT_FRANCE_VIEW.latitude, lng: DEFAULT_FRANCE_VIEW.longitude });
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
    const hasKnownGps = Number.isFinite(this.state.latitude) && Number.isFinite(this.state.longitude);
    const center = hasKnownGps
      ? [this.state.latitude, this.state.longitude]
      : [DEFAULT_FRANCE_VIEW.latitude, DEFAULT_FRANCE_VIEW.longitude];

    const googleLayerActive = this.state.activeLayer === "googleSatellite" && this.googleMap;
    if (googleLayerActive) {
      this.googleMap.setCenter({ lat: center[0], lng: center[1] });
      this.googleMap.setZoom(this.state.zoom);
      return;
    }

    this.map.setView(center, this.state.zoom);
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

function setClientAddressStatus(message, type = "info") {
  const status = document.getElementById("client-location-status");
  if (!status) {
    return;
  }
  status.textContent = message;
  status.classList.remove("is-loading", "is-success", "is-warning", "is-error");
  if (type !== "info") {
    status.classList.add(`is-${type}`);
  }
}

function setClientLocationStatus(message, type = "info") {
  setClientAddressStatus(message, type);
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

function updateText(id, value) {
  const element = document.getElementById(id);
  if (element) {
    element.textContent = String(value);
  }
}

function getActiveRoofLayer() {
  const roofId = activeRoofId
    ?? applicationState?.activeRoofId
    ?? document.getElementById("roof-target-select")?.value
    ?? document.getElementById("layout-roof-select")?.value
    ?? null;

  if (!roofId) {
    return null;
  }

  const possibleRecords = [
    roofLayersById?.get?.(roofId),
    roofLayers?.get?.(roofId),
    roofLayers?.[roofId]
  ];

  const roofRecord = possibleRecords.find(Boolean) ?? null;

  if (!roofRecord) {
    return null;
  }

  activeRoofId = roofId;
  applicationState.activeRoofId = roofId;

  return roofRecord.layer
    ?? roofRecord.leafletLayer
    ?? roofRecord.polygon
    ?? roofRecord;
}

function flattenRoofLatLngs(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  if (
    value.length > 0
    && Number.isFinite(value[0]?.lat)
    && Number.isFinite(value[0]?.lng)
  ) {
    return value;
  }

  for (const item of value) {
    const flattened = flattenRoofLatLngs(item);
    if (flattened.length >= 3) {
      return flattened;
    }
  }

  return [];
}

function isUsableRoofLayer(layer) {
  if (!layer || typeof layer.getLatLngs !== "function") {
    return false;
  }

  const latLngs = flattenRoofLatLngs(layer.getLatLngs());
  return latLngs.length >= 3;
}

function findFirstUsableRoofLayer() {
  const collections = [
    roofLayersById,
    roofLayers
  ];

  for (const collection of collections) {
    if (!collection) {
      continue;
    }

    if (collection instanceof Map) {
      for (const [id, record] of collection.entries()) {
        const layer = record?.layer ?? record?.leafletLayer ?? record?.polygon ?? record;
        if (isUsableRoofLayer(layer)) {
          activeRoofId = id;
          if (applicationState) {
            applicationState.activeRoofId = id;
          }
          return layer;
        }
      }
    }

    if (Array.isArray(collection)) {
      for (const record of collection) {
        const id = record?.id ?? record?.roofId ?? null;
        const layer = record?.layer ?? record?.leafletLayer ?? record?.polygon ?? record;
        if (isUsableRoofLayer(layer)) {
          if (id) {
            activeRoofId = id;
            if (applicationState) {
              applicationState.activeRoofId = id;
            }
          }
          return layer;
        }
      }
    }

    if (typeof collection === "object" && !(collection instanceof Map)) {
      for (const [id, record] of Object.entries(collection)) {
        const layer = record?.layer ?? record?.leafletLayer ?? record?.polygon ?? record;
        if (isUsableRoofLayer(layer)) {
          activeRoofId = id;
          if (applicationState) {
            applicationState.activeRoofId = id;
          }
          return layer;
        }
      }
    }
  }

  return null;
}

function getActiveRoofLatLngs() {
  let roofLayer = getActiveRoofLayer();

  if (!isUsableRoofLayer(roofLayer)) {
    roofLayer = findFirstUsableRoofLayer();
  }

  if (!isUsableRoofLayer(roofLayer)) {
    return [];
  }

  return flattenRoofLatLngs(roofLayer.getLatLngs());
}

function hasUsableRoofForLayout() {
  const latLngs = getActiveRoofLatLngs();
  return latLngs.length >= 3;
}

function getRequestedPanelCount() {
  const input = document.getElementById("desired-panel-count");
  const value = Number.parseInt(input?.value ?? "", 10);
  if (!Number.isFinite(value) || value < 1) {
    return null;
  }
  return Math.min(value, 500);
}

function getSelectedPanelOrientation() {
  const landscape = document.getElementById("panel-orientation-landscape");
  return landscape?.checked ? "landscape" : "portrait";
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

function prepareLayoutEngine() {
  const map = workspaceProvider?.map;
  if (!map) {
    setLayoutStatus("La carte n’est pas initialisée.", "error");
    return null;
  }

  const roofLatLngs = getActiveRoofLatLngs();
  if (roofLatLngs.length < 3) {
    setLayoutStatus("Aucune toiture valide n’est disponible.", "warning");
    return null;
  }

  const orientation = getSelectedPanelOrientation();
  const dimensions = getOrientedPanelDimensions(DEFAULT_PANEL_PROFILE, orientation);
  const angle = getRequestedLayoutAngle();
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

function handlePanelClick(panel) {
  if (!panel) {
    return;
  }
  selectPanel(panel.id, false);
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
  renderPanels(map, panels, {
    layerGroup: group,
    pane: "solarPanelsPane",
    onPanelClick: handlePanelClick,
    interactive: true,
    getState: (panel) => ({
      selected: selectedPanelIds.includes(panel.id),
      invalid: panel.valid === false,
      visible: true
    })
  });

  updatePanelLayersVisibility();
  workspaceProvider?.updateLayoutPanel?.();
}

function updateLayoutStatistics() {
  const panelCount = panels.length;
  const totalPowerKwp = panelCount * DEFAULT_PANEL_PROFILE.powerKwp;
  const totalAreaM2 = panelCount * DEFAULT_PANEL_PROFILE.areaM2;

  updateText("installed-panel-count", panelCount);
  updateText("installed-power", `${totalPowerKwp.toFixed(2)} kWc`);
  updateText("installed-panel-area", `${totalAreaM2.toFixed(2)} m²`);
  updateText("layout-panel-count", panelCount);
  updateText("layout-installed-power", `${totalPowerKwp.toFixed(2)} kWc`);
  updateText("layout-used-area", `${totalAreaM2.toFixed(2)} m2`);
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
  const roofId = activeRoofId || applicationState.activeRoofId;
  if (!workspaceProvider || !roofId) {
    return;
  }

  const selectedRoof = workspaceProvider.state?.drawing?.roofPolygons?.find((roof) => roof.id === roofId) || null;
  const panelArea = DEFAULT_PANEL_PROFILE.areaM2;
  const layoutPayload = {
    roofPolygonId: roofId,
    panels,
    panelCount: panels.length,
    installedPower: panels.length * DEFAULT_PANEL_PROFILE.powerKwp,
    usedArea: panels.length * panelArea,
    remainingArea: selectedRoof ? Math.max(selectedRoof.area - (panels.length * panelArea), 0) : 0,
    orientation: getSelectedPanelOrientation(),
    panelWidth: getOrientedPanelDimensions(DEFAULT_PANEL_PROFILE, getSelectedPanelOrientation()).widthM,
    panelHeight: getOrientedPanelDimensions(DEFAULT_PANEL_PROFILE, getSelectedPanelOrientation()).heightM,
    horizontalGap: 0.03,
    verticalGap: 0.03,
    edgeSetback: 0.20,
    powerPerPanelKw: DEFAULT_PANEL_PROFILE.powerKwp,
    occupancyRate: selectedRoof && selectedRoof.area > 0
      ? Math.min(((panels.length * panelArea) / selectedRoof.area) * 100, 100)
      : 0,
    excludedByObstacles: 0,
    startOffsetX: 0,
    startOffsetY: 0,
    angle: getRequestedLayoutAngle()
  };

  const existingIndex = workspaceProvider.state.drawing.panelLayouts.findIndex((item) => item.roofPolygonId === roofId);
  if (existingIndex >= 0) {
    workspaceProvider.state.drawing.panelLayouts[existingIndex] = layoutPayload;
  } else {
    workspaceProvider.state.drawing.panelLayouts.push(layoutPayload);
  }
  workspaceProvider.state.drawing.selectedRoofPolygonId = roofId;
  workspaceProvider.state.drawing.selectedPanelId = null;
  workspaceProvider.state.drawing.selectedPanelIds = [];
  workspaceProvider.selectionManager.clear();
  selectedPanelIds = [];
}

function generateRequestedLayout() {
  setLayoutStatus("Génération en cours…", "info");

  const engine = prepareLayoutEngine();
  if (!engine) {
    return;
  }

  const requestedCount = getRequestedPanelCount();
  let generatedPanels = [];

  try {
    generatedPanels = requestedCount
      ? engine.generateLayoutForTargetCount(requestedCount)
      : engine.generateLayout({ targetPanelCount: null });
  } catch (error) {
    console.error(error);
    setLayoutStatus("Erreur pendant le calcul du calepinage.", "error");
    return;
  }

  if (!Array.isArray(generatedPanels)) {
    setLayoutStatus("Le moteur a renvoyé un résultat invalide.", "error");
    return;
  }

  if (generatedPanels.length === 0) {
    setLayoutStatus(
      "Aucun panneau Jinko 500 Wc ne peut être placé avec les réglages actuels.",
      "warning"
    );
    return;
  }

  panels = normalizeGeneratedPanels(generatedPanels);
  syncGeneratedPanelsToState();
  renderCurrentPanels();
  updateLayoutStatistics();

  const suffix = requestedCount && panels.length < requestedCount
    ? ` sur ${requestedCount} demandés`
    : "";

  setLayoutStatus(
    `${panels.length} panneaux générés${suffix}.`,
    panels.length === requestedCount || !requestedCount ? "success" : "warning"
  );
}

function optimizeCurrentLayout() {
  const engine = prepareLayoutEngine();
  if (!engine) {
    return;
  }

  const targetPanelCount = getRequestedPanelCount();
  const result = optimizeLayout(engine, {
    targetPanelCount
  });

  const optimizedPanels = result?.panels ?? result ?? [];
  if (!Array.isArray(optimizedPanels) || optimizedPanels.length === 0) {
    setLayoutStatus("Aucune disposition optimisée valide n’a été trouvée.", "warning");
    return;
  }

  panels = normalizeGeneratedPanels(optimizedPanels);
  syncGeneratedPanelsToState();
  renderCurrentPanels();
  updateLayoutStatistics();
  setLayoutStatus(`${panels.length} panneaux optimisés.`, "success");
}

function buildClientAddressQuery() {
  const street = document.getElementById("client-street-input")?.value.trim() || "";
  const postcode = document.getElementById("client-postcode-input")?.value.trim() || "";
  const city = document.getElementById("client-city-input")?.value.trim() || "";
  return {
    street,
    postcode,
    city,
    query: [street, postcode, city].filter(Boolean).join(" ")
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
  const params = new URLSearchParams({
    q: address.query,
    limit: "8",
    autocomplete: "0",
    country: "France"
  });
  if (address.postcode) {
    params.set("postcode", address.postcode);
  }
  if (address.city) {
    params.set("city", address.city);
  }
  const response = await fetch(`${GEOCODING_ENDPOINT}?${params.toString()}`, {
    headers: { Accept: "application/json" }
  });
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

function displayClientAddressResults(results) {
  const container = document.getElementById("client-address-results");
  if (!container) {
    return;
  }
  container.innerHTML = "";
  if (!results.length) {
    container.textContent = "Aucune adresse trouvée.";
    return;
  }
  results.forEach((result) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "client-address-result";
    button.innerHTML = `<strong>${result.label}</strong><span>${result.postcode} ${result.city}</span><span>${result.kind || "adresse"} | score ${result.score.toFixed(2)}</span>`;
    button.addEventListener("click", () => {
      selectClientAddressResult(result);
    });
    container.appendChild(button);
  });
}

function centerMapOnClientAddress(result) {
  if (!workspaceProvider?.map || !result) {
    return;
  }
  const latitude = Number.parseFloat(result.lat);
  const longitude = Number.parseFloat(result.lng);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return;
  }
  workspaceProvider.setBaseLayer("ignOrthophoto");
  const zoom = Math.min(workspaceProvider.map.getMaxZoom(), 20);
  workspaceProvider.map.setView([latitude, longitude], zoom, { animate: true });
  if (!clientLocationMarker) {
    clientLocationMarker = window.L.marker([latitude, longitude], { draggable: true }).addTo(workspaceProvider.map);
    clientLocationMarker.on("dragend", () => {
      const position = clientLocationMarker.getLatLng();
      selectedClientAddressResult = {
        ...(selectedClientAddressResult || result),
        lat: position.lat,
        lng: position.lng,
        manuallyAdjusted: true
      };
      applicationState.clientLocationConfirmed = false;
      setClientLocationStatus("Déplacez le repère sur le centre de la maison si nécessaire.", "warning");
      updateContinueToLayoutButton();
    });
  } else {
    clientLocationMarker.setLatLng([latitude, longitude]);
  }
  clientLocationMarker.bindPopup("Déplacez le repère sur le centre de la maison si nécessaire.").openPopup();
}

function selectClientAddressResult(result) {
  selectedClientAddressResult = { ...result, manuallyAdjusted: false };
  applicationState.clientLocationConfirmed = false;
  centerMapOnClientAddress(result);
  const confirmButton = document.getElementById("confirm-client-location-button");
  if (confirmButton) {
    confirmButton.disabled = false;
  }
  if (getAddressResultPrecision(result) !== "exacte") {
    setClientLocationStatus("Le géocodeur a trouvé la rue, mais pas la maison exacte. Déplacez le repère sur le bâtiment.", "warning");
  } else {
    setClientLocationStatus("Adresse sélectionnée. Vérifiez le repère puis confirmez la maison.", "success");
  }
  updateContinueToLayoutButton();
}

function confirmClientLocation() {
  if (!workspaceProvider) {
    return;
  }
  if (!clientLocationMarker) {
    setClientLocationStatus("Sélectionnez d’abord une maison.", "error");
    return;
  }

  const confirmedLatLng = clientLocationMarker.getLatLng();
  const latitude = confirmedLatLng?.lat;
  const longitude = confirmedLatLng?.lng;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    setClientLocationStatus("La position choisie est invalide.", "error");
    return;
  }

  applicationState.clientLocationConfirmed = true;
  applicationState.clientLatitude = latitude;
  applicationState.clientLongitude = longitude;
  workspaceProvider.state.latitude = latitude;
  workspaceProvider.state.longitude = longitude;
  confirmedClientLocation = {
    ...(selectedClientAddressResult || {}),
    label: selectedClientAddressResult?.label || "Maison confirmée",
    lat: latitude,
    lng: longitude,
    precision: selectedClientAddressResult?.manuallyAdjusted
      ? "ajustée manuellement"
      : (selectedClientAddressResult ? getAddressResultPrecision(selectedClientAddressResult) : "exacte")
  };
  document.getElementById("confirmed-address-display").textContent = confirmedClientLocation.label || "Maison confirmée";
  document.getElementById("confirmed-address-precision").textContent = confirmedClientLocation.precision || "exacte";
  workspaceProvider.setStatus(GPS_STATUS.VALIDATED);
  setClientLocationStatus("Maison confirmée. Dessinez maintenant la toiture.", "success");
  updateContinueToLayoutButton();
}

function centerMarkerOnMap() {
  if (!workspaceProvider?.map) {
    return;
  }
  const center = workspaceProvider.map.getCenter();
  if (!clientLocationMarker) {
    clientLocationMarker = window.L.marker(center, { draggable: true }).addTo(workspaceProvider.map);
  } else {
    clientLocationMarker.setLatLng(center);
  }
  selectedClientAddressResult = {
    ...(selectedClientAddressResult || {}),
    label: selectedClientAddressResult?.label || "Position ajustée manuellement",
    lat: center.lat,
    lng: center.lng,
    manuallyAdjusted: true
  };
  applicationState.clientLocationConfirmed = false;
  document.getElementById("confirm-client-location-button")?.removeAttribute("disabled");
  setClientLocationStatus("Repère placé au centre de la carte. Confirmez la maison.", "warning");
  updateContinueToLayoutButton();
}

function clearClientAddressSearch() {
  ["client-name-input", "client-street-input", "client-postcode-input", "client-city-input"].forEach((id) => {
    const field = document.getElementById(id);
    if (field) {
      field.value = "";
    }
  });
  const results = document.getElementById("client-address-results");
  if (results) {
    results.innerHTML = "";
  }
  if (clientLocationMarker) {
    clientLocationMarker.remove();
    clientLocationMarker = null;
  }
  selectedClientAddressResult = null;
  confirmedClientLocation = null;
  applicationState.clientLocationConfirmed = false;
  applicationState.clientLatitude = null;
  applicationState.clientLongitude = null;
  document.getElementById("confirm-client-location-button")?.setAttribute("disabled", "true");
  setClientLocationStatus("", "info");
  updateContinueToLayoutButton();
}

async function searchClientAddresses() {
  const button = document.getElementById("find-client-home-button");
  const requestedAddress = buildClientAddressQuery();
  if (!requestedAddress.query) {
    setClientLocationStatus("Veuillez saisir une adresse plus précise.", "warning");
    return;
  }
  button?.setAttribute("disabled", "true");
  setClientLocationStatus("Recherche en cours…", "loading");
  try {
    const results = normalizeAddressResults(await geocodeClientAddress(requestedAddress))
      .sort((left, right) => scoreAddressResult(right, requestedAddress) - scoreAddressResult(left, requestedAddress));
    displayClientAddressResults(results);
    setClientLocationStatus(results.length ? "Choisissez l’adresse la plus précise." : "Adresse introuvable", results.length ? "success" : "warning");
  } catch (error) {
    setClientLocationStatus("Service de recherche indisponible", "error");
  } finally {
    button?.removeAttribute("disabled");
  }
}

function getDesiredPanelCount() {
  return getRequestedPanelCount();
}

function updateDesiredPanelCountStatus(requested, generated, maximum) {
  const status = document.getElementById("desired-panel-count-status");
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

function generateDesiredPanelCountLayout() {
  if (!workspaceProvider) {
    return;
  }
  const desiredField = document.getElementById("desired-panel-count");
  const requested = getDesiredPanelCount();
  if (desiredField && desiredField.value.trim() !== "" && !Number.isFinite(requested)) {
    updateDesiredPanelCountStatus(0, 0, 0);
    const status = document.getElementById("desired-panel-count-status");
    if (status) {
      status.textContent = "Veuillez saisir un nombre entier valide.";
      status.classList.remove("is-loading", "is-success", "is-warning", "is-error");
      status.classList.add("is-error");
    }
    return;
  }
  if (!Number.isFinite(requested)) {
    workspaceProvider.recalculateSelectedPanelLayout();
    const selectedRoof = workspaceProvider.getSelectedRoofPolygon();
    const layout = selectedRoof ? workspaceProvider.getPanelLayoutByRoofId(selectedRoof.id) : null;
    updateDesiredPanelCountStatus(null, layout ? layout.panelCount : 0, layout ? layout.panelCount : 0);
    return;
  }
  const selectedRoof = workspaceProvider.getSelectedRoofPolygon();
  if (!selectedRoof) {
    updateDesiredPanelCountStatus(requested, 0, 0);
    return;
  }
  workspaceProvider.syncPanelConfigFromDom();
  const config = {
    ...workspaceProvider.state.drawing.panelConfig,
    forbiddenZones: workspaceProvider.state.drawing.forbiddenZones,
    targetPanelCount: requested
  };
  const maximumLayout = workspaceProvider.panelLayoutEngine.generateLayout(selectedRoof, {
    ...config,
    targetPanelCount: null
  });
  const targetedLayout = workspaceProvider.panelLayoutEngine.generateLayout(selectedRoof, config);
  const existingIndex = workspaceProvider.state.drawing.panelLayouts.findIndex((item) => item.roofPolygonId === selectedRoof.id);
  if (existingIndex >= 0) {
    workspaceProvider.state.drawing.panelLayouts[existingIndex] = targetedLayout;
  } else {
    workspaceProvider.state.drawing.panelLayouts.push(targetedLayout);
  }
  panels = targetedLayout.panels;
  workspaceProvider.state.drawing.optimizationResult = workspaceProvider.panelLayoutEngine.createLayoutOptimizationResult({
    orientation: targetedLayout.orientation,
    panels: targetedLayout.panels,
    panelCount: targetedLayout.panelCount,
    installedPower: targetedLayout.installedPower,
    usedArea: targetedLayout.usedArea,
    occupancyRate: targetedLayout.occupancyRate,
    excludedByObstacles: targetedLayout.excludedByObstacles,
    startOffsetX: targetedLayout.startOffsetX,
    startOffsetY: targetedLayout.startOffsetY,
    angle: targetedLayout.angle
  });
  workspaceProvider.renderPanelLayouts();
  workspaceProvider.updateLayoutPanel();
  updateDesiredPanelCountStatus(requested, targetedLayout.panelCount, maximumLayout.panelCount);
}

function selectPanel(panelId, additive = false) {
  if (!workspaceProvider) {
    return;
  }
  workspaceProvider.selectionManager.select(panelId, additive);
  selectedPanelIds = workspaceProvider.selectionManager.getSelectedIds();
  workspaceProvider.state.drawing.selectedPanelIds = [...selectedPanelIds];
  workspaceProvider.state.drawing.selectedPanelId = selectedPanelIds[0] || null;
}

function togglePanelSelection(panelId) {
  if (!workspaceProvider) {
    return;
  }
  workspaceProvider.selectionManager.toggle(panelId);
  selectedPanelIds = workspaceProvider.selectionManager.getSelectedIds();
  workspaceProvider.state.drawing.selectedPanelIds = [...selectedPanelIds];
  workspaceProvider.state.drawing.selectedPanelId = selectedPanelIds[0] || null;
}

function clearPanelSelection() {
  if (!workspaceProvider) {
    return;
  }
  workspaceProvider.selectionManager.clear();
  selectedPanelIds = [];
  workspaceProvider.state.drawing.selectedPanelIds = [];
  workspaceProvider.state.drawing.selectedPanelId = null;
}

function restoreSelectedPanelsState(layout, snapshot) {
  if (!layout || !Array.isArray(snapshot)) {
    return;
  }
  snapshot.forEach((savedPanel) => {
    const target = layout.panels.find((panel) => panel.id === savedPanel.id);
    if (!target) {
      return;
    }
    target.latLngCorners = [...savedPanel.latLngCorners];
    target.x = savedPanel.x;
    target.y = savedPanel.y;
    target.center = savedPanel.center ? { ...savedPanel.center } : { x: savedPanel.x, y: savedPanel.y };
  });
}

function validateSelectedPanelsMove(layout, candidatePanels) {
  return candidatePanels.every((candidatePanel) => workspaceProvider.isPanelPlacementValid(layout, candidatePanel.id, candidatePanel.latLngCorners));
}

function moveSelectedPanels(deltaLat, deltaLng) {
  if (!workspaceProvider) {
    return false;
  }
  const selectedRoof = workspaceProvider.getSelectedRoofPolygon();
  const layout = selectedRoof ? workspaceProvider.getPanelLayoutByRoofId(selectedRoof.id) : null;
  if (!layout) {
    return false;
  }
  const selectedIdsSet = new Set(selectedPanelIds);
  const candidatePanels = layout.panels
    .filter((panel) => selectedIdsSet.has(panel.id))
    .map((panel) => ({
      ...panel,
      latLngCorners: panel.latLngCorners.map((corner) => window.L.latLng(corner.lat + deltaLat, corner.lng + deltaLng))
    }));
  if (!validateSelectedPanelsMove(layout, candidatePanels)) {
    return false;
  }
  candidatePanels.forEach((candidatePanel) => {
    const target = layout.panels.find((panel) => panel.id === candidatePanel.id);
    if (target) {
      target.latLngCorners = candidatePanel.latLngCorners;
    }
  });
  return true;
}

function setPanelOrientation(orientation) {
  workspaceProvider?.applyPanelProfileOrientation(orientation);
  if (workspaceProvider) {
    workspaceProvider.state.drawing.panelConfig.orientation = orientation;
  }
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
  if (!workspaceProvider || !selectedPanelIds.length) {
    return;
  }
  const selectedRoof = workspaceProvider.getSelectedRoofPolygon();
  const layout = selectedRoof ? workspaceProvider.getPanelLayoutByRoofId(selectedRoof.id) : null;
  if (!layout) {
    return;
  }
  const selectedPanels = layout.panels.filter((panel) => selectedPanelIds.includes(panel.id));
  const rotatedPanels = selectedPanels.length === 1
    ? [rotateSinglePanel(selectedPanels[0], (selectedPanels[0].angle || selectedPanels[0].rotation || 0) + deltaAngle)]
    : rotatePanelGroup(selectedPanels, (selectedPanels[0].angle || selectedPanels[0].rotation || 0) + deltaAngle);
  if (!validateRotatedPanels(rotatedPanels, workspaceProvider.rotationController.getContext(selectedPanels))) {
    return;
  }
  workspaceProvider.rotationController.onChange(rotatedPanels, deltaAngle);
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
  if (modulePlaceholder) {
    modulePlaceholder.classList.add("is-hidden");
  }
  if (cartographyModule) {
    cartographyModule.hidden = false;
  }

  const latitudeInput = document.querySelector("#gps-latitude");
  const longitudeInput = document.querySelector("#gps-longitude");
  if (!workspaceState) {
    workspaceState = getCartographyState(latitudeInput, longitudeInput);
  }

  if (!workspaceProvider) {
    const providerDom = {
      map: document.querySelector("#leaflet-map"),
      googleMap: document.querySelector("#google-map"),
      error: document.querySelector("#leaflet-error"),
      clientNameInput: document.querySelector("#client-name-input"),
      clientStreetInput: document.querySelector("#client-street-input"),
      clientPostcodeInput: document.querySelector("#client-postcode-input"),
      clientCityInput: document.querySelector("#client-city-input"),
      clientAddressResults: document.querySelector("#client-address-results"),
      clientLocationStatus: document.querySelector("#client-location-status"),
      findClientHomeButton: document.querySelector("#find-client-home-button"),
      confirmClientLocationButton: document.querySelector("#confirm-client-location-button"),
      centerMarkerOnMapButton: document.querySelector("#center-marker-on-map-button"),
      continueToLayoutButton: document.querySelector("#continue-to-layout-button"),
      backToClientButton: document.querySelector("#back-to-client-button"),
      confirmedAddressDisplay: document.querySelector("#confirmed-address-display"),
      confirmedAddressPrecision: document.querySelector("#confirmed-address-precision"),
      cursor: document.querySelector("#cursor-coordinates"),
      recenter: document.querySelector("#recenter-gps"),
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
      layoutDeletePanel: document.querySelector("#layout-delete-panel"),
      layoutClearGrid: document.querySelector("#layout-clear-grid"),
      layoutRoofId: document.querySelector("#layout-roof-id"),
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
    workspaceProvider.init();
  } else {
    workspaceProvider.refreshWorkspaceMode();
  }
}

function getActiveRoof() {
  const latLngs = getActiveRoofLatLngs();
  return latLngs.length ? { points: latLngs } : null;
}

function hasConfirmedClientLocation() {
  return applicationState.clientLocationConfirmed === true;
}

function hasValidActiveRoof() {
  return getActiveRoofLatLngs().length >= 3;
}

function canContinueToLayout() {
  return hasConfirmedClientLocation() && hasValidActiveRoof();
}

function getLayoutBlockingReason() {
  if (!hasConfirmedClientLocation()) {
    return "La maison n’est pas encore confirmée.";
  }
  if (!hasValidActiveRoof()) {
    return "Aucune toiture valide n’est dessinée.";
  }
  return "";
}

function updateContinueToLayoutButton() {
  const button = document.getElementById("continue-to-layout-button");
  const status = document.getElementById("continue-to-layout-status");
  if (!button) {
    return;
  }

  const roofPoints = getActiveRoofLatLngs();
  const debugMessage = `Toiture active : ${activeRoofId ?? "aucune"} — ${roofPoints.length} sommets détectés`;
  const enabled = canContinueToLayout();
  button.disabled = !enabled;
  button.setAttribute("aria-disabled", enabled ? "false" : "true");
  button.title = enabled
    ? "Ouvrir le calepinage photovoltaïque"
    : "Confirmez la maison puis dessinez une toiture";

  if (status) {
    if (enabled) {
      status.textContent = "";
    } else if (hasConfirmedClientLocation() && roofPoints.length < 3) {
      status.textContent = `${getLayoutBlockingReason()} ${debugMessage}`;
    } else {
      status.textContent = getLayoutBlockingReason();
    }
  }
}

function updateContinueToLayoutState() {
  updateContinueToLayoutButton();
}

function setApplicationStep(step) {
  const normalizedStep = step === "layout" ? "layout" : "client";
  if (normalizedStep === "layout" && !canContinueToLayout()) {
    setClientLocationStatus(
      "Confirmez la maison et dessinez une toiture avant de continuer.",
      "warning"
    );
    updateContinueToLayoutButton();
    return false;
  }

  applicationState.currentStep = normalizedStep;
  workspaceMode = normalizedStep;
  document.body.classList.toggle("workspace-mode-cartography", workspaceMode === "client");
  document.body.classList.toggle("workspace-mode-layout", workspaceMode === "layout");
  clientStepButton?.classList.toggle("is-active", workspaceMode === "client");
  layoutStepButton?.classList.toggle("is-active", workspaceMode === "layout");
  clientStepButton?.setAttribute("aria-selected", workspaceMode === "client" ? "true" : "false");
  layoutStepButton?.setAttribute("aria-selected", workspaceMode === "layout" ? "true" : "false");
  clientStepView?.classList.toggle("is-hidden", workspaceMode !== "client");
  clientStepSidebar?.classList.toggle("is-hidden", workspaceMode !== "client");
  layoutStepView?.classList.toggle("is-hidden", workspaceMode !== "layout");
  cartographyTools?.classList.toggle("is-hidden", workspaceMode !== "client");
  layoutTools?.classList.toggle("is-hidden", workspaceMode !== "layout");

  if (normalizedStep === "client") {
    title.textContent = "Coordonnées client et localisation";
    breadcrumb.textContent = "Coordonnées client";
    description.textContent = "Recherchez l’adresse, confirmez la maison puis dessinez la toiture.";
  } else {
    title.textContent = "Calepinage photovoltaïque";
    breadcrumb.textContent = "Calepinage";
    description.textContent = "Choisissez le nombre de panneaux, leur position et leur orientation.";
  }

  updatePanelLayersVisibility();
  window.setTimeout(() => {
    workspaceProvider?.map?.invalidateSize();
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
      setLayoutStatus("Aucune toiture valide n’est disponible.", "warning");
    }
  }, 150);

  return true;
}

function bindStepNavigationListeners() {
  if (stepNavigationListenersBound) {
    return;
  }

  clientStepButton?.addEventListener("click", () => {
    setApplicationStep("client");
  });

  layoutStepButton?.addEventListener("click", () => {
    setApplicationStep("layout");
  });

  const continueToLayoutButton = document.getElementById("continue-to-layout-button");
  continueToLayoutButton?.addEventListener("click", (event) => {
    event.preventDefault();
    if (!canContinueToLayout()) {
      updateContinueToLayoutButton();
      setClientLocationStatus(
        "Confirmez la maison puis dessinez une toiture.",
        "warning"
      );
      return;
    }
    setApplicationStep("layout");
  });

  const backToClientButton = document.getElementById("back-to-client-button");
  backToClientButton?.addEventListener("click", () => {
    setApplicationStep("client");
  });

  stepNavigationListenersBound = true;
}

renderCartographyModule();
bindStepNavigationListeners();
setApplicationStep("client");
updateContinueToLayoutButton();
