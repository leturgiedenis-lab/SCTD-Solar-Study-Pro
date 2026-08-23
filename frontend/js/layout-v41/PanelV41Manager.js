const DEFAULT_PANEL_DIMENSIONS_V41 = Object.freeze({
  lengthMeters: 1.96,
  widthMeters: 1.13
});

const PANEL_DIMENSIONS_METERS = {
  portrait: {
    widthMeters: DEFAULT_PANEL_DIMENSIONS_V41.widthMeters,
    heightMeters: DEFAULT_PANEL_DIMENSIONS_V41.lengthMeters
  },
  landscape: {
    widthMeters: DEFAULT_PANEL_DIMENSIONS_V41.lengthMeters,
    heightMeters: DEFAULT_PANEL_DIMENSIONS_V41.widthMeters
  }
};

const PANEL_V41_GAP_METERS = Object.freeze({
  horizontal: 0.02,
  vertical: 0.02
});

const PANEL_LAYOUT_DEFAULTS = {
  horizontalSpacingMeters: PANEL_V41_GAP_METERS.horizontal,
  verticalSpacingMeters: PANEL_V41_GAP_METERS.vertical,
  roofInsetMeters: 0.20
};

const USE_NEW_LOCAL_GRID_V41 = true;

function toFiniteNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function normalizeOrientation(orientation) {
  return String(orientation).toLowerCase() === "landscape" ? "landscape" : "portrait";
}

function normalizeInclinationToDegreesV41(value, unit = "percent") {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return 0;
  }

  const normalizedUnit = String(unit || "percent").toLowerCase();
  let degrees = 0;

  if (normalizedUnit === "percent" || normalizedUnit === "%") {
    degrees = (Math.atan(Math.abs(parsed) / 100) * 180) / Math.PI;
  } else if (normalizedUnit === "deg" || normalizedUnit === "degree" || normalizedUnit === "degrees") {
    degrees = Math.abs(parsed);
  } else {
    // Unknown unit: keep backwards-compatible safe behavior.
    degrees = 0;
  }

  return Math.max(0, Math.min(89.9, degrees));
}

function unitVectorFromAngleDegV41(angleDeg) {
  const radians = (Number(angleDeg) * Math.PI) / 180;
  return {
    x: Math.cos(radians),
    y: Math.sin(radians)
  };
}

function computeProjectedAxisVectorV41({ axisDeg, roofSlopeAxisDeg, inclinationDeg }) {
  const axis = unitVectorFromAngleDegV41(axisDeg);
  const slopeAxis = unitVectorFromAngleDegV41(roofSlopeAxisDeg);
  const slopePerpendicular = {
    x: -slopeAxis.y,
    y: slopeAxis.x
  };

  const inclinationRad = (Number(inclinationDeg) * Math.PI) / 180;
  const slopeScale = Math.cos(inclinationRad);

  const alongSlope = axis.x * slopeAxis.x + axis.y * slopeAxis.y;
  const perpendicularToSlope = axis.x * slopePerpendicular.x + axis.y * slopePerpendicular.y;

  return {
    x: slopeAxis.x * alongSlope * slopeScale + slopePerpendicular.x * perpendicularToSlope,
    y: slopeAxis.y * alongSlope * slopeScale + slopePerpendicular.y * perpendicularToSlope
  };
}

function computePanelTopViewProjectionV41({
  physicalWidthM,
  physicalLengthM,
  inclinationDeg,
  panelRotationDeg = 0,
  roofSlopeAxisDeg = 90
} = {}) {
  const widthMeters = Number(physicalWidthM);
  const lengthMeters = Number(physicalLengthM);
  if (!Number.isFinite(widthMeters) || widthMeters <= 0 || !Number.isFinite(lengthMeters) || lengthMeters <= 0) {
    throw new Error("[PANEL_V41_PROJECTION] dimensions physiques invalides");
  }

  const tiltDegrees = normalizeInclinationToDegreesV41(inclinationDeg, "degrees");
  const widthAxisProjectedUnit = computeProjectedAxisVectorV41({
    axisDeg: Number(panelRotationDeg),
    roofSlopeAxisDeg: Number(roofSlopeAxisDeg),
    inclinationDeg: tiltDegrees
  });
  const lengthAxisProjectedUnit = computeProjectedAxisVectorV41({
    axisDeg: Number(panelRotationDeg) + 90,
    roofSlopeAxisDeg: Number(roofSlopeAxisDeg),
    inclinationDeg: tiltDegrees
  });

  const widthVectorMeters = {
    x: widthAxisProjectedUnit.x * widthMeters,
    y: widthAxisProjectedUnit.y * widthMeters
  };
  const lengthVectorMeters = {
    x: lengthAxisProjectedUnit.x * lengthMeters,
    y: lengthAxisProjectedUnit.y * lengthMeters
  };

  const projectedWidthMeters = Math.hypot(widthVectorMeters.x, widthVectorMeters.y);
  const projectedLengthMeters = Math.hypot(lengthVectorMeters.x, lengthVectorMeters.y);
  const footprintSpanXMeters = Math.abs(widthVectorMeters.x) + Math.abs(lengthVectorMeters.x);
  const footprintSpanYMeters = Math.abs(widthVectorMeters.y) + Math.abs(lengthVectorMeters.y);

  return {
    inclinationDeg: tiltDegrees,
    panelRotationDeg: Number(panelRotationDeg) || 0,
    roofSlopeAxisDeg: Number(roofSlopeAxisDeg) || 0,
    physicalWidthMeters: widthMeters,
    physicalLengthMeters: lengthMeters,
    projectedWidthMeters,
    projectedLengthMeters,
    widthVectorMeters,
    lengthVectorMeters,
    footprintSpanXMeters,
    footprintSpanYMeters,
    slopeAxis: "perpendicular-to-ridge"
  };
}

function slopePercentToRadiansV41(slopePercent) {
  const value = Number(slopePercent);
  if (!Number.isFinite(value)) {
    return 0;
  }

  return Math.atan(Math.abs(value) / 100);
}

function slopePercentToDegreesV41(slopePercent) {
  return normalizeInclinationToDegreesV41(slopePercent, "percent");
}

function projectLengthOnHorizontalPlaneV41(realLengthMeters, slopePercent) {
  const length = Number(realLengthMeters);
  if (!Number.isFinite(length) || length <= 0) {
    throw new Error("[PANEL_V41_PROJECTION] longueur invalide");
  }

  const slopeAngleRad = slopePercentToRadiansV41(slopePercent);
  return length * Math.cos(slopeAngleRad);
}

function getRoofSlopePercentV41(roof) {
  const value = Number(
    roof?.slopePercent
    ?? roof?.pitchPercent
    ?? roof?.slope
    ?? roof?.pitch
    ?? 0
  );

  return Number.isFinite(value) ? Math.abs(value) : 0;
}

// Lecture en degrés — source de vérité V41. Migration depuis slopePercent si slopeDegrees absent.
function getRoofSlopeDegreesV41(roof) {
  if (Number.isFinite(Number(roof?.slopeDegrees))) {
    return Math.max(0, Math.min(89.9, Math.abs(Number(roof.slopeDegrees))));
  }
  return 30;
}

function getPhysicalPanelDimensionsV41(panelConfig = {}) {
  const lengthMeters = Number(
    panelConfig.physicalLengthMeters
    ?? panelConfig.moduleLengthMeters
    ?? panelConfig.lengthMeters
    ?? panelConfig.heightMeters
    ?? DEFAULT_PANEL_DIMENSIONS_V41.lengthMeters
  );

  const widthMeters = Number(
    panelConfig.physicalWidthMeters
    ?? panelConfig.moduleWidthMeters
    ?? panelConfig.widthMeters
    ?? DEFAULT_PANEL_DIMENSIONS_V41.widthMeters
  );

  if (!Number.isFinite(lengthMeters) || lengthMeters <= 0 || !Number.isFinite(widthMeters) || widthMeters <= 0) {
    throw new Error("[PANEL_V41] dimensions physiques invalides");
  }

  return {
    lengthMeters,
    widthMeters
  };
}

function getPanelLocalDimensionsV41({ orientation, physicalLengthMeters, physicalWidthMeters }) {
  const isLandscape = String(orientation).toLowerCase() === "landscape" || String(orientation).toLowerCase() === "paysage";
  if (isLandscape) {
    return {
      localWidthMeters: physicalLengthMeters,
      localHeightMeters: physicalWidthMeters
    };
  }

  return {
    localWidthMeters: physicalWidthMeters,
    localHeightMeters: physicalLengthMeters
  };
}

function getProjectedPanelDimensionsV41({ orientation, physicalLengthMeters, physicalWidthMeters, slopeDegrees, slopePercent }) {
  // slopeDegrees is the canonical unit; slopePercent is accepted for legacy callers.
  const angleDeg = Number.isFinite(Number(slopeDegrees))
    ? Math.max(0, Math.min(89.9, Number(slopeDegrees)))
    : slopePercentToDegreesV41(Number.isFinite(Number(slopePercent)) ? Number(slopePercent) : 0);
  const local = getPanelLocalDimensionsV41({
    orientation,
    physicalLengthMeters,
    physicalWidthMeters
  });
  const projection = computePanelTopViewProjectionV41({
    physicalWidthM: local.localWidthMeters,
    physicalLengthM: local.localHeightMeters,
    inclinationDeg: angleDeg,
    panelRotationDeg: 0,
    roofSlopeAxisDeg: 90
  });

  return {
    realWidthMeters: local.localWidthMeters,
    realHeightMeters: local.localHeightMeters,
    projectedWidthMeters: projection.footprintSpanXMeters,
    projectedHeightMeters: projection.footprintSpanYMeters,
    projectedWidthAxisMeters: projection.projectedWidthMeters,
    projectedHeightAxisMeters: projection.projectedLengthMeters,
    projectedWidthVectorMeters: projection.widthVectorMeters,
    projectedHeightVectorMeters: projection.lengthVectorMeters,
    slopeAxis: "perpendicular-to-ridge"
  };
}

function normalizeLatLng(value) {
  if (!value) {
    return null;
  }

  const lat = Number(value.lat);
  const lng = Number(value.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return null;
  }

  return { lat, lng };
}

function normalizeAngleDegV41(angleDeg) {
  let normalized = Number(angleDeg) % 180;
  if (normalized < 0) {
    normalized += 180;
  }
  return normalized;
}

function toLeafletLatLngV41(value) {
  const latLng = normalizeLatLng(value);
  if (!latLng) {
    return null;
  }

  if (window?.L?.latLng) {
    return window.L.latLng(latLng.lat, latLng.lng);
  }

  return latLng;
}

function getRoofPolygonLatLngsV41(roof) {
  const source = roof?.pointsLatLng
    ?? roof?.latLngs
    ?? roof?.polygon
    ?? roof?.geometry
    ?? roof?.points
    ?? null;

  if (!Array.isArray(source)) {
    return [];
  }

  const flat = Array.isArray(source[0]) ? source[0] : source;
  return flat
    .map((point) => {
      if (Array.isArray(point) && point.length >= 2) {
        return toLeafletLatLngV41({ lat: point[0], lng: point[1] });
      }
      return toLeafletLatLngV41(point);
    })
    .filter(Boolean);
}

function getRoofDrawingPointsV41(roof) {
  const source = roof?.pointsLatLng
    ?? roof?.points
    ?? roof?.latLngs
    ?? roof?.geometry
    ?? roof?.polygon
    ?? [];

  let points = source;
  while (Array.isArray(points) && points.length === 1 && Array.isArray(points[0])) {
    points = points[0];
  }

  if (!Array.isArray(points)) {
    return [];
  }

  return points
    .map((point) => {
      if (Array.isArray(point) && point.length >= 2) {
        return toLeafletLatLngV41({ lat: point[0], lng: point[1] });
      }
      return toLeafletLatLngV41(point);
    })
    .filter(Boolean);
}

function getRoofFirstDrawnEdgeV41(roof) {
  const points = getRoofDrawingPointsV41(roof);
  if (points.length < 2) {
    return null;
  }

  const start = points[0];
  const end = points[1];
  if (!start || !end || (Number(start.lat) === Number(end.lat) && Number(start.lng) === Number(end.lng))) {
    return null;
  }

  return {
    start,
    end,
    source: "first-drawn-edge",
    startIndex: 0,
    endIndex: 1
  };
}

function parseRoofEdgePointV41(value) {
  if (Array.isArray(value) && value.length >= 2) {
    return toLeafletLatLngV41({ lat: value[0], lng: value[1] });
  }

  return toLeafletLatLngV41(value);
}

function normalizeRidgeEdgeV41(edge) {
  if (!edge) {
    return null;
  }

  if (edge?.start && edge?.end) {
    const start = parseRoofEdgePointV41(edge.start);
    const end = parseRoofEdgePointV41(edge.end);
    if (start && end) {
      return { start, end };
    }
  }

  if (Array.isArray(edge) && edge.length >= 2) {
    const start = parseRoofEdgePointV41(edge[0]);
    const end = parseRoofEdgePointV41(edge[1]);
    if (start && end) {
      return { start, end };
    }
  }

  return null;
}

