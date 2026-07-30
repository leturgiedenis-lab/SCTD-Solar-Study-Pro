import { degreesToRadians, distanceBetweenPoints, getPolygonBounds, getPolygonCentroid } from "./geometry.js";
import {
  clonePanels,
  createPanelModel,
  DEFAULT_PANEL_PROFILE,
  getOrientedPanelDimensions,
  isPanelPlacementValid
} from "./panels.js";
import { getInsetRoofPolygon, getRoofReferenceEdge as resolveRoofReferenceEdge } from "./roof.js";

function normalizeReferenceAngle(angle) {
  let normalized = Number.isFinite(angle) ? angle : 0;
  while (normalized > 180) {
    normalized -= 360;
  }
  while (normalized <= -180) {
    normalized += 360;
  }
  return normalized;
}

export function getLongestRoofEdge(points) {
  if (!Array.isArray(points) || points.length < 2) {
    return null;
  }

  let longestEdge = null;
  let longestLengthSquared = -1;

  for (let index = 0; index < points.length; index += 1) {
    const start = points[index];
    const end = points[(index + 1) % points.length];
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const lengthSquared = (dx * dx) + (dy * dy);

    if (lengthSquared > longestLengthSquared) {
      longestLengthSquared = lengthSquared;
      longestEdge = {
        start,
        end,
        index
      };
    }
  }

  return longestEdge;
}

export class LayoutEngine {
  constructor(options) {
    this.map = options.map || null;
    this.roofPolygon = options.roofPolygon || [];
    this.obstacles = options.obstacles || [];
    this.panelProfile = options.panelProfile || DEFAULT_PANEL_PROFILE;
    const initialDimensions = getOrientedPanelDimensions(this.panelProfile, options.orientation || "portrait");
    this.panelWidth = options.panelWidth || initialDimensions.widthM;
    this.panelHeight = options.panelHeight || initialDimensions.heightM;
    this.horizontalGap = options.horizontalGap || 0.03;
    this.verticalGap = options.verticalGap || 0.03;
    this.margin = options.margin || 0;
    this.orientation = options.orientation || "portrait";
    this.angle = Number.isFinite(options.angle) ? options.angle : null;
    this.referenceEdgeIndex = Number.isFinite(options.referenceEdgeIndex) ? options.referenceEdgeIndex : null;
    this.lastValidLayout = [];
  }

  setRoofPolygon(roofPolygon) { this.roofPolygon = roofPolygon || []; }
  setObstacles(obstacles) { this.obstacles = obstacles || []; }
  setPanelDimensions(width, height) { this.panelWidth = width; this.panelHeight = height; }
  setGaps(horizontalGap, verticalGap) { this.horizontalGap = horizontalGap; this.verticalGap = verticalGap; }
  setMargin(margin) { this.margin = margin; }
  setOrientation(orientation) {
    this.orientation = orientation;
    const dimensions = getOrientedPanelDimensions(this.panelProfile, orientation);
    this.panelWidth = dimensions.widthM;
    this.panelHeight = dimensions.heightM;
  }
  setAngle(angle) { this.angle = angle; }
  setReferenceEdge(index) { this.referenceEdgeIndex = index; }

  getRoofReferenceEdge() {
    const selectedEdge = Number.isFinite(this.referenceEdgeIndex)
      ? resolveRoofReferenceEdge(this.roofPolygon, this.referenceEdgeIndex)
      : null;

    if (selectedEdge) {
      return selectedEdge;
    }

    return getLongestRoofEdge(this.roofPolygon)
      || resolveRoofReferenceEdge(this.roofPolygon, null)
      || null;
  }

  getRoofReferenceAngle() {
    if (Number.isFinite(this.angle)) {
      return normalizeReferenceAngle(this.angle);
    }

    const edge = this.getRoofReferenceEdge();
    if (!edge) {
      return 0;
    }

    const angle = Math.atan2(
      edge.end.y - edge.start.y,
      edge.end.x - edge.start.x
    ) * 180 / Math.PI;

    return normalizeReferenceAngle(angle);
  }

  getReferenceEdge() {
    return this.getRoofReferenceEdge();
  }

