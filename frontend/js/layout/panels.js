import {
  getPolygonBounds,
  polygonIntersectsPolygon,
  rotatePoint
} from "./geometry.js";
import {
  doesPolygonIntersectRoofBoundary,
  getInsetRoofPolygon,
  isPolygonFullyInsideRoof
} from "./roof.js";

export const DEFAULT_PANEL_PROFILE = Object.freeze({
  manufacturer: "Jinko Solar",
  model: "Jinko 500 Wc",
  powerWp: 500,
  powerKwp: 0.5,
  lengthM: 1.961,
  widthM: 1.134,
  thicknessM: 0.03,
  weightKg: 27.0,
  areaM2: 2.223774
});

export function getOrientedPanelDimensions(
  profile = DEFAULT_PANEL_PROFILE,
  orientation = "portrait"
) {
  if (orientation === "landscape") {
    return {
      widthM: profile.lengthM,
      heightM: profile.widthM
    };
  }

  return {
    widthM: profile.widthM,
    heightM: profile.lengthM
  };
}

export function createPanelModel(options) {
  return {
    id: options.id,
    center: { x: options.center.x, y: options.center.y },
    width: options.width,
    height: options.height,
    angle: options.angle || 0,
    orientation: options.orientation || "portrait",
    row: Number.isFinite(options.row) ? options.row : null,
    column: Number.isFinite(options.column) ? options.column : null,
    selected: Boolean(options.selected),
    valid: options.valid !== false,
    layer: options.layer || null,
    latLngCorners: options.latLngCorners || []
  };
}

export function getPanelDimensions(panel) {
  return { width: panel.width, height: panel.height };
}

export function getPanelCorners(panel) {
  const halfWidth = panel.width / 2;
  const halfHeight = panel.height / 2;
  const baseCorners = [
    { x: panel.center.x - halfWidth, y: panel.center.y - halfHeight },
    { x: panel.center.x + halfWidth, y: panel.center.y - halfHeight },
    { x: panel.center.x + halfWidth, y: panel.center.y + halfHeight },
    { x: panel.center.x - halfWidth, y: panel.center.y + halfHeight }
  ];
  return baseCorners.map((corner) => rotatePoint(corner, panel.center, panel.angle || 0));
}

export function getPanelPolygon(panel) {
  return getPanelCorners(panel);
}

export function clonePanel(panel) {
  return createPanelModel({
    ...panel,
    center: { ...panel.center },
    latLngCorners: Array.isArray(panel.latLngCorners) ? [...panel.latLngCorners] : [],
    layer: panel.layer || null
  });
}

export function clonePanels(panels) {
  return panels.map((panel) => clonePanel(panel));
}

export function getPanelsBounds(panels) {
  return getPolygonBounds(panels.flatMap((panel) => getPanelPolygon(panel)));
}

export function getPanelsCenter(panels) {
  const bounds = getPanelsBounds(panels);
  return {
    x: (bounds.minX + bounds.maxX) / 2,
    y: (bounds.minY + bounds.maxY) / 2
  };
}

export function doPanelsOverlap(panelA, panelB, safetyGap = 0) {
  const polygonA = getPanelPolygon(panelA);
  const polygonB = getPanelPolygon(panelB);
  if (!polygonIntersectsPolygon(polygonA, polygonB)) {
    return false;
  }
  if (safetyGap <= 0) {
    return true;
  }
  const expandedA = clonePanel(panelA);
  expandedA.width += safetyGap;
  expandedA.height += safetyGap;
  return polygonIntersectsPolygon(getPanelPolygon(expandedA), polygonB);
}

export function isPanelInsideRoof(panel, roofPolygon) {
  return isPolygonFullyInsideRoof(getPanelPolygon(panel), roofPolygon);
}

export function doesPanelIntersectObstacles(panel, obstacles) {
  return (obstacles || []).some((obstacle) => polygonIntersectsPolygon(getPanelPolygon(panel), obstacle));
}

export function isPanelPlacementValid(panel, context) {
  const roofPolygon = context.insetRoofPolygon || getInsetRoofPolygon(context.roofPolygon, context.margin || 0);
  if (!isPanelInsideRoof(panel, roofPolygon)) {
    return false;
  }
  if (doesPolygonIntersectRoofBoundary(getPanelPolygon(panel), roofPolygon)) {
    return false;
  }
  if (doesPanelIntersectObstacles(panel, context.obstacles || [])) {
    return false;
  }
  return !(context.panels || []).some((otherPanel) => {
    if (!otherPanel || otherPanel.id === panel.id || otherPanel.id === context.ignoredPanelId) {
      return false;
    }
    return doPanelsOverlap(panel, otherPanel, context.safetyGap || 0);
  });
}