function normalizeEdgeV41(edge) {
  return normalizeRidgeEdgeV41(edge);
}

function getRoofAlignmentEdgeV41(roof, map) {
  return getRoofFirstDrawnEdgeV41(roof);
}

function getRoofFirstDrawnAngleV41(roof, map) {
  const edge = getRoofFirstDrawnEdgeV41(roof);
  if (!edge || !map?.latLngToLayerPoint) {
    return null;
  }

  const startPoint = map.latLngToLayerPoint(edge.start);
  const endPoint = map.latLngToLayerPoint(edge.end);
  const dx = endPoint.x - startPoint.x;
  const dy = endPoint.y - startPoint.y;
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || Math.hypot(dx, dy) < 0.001) {
    return null;
  }

  const angleRad = Math.atan2(dy, dx);
  return {
    angleRad,
    angleDeg: normalizeAngleDegV41((angleRad * 180) / Math.PI),
    edge,
    source: "first-drawn-edge"
  };
}

function getRoofAlignmentAngleDegV41(roof, map) {
  const alignment = getRoofFirstDrawnAngleV41(roof, map);
  if (!alignment) {
    return {
      angleDeg: 0,
      source: "safe-zero-fallback"
    };
  }

  return {
    angleDeg: alignment.angleDeg,
    source: alignment.source
  };
}

function createRoofFrameV41({ roof, map }) {
  if (!roof || !map?.latLngToLayerPoint) {
    return null;
  }

  const alignment = getRoofFirstDrawnAngleV41(roof, map);
  if (!alignment?.edge?.start || !alignment?.edge?.end) {
    return null;
  }

  const originPoint = map.latLngToLayerPoint(alignment.edge.start);

  return {
    originPoint,
    originLatLng: alignment.edge.start,
    angleRad: alignment.angleRad,
    angleDeg: alignment.angleDeg,
    source: alignment.source,
    axisX: {
      x: Math.cos(alignment.angleRad),
      y: Math.sin(alignment.angleRad)
    },
    axisY: {
      x: -Math.sin(alignment.angleRad),
      y: Math.cos(alignment.angleRad)
    }
  };
}

function createRoofLocalFrameV41({ originLatLng, ridgeAngleDeg, map }) {
  if (!originLatLng || !map?.latLngToLayerPoint) {
    return null;
  }

  const originPoint = map.latLngToLayerPoint(originLatLng);
  const angleRad = (Number(ridgeAngleDeg) * Math.PI) / 180;
  const axisX = {
    x: Math.cos(angleRad),
    y: Math.sin(angleRad)
  };
  const axisY = {
    x: -Math.sin(angleRad),
    y: Math.cos(angleRad)
  };

  return {
    originLatLng,
    originPoint,
    ridgeAngleDeg: Number(ridgeAngleDeg),
    axisX,
    axisY
  };
}

function localPointToLayerPointV41({ frame, localX, localY }) {
  if (!frame || !window?.L) {
    return null;
  }

  return window.L.point(
    frame.originPoint.x + frame.axisX.x * Number(localX) + frame.axisY.x * Number(localY),
    frame.originPoint.y + frame.axisX.y * Number(localX) + frame.axisY.y * Number(localY)
  );
}

function layerPointToLocalPointV41({ frame, layerPoint }) {
  if (!frame || !layerPoint) {
    return null;
  }

  const dx = Number(layerPoint.x) - Number(frame.originPoint.x);
  const dy = Number(layerPoint.y) - Number(frame.originPoint.y);

  return {
    x: dx * frame.axisX.x + dy * frame.axisX.y,
    y: dx * frame.axisY.x + dy * frame.axisY.y
  };
}

function calculateRoofLocalBoundsV41({ roofLatLngs, frame, map }) {
  if (!Array.isArray(roofLatLngs) || roofLatLngs.length < 3 || !frame || !map?.latLngToLayerPoint) {
    return null;
  }

  const localPoints = roofLatLngs
    .map((latLng) => layerPointToLocalPointV41({
      frame,
      layerPoint: map.latLngToLayerPoint(latLng)
    }))
    .filter(Boolean);

  if (localPoints.length < 3) {
    return null;
  }

  return {
    minX: Math.min(...localPoints.map((point) => point.x)),
    maxX: Math.max(...localPoints.map((point) => point.x)),
    minY: Math.min(...localPoints.map((point) => point.y)),
    maxY: Math.max(...localPoints.map((point) => point.y)),
    localPoints
  };
}

function getPixelsPerMeterV41({ referenceLatLng, map }) {
  if (!referenceLatLng || !map?.latLngToLayerPoint) {
    return { x: 0, y: 0 };
  }

  const start = map.latLngToLayerPoint(referenceLatLng);
  // At low zoom, 1 meter can round to 0 layer pixels. Try larger baselines,
  // then normalize back to a per-meter scale.
  const baselinesMeters = [1, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000];
  let bestX = 0;
  let bestY = 0;

  baselinesMeters.forEach((baselineMeters) => {
    const eastPoint = destinationLatLngV41({
      origin: referenceLatLng,
      eastMeters: baselineMeters
    });
    const northPoint = destinationLatLngV41({
      origin: referenceLatLng,
      northMeters: baselineMeters
    });

    if (!eastPoint || !northPoint) {
      return;
    }

    const eastLayerPoint = map.latLngToLayerPoint(eastPoint);
    const northLayerPoint = map.latLngToLayerPoint(northPoint);
    const distanceXPx = start.distanceTo(eastLayerPoint);
    const distanceYPx = start.distanceTo(northLayerPoint);

    if (Number.isFinite(distanceXPx) && distanceXPx > 0) {
      bestX = Math.max(bestX, distanceXPx / baselineMeters);
    }

    if (Number.isFinite(distanceYPx) && distanceYPx > 0) {
      bestY = Math.max(bestY, distanceYPx / baselineMeters);
    }
  });

  return {
    x: bestX,
    y: bestY
  };
}

function createPanelGeometryFromLocalFrameV41({ frame, centerLayerPoint, panelWidthPx, panelHeightPx, map }) {
  if (!frame || !centerLayerPoint || !map?.layerPointToLatLng || !window?.L) {
    return [];
  }

  const halfWidth = Number(panelWidthPx) / 2;
  const halfHeight = Number(panelHeightPx) / 2;
  const localCorners = [
    { x: -halfWidth, y: -halfHeight },
    { x: halfWidth, y: -halfHeight },
    { x: halfWidth, y: halfHeight },
    { x: -halfWidth, y: halfHeight }
  ];

  return localCorners.map((corner) => {
    const layerPoint = window.L.point(
      centerLayerPoint.x + frame.axisX.x * corner.x + frame.axisY.x * corner.y,
      centerLayerPoint.y + frame.axisX.y * corner.x + frame.axisY.y * corner.y
    );
    return map.layerPointToLatLng(layerPoint);
  });
}

function createProjectedPanelGeometryFromLocalFrameV41({
  frame,
  centerLayerPoint,
  widthVectorMeters,
  lengthVectorMeters,
  pixelsPerMeter,
  map
}) {
  if (!frame || !centerLayerPoint || !map?.layerPointToLatLng || !window?.L) {
    return [];
  }

  const pixelScaleX = Number(pixelsPerMeter?.x) || 0;
  const pixelScaleY = Number(pixelsPerMeter?.y) || 0;
  if (!(pixelScaleX > 0) || !(pixelScaleY > 0)) {
    return [];
  }

  const widthPx = {
    x: Number(widthVectorMeters?.x || 0) * pixelScaleX,
    y: Number(widthVectorMeters?.y || 0) * pixelScaleY
  };
  const lengthPx = {
    x: Number(lengthVectorMeters?.x || 0) * pixelScaleX,
    y: Number(lengthVectorMeters?.y || 0) * pixelScaleY
  };

  const cornersLocalPx = [
    {
      x: (-widthPx.x - lengthPx.x) / 2,
      y: (-widthPx.y - lengthPx.y) / 2
    },
    {
      x: (widthPx.x - lengthPx.x) / 2,
      y: (widthPx.y - lengthPx.y) / 2
    },
    {
      x: (widthPx.x + lengthPx.x) / 2,
      y: (widthPx.y + lengthPx.y) / 2
    },
    {
      x: (-widthPx.x + lengthPx.x) / 2,
      y: (-widthPx.y + lengthPx.y) / 2
    }
  ];

  return cornersLocalPx.map((corner) => {
    const layerPoint = window.L.point(
      centerLayerPoint.x + frame.axisX.x * corner.x + frame.axisY.x * corner.y,
      centerLayerPoint.y + frame.axisX.y * corner.x + frame.axisY.y * corner.y
    );
    return map.layerPointToLatLng(layerPoint);
  });
}

function getPanelRowColumnFromLocalV41(localX, localY, firstCenterX, firstCenterY, stepX, stepY) {
  const rowIndex = Math.max(0, Math.round((firstCenterY - localY) / (stepY || 1e-9)));
  const columnIndex = Math.max(0, Math.round((localX - firstCenterX) / (stepX || 1e-9)));
  return { rowIndex, columnIndex };
}

function findLongestRoofEdgeV41(latlngs, map) {
  if (!Array.isArray(latlngs) || latlngs.length < 2 || !map?.latLngToLayerPoint) {
    return null;
  }

  let longestEdge = null;
  let longestLength = -Infinity;

  for (let index = 0; index < latlngs.length; index += 1) {
    const start = latlngs[index];
    const end = latlngs[(index + 1) % latlngs.length];
    const startPoint = map.latLngToLayerPoint(start);
    const endPoint = map.latLngToLayerPoint(end);

    const dx = endPoint.x - startPoint.x;
    const dy = endPoint.y - startPoint.y;
    const length = Math.sqrt(dx * dx + dy * dy);

    if (length > longestLength) {
      longestLength = length;
      longestEdge = {
        start,
        end,
        startPoint,
        endPoint,
        dx,
        dy,
        length
      };
    }
  }

  return longestEdge;
}

function getRoofAxisAngleDegV41(roof, map) {
  const alignment = getRoofFirstDrawnAngleV41(roof, map);
  if (!alignment) {
    return 0;
  }

  console.info("[PANEL_V41_ALIGN] ridge", {
    roofId: roof?.id,
    ridge: alignment.edge,
    ridgeAngleDeg: alignment.angleDeg
  });

  return alignment.angleDeg;
}

function getPanelGenerationAxisDegV41(roof, map) {
  const alignment = getRoofFirstDrawnAngleV41(roof, map);
  if (alignment) {
    return {
      angleDeg: alignment.angleDeg,
      source: alignment.source
    };
  }

  return {
    angleDeg: 0,
    source: "safe-zero-fallback"
  };
}

function normalizeLatLngPoints(points, output = []) {
  if (!points) {
    return output;
  }

  if (Array.isArray(points)) {
    if (points.length >= 2 && Number.isFinite(Number(points[0])) && Number.isFinite(Number(points[1]))) {
      const latLng = normalizeLatLng({ lat: points[0], lng: points[1] });
      if (latLng) {
        output.push(latLng);
      }
      return output;
    }

    points.forEach((entry) => normalizeLatLngPoints(entry, output));
    return output;
  }

  const latLng = normalizeLatLng(points);
  if (latLng) {
    output.push(latLng);
  }

  return output;
}

function normalizePanelGeometryLatLngs(latLngs) {
  const points = normalizeLatLngPoints(latLngs, []);
  if (points.length < 3) {
    return null;
  }

  return points.map((point) => ({
    lat: Number(point.lat),
    lng: Number(point.lng)
  }));
}

function getPanelGeometryV41(panel) {
  return panel?.geometry ?? panel?.latLngs ?? panel?.corners ?? panel?.polygon ?? null;
}

function flattenPanelGeometryV41(geometry) {
  if (!Array.isArray(geometry)) {
    return [];
  }

  if (geometry.length > 0 && Array.isArray(geometry[0])) {
    return flattenPanelGeometryV41(geometry[0]);
  }

  return geometry
    .map((point) => toLeafletLatLngV41(point))
    .filter(Boolean);
}

function getPanelCenterLayerPointV41(panel, map) {
  const geometry = flattenPanelGeometryV41(getPanelGeometryV41(panel));
  if (geometry.length < 3 || !map?.latLngToLayerPoint || !window?.L) {
    return null;
  }

  const layerPoints = geometry.map((latLng) => map.latLngToLayerPoint(latLng));
  const sum = layerPoints.reduce((acc, point) => {
    acc.x += point.x;
    acc.y += point.y;
    return acc;
  }, { x: 0, y: 0 });

  return window.L.point(sum.x / layerPoints.length, sum.y / layerPoints.length);
}

function rotateLayerPointAroundCenterV41({ point, center, angleDeg }) {
  if (!point || !center || !window?.L) {
    return null;
  }

  const angleRad = (Number(angleDeg) * Math.PI) / 180;
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  const dx = Number(point.x) - Number(center.x);
  const dy = Number(point.y) - Number(center.y);

  return window.L.point(
    Number(center.x) + dx * cos - dy * sin,
    Number(center.y) + dx * sin + dy * cos
  );
}