  getReferenceAngle() {
    return this.getRoofReferenceAngle();
  }

  getLayoutOrigin() {
    const edge = this.getReferenceEdge();
    return edge ? edge.start : (this.roofPolygon[0] || { x: 0, y: 0 });
  }

  worldToLayout(point) {
    const origin = this.getLayoutOrigin();
    const radians = degreesToRadians(this.getReferenceAngle());
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    const dx = point.x - origin.x;
    const dy = point.y - origin.y;
    return {
      x: (dx * cos) + (dy * sin),
      y: (-dx * sin) + (dy * cos)
    };
  }

  layoutToWorld(point) {
    const origin = this.getLayoutOrigin();
    const radians = degreesToRadians(this.getReferenceAngle());
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    return {
      x: origin.x + (point.x * cos) - (point.y * sin),
      y: origin.y + (point.x * sin) + (point.y * cos)
    };
  }

  getLastValidLayout() {
    return clonePanels(this.lastValidLayout);
  }

  getContext(panels = [], ignoredPanelId = null) {
    return {
      roofPolygon: this.roofPolygon,
      insetRoofPolygon: getInsetRoofPolygon(this.roofPolygon, this.margin),
      obstacles: this.obstacles,
      panels,
      ignoredPanelId
    };
  }

  generateCandidates(offsetX = 0, offsetY = 0) {
    return this.generateRows(offsetX, offsetY).flat();
  }

  generateRows(offsetX = 0, offsetY = 0) {
    const insetRoof = getInsetRoofPolygon(this.roofPolygon, this.margin);
    const roofInLayout = insetRoof.map((point) => this.worldToLayout(point));
    const bounds = getPolygonBounds(roofInLayout);
    const { widthM: width, heightM: height } = getOrientedPanelDimensions(this.panelProfile, this.orientation);
    const xStep = width + this.horizontalGap;
    const yStep = height + this.verticalGap;
    const rows = [];
    let rowIndex = 0;
    for (let y = bounds.minY + (height / 2) + offsetY; y <= bounds.maxY - (height / 2); y += yStep) {
      const rowPanels = [];
      let columnIndex = 0;
      for (let x = bounds.minX + (width / 2) + offsetX; x <= bounds.maxX - (width / 2); x += xStep) {
        const worldCenter = this.layoutToWorld({ x, y });
        const candidate = createPanelModel({
          id: `panel-r${rowIndex}-c${columnIndex}`,
          center: worldCenter,
          width,
          height,
          angle: this.getReferenceAngle(),
          orientation: this.orientation,
          row: rowIndex,
          column: columnIndex,
          selected: false,
          valid: true
        });
        const context = this.getContext(rowPanels.flatMap ? [] : [], null);
        context.panels = [...rows.flat(), ...rowPanels];
        if (isPanelPlacementValid(candidate, context)) {
          rowPanels.push(candidate);
        }
        columnIndex += 1;
      }
      if (rowPanels.length) {
        rows.push(rowPanels);
      }
      rowIndex += 1;
    }
    return rows;
  }

  scorePanelSubset(panels) {
    if (!Array.isArray(panels) || !panels.length) {
      return Number.NEGATIVE_INFINITY;
    }
    const roofCenter = getPolygonCentroid(this.roofPolygon);
    const subsetBounds = getPolygonBounds(panels.map((panel) => panel.center));
    const width = subsetBounds.maxX - subsetBounds.minX;
    const height = subsetBounds.maxY - subsetBounds.minY;
    const compactness = 1 / Math.max(width * height, 1);
    const centerDistanceScore = panels.reduce((total, panel) => total - distanceBetweenPoints(panel.center, roofCenter), 0);
    const neighborsScore = panels.reduce((total, panel) => {
      const sameRow = panels.filter((candidate) => candidate.row === panel.row).length;
      const sameColumn = panels.filter((candidate) => candidate.column === panel.column).length;
      return total + Math.min(sameRow - 1, 2) + Math.min(sameColumn - 1, 2);
    }, 0);
    return centerDistanceScore + neighborsScore + compactness * 1000;
  }

