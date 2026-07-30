import { createRoofGeometrySignature, normalizeRoofPoints, slopePercentToTiltDegrees, buildRoofLocalBasis, calculateRoofAzimuthAutomatic, getReferenceEdgeIndex, toLocalPolygon } from "./RoofGeometry.js";
import { latLngToWorldMeters } from "./CoordinateSystem.js";
import { DEFAULT_ROOF_SLOPE_PERCENT } from "./LayoutStore.js";

function computeAreaSquareMeters(points) {
  if (!Array.isArray(points) || points.length < 3) {
    return 0;
  }

  const earthRadius = 6378137;
  const originLat = Number(points[0].lat);
  const cosOrigin = Math.cos((originLat * Math.PI) / 180);
  const projected = points.map((point) => ({
    x: (Number(point.lng) * Math.PI / 180) * earthRadius * cosOrigin,
    y: (Number(point.lat) * Math.PI / 180) * earthRadius
  }));

  let twiceArea = 0;
  for (let index = 0; index < projected.length; index += 1) {
    const current = projected[index];
    const next = projected[(index + 1) % projected.length];
    twiceArea += (current.x * next.y) - (next.x * current.y);
  }

  return Math.abs(twiceArea / 2);
}

function haversineDistanceMeters(first, second) {
  const earthRadius = 6371008.8;
  const toRad = (degrees) => (degrees * Math.PI) / 180;
  const lat1 = toRad(Number(first.lat));
  const lat2 = toRad(Number(second.lat));
  const deltaLat = lat2 - lat1;
  const deltaLng = toRad(Number(second.lng) - Number(first.lng));

  const a = Math.sin(deltaLat / 2) ** 2
    + Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLng / 2) ** 2;

  return 2 * earthRadius * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function computePerimeterMeters(points) {
  if (!Array.isArray(points) || points.length < 2) {
    return 0;
  }

  let perimeter = 0;
  for (let index = 1; index < points.length; index += 1) {
    perimeter += haversineDistanceMeters(points[index - 1], points[index]);
  }
  perimeter += haversineDistanceMeters(points[points.length - 1], points[0]);
  return perimeter;
}

export class RoofManager {
  constructor(layoutState) {
    this.layoutState = layoutState;
  }

  computeRoofMetrics(pointsLatLng) {
    const points = normalizeRoofPoints(pointsLatLng);
    return {
      area: computeAreaSquareMeters(points),
      perimeter: computePerimeterMeters(points)
    };
  }

  getRoofs() {
    return this.layoutState.roofs;
  }

  getActiveRoof() {
    return this.layoutState.roofs.find((roof) => String(roof.id) === String(this.layoutState.activeRoofId)) || null;
  }

  selectRoof(roofId) {
    if (!this.layoutState.roofs.some((roof) => String(roof.id) === String(roofId))) {
      return null;
    }

    this.layoutState.activeRoofId = String(roofId);
    return this.getActiveRoof();
  }

  createRoofFromPoints(pointsLatLng) {
    const points = normalizeRoofPoints(pointsLatLng);
    if (points.length < 3) {
      return null;
    }

    const metrics = this.computeRoofMetrics(points);

    const signature = createRoofGeometrySignature(points);
    const duplicate = this.layoutState.roofs.some(
      (roof) => createRoofGeometrySignature(roof.pointsLatLng) === signature
    );

    if (duplicate) {
      return null;
    }

    const id = `roof-v11-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const slopePercent = DEFAULT_ROOF_SLOPE_PERCENT;
    const tiltDeg = slopePercentToTiltDegrees(slopePercent);

    const roof = {
      id,
      name: `Toiture ${this.layoutState.roofs.length + 1}`,
      pointsLatLng: points,
      points: points,
      pointsLocal: [],
      validated: false,
      locked: false,
      referenceEdgeIndex: 0,
      localBasis: null,
      slopePercent,
      tiltDeg,
      azimuthDeg: null,
      azimuthSource: "automatic",
      azimuthConfirmed: false,
      requestedPanelCount: null,
      defaultPanelOrientation: "portrait",
      area: metrics.area,
      perimeter: metrics.perimeter,
      panels: []
    };

    this.layoutState.roofs.push(roof);
    this.layoutState.activeRoofId = roof.id;
    return roof;
  }

  validateActiveRoof() {
    const roof = this.getActiveRoof();
    if (!roof) {
      return null;
    }

    const points = normalizeRoofPoints(roof.pointsLatLng);
    if (points.length < 3) {
      return null;
    }

    const metrics = this.computeRoofMetrics(points);

    const anchorLatitude = points[0].lat;
    const pointsWorld = points
      .map((point) => latLngToWorldMeters(point, anchorLatitude))
      .filter(Boolean);

    const referenceEdgeIndex = getReferenceEdgeIndex(pointsWorld);
    const localBasis = buildRoofLocalBasis(pointsWorld, referenceEdgeIndex);

    roof.referenceEdgeIndex = referenceEdgeIndex;
    roof.localBasis = localBasis;
    roof.pointsLatLng = points;
    roof.points = points;
    roof.pointsLocal = toLocalPolygon(points, localBasis);
    roof.validated = true;
    roof.locked = true;
    roof.slopePercent = DEFAULT_ROOF_SLOPE_PERCENT;
    roof.tiltDeg = slopePercentToTiltDegrees(DEFAULT_ROOF_SLOPE_PERCENT);
    roof.area = metrics.area;
    roof.perimeter = metrics.perimeter;

    if (roof.azimuthSource !== "manual") {
      roof.azimuthSource = "automatic";
      roof.azimuthDeg = calculateRoofAzimuthAutomatic(points, referenceEdgeIndex);
      roof.azimuthConfirmed = false;
    }

    return roof;
  }
}