function rotatePanelGeometryV41({ panel, deltaAngleDeg, map }) {
  const geometry = flattenPanelGeometryV41(getPanelGeometryV41(panel));
  if (geometry.length < 3 || !map?.latLngToLayerPoint || !map?.layerPointToLatLng) {
    throw new Error(`[PANEL_V41_ROTATE] géométrie invalide pour ${panel?.id}`);
  }

  const center = getPanelCenterLayerPointV41(panel, map);
  if (!center) {
    throw new Error(`[PANEL_V41_ROTATE] centre introuvable pour ${panel?.id}`);
  }

  const rotatedGeometry = geometry.map((latLng) => {
    const point = map.latLngToLayerPoint(latLng);
    const rotatedPoint = rotateLayerPointAroundCenterV41({
      point,
      center,
      angleDeg: deltaAngleDeg
    });
    return map.layerPointToLatLng(rotatedPoint);
  });

  const currentAngle = Number(panel?.rotationDeg ?? panel?.angleDeg ?? panel?.angle ?? 0);
  let nextAngle = (currentAngle + Number(deltaAngleDeg)) % 360;
  if (nextAngle < 0) {
    nextAngle += 360;
  }

  return {
    panelId: panel.id,
    latLng: panel?.latLng ? { lat: Number(panel.latLng.lat), lng: Number(panel.latLng.lng) } : getGeometryCenter(rotatedGeometry),
    geometry: rotatedGeometry,
    rotationDeg: nextAngle
  };
}

function rotatePanelGeometryAroundGroupCenterV41({ panel, groupCenterMeters, deltaAngleDeg, originLatDeg, originLngDeg }) {
  const geometry = flattenPanelGeometryV41(getPanelGeometryV41(panel));
  if (geometry.length < 3 || !groupCenterMeters) {
    throw new Error(`[PANEL_V41_ROTATE_GROUP] géométrie invalide pour ${panel?.id}`);
  }

  const angleRad = (Number(deltaAngleDeg) * Math.PI) / 180;

  const rotatedGeometry = geometry.map((latLng) => {
    const metersPoint = latLngToMeters(latLng, originLatDeg, originLngDeg);
    const rotatedPoint = rotatePointAroundOriginV41(metersPoint, groupCenterMeters, angleRad);
    return metersToLatLng(rotatedPoint, originLatDeg, originLngDeg);
  });

  const panelCenter = panel?.latLng
    ? normalizeLatLng(panel.latLng)
    : getGeometryCenter(geometry);
  if (!panelCenter) {
    throw new Error(`[PANEL_V41_ROTATE_GROUP] centre introuvable pour ${panel?.id}`);
  }

  const panelCenterMeters = latLngToMeters(panelCenter, originLatDeg, originLngDeg);
  const rotatedPanelCenterMeters = rotatePointAroundOriginV41(
    panelCenterMeters,
    groupCenterMeters,
    angleRad
  );

  const currentAngle = Number(panel?.rotationDeg ?? panel?.angleDeg ?? panel?.angle ?? 0);
  let nextAngle = (currentAngle + Number(deltaAngleDeg)) % 360;
  if (nextAngle < 0) {
    nextAngle += 360;
  }

  return {
    panelId: panel.id,
    latLng: metersToLatLng(rotatedPanelCenterMeters, originLatDeg, originLngDeg),
    geometry: rotatedGeometry,
    rotationDeg: nextAngle
  };
}

function computePanelCenterMetersV41(panel, originLatDeg, originLngDeg) {
  const centerLatLng = panel?.latLng
    ? normalizeLatLng(panel.latLng)
    : getGeometryCenter(flattenPanelGeometryV41(getPanelGeometryV41(panel)));
  if (!centerLatLng) {
    return null;
  }
  return latLngToMeters(centerLatLng, originLatDeg, originLngDeg);
}

function closeRing(points) {
  if (!Array.isArray(points) || points.length === 0) {
    return [];
  }

  const normalized = points.map((point) => ({ ...point }));
  const first = normalized[0];
  const last = normalized[normalized.length - 1];
  if (JSON.stringify(first) !== JSON.stringify(last)) {
    normalized.push({ ...first });
  }

  return normalized;
}

function latLngToMeters(point, originLatDeg, originLngDeg) {
  const earthRadius = 6378137;
  const latScale = earthRadius * (Math.PI / 180);
  const lngScale = latScale * Math.cos(originLatDeg * Math.PI / 180);
  const x = (point.lng - originLngDeg) * lngScale;
  const y = (point.lat - originLatDeg) * latScale;
  return { x, y };
}

function metersToLatLng(point, originLatDeg, originLngDeg) {
  const earthRadius = 6378137;
  const latScale = earthRadius * (Math.PI / 180);
  const lngScale = latScale * Math.cos(originLatDeg * Math.PI / 180);
  const lat = originLatDeg + (point.y / latScale);
  const lng = originLngDeg + (point.x / (lngScale || 1e-9));
  return { lat, lng };
}

function getRoofProjection(roof) {
  const pointsLatLng = normalizeLatLngPoints(roof?.pointsLatLng);
  if (pointsLatLng.length < 3) {
    return null;
  }

  const originLatDeg = pointsLatLng.reduce((sum, point) => sum + point.lat, 0) / pointsLatLng.length;
  const originLngDeg = pointsLatLng.reduce((sum, point) => sum + point.lng, 0) / pointsLatLng.length;
  const polygonMeters = pointsLatLng.map((point) => latLngToMeters(point, originLatDeg, originLngDeg));

  return {
    originLatDeg,
    originLngDeg,
    pointsLatLng,
    polygonMeters
  };
}

function pointInPolygon(point, polygon) {
  const normalizedPolygon = Array.isArray(polygon) ? [...polygon] : [];
  if (normalizedPolygon.length >= 2) {
    const first = normalizedPolygon[0];
    const last = normalizedPolygon[normalizedPolygon.length - 1];
    if (first.x === last.x && first.y === last.y) {
      normalizedPolygon.pop();
    }
  }

  if (normalizedPolygon.length < 3) {
    return false;
  }

  const epsilon = 1e-6;
  const isPointOnSegment = (p, a, b) => {
    const cross = (p.y - a.y) * (b.x - a.x) - (p.x - a.x) * (b.y - a.y);
    if (Math.abs(cross) > epsilon) {
      return false;
    }

    const dot = (p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y);
    if (dot < -epsilon) {
      return false;
    }

    const sqLen = (b.x - a.x) * (b.x - a.x) + (b.y - a.y) * (b.y - a.y);
    if (dot - sqLen > epsilon) {
      return false;
    }

    return true;
  };

  for (let index = 0; index < normalizedPolygon.length; index += 1) {
    const a = normalizedPolygon[index];
    const b = normalizedPolygon[(index + 1) % normalizedPolygon.length];
    if (isPointOnSegment(point, a, b)) {
      return true;
    }
  }

  let inside = false;
  for (let i = 0, j = normalizedPolygon.length - 1; i < normalizedPolygon.length; j = i, i += 1) {
    const xi = normalizedPolygon[i].x;
    const yi = normalizedPolygon[i].y;
    const xj = normalizedPolygon[j].x;
    const yj = normalizedPolygon[j].y;

    const intersects = ((yi > point.y) !== (yj > point.y))
      && (point.x < ((xj - xi) * (point.y - yi)) / ((yj - yi) || 1e-9) + xi);

    if (intersects) {
      inside = !inside;
    }
  }

  return inside;
}

function polygonAxes(polygon) {
  const axes = [];
  for (let index = 0; index < polygon.length; index += 1) {
    const next = polygon[(index + 1) % polygon.length];
    const current = polygon[index];
    const edge = {
      x: next.x - current.x,
      y: next.y - current.y
    };
    const length = Math.hypot(edge.x, edge.y) || 1;
    axes.push({
      x: -edge.y / length,
      y: edge.x / length
    });
  }
  return axes;
}

function projectOnAxis(polygon, axis) {
  let min = Infinity;
  let max = -Infinity;
  polygon.forEach((point) => {
    const value = point.x * axis.x + point.y * axis.y;
    min = Math.min(min, value);
    max = Math.max(max, value);
  });
  return { min, max };
}

function polygonsOverlap(a, b) {
  const axes = [...polygonAxes(a), ...polygonAxes(b)];
  for (const axis of axes) {
    const pa = projectOnAxis(a, axis);
    const pb = projectOnAxis(b, axis);
    if (pa.max < pb.min || pb.max < pa.min) {
      return false;
    }
  }
  return true;
}

function getOrientationDimensions(orientation) {
  return PANEL_DIMENSIONS_METERS[normalizeOrientation(orientation)];
}

function normalizePanelModel(raw, roofId) {
  const orientation = normalizeOrientation(raw?.orientation);
  const dimensions = getOrientationDimensions(orientation);
  const latLng = normalizeLatLng(raw?.latLng);
  const latLngs = normalizePanelGeometryLatLngs(raw?.latLngs ?? raw?.geometry ?? raw?.polygon ?? null);
  // slopeDegrees is the canonical unit for V41. Migrate from slopeAngleDeg or slopePercent for legacy panels.
  const slopeDegrees = Number.isFinite(Number(raw?.slopeDegrees))
    ? Number(raw.slopeDegrees)
    : (Number.isFinite(Number(raw?.slopeAngleDeg))
      ? Number(raw.slopeAngleDeg)
      : 30);
  const slopePercent = getRoofSlopePercentV41(raw);
  const physical = getPhysicalPanelDimensionsV41(raw || {});
  const projected = getProjectedPanelDimensionsV41({
    orientation,
    physicalLengthMeters: physical.lengthMeters,
    physicalWidthMeters: physical.widthMeters,
    slopeDegrees
  });

  return {
    id: String(raw?.id ?? ""),
    roofId: String(roofId ?? raw?.roofId ?? ""),
    latLng,
    latLngs,
    widthMeters: toFiniteNumber(raw?.widthMeters, projected.projectedWidthMeters || dimensions.widthMeters),
    heightMeters: toFiniteNumber(raw?.heightMeters, projected.projectedHeightMeters || dimensions.heightMeters),
    orientation,
    rotationDeg: toFiniteNumber(raw?.rotationDeg, 0),
    physicalLengthMeters: toFiniteNumber(raw?.physicalLengthMeters, physical.lengthMeters),
    physicalWidthMeters: toFiniteNumber(raw?.physicalWidthMeters, physical.widthMeters),
    projectedWidthMeters: toFiniteNumber(raw?.projectedWidthMeters, projected.projectedWidthMeters),
    projectedHeightMeters: toFiniteNumber(raw?.projectedHeightMeters, projected.projectedHeightMeters),
    slopeDegrees: toFiniteNumber(raw?.slopeDegrees ?? raw?.slopeAngleDeg, slopeDegrees),
    slopePercent: toFiniteNumber(raw?.slopePercent, slopePercent),
    slopeAngleDeg: toFiniteNumber(raw?.slopeAngleDeg, slopeDegrees),
    powerWp: Number.isFinite(Number(raw?.powerWp)) ? Number(raw.powerWp) : null,
    gridLocalX: Number.isFinite(Number(raw?.gridLocalX)) ? Number(raw.gridLocalX) : null,
    gridLocalY: Number.isFinite(Number(raw?.gridLocalY)) ? Number(raw.gridLocalY) : null,
    gridRowIndex: Number.isFinite(Number(raw?.gridRowIndex)) ? Number(raw.gridRowIndex) : null,
    gridColumnIndex: Number.isFinite(Number(raw?.gridColumnIndex)) ? Number(raw.gridColumnIndex) : null,
    cloneSourceId: raw?.cloneSourceId ? String(raw.cloneSourceId) : null,
    creationMethod: raw?.creationMethod ? String(raw.creationMethod) : null,
    createdAt: raw?.createdAt || null,
    updatedAt: raw?.updatedAt || null,
    locked: raw?.locked === true,
    selected: raw?.selected === true
  };
}

function sortCandidatesRowMajorV41(candidates = []) {
  return [...(Array.isArray(candidates) ? candidates : [])].sort((a, b) => {
    const rowA = Number(a?.rowIndex ?? 0);
    const rowB = Number(b?.rowIndex ?? 0);
    if (rowA !== rowB) {
      return rowA - rowB;
    }

    const colA = Number(a?.columnIndex ?? 0);
    const colB = Number(b?.columnIndex ?? 0);
    if (colA !== colB) {
      return colA - colB;
    }

    const yA = Number(a?.localY ?? 0);
    const yB = Number(b?.localY ?? 0);
    if (yA !== yB) {
      return yA - yB;
    }

    const xA = Number(a?.localX ?? 0);
    const xB = Number(b?.localX ?? 0);
    return xA - xB;
  });
}

function sortCandidatesColumnMajorV41(candidates = []) {
  return [...(Array.isArray(candidates) ? candidates : [])].sort((a, b) => {
    const colA = Number(a?.columnIndex ?? 0);
    const colB = Number(b?.columnIndex ?? 0);
    if (colA !== colB) {
      return colA - colB;
    }

    const rowA = Number(a?.rowIndex ?? 0);
    const rowB = Number(b?.rowIndex ?? 0);
    if (rowA !== rowB) {
      return rowA - rowB;
    }

    const xA = Number(a?.localX ?? 0);
    const xB = Number(b?.localX ?? 0);
    if (xA !== xB) {
      return xA - xB;
    }

    const yA = Number(a?.localY ?? 0);
    const yB = Number(b?.localY ?? 0);
    return yA - yB;
  });
}