  buildCompactPanelSubset(panels, targetPanelCount) {
    if (!Array.isArray(panels) || !Number.isFinite(targetPanelCount) || targetPanelCount <= 0) {
      return panels;
    }
    if (targetPanelCount >= panels.length) {
      return panels;
    }
    const roofCenter = getPolygonCentroid(this.roofPolygon);
    const ranked = [...panels].sort((left, right) => {
      const leftDistance = distanceBetweenPoints(left.center, roofCenter);
      const rightDistance = distanceBetweenPoints(right.center, roofCenter);
      if (left.row !== right.row) {
        return left.row - right.row;
      }
      if (Math.abs(leftDistance - rightDistance) > 1e-6) {
        return leftDistance - rightDistance;
      }
      return left.column - right.column;
    });

    let bestSubset = ranked.slice(0, targetPanelCount);
    let bestScore = this.scorePanelSubset(bestSubset);
    for (let start = 0; start <= ranked.length - targetPanelCount; start += 1) {
      const subset = ranked.slice(start, start + targetPanelCount);
      const score = this.scorePanelSubset(subset);
      if (score > bestScore) {
        bestSubset = subset;
        bestScore = score;
      }
    }
    return bestSubset;
  }

  selectPanelsForTargetCount(panels, targetPanelCount) {
    if (!Number.isFinite(targetPanelCount) || targetPanelCount <= 0 || targetPanelCount >= panels.length) {
      return panels;
    }
    return this.buildCompactPanelSubset(panels, targetPanelCount);
  }

  generateLayoutForTargetCount(targetPanelCount, offsetX = 0, offsetY = 0) {
    const options = typeof offsetX === "object" && offsetX !== null
      ? offsetX
      : {
          offsetX,
          offsetY
        };
    const normalizedOffsetX = Number.isFinite(options.offsetX) ? options.offsetX : 0;
    const normalizedOffsetY = Number.isFinite(options.offsetY) ? options.offsetY : 0;
    const allPanels = this.generateRows(normalizedOffsetX, normalizedOffsetY).flat();
    return this.selectPanelsForTargetCount(allPanels, targetPanelCount).slice(0, targetPanelCount);
  }

  generateLayout(options = {}) {
    const settings = typeof options === "object"
      ? {
          offsetX: Number.isFinite(options.offsetX) ? options.offsetX : 0,
          offsetY: Number.isFinite(options.offsetY) ? options.offsetY : 0,
          targetPanelCount: Number.isFinite(options.targetPanelCount) ? options.targetPanelCount : null,
          stopWhenTargetReached: options.stopWhenTargetReached !== false,
          preferCompactLayout: options.preferCompactLayout !== false
        }
      : { offsetX: Number.isFinite(arguments[0]) ? arguments[0] : 0, offsetY: Number.isFinite(arguments[1]) ? arguments[1] : 0, targetPanelCount: null, stopWhenTargetReached: true, preferCompactLayout: true };

    const panels = settings.targetPanelCount === null
      ? this.generateRows(settings.offsetX, settings.offsetY).flat()
      : this.generateLayoutForTargetCount(settings.targetPanelCount, settings.offsetX, settings.offsetY);
    if (this.validateLayout(panels)) {
      this.lastValidLayout = clonePanels(panels);
    }
    return panels;
  }

  validateLayout(panels) {
    return panels.every((panel) => isPanelPlacementValid(panel, this.getContext(panels, panel.id)));
  }

  realignExistingPanels(panels) {
    const current = clonePanels(panels);
    const { widthM: width, heightM: height } = getOrientedPanelDimensions(this.panelProfile, this.orientation);
    const xStep = width + this.horizontalGap;
    const yStep = height + this.verticalGap;
    const snapped = current.map((panel) => {
      const local = this.worldToLayout(panel.center);
      const snappedLocal = {
        x: Math.round(local.x / xStep) * xStep,
        y: Math.round(local.y / yStep) * yStep
      };
      return createPanelModel({
        ...panel,
        center: this.layoutToWorld(snappedLocal),
        width,
        height,
        angle: this.getReferenceAngle(),
        orientation: this.orientation
      });
    });
    return this.validateLayout(snapped) ? snapped : this.getLastValidLayout();
  }
}