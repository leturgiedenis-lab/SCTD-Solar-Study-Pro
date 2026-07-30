import { DEFAULT_ROOF_SLOPE_PERCENT } from "./LayoutStore.js";
import { latLngToWorldMeters, worldToRoofLocal } from "./CoordinateSystem.js";

export function normalizeRoofPoints(points) {
  const normalized = [];

  (points || []).forEach((point) => {
    const lat = Number(point?.lat);
    const lng = Number(point?.lng);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      normalized.push({ lat, lng });
    }
  });

  return normalized;
}

export function slopePercentToTiltDegrees(slopePercent = DEFAULT_ROOF_SLOPE_PERCENT) {
  const value = Number(slopePercent);
  if (!Number.isFinite(value) || value < 0) {
    return null;
  }
  return Math.atan(value / 100) * 180 / Math.PI;
}

export function getReferenceEdgeIndex(pointsWorld) {
  if (!Array.isArray(pointsWorld) || pointsWorld.length < 2) {
    return 0;
  }

  let bestIndex = 0;
  let bestLengthSquared = -1;

  for (let index = 0; index < pointsWorld.length; index += 1) {
    const current = pointsWorld[index];
    const next = pointsWorld[(index + 1) % pointsWorld.length];
    const dx = next.x - current.x;
    const dy = next.y - current.y;
    const lengthSquared = dx * dx + dy * dy;

    if (lengthSquared > bestLengthSquared) {
      bestLengthSquared = lengthSquared;
      bestIndex = index;
    }
  }

  return bestIndex;
}

export function buildRoofLocalBasis(pointsWorld, referenceEdgeIndex) {
  if (!Array.isArray(pointsWorld) || pointsWorld.length < 2) {
    return null;
  }

  const index = Number.isInteger(referenceEdgeIndex)
    ? referenceEdgeIndex
    : getReferenceEdgeIndex(pointsWorld);

  const start = pointsWorld[index];
  const end = pointsWorld[(index + 1) % pointsWorld.length];
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy);

  if (!Number.isFinite(length) || length <= 0) {
    return null;
  }

  const ux = dx / length;
  const uy = dy / length;

  return {
    origin: { x: start.x, y: start.y },
    u: { x: ux, y: uy },
    v: { x: -uy, y: ux }
  };
}

export function calculateRoofAzimuthAutomatic(pointsLatLng, referenceEdgeIndex = null) {
  const points = normalizeRoofPoints(pointsLatLng);
  if (points.length < 2) {
    return null;
  }

  // Business rule: the 2nd drawn roof segment defines roof orientation.
  if (points.length >= 3) {
    const start = points[1];
    const end = points[2];
    const meanLatRad = ((start.lat + end.lat) / 2) * (Math.PI / 180);
    const northMeters = (end.lat - start.lat) * 110540;
    const eastMeters = (end.lng - start.lng) * 111320 * Math.cos(meanLatRad);
    const segmentAzimuth = ((Math.atan2(eastMeters, northMeters) * 180 / Math.PI) + 360) % 360;
    return segmentAzimuth;
  }

  const index = Number.isInteger(referenceEdgeIndex)
    ? referenceEdgeIndex
    : 0;

  const start = points[index];
  const end = points[(index + 1) % points.length];
  const meanLatRad = ((start.lat + end.lat) / 2) * (Math.PI / 180);
  const northMeters = (end.lat - start.lat) * 110540;
  const eastMeters = (end.lng - start.lng) * 111320 * Math.cos(meanLatRad);
  const edgeAzimuth = ((Math.atan2(eastMeters, northMeters) * 180 / Math.PI) + 360) % 360;

  // Pan azimuth from reference edge normal (+90 deg).
  return (edgeAzimuth + 90) % 360;
}

export function toLocalPolygon(pointsLatLng, localBasis) {
  const points = normalizeRoofPoints(pointsLatLng);
  if (!localBasis || points.length < 3) {
    return [];
  }

  const anchorLatitude = points[0].lat;
  return points
    .map((point) => latLngToWorldMeters(point, anchorLatitude))
    .map((pointWorld) => worldToRoofLocal(pointWorld, localBasis))
    .filter(Boolean);
}

export function createRoofGeometrySignature(pointsLatLng) {
  return normalizeRoofPoints(pointsLatLng)
    .map((point) => `${point.lat.toFixed(7)},${point.lng.toFixed(7)}`)
    .join("|");
}