function buildContiguousSegmentsByAxisV41(candidates = [], axis = "row") {
  const useRowAxis = axis === "row";
  const majorKey = useRowAxis ? "rowIndex" : "columnIndex";
  const minorKey = useRowAxis ? "columnIndex" : "rowIndex";
  const grouped = new Map();

  (Array.isArray(candidates) ? candidates : []).forEach((candidate) => {
    const major = Number(candidate?.[majorKey] ?? 0);
    if (!grouped.has(major)) {
      grouped.set(major, []);
    }
    grouped.get(major).push(candidate);
  });

  const multiPanelSegments = [];
  const singletons = [];

  grouped.forEach((list, majorValue) => {
    const sorted = [...list].sort((a, b) => Number(a?.[minorKey] ?? 0) - Number(b?.[minorKey] ?? 0));
    if (!sorted.length) {
      return;
    }

    let segment = [sorted[0]];
    for (let index = 1; index < sorted.length; index += 1) {
      const previous = sorted[index - 1];
      const current = sorted[index];
      const prevMinor = Number(previous?.[minorKey] ?? 0);
      const curMinor = Number(current?.[minorKey] ?? 0);

      if (curMinor === prevMinor + 1) {
        segment.push(current);
      } else {
        if (segment.length > 1) {
          multiPanelSegments.push({
            axis,
            major: majorValue,
            startMinor: Number(segment[0]?.[minorKey] ?? 0),
            items: [...segment]
          });
        } else {
          singletons.push(segment[0]);
        }
        segment = [current];
      }
    }

    if (segment.length > 1) {
      multiPanelSegments.push({
        axis,
        major: majorValue,
        startMinor: Number(segment[0]?.[minorKey] ?? 0),
        items: [...segment]
      });
    } else {
      singletons.push(segment[0]);
    }
  });

  multiPanelSegments.sort((a, b) => {
    if (b.items.length !== a.items.length) {
      return b.items.length - a.items.length;
    }
    if (a.major !== b.major) {
      return a.major - b.major;
    }
    return a.startMinor - b.startMinor;
  });

  return { multiPanelSegments, singletons };
}

function materializePriorityOrderV41({ segments = [], singletons = [], baseOrder = [] } = {}) {
  const orderedCandidates = [];
  const seen = new Set();
  const makeKey = (candidate) => `${Number(candidate?.rowIndex ?? 0)}|${Number(candidate?.columnIndex ?? 0)}`;

  segments.forEach((segment) => {
    segment.items.forEach((candidate) => {
      const key = makeKey(candidate);
      if (seen.has(key)) {
        return;
      }
      seen.add(key);
      orderedCandidates.push(candidate);
    });
  });

  singletons.forEach((candidate) => {
    const key = makeKey(candidate);
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    orderedCandidates.push(candidate);
  });

  (Array.isArray(baseOrder) ? baseOrder : []).forEach((candidate) => {
    const key = makeKey(candidate);
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    orderedCandidates.push(candidate);
  });

  return orderedCandidates;
}

function candidateGridDistanceV41(a, b) {
  const rowA = Number(a?.rowIndex ?? 0);
  const colA = Number(a?.columnIndex ?? 0);
  const rowB = Number(b?.rowIndex ?? 0);
  const colB = Number(b?.columnIndex ?? 0);
  return Math.abs(rowA - rowB) + Math.abs(colA - colB);
}

function buildCompactClusterOrderV41(baseOrder = [], { requestedCount = 0, preferredAxis = "row" } = {}) {
  const ordered = Array.isArray(baseOrder) ? [...baseOrder] : [];
  if (ordered.length <= 2) {
    return ordered;
  }

  const requested = Number.isFinite(Number(requestedCount)) ? Math.max(0, Math.floor(Number(requestedCount))) : 0;
  const enableCompactMode = requested > 0 && requested <= 16;
  if (!enableCompactMode) {
    return ordered;
  }

  const selected = [ordered[0]];
  const remaining = ordered.slice(1);

  let minRow = Number(selected[0]?.rowIndex ?? 0);
  let maxRow = minRow;
  let minCol = Number(selected[0]?.columnIndex ?? 0);
  let maxCol = minCol;

  while (remaining.length > 0) {
    const currentArea = (maxRow - minRow + 1) * (maxCol - minCol + 1);

    let bestIndex = 0;
    let bestMetrics = null;

    for (let index = 0; index < remaining.length; index += 1) {
      const candidate = remaining[index];
      const row = Number(candidate?.rowIndex ?? 0);
      const col = Number(candidate?.columnIndex ?? 0);

      let adjacency = 0;
      let minDistance = Infinity;
      let touchesPreferredAxis = 0;

      selected.forEach((picked) => {
        const pickedRow = Number(picked?.rowIndex ?? 0);
        const pickedCol = Number(picked?.columnIndex ?? 0);
        const dist = Math.abs(row - pickedRow) + Math.abs(col - pickedCol);
        if (dist === 1) {
          adjacency += 1;
        }
        if (preferredAxis === "column" && col === pickedCol) {
          touchesPreferredAxis = 1;
        }
        if (preferredAxis !== "column" && row === pickedRow) {
          touchesPreferredAxis = 1;
        }
        if (dist < minDistance) {
          minDistance = dist;
        }
      });

      const nextMinRow = Math.min(minRow, row);
      const nextMaxRow = Math.max(maxRow, row);
      const nextMinCol = Math.min(minCol, col);
      const nextMaxCol = Math.max(maxCol, col);
      const nextArea = (nextMaxRow - nextMinRow + 1) * (nextMaxCol - nextMinCol + 1);
      const areaIncrease = nextArea - currentArea;

      const metrics = {
        adjacency,
        touchesPreferredAxis,
        areaIncrease,
        minDistance: Number.isFinite(minDistance) ? minDistance : candidateGridDistanceV41(candidate, selected[0]),
        sourceIndex: index
      };

      const better = !bestMetrics
        || metrics.adjacency > bestMetrics.adjacency
        || (metrics.adjacency === bestMetrics.adjacency && metrics.touchesPreferredAxis > bestMetrics.touchesPreferredAxis)
        || (metrics.adjacency === bestMetrics.adjacency
          && metrics.touchesPreferredAxis === bestMetrics.touchesPreferredAxis
          && metrics.areaIncrease < bestMetrics.areaIncrease)
        || (metrics.adjacency === bestMetrics.adjacency
          && metrics.touchesPreferredAxis === bestMetrics.touchesPreferredAxis
          && metrics.areaIncrease === bestMetrics.areaIncrease
          && metrics.minDistance < bestMetrics.minDistance)
        || (metrics.adjacency === bestMetrics.adjacency
          && metrics.touchesPreferredAxis === bestMetrics.touchesPreferredAxis
          && metrics.areaIncrease === bestMetrics.areaIncrease
          && metrics.minDistance === bestMetrics.minDistance
          && metrics.sourceIndex < bestMetrics.sourceIndex);

      if (better) {
        bestMetrics = metrics;
        bestIndex = index;
      }
    }

    const next = remaining.splice(bestIndex, 1)[0];
    selected.push(next);

    const row = Number(next?.rowIndex ?? 0);
    const col = Number(next?.columnIndex ?? 0);
    minRow = Math.min(minRow, row);
    maxRow = Math.max(maxRow, row);
    minCol = Math.min(minCol, col);
    maxCol = Math.max(maxCol, col);
  }

  return selected;
}

function applyStrictSingleStripPriorityV41({ orderedCandidates = [], strategy = null, requestedCount = 0 } = {}) {
  const baseOrder = Array.isArray(orderedCandidates) ? [...orderedCandidates] : [];
  const requested = Number.isFinite(Number(requestedCount)) ? Math.max(0, Math.floor(Number(requestedCount))) : 0;

  if (baseOrder.length <= 1 || requested <= 1) {
    return {
      orderedCandidates: baseOrder,
      strictSingleStripApplied: false,
      strictSingleStripAxis: null,
      strictSingleStripLength: 0
    };
  }

  const segments = Array.isArray(strategy?.multiPanelSegments) ? strategy.multiPanelSegments : [];
  const compatible = segments
    .filter((segment) => Array.isArray(segment?.items) && segment.items.length > 0)
    .sort((a, b) => {
      if (b.items.length !== a.items.length) {
        return b.items.length - a.items.length;
      }
      return Number(a.startMinor ?? 0) - Number(b.startMinor ?? 0);
    });

  if (!compatible.length) {
    return {
      orderedCandidates: baseOrder,
      strictSingleStripApplied: false,
      strictSingleStripAxis: null,
      strictSingleStripLength: 0
    };
  }

  const best = compatible[0];
  const minimumCoverage = Math.max(3, Math.ceil(requested * 0.7));
  if (best.items.length < minimumCoverage) {
    return {
      orderedCandidates: baseOrder,
      strictSingleStripApplied: false,
      strictSingleStripAxis: null,
      strictSingleStripLength: 0
    };
  }

  const axis = String(best.axis || "row");
  const majorKey = axis === "column" ? "columnIndex" : "rowIndex";
  const minorKey = axis === "column" ? "rowIndex" : "columnIndex";
  const stripMajor = Number(best.major ?? 0);

  const strip = [...best.items].sort((a, b) => {
    const axisA = axis === "column" ? Number(a?.rowIndex ?? 0) : Number(a?.columnIndex ?? 0);
    const axisB = axis === "column" ? Number(b?.rowIndex ?? 0) : Number(b?.columnIndex ?? 0);
    if (axisA !== axisB) {
      return axisA - axisB;
    }
    if (axis === "column") {
      return Number(a?.columnIndex ?? 0) - Number(b?.columnIndex ?? 0);
    }
    return Number(a?.rowIndex ?? 0) - Number(b?.rowIndex ?? 0);
  });

  const stripMinorValues = strip.map((candidate) => Number(candidate?.[minorKey] ?? 0));
  const stripMinorMin = stripMinorValues.length ? Math.min(...stripMinorValues) : 0;
  const stripMinorMax = stripMinorValues.length ? Math.max(...stripMinorValues) : 0;

  const stripKeys = new Set(strip.map((candidate) => `${Number(candidate?.rowIndex ?? 0)}|${Number(candidate?.columnIndex ?? 0)}`));
  const tail = baseOrder
    .filter((candidate) => !stripKeys.has(`${Number(candidate?.rowIndex ?? 0)}|${Number(candidate?.columnIndex ?? 0)}`))
    .sort((a, b) => {
      const majorDistA = Math.abs(Number(a?.[majorKey] ?? 0) - stripMajor);
      const majorDistB = Math.abs(Number(b?.[majorKey] ?? 0) - stripMajor);
      if (majorDistA !== majorDistB) {
        return majorDistA - majorDistB;
      }

      const minorA = Number(a?.[minorKey] ?? 0);
      const minorB = Number(b?.[minorKey] ?? 0);
      const minorGapA = minorA < stripMinorMin ? stripMinorMin - minorA : (minorA > stripMinorMax ? minorA - stripMinorMax : 0);
      const minorGapB = minorB < stripMinorMin ? stripMinorMin - minorB : (minorB > stripMinorMax ? minorB - stripMinorMax : 0);
      if (minorGapA !== minorGapB) {
        return minorGapA - minorGapB;
      }

      const rowA = Number(a?.rowIndex ?? 0);
      const rowB = Number(b?.rowIndex ?? 0);
      if (rowA !== rowB) {
        return rowA - rowB;
      }
      return Number(a?.columnIndex ?? 0) - Number(b?.columnIndex ?? 0);
    });

  const ordered = [...strip, ...tail];
  return {
    orderedCandidates: ordered,
    strictSingleStripApplied: true,
    strictSingleStripAxis: axis,
    strictSingleStripLength: strip.length
  };
}

function prioritizeAlignedRowsV41(candidates = [], { requestedCount = 0 } = {}) {
  const rowMajor = sortCandidatesRowMajorV41(candidates);
  if (rowMajor.length <= 1) {
    return {
      orderedCandidates: rowMajor,
      multiPanelSegmentCount: 0,
      compactMode: false,
      strictSingleStripApplied: false,
      strictSingleStripAxis: null,
      strictSingleStripLength: 0
    };
  }

  const columnMajor = sortCandidatesColumnMajorV41(candidates);
  const rowStrategy = buildContiguousSegmentsByAxisV41(rowMajor, "row");
  const columnStrategy = buildContiguousSegmentsByAxisV41(columnMajor, "column");

  const rowBestSegment = rowStrategy.multiPanelSegments.reduce((acc, segment) => Math.max(acc, segment.items.length), 0);
  const columnBestSegment = columnStrategy.multiPanelSegments.reduce((acc, segment) => Math.max(acc, segment.items.length), 0);

  const useColumnAxis = columnBestSegment > rowBestSegment;
  const chosen = useColumnAxis ? columnStrategy : rowStrategy;
  const fallbackOrder = useColumnAxis ? columnMajor : rowMajor;

  if (!chosen.multiPanelSegments.length) {
    return {
      orderedCandidates: buildCompactClusterOrderV41(rowMajor, {
        requestedCount,
        preferredAxis: "row"
      }),
      multiPanelSegmentCount: 0,
      preferredAxis: "row-major-fallback",
      compactMode: requestedCount > 0 && requestedCount <= 16,
      strictSingleStripApplied: false,
      strictSingleStripAxis: null,
      strictSingleStripLength: 0
    };
  }

  const axis = useColumnAxis ? "column" : "row";
  const preCompactOrder = materializePriorityOrderV41({
    segments: chosen.multiPanelSegments,
    singletons: chosen.singletons,
    baseOrder: fallbackOrder
  });
  const orderedCandidates = buildCompactClusterOrderV41(preCompactOrder, {
    requestedCount,
    preferredAxis: axis
  });
  const strictSingleStrip = applyStrictSingleStripPriorityV41({
    orderedCandidates,
    strategy: chosen,
    requestedCount
  });

  return {
    orderedCandidates: strictSingleStrip.orderedCandidates,
    multiPanelSegmentCount: chosen.multiPanelSegments.length,
    preferredAxis: axis,
    compactMode: requestedCount > 0 && requestedCount <= 16,
    strictSingleStripApplied: strictSingleStrip.strictSingleStripApplied,
    strictSingleStripAxis: strictSingleStrip.strictSingleStripAxis,
    strictSingleStripLength: strictSingleStrip.strictSingleStripLength
  };
}

function getGeometryCenter(latlngs) {
  const points = normalizeLatLngPoints(latlngs, []);
  if (!points.length) {
    return null;
  }

  const sum = points.reduce((acc, point) => {
    acc.lat += point.lat;
    acc.lng += point.lng;
    return acc;
  }, { lat: 0, lng: 0 });

  return {
    lat: sum.lat / points.length,
    lng: sum.lng / points.length
  };
}

function computePanelCornersMeters(center, widthMeters, heightMeters, rotationDeg) {
  const halfW = widthMeters / 2;
  const halfH = heightMeters / 2;
  const corners = [
    { x: -halfW, y: -halfH },
    { x: halfW, y: -halfH },
    { x: halfW, y: halfH },
    { x: -halfW, y: halfH }
  ];

  const theta = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);

  return corners.map((corner) => ({
    x: center.x + (corner.x * cos - corner.y * sin),
    y: center.y + (corner.x * sin + corner.y * cos)
  }));
}

function destinationLatLngV41({ origin, eastMeters = 0, northMeters = 0 }) {
  if (!window?.L || !origin) {
    return null;
  }

  const earthRadius = 6378137;
  const deltaLat = Number(northMeters) / earthRadius;
  const latitudeCos = Math.cos((Number(origin.lat) * Math.PI) / 180) || 1e-9;
  const deltaLng = Number(eastMeters) / (earthRadius * latitudeCos);

  return window.L.latLng(
    Number(origin.lat) + ((deltaLat * 180) / Math.PI),
    Number(origin.lng) + ((deltaLng * 180) / Math.PI)
  );
}

function metersToLayerPixelsV41({ meters, centerLatLng, axis, map }) {
  if (!map?.latLngToLayerPoint || !window?.L || !centerLatLng) {
    return 0;
  }

  const destination = axis === "north"
    ? destinationLatLngV41({
      origin: centerLatLng,
      northMeters: meters
    })
    : destinationLatLngV41({
      origin: centerLatLng,
      eastMeters: meters
    });

  if (!destination) {
    return 0;
  }

  const startPoint = map.latLngToLayerPoint(centerLatLng);
  const endPoint = map.latLngToLayerPoint(destination);
  return startPoint.distanceTo(endPoint);
}

function createProjectedPanelPolygonV41({ centerLatLng, projectedWidthMeters, projectedHeightMeters, ridgeAngleDeg, map }) {
  if (!map?.latLngToLayerPoint || !map?.layerPointToLatLng || !window?.L || !centerLatLng) {
    return [];
  }

  const centerPoint = map.latLngToLayerPoint(centerLatLng);
  const widthPx = metersToLayerPixelsV41({
    meters: projectedWidthMeters,
    centerLatLng,
    axis: "east",
    map
  });
  const heightPx = metersToLayerPixelsV41({
    meters: projectedHeightMeters,
    centerLatLng,
    axis: "north",
    map
  });

  const angleRad = Number(ridgeAngleDeg) * Math.PI / 180;
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  const halfWidth = widthPx / 2;
  const halfHeight = heightPx / 2;

  const localCorners = [
    { x: -halfWidth, y: -halfHeight },
    { x: halfWidth, y: -halfHeight },
    { x: halfWidth, y: halfHeight },
    { x: -halfWidth, y: halfHeight }
  ];

  return localCorners.map((corner) => {
    const rotatedX = corner.x * cos - corner.y * sin;
    const rotatedY = corner.x * sin + corner.y * cos;
    const layerPoint = window.L.point(centerPoint.x + rotatedX, centerPoint.y + rotatedY);
    return map.layerPointToLatLng(layerPoint);
  });
}

function rotatePointAroundOriginV41(point, origin, angleRad) {
  const translatedX = point.x - origin.x;
  const translatedY = point.y - origin.y;

  return {
    x: origin.x + translatedX * Math.cos(angleRad) - translatedY * Math.sin(angleRad),
    y: origin.y + translatedX * Math.sin(angleRad) + translatedY * Math.cos(angleRad)
  };
}

function getPanelCornersMetersForValidation(panel, projection) {
  const geometry = normalizePanelGeometryLatLngs(panel?.latLngs ?? panel?.geometry ?? panel?.polygon ?? null);
  if (geometry && geometry.length >= 3) {
    return geometry.map((point) => latLngToMeters(point, projection.originLatDeg, projection.originLngDeg));
  }

  if (!panel?.latLng) {
    return [];
  }

  const center = latLngToMeters(panel.latLng, projection.originLatDeg, projection.originLngDeg);
  return computePanelCornersMeters(
    center,
    toFiniteNumber(panel.widthMeters, 0),
    toFiniteNumber(panel.heightMeters, 0),
    toFiniteNumber(panel.rotationDeg, 0)
  );
}

export class PanelV41Manager {
  constructor({ roofStateStore } = {}) {
    this.roofStateStore = roofStateStore;
    this.nextPanelId = 1;
    this.layoutDefaults = { ...PANEL_LAYOUT_DEFAULTS };
    this.lastCreatePanelsDebug = null;
  }

  setNextIdFromState() {
    const roofs = this.roofStateStore?.state?.roofs || [];
    const ids = roofs
      .flatMap((roof) => Array.isArray(roof.panels) ? roof.panels : [])
      .map((panel) => Number(String(panel?.id || "").replace(/^panel-v41-/, "")))
      .filter((value) => Number.isFinite(value));
    this.nextPanelId = Math.max(1, (ids.length ? Math.max(...ids) : 0) + 1);
  }

  createUniquePanelIdV41(maxAttempts = 128) {
    const existingIds = new Set(this.getAllPanels().map((panel) => String(panel?.id || "")));

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const candidate = `panel-v41-${this.nextPanelId}`;
      this.nextPanelId += 1;
      if (!existingIds.has(candidate)) {
        return candidate;
      }
    }

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const candidate = `panel-v41-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
      if (!existingIds.has(candidate)) {
        return candidate;
      }
    }

    return `panel-v41-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}-fallback`;
  }

  getRoofById(roofId) {
    return this.roofStateStore?.getRoofById?.(roofId) || null;
  }

  getActiveRoof() {
    return this.roofStateStore?.getActiveRoof?.() || null;
  }

  ensureRoofPanels(roof) {
    if (!roof) {
      return [];
    }
    if (!Array.isArray(roof.panels)) {
      roof.panels = [];
    }
    return roof.panels;
  }

  createPanel(payload = {}) {
    const roofId = String(payload.roofId ?? "");
    const roof = this.getRoofById(roofId);
    if (!roof) {
      return null;
    }

    const panels = this.ensureRoofPanels(roof);
    const panel = normalizePanelModel({
      ...payload,
      id: payload.id || `panel-v41-${this.nextPanelId}`,
      roofId
    }, roofId);

    if (!panel.id || !panel.latLng) {
      return null;
    }

    const duplicateId = panels.some((candidate) => String(candidate.id) === String(panel.id));
    if (duplicateId) {
      return null;
    }

    const validation = this.validatePanelGeometry(panel, roof, { ignorePanelId: null });
    if (!validation.valid) {
      return null;
    }

    panels.push(panel);
    this.nextPanelId += 1;
    return panel;
  }

  getPanelsByRoofId(roofId) {
    const roof = this.getRoofById(roofId);
    return roof && Array.isArray(roof.panels) ? roof.panels : [];
  }

  getPanelById(panelId) {
    const roofs = this.roofStateStore?.state?.roofs || [];
    for (const roof of roofs) {
      const panels = Array.isArray(roof.panels) ? roof.panels : [];
      const found = panels.find((panel) => String(panel.id) === String(panelId));
      if (found) {
        return found;
      }
    }
    return null;
  }

  getPanelOwnerRoof(panelId) {
    const roofs = this.roofStateStore?.state?.roofs || [];
    for (const roof of roofs) {
      const panels = Array.isArray(roof.panels) ? roof.panels : [];
      if (panels.some((panel) => String(panel.id) === String(panelId))) {
        return roof;
      }
    }
    return null;
  }

  updatePanel(panelId, patch = {}) {
    const panel = this.getPanelById(panelId);
    const roof = this.getPanelOwnerRoof(panelId);
    if (!panel || !roof) {
      return null;
    }

    const next = normalizePanelModel({
      ...panel,
      ...patch,
      id: panel.id,
      roofId: roof.id
    }, roof.id);

    if (!next.latLng) {
      return null;
    }

    const validation = this.validatePanelGeometry(next, roof, {
      ignorePanelId: panel.id
    });

    if (!validation.valid) {
      return null;
    }

    Object.assign(panel, next);
    return panel;
  }

  updatePanelGeometries(updates = []) {
    if (!Array.isArray(updates) || updates.length === 0) {
      return [];
    }

    const prepared = [];
    for (const item of updates) {
      const panelId = String(item?.panelId ?? "");
      const panel = this.getPanelById(panelId);
      const roof = this.getPanelOwnerRoof(panelId);
      const geometry = normalizePanelGeometryLatLngs(item?.geometry ?? item?.latLngs ?? null);
      const explicitCenter = normalizeLatLng(item?.latLng ?? item?.centerLatLng ?? null);
      const center = explicitCenter || getGeometryCenter(geometry);

      if (!panel || !roof || panel.locked === true || !center) {
        return [];
      }

      prepared.push({
        panelId,
        panel,
        roof,
        center,
        geometry,
        patch: {
          rotationDeg: Object.prototype.hasOwnProperty.call(item || {}, "rotationDeg")
            ? toFiniteNumber(item.rotationDeg, panel.rotationDeg)
            : panel.rotationDeg,
          widthMeters: Object.prototype.hasOwnProperty.call(item || {}, "widthMeters")
            ? toFiniteNumber(item.widthMeters, panel.widthMeters)
            : panel.widthMeters,
          heightMeters: Object.prototype.hasOwnProperty.call(item || {}, "heightMeters")
            ? toFiniteNumber(item.heightMeters, panel.heightMeters)
            : panel.heightMeters,
          projectedWidthMeters: Object.prototype.hasOwnProperty.call(item || {}, "projectedWidthMeters")
            ? toFiniteNumber(item.projectedWidthMeters, panel.projectedWidthMeters ?? panel.widthMeters)
            : (panel.projectedWidthMeters ?? panel.widthMeters),
          projectedHeightMeters: Object.prototype.hasOwnProperty.call(item || {}, "projectedHeightMeters")
            ? toFiniteNumber(item.projectedHeightMeters, panel.projectedHeightMeters ?? panel.heightMeters)
            : (panel.projectedHeightMeters ?? panel.heightMeters),
          physicalLengthMeters: Object.prototype.hasOwnProperty.call(item || {}, "physicalLengthMeters")
            ? toFiniteNumber(item.physicalLengthMeters, panel.physicalLengthMeters)
            : panel.physicalLengthMeters,
          physicalWidthMeters: Object.prototype.hasOwnProperty.call(item || {}, "physicalWidthMeters")
            ? toFiniteNumber(item.physicalWidthMeters, panel.physicalWidthMeters)
            : panel.physicalWidthMeters,
          slopeDegrees: Object.prototype.hasOwnProperty.call(item || {}, "slopeDegrees")
            ? toFiniteNumber(item.slopeDegrees, panel.slopeDegrees ?? panel.slopeAngleDeg ?? 0)
            : (panel.slopeDegrees ?? panel.slopeAngleDeg ?? 0),
          slopePercent: Object.prototype.hasOwnProperty.call(item || {}, "slopePercent")
            ? toFiniteNumber(item.slopePercent, panel.slopePercent)
            : panel.slopePercent,
          slopeAngleDeg: Object.prototype.hasOwnProperty.call(item || {}, "slopeAngleDeg")
            ? toFiniteNumber(item.slopeAngleDeg, panel.slopeAngleDeg)
            : panel.slopeAngleDeg
        }
      });
    }

    for (const entry of prepared) {
      const ignorePanelIds = prepared
        .filter((item) => String(item.roof.id) === String(entry.roof.id))
        .map((item) => String(item.panelId));

      const validation = this.validatePanelGeometry(
        {
          ...entry.panel,
          ...entry.patch,
          latLng: {
            lat: Number(entry.center.lat),
            lng: Number(entry.center.lng)
          },
          latLngs: entry.geometry
        },
        entry.roof,
        { ignorePanelIds }
      );

      if (!validation.valid) {
        return [];
      }
    }

    const movedPanelIds = [];
    prepared.forEach((entry) => {
      Object.assign(entry.panel, entry.patch);
      entry.panel.latLng = {
        lat: Number(entry.center.lat),
        lng: Number(entry.center.lng)
      };
      entry.panel.latLngs = entry.geometry;
      movedPanelIds.push(String(entry.panelId));
    });

    return movedPanelIds;
  }

  movePanel(panelId, latLng) {
    const panel = this.getPanelById(panelId);
    if (!panel || panel.locked === true) {
      return null;
    }

    return this.updatePanel(panelId, {
      latLng: normalizeLatLng(latLng)
    });
  }

  rotatePanel(panelId, deltaDeg) {
    const panel = this.getPanelById(panelId);
    if (!panel || panel.locked === true) {
      return null;
    }

    const nextRotation = toFiniteNumber(panel.rotationDeg, 0) + toFiniteNumber(deltaDeg, 0);
    return this.updatePanel(panelId, {
      rotationDeg: nextRotation
    });
  }

  rotatePanels(panelIds = [], deltaDeg = 0, map = null) {
    if (!Array.isArray(panelIds) || panelIds.length === 0 || !map?.latLngToLayerPoint || !map?.layerPointToLatLng) {
      return {
        rotatedCount: 0,
        rejectedOutsideCount: 0,
        rejectedOverlapCount: 0,
        updatedPanelIds: []
      };
    }

    const uniqueIds = [...new Set(panelIds.map((value) => String(value)).filter(Boolean))];
    let rejectedOutsideCount = 0;
    let rejectedOverlapCount = 0;

    const groupsByRoof = new Map();
    uniqueIds.forEach((panelId) => {
      const panel = this.getPanelById(panelId);
      const roof = this.getPanelOwnerRoof(panelId);
      if (!panel || !roof || panel.locked === true) {
        return;
      }
      const roofKey = String(roof.id);
      if (!groupsByRoof.has(roofKey)) {
        groupsByRoof.set(roofKey, {
          roof,
          entries: []
        });
      }
      groupsByRoof.get(roofKey).entries.push({ panelId, panel });
    });

    const candidateUpdates = [];

    groupsByRoof.forEach((group) => {
      const entries = group.entries;
      if (!entries.length) {
        return;
      }

      const rotatingIds = entries.map((entry) => String(entry.panelId));

      // Single panel keeps legacy center-self rotation behavior.
      if (entries.length === 1) {
        const single = entries[0];
        try {
          const rotated = rotatePanelGeometryV41({
            panel: single.panel,
            deltaAngleDeg: deltaDeg,
            map
          });

          const validation = this.validatePanelGeometry({
            ...single.panel,
            rotationDeg: rotated.rotationDeg,
            latLng: rotated.latLng,
            latLngs: rotated.geometry
          }, group.roof, {
            ignorePanelIds: rotatingIds
          });

          if (!validation.valid) {
            if (validation.reason === "outside-roof") {
              rejectedOutsideCount += 1;
            } else if (validation.reason === "overlap") {
              rejectedOverlapCount += 1;
            }
            return;
          }

          candidateUpdates.push({
            panelId: single.panelId,
            latLng: rotated.latLng,
            geometry: rotated.geometry,
            rotationDeg: rotated.rotationDeg
          });
        } catch {
          rejectedOutsideCount += 1;
        }
        return;
      }

      const projection = getRoofProjection(group.roof);
      if (!projection) {
        rejectedOutsideCount += entries.length;
        return;
      }

      const centersMeters = entries
        .map((entry) => computePanelCenterMetersV41(entry.panel, projection.originLatDeg, projection.originLngDeg))
        .filter(Boolean);

      if (!centersMeters.length) {
        rejectedOutsideCount += entries.length;
        return;
      }

      const sum = centersMeters.reduce((acc, center) => {
        acc.x += Number(center.x) || 0;
        acc.y += Number(center.y) || 0;
        return acc;
      }, { x: 0, y: 0 });

      const groupCenterMeters = {
        x: sum.x / centersMeters.length,
        y: sum.y / centersMeters.length
      };
      const provisionalUpdates = [];
      let groupRejectedOutside = false;
      let groupRejectedOverlap = false;

      for (const entry of entries) {
        try {
          const rotated = rotatePanelGeometryAroundGroupCenterV41({
            panel: entry.panel,
            groupCenterMeters,
            deltaAngleDeg: deltaDeg,
            originLatDeg: projection.originLatDeg,
            originLngDeg: projection.originLngDeg
          });

          const validation = this.validatePanelGeometry({
            ...entry.panel,
            rotationDeg: rotated.rotationDeg,
            latLng: rotated.latLng,
            latLngs: rotated.geometry
          }, group.roof, {
            ignorePanelIds: rotatingIds
          });

          if (!validation.valid) {
            if (validation.reason === "overlap") {
              groupRejectedOverlap = true;
            } else {
              groupRejectedOutside = true;
            }
            break;
          }

          provisionalUpdates.push({
            panelId: entry.panelId,
            latLng: rotated.latLng,
            geometry: rotated.geometry,
            rotationDeg: rotated.rotationDeg
          });
        } catch {
          groupRejectedOutside = true;
          break;
        }
      }

      if (groupRejectedOutside || groupRejectedOverlap || provisionalUpdates.length !== entries.length) {
        if (groupRejectedOutside) {
          rejectedOutsideCount += entries.length;
        }
        if (groupRejectedOverlap) {
          rejectedOverlapCount += entries.length;
        }
        return;
      }

      candidateUpdates.push(...provisionalUpdates);
    });

    const updatedPanelIds = this.updatePanelGeometries(candidateUpdates);

    console.info("[PANEL_V41_ROTATE] validation", {
      requestedCount: uniqueIds.length,
      acceptedCount: updatedPanelIds.length,
      rejectedOutsideCount,
      rejectedOverlapCount
    });

    return {
      rotatedCount: updatedPanelIds.length,
      rejectedOutsideCount,
      rejectedOverlapCount,
      updatedPanelIds
    };
  }

  selectPanel(panelId, additive = false) {
    const roof = this.getPanelOwnerRoof(panelId);
    if (!roof) {
      return null;
    }

    const panels = this.ensureRoofPanels(roof);
    if (!additive) {
      panels.forEach((panel) => {
        panel.selected = false;
      });
    }

    const panel = panels.find((item) => String(item.id) === String(panelId));
    if (!panel) {
      return null;
    }

    panel.selected = true;
    return panel;
  }

  deselectPanel(panelId) {
    const panel = this.getPanelById(panelId);
    if (!panel) {
      return false;
    }

    panel.selected = false;
    return true;
  }

  deselectAll(roofId = null) {
    const roofs = roofId != null
      ? [this.getRoofById(roofId)].filter(Boolean)
      : (this.roofStateStore?.state?.roofs || []);

    roofs.forEach((roof) => {
      this.ensureRoofPanels(roof).forEach((panel) => {
        panel.selected = false;
      });
    });

    return true;
  }

  lockPanel(panelId) {
    const panel = this.getPanelById(panelId);
    if (!panel) {
      return null;
    }

    panel.locked = true;
    return panel;
  }

  unlockPanel(panelId) {
    const panel = this.getPanelById(panelId);
    if (!panel) {
      return null;
    }

    panel.locked = false;
    return panel;
  }

  deletePanel(panelId) {
    const roof = this.getPanelOwnerRoof(panelId);
    if (!roof) {
      return false;
    }

    const panels = this.ensureRoofPanels(roof);
    const index = panels.findIndex((panel) => String(panel.id) === String(panelId));
    if (index < 0) {
      return false;
    }

    if (panels[index].locked === true) {
      return false;
    }

    panels.splice(index, 1);
    return true;
  }

  deleteSelectedPanels(roofId = null) {
    const roofs = roofId != null
      ? [this.getRoofById(roofId)].filter(Boolean)
      : (this.roofStateStore?.state?.roofs || []);

    let deleted = 0;
    roofs.forEach((roof) => {
      const remaining = [];
      this.ensureRoofPanels(roof).forEach((panel) => {
        if (panel.selected === true && panel.locked !== true) {
          deleted += 1;
          return;
        }
        remaining.push(panel);
      });
      roof.panels = remaining;
    });

    return deleted;
  }

  deletePanelsByRoofId(roofId) {
    const roof = this.getRoofById(roofId);
    if (!roof) {
      return 0;
    }

    const count = this.ensureRoofPanels(roof).length;
    roof.panels = [];
    return count;
  }

  getSelectedPanels(roofId = null) {
    const panels = roofId ? this.getPanelsByRoofId(roofId) : this.getAllPanels();
    return panels.filter((panel) => panel.selected === true);
  }

  getAllPanels() {
    const roofs = this.roofStateStore?.state?.roofs || [];
    return roofs.flatMap((roof) => this.ensureRoofPanels(roof));
  }

  createPanelsForRoof(roofId, options = {}) {
    console.info("[STEP 7] entrée PanelV41Manager");
    const roof = this.getRoofById(roofId);
    const appendToExisting = options?.appendToExisting === true;
    const layoutState = this.roofStateStore?.state || {};
    const activeRoofId = this.roofStateStore?.state?.activeRoofId ?? null;
    const debug = {
      roofId: roof ? String(roof.id) : String(roofId ?? ""),
      roofFound: Boolean(roof),
      roofValidated: roof?.validated === true,
      pointsCount: Array.isArray(roof?.pointsLatLng) ? roof.pointsLatLng.length : 0,
      requestedInput: options?.requestedCount,
      requested: 0,
      orientation: normalizeOrientation(options.orientation),
      dimensions: null,
      horizontalSpacing: null,
      verticalSpacing: null,
      inset: null,
      bounds: null,
      stepX: null,
      stepY: null,
      candidates: 0,
      created: 0,
      rejectReason: null
    };

    if (!roof) {
      console.warn("[PANEL_V41_GENERATE] blocked", {
        reason: "roof-missing",
        activeRoofId,
        requestedCount: options?.requestedCount
      });
      debug.rejectReason = "roof-not-found";
      this.lastCreatePanelsDebug = debug;
      return { requested: 0, placed: 0, maxPossible: 0, createdPanels: [], debug };
    }

    const previousPanels = [...this.ensureRoofPanels(roof)];

    console.info("[PANEL_V41] manager entered", {
      activeRoofId,
      requestedCount: options?.requestedCount,
      orientation: normalizeOrientation(options?.orientation),
      roofsCount: Array.isArray(layoutState?.roofs) ? layoutState.roofs.length : null,
      panelsCount: Array.isArray(layoutState?.roofs)
        ? layoutState.roofs.reduce((acc, item) => acc + (Array.isArray(item?.panels) ? item.panels.length : 0), 0)
        : null
    });

    console.info("[PANEL_V41_MANAGER] active roof", {
      found: Boolean(roof),
      roofId: roof?.id,
      validated: roof?.validated,
      geometry: roof?.geometry ?? roof?.polygon ?? roof?.latLngs ?? roof?.pointsLatLng ?? roof?.points ?? null
    });

    const requested = Math.max(0, Math.floor(toFiniteNumber(options.requestedCount, 0)));
    const orientation = normalizeOrientation(options.orientation);
    // slopeDegrees is the new canonical unit. Accept legacy slopePercent for backward compat.
    const slopeDegrees = Number.isFinite(Number(options?.slopeDegrees))
      ? Math.abs(Number(options.slopeDegrees))
      : (Number.isFinite(Number(options?.slopePercent))
        ? slopePercentToDegreesV41(Math.abs(Number(options.slopePercent)))
        : getRoofSlopeDegreesV41(roof));
    roof.slopeDegrees = slopeDegrees;
    const slopeAngleDeg = slopeDegrees;
    const slopePercent = Math.tan(slopeDegrees * Math.PI / 180) * 100;
    roof.slopePercent = slopePercent;
    const physicalDimensions = getPhysicalPanelDimensionsV41(options.panelConfig || {});
    const projectedDimensions = getProjectedPanelDimensionsV41({
      orientation,
      physicalLengthMeters: physicalDimensions.lengthMeters,
      physicalWidthMeters: physicalDimensions.widthMeters,
      slopeDegrees
    });
    const horizontalSpacing = toFiniteNumber(options.horizontalSpacingMeters, this.layoutDefaults.horizontalSpacingMeters);
    const verticalSpacing = toFiniteNumber(options.verticalSpacingMeters, this.layoutDefaults.verticalSpacingMeters);
    const inset = toFiniteNumber(options.roofInsetMeters, this.layoutDefaults.roofInsetMeters);

    debug.requested = requested;
    debug.orientation = orientation;
    debug.dimensions = {
      widthMeters: projectedDimensions.projectedWidthMeters,
      heightMeters: projectedDimensions.projectedHeightMeters
    };
    debug.physicalDimensions = {
      lengthMeters: physicalDimensions.lengthMeters,
      widthMeters: physicalDimensions.widthMeters
    };
    debug.horizontalSpacing = horizontalSpacing;
    debug.verticalSpacing = verticalSpacing;
    debug.inset = inset;
    debug.slopePercent = slopePercent;
    debug.slopeAngleDeg = slopeAngleDeg;

    if (!(requested > 0)) {
      console.warn("[PANEL_V41_GENERATE] blocked", {
        reason: "requested-count-invalid",
        activeRoofId,
        requestedCount: options?.requestedCount
      });
      debug.rejectReason = "requested-not-positive";
      this.lastCreatePanelsDebug = debug;
      return { requested, placed: 0, maxPossible: 0, createdPanels: [], debug };
    }

    const map = options?.map || null;
    console.info("[PANEL_V41_ALIGN] roof source", {
      roofId: roof?.id,
      ridgeEdge: roof?.ridgeEdge,
      ridgeLine: roof?.ridgeLine,
      faitageEdge: roof?.faitageEdge,
      faitageLine: roof?.faitageLine,
      referenceEdge: roof?.referenceEdge,
      orientationEdge: roof?.orientationEdge,
      polygon: roof?.polygon ?? roof?.geometry ?? roof?.latLngs ?? roof?.pointsLatLng ?? null
    });
    const alignment = getPanelGenerationAxisDegV41(roof, map);
    const roofAxisAngleDeg = alignment.angleDeg;
    console.info("[PANEL_V41_ALIGN] angle", {
      source: alignment?.source,
      angleDeg: alignment?.angleDeg
    });
    console.info("[PANEL_V41_MANAGER] alignment", {
      source: alignment?.source,
      angleDeg: alignment?.angleDeg
    });
    debug.roofAxisAngleDeg = roofAxisAngleDeg;

    console.info("[PANEL_V41_PROJECTION] slope", {
      slopePercent,
      slopeAngleDeg
    });
    console.info("[PANEL_V41_PROJECTION] dimensions", {
      orientation,
      physicalLengthMeters: physicalDimensions.lengthMeters,
      physicalWidthMeters: physicalDimensions.widthMeters,
      slopePercent,
      result: projectedDimensions
    });

    console.info("[PANEL_V41_ALIGN] roof input", {
      roofId: roof?.id,
      roofPolygon: roof?.polygon ?? roof?.latLngs ?? roof?.geometry ?? roof?.pointsLatLng ?? null
    });
    console.info("[PANEL_V41_ALIGN] angle values", {
      roofAngleDeg: roofAxisAngleDeg,
      panelAngleDeg: roofAxisAngleDeg,
      orientation
    });

    const projection = getRoofProjection(roof);
    if (!projection || !map?.latLngToLayerPoint || !map?.layerPointToLatLng || !window?.L) {
      roof.panels = appendToExisting ? previousPanels : [];
      debug.rejectReason = "projection-missing";
      this.lastCreatePanelsDebug = debug;
      return { requested, placed: 0, maxPossible: 0, createdPanels: [], debug };
    }

    const roofLatLngs = getRoofPolygonLatLngsV41(roof);
    const frame = createRoofFrameV41({
      roof,
      map
    });
    const bounds = calculateRoofLocalBoundsV41({
      roofLatLngs,
      frame,
      map
    });

    if (!frame || !bounds) {
      roof.panels = appendToExisting ? previousPanels : [];
      debug.rejectReason = "local-frame-missing";
      this.lastCreatePanelsDebug = debug;
      return { requested, placed: 0, maxPossible: 0, createdPanels: [], debug };
    }

    console.info("[PANEL_V41_FIRST_EDGE]", {
      roofId: roof?.id,
      point0: frame.originLatLng,
      point1: getRoofFirstDrawnEdgeV41(roof)?.end ?? null,
      source: frame.source,
      angleDeg: frame.angleDeg,
      panelCount: 0,
      orientation
    });

    const pixelsPerMeter = getPixelsPerMeterV41({
      referenceLatLng: frame?.originLatLng || roofLatLngs[0],
      map
    });

    const panelWidthPx = projectedDimensions.projectedWidthMeters * pixelsPerMeter.x;
    const panelHeightPx = projectedDimensions.projectedHeightMeters * pixelsPerMeter.y;
    const gapXPx = horizontalSpacing * pixelsPerMeter.x;
    const gapYPx = verticalSpacing * pixelsPerMeter.y;
    const marginXPx = inset * pixelsPerMeter.x;
    const marginYPx = inset * pixelsPerMeter.y;

    const stepX = panelWidthPx + gapXPx;
    const stepY = panelHeightPx + gapYPx;

    debug.bounds = {
      minX: bounds.minX,
      maxX: bounds.maxX,
      minY: bounds.minY,
      maxY: bounds.maxY
    };
    debug.stepX = stepX;
    debug.stepY = stepY;
    debug.stepXMeters = projectedDimensions.projectedWidthMeters + horizontalSpacing;
    debug.stepYMeters = projectedDimensions.projectedHeightMeters + verticalSpacing;

    console.info("[PANEL_V41_ALIGN] grid", {
      roofId: roof.id,
      source: frame?.source || alignment.source,
      angleDeg: frame?.angleDeg ?? roofAxisAngleDeg,
      stepX,
      stepY,
      panelWidthPx,
      panelHeightPx,
      gapHorizontalPx: gapXPx,
      gapVerticalPx: gapYPx
    });

    if (!(stepX > 0) || !(stepY > 0) || !(panelWidthPx > 0) || !(panelHeightPx > 0)) {
      roof.panels = appendToExisting ? previousPanels : [];
      debug.rejectReason = "invalid-grid-step";
      this.lastCreatePanelsDebug = debug;
      return { requested, placed: 0, maxPossible: 0, createdPanels: [], debug };
    }

    console.info("[STEP 8] début génération");

    console.info("[PANEL_V41_GRID] generation input", {
      roofId: roof?.id,
      requestedCount: requested,
      orientation,
      ridgeAngleDeg: roofAxisAngleDeg,
      slopePercent,
      projectedWidthMeters: projectedDimensions.projectedWidthMeters,
      projectedHeightMeters: projectedDimensions.projectedHeightMeters,
      horizontalGapMeters: horizontalSpacing,
      verticalGapMeters: verticalSpacing
    });

    console.info("[PANEL_V41_MANAGER] dimensions", {
      physicalDimensions,
      projectedDimensions,
      slopePercent
    });

    const firstCenterX = bounds.minX + marginXPx + panelWidthPx / 2;
    const firstCenterY = bounds.minY + marginYPx + panelHeightPx / 2;
    const lastCenterX = bounds.maxX - marginXPx - panelWidthPx / 2;
    const lastCenterY = bounds.maxY - marginYPx - panelHeightPx / 2;

    const candidatePanels = [];
    if (USE_NEW_LOCAL_GRID_V41) {
      let rowIndex = 0;
      for (let localY = firstCenterY; localY <= lastCenterY; localY += stepY) {
        let columnIndex = 0;
        for (let localX = firstCenterX; localX <= lastCenterX; localX += stepX) {
          const centerLayerPoint = localPointToLayerPointV41({ frame, localX, localY });
          if (!centerLayerPoint) {
            columnIndex += 1;
            continue;
          }

          const centerLatLng = map.layerPointToLatLng(centerLayerPoint);
          const geometry = createPanelGeometryFromLocalFrameV41({
            frame,
            centerLayerPoint,
            panelWidthPx,
            panelHeightPx,
            map
          });

          const projectedGeometry = createProjectedPanelGeometryFromLocalFrameV41({
            frame,
            centerLayerPoint,
            widthVectorMeters: projectedDimensions.projectedWidthVectorMeters,
            lengthVectorMeters: projectedDimensions.projectedHeightVectorMeters,
            pixelsPerMeter,
            map
          });

          if (projectedGeometry.length >= 3) {
            candidatePanels.push({
              rowIndex,
              columnIndex,
              localX,
              localY,
              centerLatLng,
              geometry: projectedGeometry
            });
          } else if (geometry.length >= 3) {
            candidatePanels.push({
              rowIndex,
              columnIndex,
              localX,
              localY,
              centerLatLng,
              geometry
            });
          }

          columnIndex += 1;
        }
        rowIndex += 1;
      }
    }

    debug.candidates = candidatePanels.length;
    console.info("[STEP 9] candidats");
    console.info("[PANEL_V41] candidatesCount", {
      value: Array.isArray(candidatePanels) ? candidatePanels.length : null
    });

    if (!Array.isArray(candidatePanels) || candidatePanels.length === 0) {
      debug.rejectReason = debug.rejectReason || "no-candidates";
      this.lastCreatePanelsDebug = debug;
      console.warn("[PANEL_V41_GENERATE] blocked", {
        reason: "no-candidates",
        activeRoofId,
        requestedCount: requested
      });
      return {
        requested,
        placed: 0,
        maxPossible: 0,
        createdPanels: [],
        candidatesCount: 0,
        stateChanged: false,
        debug
      };
    }

    roof.panels = appendToExisting ? [...previousPanels] : [];
    const acceptedPanels = [];
    let outsideRoofCount = 0;
    let overlappingCount = 0;
    const validCandidates = [];

    for (const candidate of candidatePanels) {
      const candidatePanel = normalizePanelModel({
        id: `panel-v41-${this.nextPanelId}`,
        roofId: roof.id,
        latLng: {
          lat: Number(candidate.centerLatLng.lat),
          lng: Number(candidate.centerLatLng.lng)
        },
        latLngs: candidate.geometry,
        widthMeters: projectedDimensions.projectedWidthMeters,
        heightMeters: projectedDimensions.projectedHeightMeters,
        orientation,
        rotationDeg: roofAxisAngleDeg,
        physicalLengthMeters: physicalDimensions.lengthMeters,
        physicalWidthMeters: physicalDimensions.widthMeters,
        projectedWidthMeters: projectedDimensions.projectedWidthMeters,
        projectedHeightMeters: projectedDimensions.projectedHeightMeters,
        slopeDegrees,
        slopePercent,
        slopeAngleDeg,
        locked: false,
        selected: false
      }, roof.id);

      const validation = this.validatePanelGeometry(candidatePanel, roof, {
        ignorePanelId: candidatePanel.id
      });

      if (!validation.valid) {
        if (validation.reason === "outside-roof") {
          outsideRoofCount += 1;
        }
        if (validation.reason === "overlap") {
          overlappingCount += 1;
        }
        continue;
      }

      validCandidates.push(candidate);
    }

    const prioritized = prioritizeAlignedRowsV41(validCandidates, {
      requestedCount: requested
    });
    const orderedCandidates = prioritized.orderedCandidates;

    debug.validCandidates = validCandidates.length;
    debug.selectionStrategy = "row-alignment-priority-v1";
    debug.multiPanelSegmentCount = prioritized.multiPanelSegmentCount;
    debug.preferredAxis = prioritized.preferredAxis || "row-major-fallback";
    debug.compactMode = prioritized.compactMode === true;
    debug.strictSingleStripApplied = prioritized.strictSingleStripApplied === true;
    debug.strictSingleStripAxis = prioritized.strictSingleStripAxis || null;
    debug.strictSingleStripLength = Number(prioritized.strictSingleStripLength || 0);

    console.info("[PANEL_V41_GRID] selection strategy", {
      strategy: debug.selectionStrategy,
      candidatesCount: candidatePanels.length,
      validCandidatesCount: validCandidates.length,
      multiPanelSegmentCount: prioritized.multiPanelSegmentCount,
      preferredAxis: debug.preferredAxis,
      compactMode: debug.compactMode,
      strictSingleStripApplied: debug.strictSingleStripApplied,
      strictSingleStripAxis: debug.strictSingleStripAxis,
      strictSingleStripLength: debug.strictSingleStripLength
    });

    for (const candidate of orderedCandidates) {
      if (acceptedPanels.length >= requested) {
        break;
      }

      const created = this.createPanel({
        id: `panel-v41-${this.nextPanelId}`,
        roofId: roof.id,
        latLng: {
          lat: Number(candidate.centerLatLng.lat),
          lng: Number(candidate.centerLatLng.lng)
        },
        latLngs: candidate.geometry,
        gridLocalX: candidate.localX,
        gridLocalY: candidate.localY,
        gridRowIndex: candidate.rowIndex,
        gridColumnIndex: candidate.columnIndex,
        widthMeters: projectedDimensions.projectedWidthMeters,
        heightMeters: projectedDimensions.projectedHeightMeters,
        orientation,
        rotationDeg: roofAxisAngleDeg,
        physicalLengthMeters: physicalDimensions.lengthMeters,
        physicalWidthMeters: physicalDimensions.widthMeters,
        projectedWidthMeters: projectedDimensions.projectedWidthMeters,
        projectedHeightMeters: projectedDimensions.projectedHeightMeters,
        slopeDegrees,
        slopePercent,
        slopeAngleDeg,
        locked: false,
        selected: false
      });

      if (!created) {
        continue;
      }

      console.info("[PANEL_V41_ALIGN_DIAG] panel", {
        panelId: created.id,
        rowIndex: candidate.rowIndex,
        columnIndex: candidate.columnIndex,
        localX: candidate.localX,
        localY: candidate.localY,
        center: created.latLng ?? candidate.centerLatLng ?? null,
        angle: created.rotationDeg ?? null
      });

      acceptedPanels.push({
        panelId: created.id,
        rowIndex: candidate.rowIndex,
        columnIndex: candidate.columnIndex,
        localX: candidate.localX,
        localY: candidate.localY,
        centerLatLng: candidate.centerLatLng
      });
    }

    debug.created = acceptedPanels.length;
    debug.outsideRoofCount = outsideRoofCount;
    debug.overlappingCount = overlappingCount;
    if (acceptedPanels.length === 0 && !debug.rejectReason) {
      debug.rejectReason = "created-empty-after-selection";
    }
    this.lastCreatePanelsDebug = debug;

    console.info("[PANEL_V41] acceptedCount", {
      value: Array.isArray(acceptedPanels) ? acceptedPanels.length : null,
      rejectedOutsideCount: outsideRoofCount,
      rejectedOverlapCount: overlappingCount
    });

    if (!Array.isArray(acceptedPanels) || acceptedPanels.length === 0) {
      roof.panels = previousPanels;
      console.warn("[PANEL_V41_GENERATE] blocked", {
        reason: "no-accepted-panels",
        activeRoofId,
        requestedCount: requested
      });
      console.warn("[PANEL_V41_MANAGER] no panel accepted; state unchanged", {
        previousPanels: previousPanels.length,
        candidatesCount: candidatePanels.length
      });
      return {
        requested,
        placed: 0,
        maxPossible: candidatePanels.length,
        createdPanels: [],
        candidatesCount: candidatePanels.length,
        stateChanged: false,
        debug
      };
    }

    console.info("[PANEL_V41_GRID] accepted", acceptedPanels);
    console.info("[PANEL_V41_FIRST_EDGE]", {
      roofId: roof?.id,
      point0: frame.originLatLng,
      point1: getRoofFirstDrawnEdgeV41(roof)?.end ?? null,
      source: frame.source,
      angleDeg: frame.angleDeg,
      panelCount: acceptedPanels.length,
      orientation
    });
    console.table(acceptedPanels.map((panel) => ({
      row: panel.rowIndex,
      column: panel.columnIndex,
      localX: panel.localX,
      localY: panel.localY,
      lat: panel.centerLatLng.lat,
      lng: panel.centerLatLng.lng
    })));
    console.info("[PANEL_V41_GRID] validation", {
      roofId: roof.id,
      requestedCount: requested,
      createdCount: acceptedPanels.length,
      ridgeAngleDeg: roofAxisAngleDeg,
      rowCount: new Set(acceptedPanels.map((panel) => panel.rowIndex)).size,
      outsideRoofCount,
      overlappingCount,
      stepX,
      stepY
    });

    return {
      requested,
      placed: acceptedPanels.length,
      maxPossible: candidatePanels.length,
      createdPanels: acceptedPanels
        .map((entry) => this.getPanelById(entry.panelId))
        .filter(Boolean),
      candidatesCount: candidatePanels.length,
      stateChanged: true,
      debug
    };
  }

  validatePanelGeometry(panel, roof, options = {}) {
    const projection = getRoofProjection(roof);
    if (!projection || !panel?.latLng) {
      return { valid: false, reason: "missing-geometry" };
    }

    const corners = getPanelCornersMetersForValidation(panel, projection);
    if (!corners.length) {
      return { valid: false, reason: "missing-geometry" };
    }

    const polygon = closeRing(projection.polygonMeters);
    const inside = corners.every((corner) => pointInPolygon(corner, polygon));
    if (!inside) {
      return {
        valid: false,
        reason: "outside-roof"
      };
    }

    const ignorePanelId = options.ignorePanelId != null ? String(options.ignorePanelId) : null;
    const ignorePanelIds = Array.isArray(options.ignorePanelIds)
      ? options.ignorePanelIds.map((value) => String(value))
      : [];
    const ignoredIds = new Set(ignorePanelIds);
    if (ignorePanelId != null) {
      ignoredIds.add(ignorePanelId);
    }

    const overlaps = this.getPanelsByRoofId(roof.id)
      .filter((candidate) => !ignoredIds.has(String(candidate.id)))
      .some((candidate) => {
        const cCorners = getPanelCornersMetersForValidation(candidate, projection);
        if (!cCorners.length) {
          return false;
        }
        return polygonsOverlap(corners, cCorners);
      });

    if (overlaps) {
      return {
        valid: false,
        reason: "overlap"
      };
    }

    return {
      valid: true,
      corners
    };
  }

  reprojectPanelsForRoofInclination(roofId, options = {}) {
    const roof = this.getRoofById(roofId);
    if (!roof) {
      return {
        roofId: String(roofId ?? ""),
        requestedCount: 0,
        updatedCount: 0,
        rejectedCount: 0,
        reason: "roof-not-found"
      };
    }

    const map = options?.map || null;
    if (!map?.latLngToLayerPoint || !map?.layerPointToLatLng || !window?.L) {
      return {
        roofId: String(roof.id),
        requestedCount: 0,
        updatedCount: 0,
        rejectedCount: 0,
        reason: "map-not-available"
      };
    }

    const panels = this.ensureRoofPanels(roof).filter((panel) => panel?.locked !== true);
    if (!panels.length) {
      return {
        roofId: String(roof.id),
        requestedCount: 0,
        updatedCount: 0,
        rejectedCount: 0,
        reason: "no-panels"
      };
    }

    const slopeDegrees = Number.isFinite(Number(options?.slopeDegrees))
      ? Math.abs(Number(options.slopeDegrees))
      : (Number.isFinite(Number(options?.slopePercent))
        ? slopePercentToDegreesV41(Math.abs(Number(options.slopePercent)))
        : getRoofSlopeDegreesV41(roof));
    roof.slopeDegrees = slopeDegrees;
    const slopeAngleDeg = slopeDegrees;
    const slopePercent = Math.tan(slopeDegrees * Math.PI / 180) * 100;
    roof.slopePercent = slopePercent;

    const frame = createRoofFrameV41({ roof, map });
    if (!frame) {
      return {
        roofId: String(roof.id),
        requestedCount: panels.length,
        updatedCount: 0,
        rejectedCount: panels.length,
        reason: "local-frame-missing"
      };
    }

    const pixelsPerMeter = getPixelsPerMeterV41({
      referenceLatLng: frame.originLatLng,
      map
    });

    if (!(Number(pixelsPerMeter?.x) > 0) || !(Number(pixelsPerMeter?.y) > 0)) {
      return {
        roofId: String(roof.id),
        requestedCount: panels.length,
        updatedCount: 0,
        rejectedCount: panels.length,
        reason: "pixels-per-meter-invalid"
      };
    }

    const roofAxisAngleDeg = Number(frame.angleDeg) || 0;
    const updates = [];

    panels.forEach((panel) => {
      const physical = getPhysicalPanelDimensionsV41(panel || {});
      const local = getPanelLocalDimensionsV41({
        orientation: panel?.orientation,
        physicalLengthMeters: physical.lengthMeters,
        physicalWidthMeters: physical.widthMeters
      });

      const absoluteRotationDeg = Number.isFinite(Number(panel?.rotationDeg))
        ? Number(panel.rotationDeg)
        : roofAxisAngleDeg;
      const relativeRotationDeg = absoluteRotationDeg - roofAxisAngleDeg;

      const projection = computePanelTopViewProjectionV41({
        physicalWidthM: local.localWidthMeters,
        physicalLengthM: local.localHeightMeters,
        inclinationDeg: slopeAngleDeg,
        panelRotationDeg: relativeRotationDeg,
        roofSlopeAxisDeg: 90
      });

      const centerLatLng = normalizeLatLng(panel?.latLng) || getGeometryCenter(panel?.latLngs ?? panel?.geometry ?? null);
      if (!centerLatLng) {
        return;
      }

      const centerLayerPoint = map.latLngToLayerPoint(centerLatLng);
      const geometry = createProjectedPanelGeometryFromLocalFrameV41({
        frame,
        centerLayerPoint,
        widthVectorMeters: projection.widthVectorMeters,
        lengthVectorMeters: projection.lengthVectorMeters,
        pixelsPerMeter,
        map
      });

      if (!Array.isArray(geometry) || geometry.length < 3) {
        return;
      }

      updates.push({
        panelId: String(panel.id),
        latLng: centerLatLng,
        geometry,
        widthMeters: projection.footprintSpanXMeters,
        heightMeters: projection.footprintSpanYMeters,
        projectedWidthMeters: projection.footprintSpanXMeters,
        projectedHeightMeters: projection.footprintSpanYMeters,
        physicalLengthMeters: physical.lengthMeters,
        physicalWidthMeters: physical.widthMeters,
        slopeDegrees,
        slopePercent,
        slopeAngleDeg
      });
    });

    if (!updates.length) {
      return {
        roofId: String(roof.id),
        requestedCount: panels.length,
        updatedCount: 0,
        rejectedCount: panels.length,
        reason: "no-updates-built"
      };
    }

    const updatedPanelIds = this.updatePanelGeometries(updates);
    const updatedCount = Array.isArray(updatedPanelIds) ? updatedPanelIds.length : 0;

    return {
      roofId: String(roof.id),
      requestedCount: updates.length,
      updatedCount,
      rejectedCount: Math.max(0, updates.length - updatedCount),
      slopePercent,
      slopeAngleDeg,
      updatedPanelIds: Array.isArray(updatedPanelIds) ? updatedPanelIds : []
    };
  }

  getPanelCornersLatLng(panel, map = null) {
    const roof = this.getRoofById(panel?.roofId);
    if (!roof) {
      return [];
    }

    const storedGeometry = normalizePanelGeometryLatLngs(panel?.latLngs ?? panel?.geometry ?? panel?.polygon ?? null);
    if (storedGeometry && storedGeometry.length >= 3) {
      return storedGeometry;
    }

    return [];
  }

  getRoofAxisAngleDeg(roofId, map) {
    const roof = this.getRoofById(roofId);
    if (!roof) {
      return 0;
    }

    return getRoofAxisAngleDegV41(roof, map);
  }

  serializePanels(roofId) {
    return this.getPanelsByRoofId(roofId).map((panel) => ({
      id: panel.id,
      roofId: panel.roofId,
      latLng: panel.latLng ? { lat: panel.latLng.lat, lng: panel.latLng.lng } : null,
      latLngs: Array.isArray(panel.latLngs)
        ? panel.latLngs.map((point) => ({ lat: Number(point.lat), lng: Number(point.lng) }))
        : null,
      widthMeters: panel.widthMeters,
      heightMeters: panel.heightMeters,
      orientation: panel.orientation,
      rotationDeg: panel.rotationDeg,
      physicalLengthMeters: panel.physicalLengthMeters,
      physicalWidthMeters: panel.physicalWidthMeters,
      projectedWidthMeters: panel.projectedWidthMeters,
      projectedHeightMeters: panel.projectedHeightMeters,
      slopeDegrees: panel.slopeDegrees ?? panel.slopeAngleDeg ?? 0,
      slopePercent: panel.slopePercent,
      slopeAngleDeg: panel.slopeAngleDeg,
      powerWp: Number.isFinite(Number(panel.powerWp)) ? Number(panel.powerWp) : null,
      gridLocalX: panel.gridLocalX,
      gridLocalY: panel.gridLocalY,
      gridRowIndex: panel.gridRowIndex,
      gridColumnIndex: panel.gridColumnIndex,
      cloneSourceId: panel.cloneSourceId || null,
      creationMethod: panel.creationMethod || null,
      createdAt: panel.createdAt || null,
      updatedAt: panel.updatedAt || null,
      locked: panel.locked === true,
      selected: panel.selected === true
    }));
  }

  deserializePanels(roofId, payload = []) {
    const roof = this.getRoofById(roofId);
    if (!roof) {
      return [];
    }

    roof.panels = [];
    if (!Array.isArray(payload)) {
      return roof.panels;
    }

    payload.forEach((raw) => {
      const panel = normalizePanelModel(raw, roof.id);
      if (!panel.id || !panel.roofId || !panel.latLng) {
        return;
      }

      const validation = this.validatePanelGeometry(panel, roof, {
        ignorePanelId: panel.id
      });
      if (!validation.valid) {
        return;
      }

      roof.panels.push(panel);
    });

    this.setNextIdFromState();
    return roof.panels;
  }
}

export {
  PANEL_DIMENSIONS_METERS,
  PANEL_V41_GAP_METERS,
  PANEL_LAYOUT_DEFAULTS,
  normalizeInclinationToDegreesV41,
  computePanelTopViewProjectionV41,
  getRoofSlopeDegreesV41
};
